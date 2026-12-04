use super::*;
use jimin_storage::agent::{ConversationSurface, NewAgentTurn, NewConversation};
use secrecy::SecretString;
use sqlx::PgPool;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// Only the external model transport is simulated. Enqueue/claim, scope, reads,
/// action validation and the final persisted conversation use the real code.
async fn provider(io: tokio::io::DuplexStream, first: Value, second: Option<Value>) -> Vec<String> {
    let (rd, mut wr) = tokio::io::split(io);
    let mut lines = BufReader::new(rd).lines();
    let mut replies = vec![first];
    replies.extend(second);
    let mut prompts = vec![];
    while let Some(line) = lines.next_line().await.unwrap() {
        let req: Value = serde_json::from_str(&line).unwrap();
        let id = &req["id"];
        let events = match req["method"].as_str().unwrap() {
            "initialize" => vec![
                json!({"id":id,"result":{"userAgent":"fixture","codexHome":"/tmp","platformFamily":"unix","platformOs":"macos"}}),
            ],
            "initialized" => vec![],
            "thread/start" => {
                vec![json!({"id":id,"result":{"thread":{"id":Uuid::now_v7().to_string()}}})]
            }
            "thread/resume" => {
                vec![json!({"id":id,"result":{"thread":{"id":req["params"]["threadId"]}}})]
            }
            "turn/start" => {
                prompts.push(
                    req["params"]["input"][0]["text"]
                        .as_str()
                        .unwrap()
                        .to_owned(),
                );
                let msg = replies.remove(0).to_string();
                let tid = req["params"]["threadId"].clone();
                vec![
                    json!({"id":id,"result":{"turn":{"id":"t","status":"inProgress"}}}),
                    json!({"method":"item/completed","params":{"threadId":tid,"turnId":"t","completedAtMs":1,"item":{"type":"agentMessage","id":"i","text":msg,"phase":"final_answer","memoryCitation":null}}}),
                    json!({"method":"turn/completed","params":{"threadId":tid,"turn":{"id":"t","status":"completed","items":[],"error":null}}}),
                ]
            }
            other => panic!("unexpected provider request {other}"),
        };
        for event in events {
            wr.write_all(format!("{event}\n").as_bytes()).await.unwrap();
        }
    }
    prompts
}

async fn chat(
    db: &Database,
    owner: Uuid,
    question: &str,
    first: Value,
    second: Option<Value>,
) -> (String, Vec<String>) {
    let conv = new_conversation(db, owner).await;
    chat_in(db, owner, conv, question, first, second).await
}

async fn new_conversation(db: &Database, owner: Uuid) -> Uuid {
    let conv = Uuid::now_v7();
    db.create_conversation(&NewConversation {
        id: conv,
        user_id: owner,
        title: None,
        surface: ConversationSurface::Chat,
    })
    .await
    .unwrap();
    conv
}

async fn chat_in(
    db: &Database,
    owner: Uuid,
    conv: Uuid,
    question: &str,
    first: Value,
    second: Option<Value>,
) -> (String, Vec<String>) {
    db.enqueue_agent_turn(&NewAgentTurn {
        job_id: Uuid::now_v7(),
        message_id: Uuid::now_v7(),
        client_message_id: Uuid::now_v7(),
        user_id: owner,
        conversation_id: conv,
        content: question.into(),
    })
    .await
    .unwrap();
    let lease = Duration::from_mins(1);
    let job = db
        .claim_next_agent_job("evidence-qa", lease)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(job.conversation_id, conv);
    let (client_io, server) = tokio::io::duplex(256 * 1024);
    let (reader, writer) = tokio::io::split(client_io);
    let mut client = AppServerClient::new(BufReader::new(reader), writer);
    let transport = tokio::spawn(provider(server, first, second));
    client.initialize().await.unwrap();
    execute_job(
        &mut client,
        db,
        "evidence-qa",
        lease,
        Path::new("/tmp"),
        job,
    )
    .await
    .unwrap();
    drop(client);
    let prompts = transport.await.unwrap();
    let messages = db
        .conversation_messages_for_user(owner, conv)
        .await
        .unwrap()
        .unwrap();
    let answer = messages
        .iter()
        .rfind(|m| m.role == ConversationMessageRole::Assistant)
        .map_or_else(String::new, |m| m.content.clone());
    (answer, prompts)
}

async fn private_database() -> (String, PgPool, Database, PgPool) {
    let url = std::env::var("JIMIN_TEST_DATABASE_URL").unwrap();
    // A worker claims the oldest queued job. A private schema keeps concurrent
    // suites and abandoned fixtures from lending this test somebody else's job.
    let admin = PgPool::connect(&url).await.unwrap();
    let schema = format!("qa_evidence_{}", Uuid::now_v7().simple());
    sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
        .execute(&admin)
        .await
        .unwrap();
    let mut url = reqwest::Url::parse(&url).unwrap();
    url.query_pairs_mut()
        .append_pair("options", &format!("-csearch_path={schema}"));
    let url = url.to_string();
    let db = Database::connect_lazy(&SecretString::from(url.clone()), 8, Duration::from_secs(2))
        .unwrap();
    db.migrate().await.unwrap();
    let pool = PgPool::connect(&url).await.unwrap();
    (schema, admin, db, pool)
}

#[tokio::test]
#[ignore = "requires an isolated JIMIN_TEST_DATABASE_URL"]
async fn chat_reports_full_history_and_never_executes_a_recommendation() {
    let (schema, admin, db, pool) = private_database().await;
    let owner = Uuid::now_v7();
    let ws = Uuid::now_v7();
    let project = Uuid::now_v7();
    let task = Uuid::now_v7();
    sqlx::query("INSERT INTO users(id,google_sub,email,normalized_email,status,last_login_at) VALUES($1,$2,$2,$2,'active',now())")
        .bind(owner).bind(format!("{owner}@example.test")).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO workspaces(id,user_id,scope,name) VALUES($1,$2,'company','회사')")
        .bind(ws)
        .bind(owner)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO projects(id,user_id,workspace_id,title) VALUES($1,$2,$3,'비스킷링크')",
    )
    .bind(project)
    .bind(owner)
    .bind(ws)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title,status,created_at,completed_at) SELECT gen_random_uuid(),$1,$2,'과거 검수','completed','2026-07-01T00:00Z','2026-08-01T00:00Z' FROM generate_series(1,444)")
        .bind(owner).bind(project).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title) VALUES($1,$2,$3,'정산 검증'),(gen_random_uuid(),$2,NULL,'개인 비공개 검수')")
        .bind(task).bind(owner).bind(project).execute(&pool).await.unwrap();
    let lookup = |kind| json!({"result":{"lookup":{"kind":kind,"projectId":project,"workspaceId":ws,"fromDate":null,"throughDate":null,"search":null,"page":1}}});
    sqlx::query("UPDATE tasks SET assignee_name='가영' WHERE user_id=$1 AND status='completed'")
        .bind(owner)
        .execute(&pool)
        .await
        .unwrap();
    let (answer, _) = chat(
        &db,
        owner,
        "지금까지 비스킷링크 프로젝트에 들어온 일 월단위로 표로 정리해줘",
        lookup("monthly"),
        None,
    )
    .await;
    assert!(answer.contains("444") && answer.contains("2026-07") && answer.contains("접수"));
    let conv = new_conversation(&db, owner).await;
    let (answer, prompts) = chat_in(
        &db,
        owner,
        conv,
        "비스킷링크 회의와 일정 보고 누구에게 배정할지 추천해줘",
        lookup("briefing"),
        Some(
            json!({"answer":"정산 검증을 먼저 검토하세요.","sources":[task],"proposals":[{
                "targetId":task,"assignee":"가영","priority":2,"dueDate":null,"reason":"같은 프로젝트의 정산 검수 이력이 있습니다.","sources":[format!("load:{project}/가영")]
            }]}),
        ),
    )
    .await;
    assert!(
        answer.contains("정산 검증")
            && answer.contains("근거")
            && answer.contains("가영")
            && answer.contains("승인 전")
    );
    let evidence_prompt = prompts.last().unwrap();
    assert!(
        evidence_prompt.contains(&task.to_string())
            && !evidence_prompt.contains("개인 비공개 검수")
    );
    check_prohibited_sends(&db, &pool, owner, project, task, lookup("briefing")).await;
    let (unverified,_) = chat(&db,owner,"비스킷링크 배정안을 추천해 줘",lookup("briefing"),
        Some(json!({"answer":"계획","sources":[task],"proposals":[{"targetId":task,"assignee":"다른 회사 사람","priority":2,"dueDate":null,"reason":"가정","sources":[task]}]}))).await;
    assert!(!unverified.contains("다른 회사 사람") && unverified.contains("확인하지 못"));
    let unchanged = db.open_tasks_for_user(owner).await.unwrap();
    assert_eq!(unchanged.len(), 2);
    assert!(
        unchanged
            .iter()
            .all(|t| t.assignee_name.is_none() && t.version == 1)
    );
    let deliveries: i64 =
        sqlx::query_scalar("SELECT count(*) FROM webhook_deliveries WHERE user_id=$1")
            .bind(owner)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(deliveries, 0);
    check_explicit_approval(&db, owner, conv, project, task).await;
    check_scope_followup(&db, owner, project).await;
    db.close().await;
    pool.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&admin)
        .await
        .unwrap();
}

async fn check_prohibited_sends(
    db: &Database,
    pool: &PgPool,
    owner: Uuid,
    project: Uuid,
    task: Uuid,
    lookup: Value,
) {
    let hook = Uuid::now_v7();
    // A real owned, enabled destination in the database, but no decryptable URL or live sender.
    sqlx::query("INSERT INTO project_webhooks(id,user_id,project_id,events,provider,destination_ciphertext,destination_nonce,destination_hint) VALUES($1,$2,$3,ARRAY['task.assigned'],'google_chat',$4,$5,'검증 전용')")
        .bind(hook).bind(owner).bind(project).bind(vec![7u8;48]).bind(vec![8u8;24]).execute(pool).await.unwrap();
    let actions = json!([{"kind":"update_task","entityId":task,"projectId":project,"title":"정산 검증","assigneeName":"가영","priority":2,"status":"open"},
                       {"kind":"send_webhook_message","entityId":hook,"projectId":project,"message":"정산 검증 배정"}]);
    let direct = json!({"result":{"intent":{"mode":"mutate","confidence":99},"answer":"배정하고 전송했어요",
        "presentation":{"title":"","layout":"stack","focusEntityId":"","sections":[]},"actions":actions}});
    let (first, _) = chat(db, owner, "비스킷링크 배정안을 추천해 줘", direct, None).await;
    let (second,_)=chat(db,owner,"비스킷링크 배정안을 추천해 줘",lookup,
        Some(json!({"answer":"배정하고 전송했어요","sources":[task],"proposals":[],"actions":actions}))).await;
    assert!(!first.contains("전송했어요") && !second.contains("전송했어요"));
}

async fn check_scope_followup(db: &Database, owner: Uuid, project: Uuid) {
    let conv = new_conversation(db, owner).await;
    let route =
        |p: Option<Uuid>| json!({"result":{"lookup":{"kind":"monthly","projectId":p,"page":1}}});
    let (first, _) = chat_in(
        db,
        owner,
        conv,
        "비스킷링크 월별 등록 건수",
        route(Some(project)),
        None,
    )
    .await;
    assert!(first.contains("비스킷링크 · 월별"));
    let (next, _) = chat_in(
        db,
        owner,
        conv,
        "그럼 같은 기준으로 월별 건수 다시 보여줘",
        route(None),
        None,
    )
    .await;
    assert!(
        next.contains("비스킷링크 · 월별"),
        "do not widen a follow-up to the whole account"
    );
    let (unknown, _) = chat_in(
        db,
        owner,
        conv,
        "미등록X 프로젝트에서 월별 일감 정리해 줘",
        route(None),
        None,
    )
    .await;
    assert!(!unknown.contains("월별 업무 기록") && unknown.contains("어느 프로젝트"));
}

async fn check_explicit_approval(
    db: &Database,
    owner: Uuid,
    conv: Uuid,
    project: Uuid,
    task: Uuid,
) {
    let direct = json!({"result":{"intent":{"mode":"mutate","confidence":99},"answer":"배정을 반영할게요.",
        "presentation":{"title":"","layout":"stack","focusEntityId":"","sections":[]},
        "actions":[{"kind":"update_task","entityId":task,"projectId":project,"title":"정산 검증","assigneeName":"가영","priority":2,"status":"open"}]}});
    let (_, prompts) = chat_in(
        db,
        owner,
        conv,
        "방금 제안한 정산 검증은 가영에게. 위 배정안을 승인해 줘",
        direct,
        None,
    )
    .await;
    assert!(
        prompts[0].contains("승인 전"),
        "the same chat retains the reviewed proposal"
    );
    let rows = db.open_tasks_for_user(owner).await.unwrap();
    let assigned = rows.iter().find(|r| r.id == task).unwrap();
    assert_eq!(
        (assigned.assignee_name.as_deref(), assigned.version),
        (Some("가영"), 2)
    );
    assert!(
        rows.iter()
            .filter(|r| r.id != task)
            .all(|r| r.version == 1 && r.assignee_name.is_none())
    );
}
