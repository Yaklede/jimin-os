//! Isolated assignment-thread fixture shared with the canonical completion contract.
use super::{Database, NewTask, PgPool, SPACE, Uuid, WORKER, ack, find};
use time::{Duration, OffsetDateTime};

pub(super) async fn check(
    db: &Database,
    pool: &PgPool,
    user: Uuid,
    project: Uuid,
    workspace: Uuid,
) {
    let task = db
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: user,
            project_id: Some(project),
            parent_task_id: None,
            title: "진행 확인".into(),
            notes: None,
            assignee_name: Some("김경주".into()),
            priority: 1,
            due_at: Some(OffsetDateTime::now_utc() + Duration::hours(4)),
        })
        .await
        .unwrap();
    let original = find(
        &db.claim_webhook_deliveries(WORKER, 50).await.unwrap(),
        task.id,
        "assignment",
    );
    ack(db, &original, &format!("{SPACE}/threads/checkin")).await;
    assert!(
        db.deadline_followups(user).await.unwrap().is_empty(),
        "just assigned"
    );
    sqlx::query("UPDATE webhook_deliveries SET delivered_at=NOW()-INTERVAL '4 hours' WHERE id=$1")
        .bind(original.id)
        .execute(pool)
        .await
        .unwrap();
    let candidates = db.deadline_followups(user).await.unwrap();
    assert_eq!(candidates.len(), 1);
    assert_eq!(candidates[0].assignment_id, original.id);
    assert!(
        db.deadline_followups(Uuid::now_v7())
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        db.approve_deadline_followup(user, task.id, task.version, Uuid::now_v7(), "승인")
            .await
            .unwrap()
            .is_none()
    );
    assert!(
        db.approve_deadline_followup(user, task.id, task.version + 1, original.id, "승인")
            .await
            .unwrap()
            .is_none()
    );
    assert!(
        db.approve_deadline_followup(user, task.id, task.version, original.id, " ")
            .await
            .is_err()
    );
    let rule = Uuid::now_v7();
    let run = Uuid::now_v7();
    sqlx::query("INSERT INTO scheduled_work(id,user_id,workspace_id,project_id,definition,next_run_at) VALUES($1,$2,$3,$4,'{}',NOW())").bind(rule).bind(user).bind(workspace).bind(project).execute(pool).await.unwrap();
    sqlx::query("INSERT INTO scheduled_work_runs(id,scheduled_work_id,user_id,scheduled_for,kind,status,task_ids) VALUES($1,$2,$3,NOW(),'primary','completed',ARRAY[$4]::uuid[])").bind(run).bind(rule).bind(user).bind(task.id).execute(pool).await.unwrap();
    sqlx::query("INSERT INTO scheduled_work_run_deliveries VALUES($1,$2)")
        .bind(run)
        .bind(original.id)
        .execute(pool)
        .await
        .unwrap();
    assert!(
        db.deadline_followups(user).await.unwrap().is_empty(),
        "already reminded"
    );
    sqlx::query("DELETE FROM scheduled_work WHERE id=$1")
        .bind(rule)
        .execute(pool)
        .await
        .unwrap();
    let review = Uuid::now_v7();
    sqlx::query("INSERT INTO task_completion_reviews(id,user_id,task_id,reported_task_version,reporter_name) VALUES($1,$2,$3,$4,'담당자')").bind(review).bind(user).bind(task.id).bind(task.version).execute(pool).await.unwrap();
    assert!(
        db.approve_deadline_followup(user, task.id, task.version, original.id, "승인")
            .await
            .unwrap()
            .is_none(),
        "late completion report"
    );
    sqlx::query("DELETE FROM task_completion_reviews WHERE id=$1")
        .bind(review)
        .execute(pool)
        .await
        .unwrap();
    check_dispatch(db, pool, user, &task, original.id).await;
    check_vendor_wait(db, pool, user, project).await;
}

async fn check_dispatch(
    db: &Database,
    pool: &PgPool,
    user: Uuid,
    task: &super::Task,
    assignment: Uuid,
) {
    let review = Uuid::now_v7();
    let before: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM task_chat_deliveries WHERE kind='deadline_followup'",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    assert_eq!(before, 0, "discovery must not send");
    let approve = || {
        db.approve_deadline_followup(
            user,
            task.id,
            task.version,
            assignment,
            "검토 후 수정한 문구",
        )
    };
    let (a, b) = tokio::join!(approve(), approve());
    let ids: Vec<_> = [a.unwrap(), b.unwrap()].into_iter().flatten().collect();
    assert_eq!(ids.len(), 1, "concurrent approvals queue exactly once");
    let sent = find(
        &db.claim_webhook_deliveries(WORKER, 50).await.unwrap(),
        task.id,
        "deadline_followup",
    );
    assert_eq!(sent.id, ids[0]);
    assert_eq!(sent.payload["message"], "검토 후 수정한 문구");
    let ctx = db.scheduled_reply_context(sent.id).await.unwrap().unwrap();
    assert_eq!(
        ctx.thread_name.as_deref(),
        Some("spaces/developers/threads/checkin")
    );
    assert!(
        db.deadline_followup_ready(sent.id, WORKER, 1)
            .await
            .unwrap()
    );
    assert!(
        !db.deadline_followup_ready(sent.id, "wrong-worker", 1)
            .await
            .unwrap()
    );
    assert!(
        db.complete_scheduled_reply_delivery(
            sent.id,
            WORKER,
            1,
            "spaces/developers/messages/test",
            "spaces/developers/threads/wrong"
        )
        .await
        .is_err()
    );
    sqlx::query("INSERT INTO task_completion_reviews(id,user_id,task_id,reported_task_version,reporter_name) VALUES($1,$2,$3,$4,'담당자')").bind(review).bind(user).bind(task.id).bind(task.version).execute(pool).await.unwrap();
    assert!(
        !db.deadline_followup_ready(sent.id, WORKER, 1)
            .await
            .unwrap(),
        "report after approval blocks dispatch"
    );
    sqlx::query("DELETE FROM task_completion_reviews WHERE id=$1")
        .bind(review)
        .execute(pool)
        .await
        .unwrap();
    ack(db, &sent, "spaces/developers/threads/checkin").await;
    assert!(
        db.deadline_followups(user).await.unwrap().is_empty(),
        "delivered follow-up stays hidden"
    );
}

async fn check_vendor_wait(db: &Database, pool: &PgPool, user: Uuid, project: Uuid) {
    let next = db
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: user,
            project_id: Some(project),
            parent_task_id: None,
            title: "대기 상태 검증".into(),
            notes: None,
            assignee_name: Some("김경주".into()),
            priority: 1,
            due_at: Some(OffsetDateTime::now_utc() - Duration::days(1)),
        })
        .await
        .unwrap();
    let root = find(
        &db.claim_webhook_deliveries(WORKER, 50).await.unwrap(),
        next.id,
        "assignment",
    );
    ack(db, &root, "spaces/developers/threads/waiting").await;
    sqlx::query("UPDATE webhook_deliveries SET delivered_at=NOW()-INTERVAL '3 hours' WHERE id=$1")
        .bind(root.id)
        .execute(pool)
        .await
        .unwrap();
    let delivery = db
        .approve_deadline_followup(user, next.id, next.version, root.id, "회신 요청")
        .await
        .unwrap()
        .unwrap();
    let batch = db.claim_webhook_deliveries(WORKER, 50).await.unwrap();
    assert!(batch.iter().any(|d| d.id == delivery));
    sqlx::query(
        "UPDATE tasks SET workflow_state='waiting',waiting_reason='업체 회신 대기' WHERE id=$1",
    )
    .bind(next.id)
    .execute(pool)
    .await
    .unwrap();
    assert!(
        !db.deadline_followup_ready(delivery, WORKER, 1)
            .await
            .unwrap()
    );
    db.skip_deadline_followup(delivery, WORKER, 1)
        .await
        .unwrap();
    let state: String = sqlx::query_scalar("SELECT status FROM webhook_deliveries WHERE id=$1")
        .bind(delivery)
        .fetch_one(pool)
        .await
        .unwrap();
    assert_eq!(state, "skipped");
    assert!(db.deadline_followups(user).await.unwrap().is_empty());
}
