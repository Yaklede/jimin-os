//! Run against a disposable, migrated `PostgreSQL` database; never a real account.
use jimin_storage::{Database, assistant_evidence::EvidenceQuery};
use secrecy::SecretString;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::time::Duration;
use time::OffsetDateTime;
use uuid::Uuid;

async fn fixture() -> (Database, PgPool, Uuid, Uuid, Uuid) {
    let url = std::env::var("JIMIN_TEST_DATABASE_URL").expect("isolated test DB required");
    let db = Database::connect_lazy(&SecretString::from(url.clone()), 4, Duration::from_secs(4))
        .unwrap();
    db.migrate().await.unwrap();
    let pool = PgPool::connect(&url).await.unwrap();
    let owner = Uuid::now_v7();
    let workspace = Uuid::now_v7();
    let project = Uuid::now_v7();
    sqlx::query("INSERT INTO users(id,google_sub,email,normalized_email,status,last_login_at) VALUES($1,$2,$2,$2,'active',now())")
        .bind(owner).bind(format!("{owner}@example.test")).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO workspaces(id,user_id,scope,name) VALUES($1,$2,'company','회사')")
        .bind(workspace)
        .bind(owner)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO projects(id,user_id,workspace_id,title) VALUES($1,$2,$3,'예시 프로젝트')",
    )
    .bind(project)
    .bind(owner)
    .bind(workspace)
    .execute(&pool)
    .await
    .unwrap();
    (db, pool, owner, workspace, project)
}

fn query(value: Value) -> EvidenceQuery {
    serde_json::from_value(value).unwrap()
}
fn as_of() -> OffsetDateTime {
    OffsetDateTime::parse(
        "2026-12-03T09:00:00+09:00",
        &time::format_description::well_known::Rfc3339,
    )
    .unwrap()
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn brief_connects_commitments_calendar_history_and_actual_owner_workload() {
    let (db, pool, owner, workspace, project) = fixture().await;
    let meeting = Uuid::now_v7();
    let task = Uuid::now_v7();
    let old = Uuid::now_v7();
    let archived = Uuid::now_v7();
    sqlx::query("INSERT INTO meetings(id,user_id,workspace_id,project_id,title,transcript,started_at,summary)
        VALUES($1,$2,$3,$4,'정산 점검 회의','금요일 QA 전에 차이를 확인합시다.','2026-11-20T03:00Z','정산 검증 합의')")
        .bind(meeting).bind(owner).bind(workspace).bind(project).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title,status,assignee_name,due_at,completed_at,created_at)
        VALUES($1,$2,$3,'기존 정산 검증','open','가영, 민수','2026-12-02T05:00Z',NULL,'2026-11-20T04:00Z'),
        ($4,$2,$3,'지난 정산 검증','completed','가영',NULL,'2026-12-01T04:00Z','2026-10-05T09:00Z')")
        .bind(task).bind(owner).bind(project).bind(old).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title,status,assignee_name,completed_at,completion_note) VALUES($1,$2,$3,'분기 정산 대조','completed','민수','2026-07-10T04:00Z','차액을 대조해 검수 완료')")
        .bind(archived).bind(owner).bind(project).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO meeting_action_items(id,meeting_id,kind,project_id,title,due_at,source_excerpt,confidence,status,target_entity_id,applied_at)
        VALUES(gen_random_uuid(),$1,'task',$2,'정산 차이 확인','2026-12-04T03:00Z','QA 전에 확인',90,'suggested',gen_random_uuid(),NULL),
        (gen_random_uuid(),$1,'task',$2,'기존 정산 검증','2026-12-04T03:00Z','이미 등록',95,'applied',$3,now())")
        .bind(meeting).bind(project).bind(task).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO schedule_entries(id,user_id,project_id,task_id,title,starts_at,ends_at,time_zone)
        VALUES(gen_random_uuid(),$1,$2,$3,'QA 검수','2026-12-04T03:00Z','2026-12-04T04:00Z','Asia/Seoul'),
        (gen_random_uuid(),$1,NULL,NULL,'개인 병원 일정','2026-12-04T03:00Z','2026-12-04T04:00Z','Asia/Seoul')")
        .bind(owner).bind(project).bind(task).execute(&pool).await.unwrap();
    let brief = query(
        json!({"kind":"briefing","workspaceId":workspace,"projectId":project,"fromDate":"2026-11-30","throughDate":"2026-12-06"}),
    );
    let data = db
        .assistant_work_evidence(owner, &brief, as_of())
        .await
        .unwrap();
    let s = &data["sections"];
    assert_eq!(s["commitments"]["total"], 2);
    let actions = s["commitments"]["items"].as_array().unwrap();
    assert!(
        actions
            .iter()
            .any(|v| v["status"] == "applied" && v["linkedId"] == task.to_string())
    );
    assert!(actions.iter().any(|v| v["status"] == "suggested"
        && v["linkedId"].is_null()
        && v["excerpt"] == "QA 전에 확인"));
    assert_eq!(s["schedules"]["items"][0]["title"], "QA 검수");
    assert!(!data.to_string().contains("병원"));
    assert_eq!(s["pastWork"]["items"][0]["id"], old.to_string());
    assert_eq!(s["pastWork"]["total"], 1);
    assert!(
        s["priorExperience"]["items"]
            .as_array()
            .is_some_and(|items| items
                .iter()
                .any(|r| r["id"] == archived.to_string()
                    && r["outcome"] == "차액을 대조해 검수 완료"))
    );
    let people = s["assignees"]["items"].as_array().unwrap();
    assert!(people.iter().any(|p| p["name"] == "가영"
        && p["open"] == 1
        && p["overdue"] == 1
        && p["completed"] == 1));
    assert!(
        people
            .iter()
            .any(|p| p["name"] == "민수" && p["open"] == 1 && p["completed"] == 1)
    );
    assert!(
        db.assistant_work_evidence(Uuid::now_v7(), &brief, as_of())
            .await
            .is_err()
    );
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn incoming_work_uses_first_thread_receipt_not_replies_or_registration() {
    let (db, pool, owner, _, project) = fixture().await;
    let task = Uuid::now_v7();
    let source = Uuid::now_v7();
    let account = Uuid::now_v7();
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title,created_at) VALUES($1,$2,$3,'등록','2026-11-02T10:00Z')")
        .bind(task).bind(owner).bind(project).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO google_chat_accounts(id,user_id,provider_subject,email,status) VALUES($1,$2,'qa','qa@example.test','active')")
        .bind(account).bind(owner).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO project_google_chat_sources(id,user_id,project_id,account_id,space_name,display_name) VALUES($1,$2,$3,$4,'spaces/test','업무')")
        .bind(source).bind(owner).bind(project).bind(account).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,received_at,status,promoted_task_id)
        VALUES(gen_random_uuid(),$1,$2,$3,'root','s1','원문','2026-09-30T15:00Z','pending',NULL),
        (gen_random_uuid(),$1,$2,$3,'reply','s1','승격 시점','2026-11-01T15:00Z','promoted',$4),
        (gen_random_uuid(),$1,$2,$3,'reply2','s1','추가 댓글','2026-12-01T15:00Z','pending',NULL),
        (gen_random_uuid(),$1,$2,$3,'noise',NULL,'업무 아님','2026-07-01T00:00Z','dismissed',NULL)")
        .bind(owner).bind(project).bind(source).bind(task).execute(&pool).await.unwrap();
    sqlx::query("WITH item AS (INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,content_text,received_at)
        SELECT gen_random_uuid(),$1,$2,$3,'pending'||n,'새 요청','2026-10-02T10:00Z' FROM generate_series(1,9)n RETURNING *)
        INSERT INTO project_inflow_analyses(id,user_id,project_id,source_id,representative_item_id,conversation_key,state,classification,confidence,summary,suggested_task_title,suggested_action_items,suggested_completion_criteria,suggested_priority,analyzed_revision,analyzed_at)
        SELECT gen_random_uuid(),user_id,project_id,source_id,id,'message:'||provider_message_name,'ready','new_task',95,'요청','신규',ARRAY['확인'],'확인',1,1,now() FROM item")
        .bind(owner).bind(project).bind(source).execute(&pool).await.unwrap();
    let data = db
        .assistant_work_evidence(
            owner,
            &query(json!({"kind":"monthly","projectId":project})),
            as_of(),
        )
        .await
        .unwrap();
    assert_eq!(data["months"].as_array().unwrap().len(), 2);
    let oct = &data["months"][0];
    let nov = &data["months"][1];
    let archived = db.assistant_work_evidence(owner,&query(json!({"kind":"records","archiveSource":"chat","projectId":project,"search":"추가 댓글"})),as_of()).await.unwrap();
    assert_eq!(archived["sections"]["chatMessages"]["total"], 1);
    assert_eq!(
        archived["sections"]["chatMessages"]["items"][0]["excerpt"],
        "추가 댓글"
    );
    assert_eq!(
        (
            oct["month"].as_str(),
            oct["receivedLinked"].as_i64(),
            oct["receivedUnassigned"].as_i64()
        ),
        (Some("2026-10"), Some(1), Some(9))
    );
    assert_eq!(
        (nov["registered"].as_i64(), nov["unknownReceipt"].as_i64()),
        (Some(1), Some(0))
    );
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn months_count_the_entire_owned_project_not_the_visible_task_page() {
    let (db, pool, owner, workspace, project) = fixture().await;
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title,status,created_at,completed_at)
        SELECT gen_random_uuid(),$1,$2,'월별 검수',CASE WHEN n<=444 THEN 'completed' ELSE 'open' END,
        CASE WHEN n<=444 THEN '2026-07-01T09:00Z' ELSE '2026-10-31T15:00Z' END::timestamptz,
        CASE WHEN n<=444 THEN '2026-08-01T09:00Z'::timestamptz END FROM generate_series(1,459) n")
        .bind(owner).bind(project).execute(&pool).await.unwrap();
    let monthly = query(json!({"kind":"monthly","workspaceId":workspace,"projectId":project}));
    let data = db
        .assistant_work_evidence(owner, &monthly, as_of())
        .await
        .unwrap();
    let rows = data["months"].as_array().unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(
        (
            rows[0]["month"].as_str(),
            rows[0]["registered"].as_i64(),
            rows[0]["unknownReceipt"].as_i64()
        ),
        (Some("2026-07"), Some(444), Some(444))
    );
    assert_eq!(rows[1]["completed"], 444);
    assert_eq!(
        (rows[2]["month"].as_str(), rows[2]["registered"].as_i64()),
        (Some("2026-11"), Some(15))
    );
    assert!(
        db.assistant_work_evidence(Uuid::now_v7(), &monthly, as_of())
            .await
            .is_err()
    );
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn archived_mail_uses_first_receipt_but_never_another_workspaces_copy() {
    let (db, pool, owner, company, project) = fixture().await;
    let personal = Uuid::now_v7();
    sqlx::query("INSERT INTO workspaces(id,user_id,scope,name) VALUES($1,$2,'personal','개인')")
        .bind(personal)
        .bind(owner)
        .execute(&pool)
        .await
        .unwrap();
    for (ws, title, date) in [
        (company, "회사 정산 통지", "2026-09-30T15:00Z"),
        (personal, "개인 정산 비공개", "2026-06-01T01:00Z"),
    ] {
        let account = Uuid::now_v7();
        let latest = Uuid::now_v7();
        sqlx::query("INSERT INTO gmail_accounts(id,user_id,workspace_id,provider_subject,email,status) VALUES($1,$2,$3,$4,'test@example.test','active')")
            .bind(account).bind(owner).bind(ws).bind(account.to_string()).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO gmail_messages(id,account_id,workspace_id,provider_message_id,provider_thread_id,received_at,subject,body_text)
            VALUES(gen_random_uuid(),$1,$2,'first','shared',$3::text::timestamptz,$4,$4),($5,$1,$2,'reply','shared','2026-12-02T05:00Z',$4,$4)")
            .bind(account).bind(ws).bind(date).bind(title).bind(latest).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO gmail_inflow_candidates(id,user_id,workspace_id,account_id,provider_thread_id,representative_message_id,analysis_state,classification,confidence,summary,suggested_task_title,suggested_action_items,suggested_completion_criteria,suggested_priority,analyzed_revision,analyzed_at)
            VALUES(gen_random_uuid(),$1,$2,$3,'shared',$4,'ready','new_task',95,'정산','정산',ARRAY['확인'],'확인',1,1,now())")
            .bind(owner).bind(ws).bind(account).bind(latest).execute(&pool).await.unwrap();
    }
    let read = |value| async {
        db.assistant_work_evidence(owner, &query(value), as_of())
            .await
            .unwrap()
    };
    let monthly =
        read(json!({"kind":"monthly","workspaceId":company,"throughDate":"2026-10-01"})).await;
    assert_eq!(
        monthly["months"],
        json!([{"month":"2026-10","receivedLinked":0,"receivedUnassigned":1,"registered":0,"completed":0,"unknownReceipt":0}])
    );
    let project_months = read(json!({"kind":"monthly","projectId":project})).await;
    assert_eq!(
        project_months["months"],
        json!([]),
        "unattributed incoming mail is not a project task"
    );
    let scoped = read(
        json!({"kind":"records","archiveSource":"mail","workspaceId":company,"search":"정산"}),
    )
    .await;
    assert_eq!(scoped["sections"]["mailMessages"]["total"], 2);
    assert!(
        scoped.to_string().contains("회사 정산 통지")
            && !scoped.to_string().contains("개인 정산 비공개")
    );
    let unlinked = read(json!({"kind":"records","archiveSource":"mail","projectId":project})).await;
    assert_eq!(unlinked["sections"]["mailMessages"]["total"], 0);
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn historical_search_counts_every_match_and_pages_without_repeating_evidence() {
    let (db, pool, owner, _, project) = fixture().await;
    sqlx::query("INSERT INTO tasks(id,user_id,project_id,title,status,completed_at)
        SELECT gen_random_uuid(),$1,$2,'과거 대조 '||n,'completed','2026-07-15T08:00Z'::timestamptz+n*interval '1 minute' FROM generate_series(1,134)n")
        .bind(owner).bind(project).execute(&pool).await.unwrap();
    let read = |page| {
        query(
            json!({"kind":"records","projectId":project,"search":"과거 대조","page":page,"fromDate":"2026-07-01","throughDate":"2026-07-31"}),
        )
    };
    let first = db
        .assistant_work_evidence(owner, &read(1), as_of())
        .await
        .unwrap();
    let last = db
        .assistant_work_evidence(owner, &read(14), as_of())
        .await
        .unwrap();
    assert_eq!(first["sections"]["pastWork"]["total"], 134);
    assert_eq!(
        first["sections"]["pastWork"]["items"][0]["title"],
        "과거 대조 134"
    );
    assert_eq!(
        last["sections"]["pastWork"]["items"]
            .as_array()
            .unwrap()
            .len(),
        4
    );
    assert_eq!(
        last["sections"]["pastWork"]["items"][3]["title"],
        "과거 대조 1"
    );
    assert_eq!(last["sections"]["pastWork"]["hasMore"], false);
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn saved_report_returns_only_the_current_owned_document_version() {
    let (db, pool, owner, workspace, project) = fixture().await;
    let id = Uuid::now_v7();
    sqlx::query("INSERT INTO reports(id,user_id,workspace_id,project_id,report_type,title,period_start,period_end,generated_at,current_version)
        VALUES($1,$2,$3,$4,'project_weekly','정산 리포트','2026-11-23T00:00Z','2026-11-30T00:00Z','2026-11-30T00:00Z',2)")
        .bind(id).bind(owner).bind(workspace).bind(project).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO report_versions(id,report_id,version,content,generated_by) VALUES(gen_random_uuid(),$1,1,$2,'user'),(gen_random_uuid(),$1,2,$3,'user')")
        .bind(id).bind(json!({"summary":"수정 전 문장"})).bind(json!({"summary":"검수 완료","focus":["정산 문서 전달"]})).execute(&pool).await.unwrap();
    let q = query(
        json!({"kind":"records","archiveSource":"report","search":"정산","projectId":project}),
    );
    let report = db
        .assistant_work_evidence(owner, &q, as_of())
        .await
        .unwrap();
    assert_eq!(report["sections"]["reports"]["total"], 1);
    assert!(
        report.to_string().contains("검수 완료") && !report.to_string().contains("수정 전 문장")
    );
    assert!(
        db.assistant_work_evidence(Uuid::now_v7(), &q, as_of())
            .await
            .is_err()
    );
}

#[tokio::test]
#[ignore = "requires isolated JIMIN_TEST_DATABASE_URL"]
async fn whole_account_search_never_includes_another_owners_records_or_counts() {
    let (db, pool, first, _, a) = fixture().await;
    let (_, _, second, _, b) = fixture().await;
    sqlx::query(
        "INSERT INTO tasks(id,user_id,project_id,title,created_at) VALUES
        (gen_random_uuid(),$1,$2,'정산 첫번째 사람','2026-07-01T01:00Z'),
        (gen_random_uuid(),$3,$4,'정산 다른 사람','2026-06-01T01:00Z')",
    )
    .bind(first)
    .bind(a)
    .bind(second)
    .bind(b)
    .execute(&pool)
    .await
    .unwrap();
    let all = query(json!({"kind":"records","search":"정산"}));
    for (owner, name, month) in [
        (first, "정산 첫번째 사람", "2026-07"),
        (second, "정산 다른 사람", "2026-06"),
    ] {
        let records = db
            .assistant_work_evidence(owner, &all, as_of())
            .await
            .unwrap();
        assert_eq!(records["sections"]["openTasks"]["total"], 1);
        assert_eq!(records["sections"]["openTasks"]["items"][0]["title"], name);
        let months = db
            .assistant_work_evidence(owner, &query(json!({"kind":"monthly"})), as_of())
            .await
            .unwrap();
        assert_eq!(months["months"].as_array().unwrap().len(), 1);
        assert_eq!(months["months"][0]["month"], month);
    }
}
