use std::{collections::HashSet, time::Duration};

use jimin_auth::SessionIdentity;
use jimin_domain::{ClientPlatform, DeviceRegistration, EmailAddress, GoogleSubject};
use jimin_storage::{
    Database, EXPECTED_SCHEMA_VERSION, Readiness, StorageError,
    agent::{
        AgentActionCommand, AgentJobState, AgentModelCatalogEntry, AgentReasoningEffort,
        ArchiveConversationOutcome, AssistantPresentation, AssistantPresentationKind,
        AssistantPresentationLayout, ConversationMessageRole, ConversationSurface, NewAgentTurn,
        NewConversation, PendingAgentAction, PendingAgentActionDecision,
    },
    auth::{
        ConsumeDevicePairing, CreateDevicePairing, PairingConsumption, ProvisionLogin,
        RefreshRotation, RotateRefreshToken,
    },
    calendar::{
        CalendarAccountStatus, CompleteCalendarOAuthAuthorization,
        CreateCalendarOAuthAuthorization, DisconnectCalendarAccountOutcome,
        EncryptedCalendarSecret, PrimaryCalendarMutationTarget, ProviderCalendar,
        ProviderCalendarVisibility,
    },
    calendar_mutation::{ScheduleCalendarMutationOperation, provider_event_id_for_schedule},
    device_signals::{CallLogPermission, MissedCallSyncRequest, NewMissedCallSignal},
    gmail::{
        ApplyGmailHistorySync, ApplyGmailHistorySyncOutcome, CompleteGmailOAuthAuthorization,
        CreateGmailOAuthAuthorization, DeleteGmailAccountOutcome, EncryptedGmailSecret,
        GmailAccountStatus, GmailHistorySyncMode, ProviderGmailMessage,
    },
    gmail_inflow::{
        GmailInflowAnalysisResult, GmailInflowClassification, GmailInflowStatus,
        PromoteGmailInflowCandidate,
    },
    goals::{GoalHealth, GoalNextActionKind, GoalStatus, GoalUpdate, NewGoal},
    google_chat::{
        CompleteGoogleChatOAuthAuthorization, CreateGoogleChatOAuthAuthorization,
        NewProjectGoogleChatSource, ProjectInflowStatus, PromoteProjectInflowItem,
        ProviderGoogleChatMessage, ReviewProjectInflowItem,
    },
    inflow_analysis::{
        InflowAnalysisResult, InflowAnalysisState, InflowClassification, InflowReferenceDocument,
    },
    intelligence::{
        DecideRecommendation, DecideRecommendationOutcome, NewRecommendation,
        NewScheduleRequestConflict, RecommendationDecision, RecommendationStatus,
        SuggestedActionKind,
    },
    itsm::{
        ConfirmProjectItsmConnection, ConfirmProjectItsmConnectionOutcome,
        DeleteProjectItsmConnection, DeleteProjectItsmConnectionOutcome, NewProjectItsmConnection,
        ProjectItsmCandidateOutcome, ProjectItsmConnectionUpdate,
    },
    meetings::{
        EditedMeetingSpeaker, EditedMeetingTranscriptSegment, MeetingActionItemUpdate,
        MeetingActionKind, MeetingActionStatus, MeetingAnalysisResult, MeetingAnalysisRetryOutcome,
        MeetingStatus, MeetingTranscriptEdit, MeetingTranscriptUpdateOutcome, NewMeeting,
        NewMeetingActionItem, NewMeetingDecision,
    },
    planning::{
        DeleteTaskOutcome, NewScheduleEntry, NewTask, ScheduleEntryLinkage, ScheduleEntryUpdate,
        TaskStatus, TaskUpdate,
    },
    push::EncryptedPushToken,
    reports::{NewReport, PROJECT_WEEKLY_REPORT, ReportStatus, ReportUpdate},
    webhook::{
        EncryptedWebhookSecret, GoogleChatMentionDirectory, NewProjectWebhook,
        ProjectWebhookUpdate, RetryWebhookDeliveryOutcome, WebhookDestinationUpdate,
        WebhookMentionDirectoryUpdate, WebhookProvider,
    },
    work::{
        DeleteProjectOutcome, NewProject, ProjectManagementMode, ProjectStatus, ProjectUpdate,
        WorkspaceScope,
    },
};
use secrecy::SecretString;
use time::{Duration as TimeDuration, OffsetDateTime, format_description::well_known::Rfc3339};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct AutomaticWebhookDeliveryRow {
    id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    webhook_id: Uuid,
    provider: String,
    destination_ciphertext: Vec<u8>,
    destination_nonce: Vec<u8>,
    event_type: String,
    payload: serde_json::Value,
    status: String,
    attempt_count: i32,
    lease_owner: Option<String>,
    lease_expires_at: Option<OffsetDateTime>,
}

fn encrypted_test_destination(marker: u8) -> EncryptedWebhookSecret {
    EncryptedWebhookSecret {
        ciphertext: vec![marker; 48],
        nonce: vec![marker.saturating_add(1); 24],
    }
}

async fn insert_test_gmail_account(
    pool: &sqlx::PgPool,
    user_id: Uuid,
    workspace_id: Uuid,
    marker: &str,
) -> Uuid {
    let account_id = Uuid::now_v7();
    let marker_byte = marker.bytes().next().unwrap_or(1);
    sqlx::query(
        "INSERT INTO gmail_accounts (
            id, user_id, workspace_id, provider_subject, email, status,
            granted_scopes, refresh_token_ciphertext, refresh_token_nonce,
            encryption_key_version
        ) VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, 1)",
    )
    .bind(account_id)
    .bind(user_id)
    .bind(workspace_id)
    .bind(format!("{marker}-subject-{user_id}"))
    .bind(format!("{marker}-{user_id}@example.test"))
    .bind(vec![
        "https://www.googleapis.com/auth/gmail.readonly".to_owned(),
    ])
    .bind(vec![marker_byte; 32])
    .bind(vec![marker_byte.wrapping_add(1); 24])
    .execute(pool)
    .await
    .expect("test Gmail account should persist");
    sqlx::query(
        "INSERT INTO gmail_sync_states (account_id, workspace_id, status)
         VALUES ($1, $2, 'idle')",
    )
    .bind(account_id)
    .bind(workspace_id)
    .execute(pool)
    .await
    .expect("test Gmail sync state should persist");
    account_id
}

#[tokio::test]
async fn missed_call_signals_are_idempotent_device_scoped_and_owner_private() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 2, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_android_login_command(
            Uuid::now_v7(),
            Uuid::now_v7(),
        ))
        .await
        .expect("Android owner should exist");
    let other_owner = database
        .provision_login(&provision_android_login_command(
            Uuid::now_v7(),
            Uuid::now_v7(),
        ))
        .await
        .expect("other Android owner should exist");
    let now = OffsetDateTime::now_utc();
    let call = NewMissedCallSignal {
        id: Uuid::now_v7(),
        source_event_id: "android-call-42".to_owned(),
        occurred_at: now - TimeDuration::minutes(10),
        caller_name: Some("홍길동".to_owned()),
        phone_number: Some("010-0000-0000".to_owned()),
    };

    let first = database
        .sync_missed_calls(MissedCallSyncRequest {
            user_id: owner.profile.id,
            device_id: owner.device.id,
            permission: CallLogPermission::Granted,
            platform_version: Some("16"),
            app_version: Some("0.1.0"),
            synced_at: now,
            calls: std::slice::from_ref(&call),
        })
        .await
        .expect("first call sync should succeed");
    assert_eq!(first.inserted_count, 1);
    let repeated = database
        .sync_missed_calls(MissedCallSyncRequest {
            user_id: owner.profile.id,
            device_id: owner.device.id,
            permission: CallLogPermission::Granted,
            platform_version: Some("16"),
            app_version: Some("0.1.0"),
            synced_at: now + TimeDuration::seconds(1),
            calls: std::slice::from_ref(&call),
        })
        .await
        .expect("repeated call sync should be idempotent");
    assert_eq!(repeated.inserted_count, 0);

    let owner_calls = database
        .recent_missed_calls_for_user(owner.profile.id, now - TimeDuration::days(1), 50)
        .await
        .expect("owner calls should load");
    assert_eq!(owner_calls.len(), 1);
    assert_eq!(owner_calls[0].caller_name.as_deref(), Some("홍길동"));
    assert!(
        database
            .recent_missed_calls_for_user(other_owner.profile.id, now - TimeDuration::days(1), 50,)
            .await
            .expect("other owner calls should load")
            .is_empty()
    );
    assert!(matches!(
        database
            .sync_missed_calls(MissedCallSyncRequest {
                user_id: owner.profile.id,
                device_id: other_owner.device.id,
                permission: CallLogPermission::Granted,
                platform_version: Some("16"),
                app_version: None,
                synced_at: now,
                calls: &[],
            })
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    database.close().await;
}

#[derive(sqlx::FromRow)]
struct ExhaustedCalendarMutationRow {
    status: String,
    attempt_count: i32,
    lease_owner: Option<String>,
    lease_expires_at: Option<OffsetDateTime>,
    next_attempt_at: Option<OffsetDateTime>,
    last_error_code: Option<String>,
    idempotency_state: String,
    response_status: Option<i16>,
    locked_until: Option<OffsetDateTime>,
    response_body: serde_json::Value,
}

#[tokio::test]
async fn sync_change_feed_pages_task_mutations_in_order() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 2, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let user_id = Uuid::now_v7();
    database
        .provision_login(&provision_login_command(user_id, Uuid::now_v7()))
        .await
        .expect("owner should exist");
    let baseline = database
        .current_sync_cursor_for_user(user_id)
        .await
        .expect("baseline cursor should load");
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id,
            project_id: None,
            parent_task_id: None,
            title: "기기 간 동기화 검증".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 2,
            due_at: None,
        })
        .await
        .expect("task should persist");

    let created = database
        .sync_changes_for_user(user_id, baseline, 1)
        .await
        .expect("created task change should load");
    assert_eq!(created.items.len(), 1);
    assert_eq!(created.items[0].entity_type, "task");
    assert_eq!(created.items[0].entity_id, task.id);
    assert_eq!(created.items[0].operation, "upsert");
    assert!(!created.has_more);

    database
        .complete_task(user_id, task.id, task.version)
        .await
        .expect("task completion should persist");
    let completed = database
        .sync_changes_for_user(user_id, created.next_cursor, 1)
        .await
        .expect("completed task change should load");
    assert_eq!(completed.items.len(), 1);
    assert_eq!(completed.items[0].entity_id, task.id);
    assert!(completed.items[0].entity_version > task.version);

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test keeps report document versioning, finalization, and owner isolation in one lifecycle."
)]
async fn project_report_documents_are_versioned_finalized_and_owner_scoped() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 2, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("other owner should exist");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|item| item.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "보고서 문서 검증".to_owned(),
            objective: Some("프로젝트 보고서를 안정적으로 보관한다.".to_owned()),
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: Some("초안 내용을 검토한다.".to_owned()),
            due_at: None,
        })
        .await
        .expect("project should persist");
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    let period_start = now - TimeDuration::days(7);
    let content = serde_json::json!({
        "kind": PROJECT_WEEKLY_REPORT,
        "period": {"start": period_start.format(&Rfc3339).expect("period start should format"), "end": now.format(&Rfc3339).expect("period end should format")},
        "summary": "이번 주 프로젝트 진행 상황을 정리했습니다.",
        "metrics": [],
        "focus": ["초안 검토"],
        "evidence": [{"type": "project", "workspaceId": workspace.id.to_string(), "projectId": project.id.to_string()}]
    });
    let report = database
        .create_report(&NewReport {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            project_id: project.id,
            report_type: PROJECT_WEEKLY_REPORT.to_owned(),
            title: "보고서 문서 검증 주간 보고서".to_owned(),
            period_start,
            period_end: now,
            content: content.clone(),
            generated_by: "system".to_owned(),
            generated_at: now,
        })
        .await
        .expect("report should persist");
    assert_eq!(report.status, ReportStatus::Draft);
    assert_eq!(report.current_version, 1);
    assert_eq!(report.version, 1);
    assert_eq!(report.content, content);

    let listed = database
        .reports_for_project(owner.profile.id, workspace.id, project.id, 10)
        .await
        .expect("report list should load");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, report.id);

    assert!(matches!(
        database
            .report_for_user(other_owner.profile.id, report.id)
            .await,
        Err(StorageError::IdentityConflict)
    ));

    let revised_content = serde_json::json!({
        "kind": PROJECT_WEEKLY_REPORT,
        "period": {"start": period_start.format(&Rfc3339).expect("period start should format"), "end": now.format(&Rfc3339).expect("period end should format")},
        "summary": "이번 주 프로젝트 진행 상황과 다음 행동을 수정했습니다.",
        "metrics": [{"key": "open", "label": "열린 일감", "value": 2}],
        "focus": ["담당자 확인"],
        "evidence": [{"type": "project", "workspaceId": workspace.id.to_string(), "projectId": project.id.to_string()}]
    });
    let updated = database
        .update_report(&ReportUpdate {
            id: report.id,
            user_id: owner.profile.id,
            content: revised_content.clone(),
            generated_by: "user".to_owned(),
            expected_version: 1,
        })
        .await
        .expect("report update should succeed")
        .expect("draft report should update");
    assert_eq!(updated.current_version, 2);
    assert_eq!(updated.version, 2);
    assert_eq!(updated.content, revised_content);

    assert!(
        database
            .update_report(&ReportUpdate {
                id: report.id,
                user_id: owner.profile.id,
                content: updated.content.clone(),
                generated_by: "user".to_owned(),
                expected_version: 1,
            })
            .await
            .expect("stale report update should resolve")
            .is_none()
    );

    let finalized = database
        .finalize_report(owner.profile.id, report.id, 2)
        .await
        .expect("report finalization should succeed")
        .expect("draft report should finalize");
    assert_eq!(finalized.status, ReportStatus::Finalized);
    assert_eq!(finalized.current_version, 2);
    assert_eq!(finalized.version, 3);
    assert!(finalized.finalized_at.is_some());

    assert!(
        database
            .update_report(&ReportUpdate {
                id: report.id,
                user_id: owner.profile.id,
                content: revised_content,
                generated_by: "user".to_owned(),
                expected_version: 2,
            })
            .await
            .expect("finalized report update should resolve")
            .is_none()
    );
    assert!(
        database
            .finalize_report(owner.profile.id, report.id, 2)
            .await
            .expect("repeated finalization should resolve")
            .is_none()
    );

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test keeps snapshot refresh, reminder delivery, and owner isolation in one lifecycle."
)]
async fn weekly_report_snapshots_refresh_idempotently_and_stay_owner_scoped() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_android_login_command(
            Uuid::now_v7(),
            Uuid::now_v7(),
        ))
        .await
        .expect("fixture owner should exist");
    let token = EncryptedPushToken {
        ciphertext: vec![31; 48],
        nonce: vec![32; 24],
        fingerprint: vec![33; 32],
    };
    database
        .register_push_token(Uuid::now_v7(), owner.profile.id, owner.device.id, &token)
        .await
        .expect("owner push token should register");
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("other owner should exist");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|item| item.scope == WorkspaceScope::Company)
        .expect("company workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "결제 운영".to_owned(),
            objective: Some("들어오는 요청을 놓치지 않고 처리한다.".to_owned()),
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: Some("기한이 지난 일을 정리한다.".to_owned()),
            due_at: None,
        })
        .await
        .expect("operation project should persist");
    database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "주간 리포트 확인".to_owned(),
            notes: None,
            assignee_name: Some("조지민".to_owned()),
            priority: 2,
            due_at: Some(OffsetDateTime::now_utc() + TimeDuration::days(1)),
        })
        .await
        .expect("project task should persist");
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");

    assert_eq!(
        database
            .refresh_weekly_report_snapshots_for_user(owner.profile.id, now)
            .await
            .expect("first snapshot refresh should succeed"),
        1
    );
    assert_eq!(
        database
            .refresh_weekly_report_snapshots_for_user(owner.profile.id, now)
            .await
            .expect("second snapshot refresh should update the same week"),
        1
    );
    let history = database
        .weekly_report_history_for_workspace(owner.profile.id, workspace.id, 8)
        .await
        .expect("owner history should load");
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].report.projects.len(), 1);
    assert_eq!(history[0].report.projects[0].project_id, project.id);
    let friday_evening =
        history[0].report.period_start + TimeDuration::days(4) + TimeDuration::hours(18);
    assert_weekly_report_push_is_idempotent(
        &database,
        &database_url,
        history[0].id,
        friday_evening,
    )
    .await;
    assert!(
        database
            .weekly_report_history_for_workspace(other_owner.profile.id, workspace.id, 8)
            .await
            .expect("other owner query should stay isolated")
            .is_empty()
    );
    database.close().await;
}

async fn assert_weekly_report_push_is_idempotent(
    database: &Database,
    database_url: &str,
    snapshot_id: Uuid,
    friday_evening: OffsetDateTime,
) {
    assert_eq!(
        database
            .queue_due_push_reminders(friday_evening)
            .await
            .expect("Friday report notification should queue once"),
        1
    );
    assert_eq!(
        database
            .queue_due_push_reminders(friday_evening)
            .await
            .expect("Friday report notification should stay idempotent"),
        0
    );
    let pool = sqlx::PgPool::connect(database_url)
        .await
        .expect("test database should accept delivery clock adjustment");
    sqlx::query(
        "UPDATE push_deliveries
         SET notify_at = NOW()
         WHERE item_type = 'weekly_report' AND item_id = $1",
    )
    .bind(snapshot_id)
    .execute(&pool)
    .await
    .expect("queued report should become claimable without depending on the wall clock");
    pool.close().await;
    let deliveries = database
        .claim_push_deliveries("weekly-report-test-worker", 10)
        .await
        .expect("weekly report delivery should be claimable");
    assert_eq!(deliveries.len(), 1);
    assert_eq!(deliveries[0].item_type, "weekly_report");
    assert_eq!(deliveries[0].item_id, snapshot_id);
    assert_eq!(deliveries[0].destination, "home");
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test keeps registration transfer, queue reconciliation, and delivery acknowledgement in one lifecycle."
)]
async fn push_registration_transfer_and_reminder_queue_are_device_safe_and_idempotent() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 2, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let user_id = Uuid::now_v7();
    let first = database
        .provision_login(&provision_android_login_command(user_id, Uuid::now_v7()))
        .await
        .expect("first Android device should exist");
    let second = database
        .provision_login(&provision_android_login_command(user_id, Uuid::now_v7()))
        .await
        .expect("replacement Android device should exist");
    let first_token = EncryptedPushToken {
        ciphertext: vec![11; 48],
        nonce: vec![12; 24],
        fingerprint: vec![13; 32],
    };
    database
        .register_push_token(Uuid::now_v7(), user_id, first.device.id, &first_token)
        .await
        .expect("first device token should register");
    let replacement_token = EncryptedPushToken {
        ciphertext: vec![21; 48],
        nonce: vec![22; 24],
        fingerprint: first_token.fingerprint,
    };
    database
        .register_push_token(
            Uuid::now_v7(),
            user_id,
            second.device.id,
            &replacement_token,
        )
        .await
        .expect("the same provider token should move to the replacement device");
    assert!(
        !database
            .push_registration_state(user_id, first.device.id)
            .await
            .expect("first registration state should load")
            .enabled
    );
    assert!(
        database
            .push_registration_state(user_id, second.device.id)
            .await
            .expect("replacement registration state should load")
            .enabled
    );

    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    let target_at = now + TimeDuration::minutes(10);
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id,
            project_id: None,
            parent_task_id: None,
            title: "푸시 알림 할 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: Some(target_at),
        })
        .await
        .expect("due task should persist");
    let schedule = database
        .create_schedule_entry(&NewScheduleEntry {
            id: Uuid::now_v7(),
            user_id,
            title: "푸시 알림 일정".to_owned(),
            notes: None,
            starts_at: target_at,
            ends_at: target_at + TimeDuration::hours(1),
            time_zone: "Asia/Seoul".to_owned(),
        })
        .await
        .expect("upcoming schedule should persist");
    let recommendation = database
        .create_recommendation(&NewRecommendation {
            id: Uuid::now_v7(),
            user_id,
            workspace_id: None,
            project_id: None,
            goal_id: None,
            signal_id: None,
            title: "마감 위험을 먼저 확인하세요".to_owned(),
            rationale: "오늘 안에 확인해야 할 변경 사항이 있어요.".to_owned(),
            expected_effect: "프로젝트 지연 가능성을 줄일 수 있어요.".to_owned(),
            risk_summary: None,
            confidence: 95,
            urgency: 2,
            impact: 2,
            risk_level: 1,
            effort_minutes: Some(5),
            suggested_action_kind: Some(SuggestedActionKind::Review),
            suggested_entity_id: None,
            valid_until: Some(now + TimeDuration::days(1)),
        })
        .await
        .expect("high-priority recommendation should persist");

    assert_eq!(
        database
            .queue_due_push_reminders(now)
            .await
            .expect("due reminders should queue"),
        3
    );
    assert_eq!(
        database
            .queue_due_push_reminders(now)
            .await
            .expect("reconciliation should be idempotent"),
        0
    );
    let deliveries = database
        .claim_push_deliveries("push-integration-worker", 10)
        .await
        .expect("queued reminders should be claimable");
    assert_eq!(deliveries.len(), 3);
    assert!(deliveries.iter().all(|delivery| {
        delivery.device_id == second.device.id
            && delivery.token_ciphertext == replacement_token.ciphertext
            && delivery.token_nonce == replacement_token.nonce
    }));
    assert!(
        deliveries
            .iter()
            .any(|delivery| delivery.item_id == task.id)
    );
    assert!(
        deliveries
            .iter()
            .any(|delivery| delivery.item_id == schedule.id)
    );
    assert!(deliveries.iter().any(|delivery| {
        delivery.item_id == recommendation.id
            && delivery.item_type == "brief"
            && delivery.destination == "home"
    }));
    for delivery in deliveries {
        database
            .complete_push_delivery(
                delivery.id,
                "push-integration-worker",
                delivery.attempt_count,
                200,
            )
            .await
            .expect("provider acknowledgement should complete the reminder");
    }
    assert!(
        database
            .push_registration_state(user_id, second.device.id)
            .await
            .expect("delivery health should load")
            .last_delivered_at
            .is_some()
    );
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test keeps the full first-connection, recovery, and secret-consumption lifecycle visible."
)]
async fn first_calendar_oauth_connection_persists_the_account_and_consumes_the_authorization() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should accept direct checks");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let authorization_id = Uuid::now_v7();
    let mut state_verifier = authorization_id.as_bytes().to_vec();
    state_verifier.extend_from_slice(authorization_id.as_bytes());
    database
        .create_calendar_oauth_authorization(&CreateCalendarOAuthAuthorization {
            id: authorization_id,
            user_id: provisioned.profile.id,
            session_id: provisioned.session_id,
            device_id: provisioned.device.id,
            state_verifier: state_verifier.clone(),
            pkce_verifier: EncryptedCalendarSecret {
                ciphertext: vec![42_u8; 48],
                nonce: vec![43_u8; 24],
                key_version: 1,
            },
            client_kind: ClientPlatform::Android,
            expires_at: OffsetDateTime::now_utc() + TimeDuration::minutes(10),
        })
        .await
        .expect("OAuth authorization should persist");
    let claimed = database
        .claim_calendar_oauth_authorization(&state_verifier)
        .await
        .expect("OAuth authorization claim should succeed")
        .expect("OAuth authorization should be claimable");
    let provider_subject = claimed
        .expected_google_subject
        .expect("the provisioned owner should have a Google subject");
    let account = database
        .complete_calendar_oauth_authorization(&CompleteCalendarOAuthAuthorization {
            authorization_id,
            account_id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            provider_subject,
            email: EmailAddress::parse(format!("calendar-{}@example.test", provisioned.profile.id))
                .expect("fixture email should be valid"),
            granted_scopes: vec![
                "https://www.googleapis.com/auth/calendar.events".to_owned(),
                "https://www.googleapis.com/auth/calendar.calendarlist.readonly".to_owned(),
            ],
            refresh_token: Some(EncryptedCalendarSecret {
                ciphertext: vec![44_u8; 64],
                nonce: vec![45_u8; 24],
                key_version: 1,
            }),
        })
        .await
        .expect("first Calendar account should persist");

    assert_eq!(account.status, CalendarAccountStatus::Connecting);
    assert!(account.last_error_code.is_none());
    let authorization_state: (String, bool) = sqlx::query_as(
        "SELECT status,
            pkce_verifier_ciphertext IS NULL
                AND pkce_nonce IS NULL
                AND encryption_key_version IS NULL
         FROM calendar_oauth_authorizations
         WHERE id = $1",
    )
    .bind(authorization_id)
    .fetch_one(&pool)
    .await
    .expect("completed authorization should load");
    assert_eq!(authorization_state.0, "completed");
    assert!(authorization_state.1);

    database
        .mark_calendar_sync_failure(
            account.id,
            provisioned.profile.id,
            "calendar.sync_data_invalid",
        )
        .await
        .expect("sync failure should be recorded without invalidating OAuth");
    let sync_warning = database
        .calendar_account_for_user(provisioned.profile.id)
        .await
        .expect("Calendar account should load")
        .expect("Calendar account should remain connected");
    assert_eq!(sync_warning.status, CalendarAccountStatus::Active);
    assert_eq!(
        sync_warning.last_error_code.as_deref(),
        Some("calendar.sync_data_invalid")
    );

    sqlx::query("UPDATE calendar_accounts SET status = 'error' WHERE id = $1")
        .bind(account.id)
        .execute(&pool)
        .await
        .expect("legacy error state should persist for recovery fixture");
    assert!(
        database
            .active_calendar_sync_identities()
            .await
            .expect("eligible Calendar accounts should load")
            .iter()
            .any(|identity| identity.account_id == account.id)
    );
    assert!(
        database
            .calendar_sync_connection(account.id, provisioned.profile.id)
            .await
            .expect("legacy connection lookup should succeed")
            .is_some()
    );
    database
        .apply_calendar_list_sync(
            account.id,
            provisioned.profile.id,
            &[ProviderCalendar {
                provider_calendar_id: "primary".to_owned(),
                name: "기본 캘린더".to_owned(),
                description: Some("개인 일정\nGoogle Calendar".to_owned()),
                time_zone: "Asia/Seoul".to_owned(),
                color_id: None,
                access_role: "owner".to_owned(),
                is_primary: true,
                provider_selected: true,
                visibility: ProviderCalendarVisibility::Visible,
                provider_etag: None,
            }],
        )
        .await
        .expect("legacy sync error should recover without OAuth");
    assert_eq!(
        database
            .calendar_account_for_user(provisioned.profile.id)
            .await
            .expect("recovered account should load")
            .expect("recovered account should exist")
            .status,
        CalendarAccountStatus::Active
    );

    database
        .mark_calendar_sync_failure(
            account.id,
            provisioned.profile.id,
            "calendar.authorization_failed",
        )
        .await
        .expect("credential failure should be recorded");
    assert_eq!(
        database
            .calendar_account_for_user(provisioned.profile.id)
            .await
            .expect("reauth account should load")
            .expect("reauth account should exist")
            .status,
        CalendarAccountStatus::ReauthRequired
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test keeps multi-account OAuth, deduplication, project scoping, and atomic task promotion in one lifecycle."
)]
async fn company_chat_accounts_ingest_once_and_keep_project_decisions_scoped() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Company)
        .expect("company workspace should exist");
    let first_project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "회사 Chat 수집".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("first project should persist");
    let second_project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "다른 회사 프로젝트".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("second project should persist");
    let itsm_connection = database
        .create_project_itsm_connection(&NewProjectItsmConnection {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: first_project.id,
            enabled: true,
        })
        .await
        .expect("owned ITSM connection should persist")
        .expect("first project should accept one ITSM connection");
    assert!(itsm_connection.enabled);
    assert!(itsm_connection.itsm_project_id.is_none());
    assert!(itsm_connection.candidate_itsm_project_id.is_none());
    assert!(itsm_connection.candidate_itsm_project_name.is_none());
    assert_eq!(
        database
            .confirm_project_itsm_connection(&ConfirmProjectItsmConnection {
                user_id: owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: itsm_connection.id,
                expected_version: itsm_connection.version,
            })
            .await
            .expect("an empty candidate confirmation should be handled"),
        ConfirmProjectItsmConnectionOutcome::CandidateMissing
    );
    assert_eq!(
        database
            .project_itsm_connection(owner.profile.id, first_project.id)
            .await
            .expect("owned ITSM connection should load")
            .expect("first project connection should exist"),
        itsm_connection
    );
    assert!(
        database
            .project_itsm_connection(owner.profile.id, second_project.id)
            .await
            .expect("unconnected project should remain readable")
            .is_none()
    );
    assert!(
        database
            .create_project_itsm_connection(&NewProjectItsmConnection {
                id: Uuid::now_v7(),
                user_id: owner.profile.id,
                project_id: first_project.id,
                enabled: true,
            })
            .await
            .expect("duplicate connection should be handled safely")
            .is_none(),
        "one project must not accept duplicate deployment ITSM connections"
    );
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    assert!(
        database
            .project_itsm_connection(other_owner.profile.id, first_project.id)
            .await
            .expect("foreign connection lookup should remain opaque")
            .is_none()
    );
    assert!(
        database
            .create_project_itsm_connection(&NewProjectItsmConnection {
                id: Uuid::now_v7(),
                user_id: other_owner.profile.id,
                project_id: first_project.id,
                enabled: true,
            })
            .await
            .expect("foreign connection creation should remain opaque")
            .is_none()
    );
    assert_eq!(
        database
            .delete_project_itsm_connection(&DeleteProjectItsmConnection {
                user_id: other_owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: itsm_connection.id,
                expected_version: itsm_connection.version,
            })
            .await
            .expect("foreign connection deletion should remain opaque"),
        DeleteProjectItsmConnectionOutcome::AlreadyAbsent
    );
    let cascade_project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "ITSM 연결 삭제 검증".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("cascade project should persist");
    database
        .create_project_itsm_connection(&NewProjectItsmConnection {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: cascade_project.id,
            enabled: true,
        })
        .await
        .expect("cascade connection should persist")
        .expect("cascade project should accept one ITSM connection");
    let (first_candidate, second_candidate) = tokio::join!(
        database.propose_project_itsm_candidate(
            owner.profile.id,
            cascade_project.id,
            "84",
            "첫 프로젝트",
        ),
        database.propose_project_itsm_candidate(
            owner.profile.id,
            cascade_project.id,
            "85",
            "두 번째 프로젝트",
        )
    );
    let concurrent_outcomes = [
        first_candidate.expect("first concurrent candidate should complete"),
        second_candidate.expect("second concurrent candidate should complete"),
    ];
    assert_eq!(
        concurrent_outcomes
            .iter()
            .filter(|outcome| **outcome == ProjectItsmCandidateOutcome::ConfirmationRequired)
            .count(),
        1,
        "exactly one first-seen candidate must win the row lock"
    );
    assert_eq!(
        concurrent_outcomes
            .iter()
            .filter(|outcome| **outcome == ProjectItsmCandidateOutcome::CandidateMismatch)
            .count(),
        1,
        "the competing candidate must fail closed"
    );

    let mut account_ids = Vec::new();
    for marker in [51_u8, 61_u8] {
        let authorization_id = Uuid::now_v7();
        let state_verifier = vec![marker; 32];
        database
            .create_google_chat_oauth_authorization(&CreateGoogleChatOAuthAuthorization {
                id: authorization_id,
                user_id: owner.profile.id,
                session_id: owner.session_id,
                device_id: owner.device.id,
                state_verifier: state_verifier.clone(),
                pkce_verifier: EncryptedCalendarSecret {
                    ciphertext: vec![marker; 48],
                    nonce: vec![marker.saturating_add(1); 24],
                    key_version: 1,
                },
                client_kind: ClientPlatform::Android,
                expires_at: OffsetDateTime::now_utc() + TimeDuration::minutes(10),
            })
            .await
            .expect("Chat OAuth authorization should persist");
        database
            .claim_google_chat_oauth_authorization(&state_verifier)
            .await
            .expect("Chat OAuth authorization should be claimable")
            .expect("Chat OAuth authorization should exist");
        let account = database
            .complete_google_chat_oauth_authorization(&CompleteGoogleChatOAuthAuthorization {
                authorization_id,
                account_id: Uuid::now_v7(),
                user_id: owner.profile.id,
                provider_subject: GoogleSubject::parse(format!(
                    "company-chat-{}-{marker}",
                    owner.profile.id
                ))
                .expect("provider subject should be valid"),
                email: EmailAddress::parse(format!(
                    "company-{marker}-{}@example.test",
                    owner.profile.id
                ))
                .expect("company email should be valid"),
                granted_scopes: vec![
                    "https://www.googleapis.com/auth/chat.spaces.readonly".to_owned(),
                    "https://www.googleapis.com/auth/chat.messages.readonly".to_owned(),
                    "https://www.googleapis.com/auth/chat.messages.reactions.create".to_owned(),
                    "https://www.googleapis.com/auth/chat.messages.create".to_owned(),
                ],
                refresh_token: Some(EncryptedCalendarSecret {
                    ciphertext: vec![marker; 64],
                    nonce: vec![marker.saturating_add(2); 24],
                    key_version: 1,
                }),
            })
            .await
            .expect("company Chat account should persist");
        account_ids.push(account.id);
    }
    assert_eq!(
        database
            .google_chat_accounts_for_user(owner.profile.id)
            .await
            .expect("company accounts should load")
            .len(),
        2
    );

    let source = database
        .create_project_google_chat_source(&NewProjectGoogleChatSource {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: first_project.id,
            account_id: account_ids[1],
            space_name: "spaces/company-room".to_owned(),
            display_name: "운영 요청".to_owned(),
            purpose: jimin_storage::task_chat::ChatSourcePurpose::Inflow,
            acknowledge_with_reaction: true,
            import_history: true,
        })
        .await
        .expect("project source should persist");
    let connection = database
        .google_chat_source_sync_connection(source.id)
        .await
        .expect("source connection should load")
        .expect("source connection should exist");
    assert!(connection.last_successful_sync_at.is_none());
    let fresh_only_source = database
        .create_project_google_chat_source(&NewProjectGoogleChatSource {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: second_project.id,
            account_id: account_ids[1],
            space_name: "spaces/company-room".to_owned(),
            display_name: "신규 요청만".to_owned(),
            purpose: jimin_storage::task_chat::ChatSourcePurpose::Inflow,
            acknowledge_with_reaction: true,
            import_history: false,
        })
        .await
        .expect("fresh-only source should persist");
    let fresh_only_connection = database
        .google_chat_source_sync_connection(fresh_only_source.id)
        .await
        .expect("fresh-only connection should load")
        .expect("fresh-only connection should exist");
    assert!(
        fresh_only_connection.last_provider_message_at.is_some(),
        "fresh-only linking should start its provider cursor at connection time"
    );
    assert!(fresh_only_connection.last_successful_sync_at.is_none());
    assert_unused_chat_account_cleanup(&database, owner.profile.id, account_ids[0], account_ids[1])
        .await;
    let long_message = format!(
        "확인이 필요한 회사 요청입니다.\n\t{}",
        "후속 내용 ".repeat(600)
    );
    let received_at = OffsetDateTime::now_utc();
    let provider_messages = [
        ProviderGoogleChatMessage {
            provider_message_name: "spaces/company-room/messages/message-1.message-1".to_owned(),
            provider_thread_name: Some("spaces/company-room/threads/thread-1".to_owned()),
            sender_provider_name: Some("users/123456789012345678901".to_owned()),
            sender_name: Some("업무 담당자".to_owned()),
            content_text: long_message.clone(),
            received_at,
        },
        ProviderGoogleChatMessage {
            provider_message_name: "spaces/company-room/messages/message-2.message-2".to_owned(),
            provider_thread_name: Some("spaces/company-room/threads/thread-1".to_owned()),
            sender_provider_name: Some("users/223456789012345678901".to_owned()),
            sender_name: Some("개발 담당자".to_owned()),
            content_text: "개발 범위와 예상 일정을 확인해 주세요.".to_owned(),
            received_at: received_at + TimeDuration::seconds(1),
        },
    ];
    assert_eq!(
        database
            .apply_google_chat_messages(&connection, &provider_messages)
            .await
            .expect("first message should ingest")
            .len(),
        2
    );
    assert!(
        database
            .google_chat_source_sync_connection(source.id)
            .await
            .expect("updated source connection should load")
            .expect("updated source connection should exist")
            .last_provider_message_at
            .is_some(),
        "the first successful sync should initialize its provider cursor"
    );
    assert!(
        database
            .apply_google_chat_messages(&connection, &provider_messages)
            .await
            .expect("duplicate provider message should be ignored")
            .is_empty()
    );
    let pending = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Pending),
        )
        .await
        .expect("project inflow should load");
    assert_eq!(pending.len(), 2);
    let analysis_runner = "inflow-analysis-test";
    let initial_analysis = database
        .claim_next_inflow_analysis(analysis_runner, Duration::from_secs(30))
        .await
        .expect("queued analysis should be claimable")
        .expect("the Chat thread should queue one analysis");
    assert_eq!(initial_analysis.messages.len(), 2);
    assert_eq!(initial_analysis.source_revision, 2);
    assert!(initial_analysis.linked_task_id.is_none());
    assert!(
        initial_analysis.itsm_enrichment_enabled,
        "an opted-in project should expose ITSM enrichment to the claimed job"
    );
    assert!(
        initial_analysis.itsm_project_id.is_none(),
        "a newly connected project must wait for its first trusted issue"
    );
    assert!(
        database
            .start_inflow_analysis(
                initial_analysis.id,
                analysis_runner,
                Duration::from_secs(30),
            )
            .await
            .expect("claimed analysis should start")
    );
    assert_eq!(
        database
            .propose_project_itsm_candidate(owner.profile.id, first_project.id, "42", "비스킷링크",)
            .await
            .expect("first trusted ITSM issue should propose a candidate"),
        ProjectItsmCandidateOutcome::ConfirmationRequired
    );
    assert_eq!(
        database
            .propose_project_itsm_candidate(owner.profile.id, first_project.id, "42", "비스킷링크",)
            .await
            .expect("the same candidate proposal should remain idempotent"),
        ProjectItsmCandidateOutcome::ConfirmationRequired
    );
    assert_eq!(
        database
            .propose_project_itsm_candidate(
                owner.profile.id,
                first_project.id,
                "43",
                "다른 프로젝트",
            )
            .await
            .expect("a conflicting candidate should be rejected"),
        ProjectItsmCandidateOutcome::CandidateMismatch
    );
    let pending_itsm_connection = database
        .project_itsm_connection(owner.profile.id, first_project.id)
        .await
        .expect("pending ITSM connection should load")
        .expect("first project connection should remain present");
    assert!(pending_itsm_connection.itsm_project_id.is_none());
    assert_eq!(
        pending_itsm_connection.candidate_itsm_project_id.as_deref(),
        Some("42")
    );
    assert_eq!(
        pending_itsm_connection
            .candidate_itsm_project_name
            .as_deref(),
        Some("비스킷링크")
    );
    assert_eq!(
        database
            .confirm_project_itsm_connection(&ConfirmProjectItsmConnection {
                user_id: owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: pending_itsm_connection.id,
                expected_version: itsm_connection.version,
            })
            .await
            .expect("stale candidate confirmation should be handled"),
        ConfirmProjectItsmConnectionOutcome::VersionConflict
    );
    assert_eq!(
        database
            .confirm_project_itsm_connection(&ConfirmProjectItsmConnection {
                user_id: other_owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: pending_itsm_connection.id,
                expected_version: pending_itsm_connection.version,
            })
            .await
            .expect("foreign candidate confirmation should remain opaque"),
        ConfirmProjectItsmConnectionOutcome::ConnectionUnavailable
    );
    assert_eq!(
        database
            .confirm_project_itsm_connection(&ConfirmProjectItsmConnection {
                user_id: owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: Uuid::now_v7(),
                expected_version: pending_itsm_connection.version,
            })
            .await
            .expect("another connection generation should be rejected"),
        ConfirmProjectItsmConnectionOutcome::VersionConflict
    );
    let itsm_connection = match database
        .confirm_project_itsm_connection(&ConfirmProjectItsmConnection {
            user_id: owner.profile.id,
            project_id: first_project.id,
            expected_connection_id: pending_itsm_connection.id,
            expected_version: pending_itsm_connection.version,
        })
        .await
        .expect("owner should confirm the current candidate")
    {
        ConfirmProjectItsmConnectionOutcome::Confirmed(connection) => connection,
        outcome => panic!("unexpected confirmation outcome: {outcome:?}"),
    };
    assert_eq!(itsm_connection.itsm_project_id.as_deref(), Some("42"));
    assert!(itsm_connection.candidate_itsm_project_id.is_none());
    assert!(itsm_connection.candidate_itsm_project_name.is_none());
    assert!(
        !database
            .requeue_inflow_analysis_after_itsm_confirmation(
                owner.profile.id,
                first_project.id,
                initial_analysis.id,
            )
            .await
            .expect("a running analysis must keep its lease"),
        "confirmation must not steal a running analysis lease"
    );
    assert_eq!(
        database
            .propose_project_itsm_candidate(owner.profile.id, first_project.id, "42", "비스킷링크",)
            .await
            .expect("the confirmed boundary should remain idempotent"),
        ProjectItsmCandidateOutcome::Confirmed
    );
    assert_eq!(
        database
            .propose_project_itsm_candidate(
                owner.profile.id,
                first_project.id,
                "43",
                "다른 프로젝트",
            )
            .await
            .expect("a conflicting confirmed project should be rejected"),
        ProjectItsmCandidateOutcome::ProjectMismatch
    );
    let premature_task_id = Uuid::now_v7();
    assert!(
        database
            .promote_project_inflow_item(&PromoteProjectInflowItem {
                user_id: owner.profile.id,
                project_id: first_project.id,
                item_id: pending[0].id,
                expected_version: pending[0].version,
                analysis_id: initial_analysis.id,
                expected_representative_item_id: initial_analysis.representative_item_id,
                expected_source_revision: initial_analysis.source_revision,
                expected_analyzed_revision: initial_analysis.source_revision,
                task_id: premature_task_id,
                title: "아직 분석 중인 요청".to_owned(),
                notes: None,
                assignee_name: None,
                priority: 1,
                due_at: None,
            })
            .await
            .expect("an in-progress analysis should be rejected safely")
            .is_none()
    );
    assert!(
        database
            .task_for_user(owner.profile.id, premature_task_id)
            .await
            .expect("premature task lookup should succeed")
            .is_none(),
        "promotion must not insert a task before analysis is ready"
    );
    assert!(
        database
            .complete_inflow_analysis(
                &initial_analysis,
                analysis_runner,
                &InflowAnalysisResult {
                    classification: InflowClassification::NewTask,
                    confidence: 96,
                    summary: "회사 요청의 개발 범위와 예상 일정을 확인해야 한다.".to_owned(),
                    suggested_task_title: Some("회사 요청 개발 범위 확인".to_owned()),
                    suggested_action_items: vec!["요청 범위를 확인한다.".to_owned()],
                    suggested_completion_criteria: Some(
                        "개발 범위가 관계자에게 공유된다.".to_owned(),
                    ),
                    suggested_assignee_name: None,
                    suggested_due_at: None,
                    suggested_priority: Some(1),
                    assignment_evidence: None,
                    urgent_bug_evidence: None,
                    reference_documents: vec![InflowReferenceDocument {
                        provider: "itsm".to_owned(),
                        url: "https://itsm.example.test/issues/3876".to_owned(),
                        external_id: "3876".to_owned(),
                        title: None,
                        original_content: None,
                        error_code: Some("itsm.confirmation_required".to_owned()),
                    }],
                },
            )
            .await
            .expect("the in-flight redacted analysis should finish")
    );
    let retry_fixture_pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("retry fixture pool should connect");
    sqlx::query("UPDATE project_itsm_connections SET enabled = FALSE WHERE project_id = $1")
        .bind(first_project.id)
        .execute(&retry_fixture_pool)
        .await
        .expect("temporarily disable enrichment for the regression fixture");
    assert_eq!(
        database
            .requeue_itsm_mapping_blocked_analyses()
            .await
            .expect("disabled connections must be respected"),
        0
    );
    sqlx::query("UPDATE project_itsm_connections SET enabled = TRUE WHERE project_id = $1")
        .bind(first_project.id)
        .execute(&retry_fixture_pool)
        .await
        .expect("restore fixture enrichment");
    let itsm_connection = database
        .project_itsm_connection(owner.profile.id, first_project.id)
        .await
        .expect("fixture connection should reload after version changes")
        .expect("fixture connection still exists");
    assert_eq!(
        database
            .requeue_itsm_mapping_blocked_analyses()
            .await
            .expect("legacy mapping errors should be retried"),
        1
    );
    assert_eq!(
        database
            .requeue_itsm_mapping_blocked_analyses()
            .await
            .expect("retry must be idempotent"),
        0
    );
    assert!(
        !database
            .requeue_inflow_analysis_after_itsm_confirmation(
                owner.profile.id,
                first_project.id,
                initial_analysis.id,
            )
            .await
            .expect("an already queued result must not be queued twice"),
        "the legacy confirmation path remains idempotent"
    );
    /* Legacy owner confirmation can still retry older results, but no longer
    controls whether trusted links are readable. */
    assert!(
        database
            .project_inflow_analyses(owner.profile.id, first_project.id)
            .await
            .expect("retried analysis should load")
            .iter()
            .any(|analysis| analysis.id == initial_analysis.id
                && analysis.state == InflowAnalysisState::Queued)
    );
    let confirmed_analysis = database
        .claim_next_inflow_analysis(analysis_runner, Duration::from_secs(30))
        .await
        .expect("confirmed analysis should be claimable")
        .expect("the redacted result should queue one fresh analysis");
    assert_eq!(confirmed_analysis.id, initial_analysis.id);
    assert_eq!(confirmed_analysis.itsm_project_id.as_deref(), Some("42"));
    assert!(
        database
            .start_inflow_analysis(
                confirmed_analysis.id,
                analysis_runner,
                Duration::from_secs(30),
            )
            .await
            .expect("confirmed analysis should start")
    );
    assert!(
        database
            .complete_inflow_analysis(
                &confirmed_analysis,
                analysis_runner,
                &InflowAnalysisResult {
                    classification: InflowClassification::NewTask,
                    confidence: 96,
                    summary: "회사 요청의 개발 범위와 예상 일정을 확인해야 한다.".to_owned(),
                    suggested_task_title: Some("회사 요청 개발 범위 확인".to_owned()),
                    suggested_action_items: vec![
                        "요청 범위를 확인한다.".to_owned(),
                        "예상 일정을 관계자에게 공유한다.".to_owned(),
                    ],
                    suggested_completion_criteria: Some(
                        "개발 범위와 예상 일정이 관계자에게 공유된다.".to_owned(),
                    ),
                    suggested_assignee_name: None,
                    suggested_due_at: None,
                    suggested_priority: Some(1),
                    assignment_evidence: Some(
                        jimin_storage::inflow_analysis::InflowAssignmentEvidence {
                            priority: Some(jimin_storage::inflow_analysis::InflowAssignmentQuote {
                                quote: "개발 범위".to_owned(),
                                itsm_issue_id: Some("3876".to_owned()),
                            }),
                            ..Default::default()
                        },
                    ),
                    urgent_bug_evidence: Some(
                        jimin_storage::inflow_analysis::InflowUrgentBugEvidence {
                            production_impact: jimin_storage::inflow_analysis::InflowAssignmentQuote {
                                quote: "운영 결제가 실패해 주문을 접수하지 못합니다.".to_owned(),
                                itsm_issue_id: Some("3876".to_owned()),
                            },
                            immediate_fix: jimin_storage::inflow_analysis::InflowAssignmentQuote {
                                quote: "지금 바로 결제 오류를 복구해 주세요.".to_owned(),
                                itsm_issue_id: Some("3876".to_owned()),
                            },
                        },
                    ),
                    reference_documents: vec![InflowReferenceDocument {
                        provider: "itsm".to_owned(),
                        url: "https://itsm.example.test/issues/3876".to_owned(),
                        external_id: "3876".to_owned(),
                        title: Some("회사 요청 개발 범위 확인".to_owned()),
                        original_content: Some(
                            "개발 범위. 내부 원문과 비공개 저널은 외부 전송 본문에 포함되면 안 된다. 운영 결제가 실패해 주문을 접수하지 못합니다. 지금 바로 결제 오류를 복구해 주세요."
                                .to_owned(),
                        ),
                        error_code: None,
                    }],
                },
            )
            .await
            .expect("structured analysis should persist")
    );
    let stored_initial_analysis = database
        .project_inflow_analyses(owner.profile.id, first_project.id)
        .await
        .expect("stored analysis should load")
        .into_iter()
        .next()
        .expect("stored analysis should exist");
    assert_eq!(stored_initial_analysis.state, InflowAnalysisState::Ready);
    assert_eq!(stored_initial_analysis.source_revision, 2);
    assert_eq!(stored_initial_analysis.analyzed_revision, Some(2));
    assert_eq!(
        stored_initial_analysis
            .urgent_bug_evidence
            .as_ref()
            .map(|evidence| evidence.immediate_fix.quote.as_str()),
        Some("지금 바로 결제 오류를 복구해 주세요.")
    );
    assert_eq!(
        stored_initial_analysis
            .assignment_evidence
            .as_ref()
            .and_then(|draft| draft.priority.as_ref())
            .and_then(|quote| quote.itsm_issue_id.as_deref()),
        Some("3876"),
    );
    assert_eq!(
        stored_initial_analysis.classification,
        Some(InflowClassification::NewTask)
    );
    let weekly_report = database
        .weekly_report_for_workspace_at(
            owner.profile.id,
            workspace.id,
            Some(first_project.id),
            OffsetDateTime::now_utc(),
        )
        .await
        .expect("weekly report should include current Chat attention");
    assert_eq!(weekly_report.actionable_chat_inflow_count, 1);
    assert_eq!(weekly_report.actionable_gmail_inflow_count, 0);
    let stale_task_id = Uuid::now_v7();
    assert!(
        database
            .promote_project_inflow_item(&PromoteProjectInflowItem {
                user_id: owner.profile.id,
                project_id: first_project.id,
                item_id: pending[0].id,
                expected_version: pending[0].version,
                analysis_id: stored_initial_analysis.id,
                expected_representative_item_id: stored_initial_analysis.representative_item_id,
                expected_source_revision: stored_initial_analysis.source_revision - 1,
                expected_analyzed_revision: stored_initial_analysis
                    .analyzed_revision
                    .expect("ready analysis should have an analyzed revision"),
                task_id: stale_task_id,
                title: "오래된 분석 결과".to_owned(),
                notes: None,
                assignee_name: None,
                priority: 1,
                due_at: None,
            })
            .await
            .expect("a stale analysis revision should be rejected safely")
            .is_none()
    );
    assert!(
        database
            .task_for_user(owner.profile.id, stale_task_id)
            .await
            .expect("stale task lookup should succeed")
            .is_none(),
        "stale promotion must not insert a task"
    );
    let changed_representative_task_id = Uuid::now_v7();
    assert!(
        database
            .promote_project_inflow_item(&PromoteProjectInflowItem {
                user_id: owner.profile.id,
                project_id: first_project.id,
                item_id: pending[0].id,
                expected_version: pending[0].version,
                analysis_id: stored_initial_analysis.id,
                expected_representative_item_id: Uuid::now_v7(),
                expected_source_revision: stored_initial_analysis.source_revision,
                expected_analyzed_revision: stored_initial_analysis
                    .analyzed_revision
                    .expect("ready analysis should have an analyzed revision"),
                task_id: changed_representative_task_id,
                title: "대표 메시지가 바뀐 요청".to_owned(),
                notes: None,
                assignee_name: None,
                priority: 1,
                due_at: None,
            })
            .await
            .expect("a changed representative should be rejected safely")
            .is_none()
    );
    assert!(
        database
            .task_for_user(owner.profile.id, changed_representative_task_id)
            .await
            .expect("changed representative task lookup should succeed")
            .is_none(),
        "representative mismatch must not insert a task"
    );
    assert_eq!(
        database
            .project_inflow_items(
                owner.profile.id,
                first_project.id,
                Some(ProjectInflowStatus::Pending),
            )
            .await
            .expect("failed promotion attempts must keep the group pending")
            .len(),
        2
    );
    assert!(
        database
            .dismiss_project_inflow_item(
                owner.profile.id,
                second_project.id,
                pending[0].id,
                pending[0].version,
            )
            .await
            .expect("cross-project decision should be rejected safely")
            .is_none()
    );
    let due_at = OffsetDateTime::parse("2026-07-27T03:00:00Z", &Rfc3339)
        .expect("task deadline should parse");
    let reviewed_content =
        "업무 목적\n회사 요청 확인\n\n확인할 내용\n- 개발 범위와 예상 일정을 확인합니다.";
    let assignment_webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: first_project.id,
            provider: WebhookProvider::GoogleChat,
            destination: encrypted_test_destination(24),
            destination_hint: "테스트 Chat".to_owned(),
            mention_directory: GoogleChatMentionDirectory::default(),
            events: vec!["task.created".to_owned(), "task.updated".to_owned()],
        })
        .await
        .expect("assignment webhook fixture should persist without sending");
    let promoted = database
        .promote_project_inflow_item_with_reviewed_content(&PromoteProjectInflowItem {
            user_id: owner.profile.id,
            project_id: first_project.id,
            item_id: pending[0].id,
            expected_version: pending[0].version,
            analysis_id: stored_initial_analysis.id,
            expected_representative_item_id: stored_initial_analysis.representative_item_id,
            expected_source_revision: stored_initial_analysis.source_revision,
            expected_analyzed_revision: stored_initial_analysis
                .analyzed_revision
                .expect("ready analysis should have an analyzed revision"),
            task_id: Uuid::now_v7(),
            title: "회사 요청 확인".to_owned(),
            notes: Some(
                "업무 목적\n회사 요청 확인\n\n확인할 내용\n- 개발 범위와 예상 일정을 확인합니다."
                    .to_owned(),
            ),
            assignee_name: Some("개발 담당자".to_owned()),
            priority: 2,
            due_at: Some(due_at),
        }, "verification", Some(reviewed_content))
        .await
        .expect("owned inflow should promote")
        .expect("pending inflow should still be available");
    assert_eq!(promoted.status, ProjectInflowStatus::Promoted);
    let receipt = database
        .assignment_receipt(owner.profile.id, first_project.id, pending[0].id)
        .await
        .expect("receipt query should succeed")
        .expect("the selected owner can read the receipt");
    assert_eq!(receipt.task_id, promoted.promoted_task_id);
    assert_eq!(receipt.registration, "promoted");
    assert_eq!(receipt.reaction, "pending");
    assert_eq!(receipt.reply, "pending");
    assert_eq!(receipt.deliveries.len(), 2);
    assert!(
        receipt
            .deliveries
            .iter()
            .any(|step| step.kind == "itsm" && step.status == "queued")
    );
    assert!(
        receipt
            .deliveries
            .iter()
            .any(|step| step.kind == "webhook" && step.status == "queued")
    );
    assert!(
        database
            .assignment_receipt(other_owner.profile.id, first_project.id, pending[0].id)
            .await
            .unwrap()
            .is_none()
    );
    assert!(
        database
            .assignment_receipt(owner.profile.id, second_project.id, pending[0].id)
            .await
            .unwrap()
            .is_none()
    );
    let promoted_group = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Promoted),
        )
        .await
        .expect("promoted Chat thread should load");
    assert_eq!(promoted_group.len(), 2);
    assert!(promoted_group.iter().all(|item| {
        item.promoted_task_id == promoted.promoted_task_id
            && item.provider_thread_name == promoted.provider_thread_name
    }));
    let completion_deliveries = database
        .pending_google_chat_completion_deliveries(source.id, None, 20)
        .await
        .expect("completion delivery should load");
    assert_eq!(completion_deliveries.len(), 1);
    assert_eq!(
        completion_deliveries[0].reviewed_content.as_deref(),
        Some(reviewed_content)
    );
    let reply = jimin_storage::planning::format_reviewed_task_assignment_message(
        &jimin_storage::planning::TaskAssignmentMessageInput {
            work_kind: &completion_deliveries[0].work_kind,
            project_title: &completion_deliveries[0].project_title,
            task_title: &completion_deliveries[0].task_title,
            public_summary: completion_deliveries[0].public_summary.as_deref(),
            action_items: &completion_deliveries[0].action_items,
            completion_criteria: completion_deliveries[0].completion_criteria.as_deref(),
            reference_links: &completion_deliveries[0].reference_links,
            assignee_name: completion_deliveries[0].assignee_name.as_deref(),
            priority: completion_deliveries[0].task_priority,
            due_at: completion_deliveries[0].due_at,
        },
        completion_deliveries[0].reviewed_content.as_deref(),
    );
    assert!(reply.contains(reviewed_content));
    assert!(!reply.contains("예상 일정을 관계자에게 공유한다."));
    let assignment_pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("assignment outbox should be inspectable");
    let assignment_payload: serde_json::Value = sqlx::query_scalar(
        "SELECT payload FROM webhook_deliveries WHERE webhook_id = $1 AND event_type = 'task.created'",
    )
    .bind(assignment_webhook.id)
    .fetch_one(&assignment_pool)
    .await
    .expect("promotion should atomically queue the reviewed assignment");
    assert_eq!(assignment_payload["message"], reply);
    assert_eq!(assignment_payload["notes"], reviewed_content);
    let itsm_link: (String,i64) = sqlx::query_as("SELECT issue_url,issue_id FROM task_itsm_links WHERE task_id=$1 AND user_id=$2 AND enabled")
        .bind(promoted.promoted_task_id).bind(owner.profile.id).fetch_one(&assignment_pool).await.unwrap();
    assert_eq!(
        itsm_link,
        ("https://itsm.example.test/issues/3876".to_owned(), 3876)
    );
    let assigned_on: (Option<time::Date>, time::Date) = sqlx::query_as(
        "SELECT j.assignment_start_on,(t.created_at AT TIME ZONE 'Asia/Seoul')::date
         FROM task_itsm_links l JOIN tasks t ON t.id=l.task_id
         JOIN itsm_issue_sync_jobs j ON j.issue_url=l.issue_url WHERE l.task_id=$1",
    )
    .bind(promoted.promoted_task_id)
    .fetch_one(&assignment_pool)
    .await
    .unwrap();
    assert_eq!(assigned_on.0, Some(assigned_on.1));
    assert_eq!(assignment_payload["actionItems"], serde_json::json!([]));
    assert!(assignment_payload["completionCriteria"].is_null());
    let promoted_task_id = promoted
        .promoted_task_id
        .expect("promoted task should exist");
    sqlx::query("UPDATE tasks SET notes = '비공개 내부 메모' WHERE id = $1 AND user_id = $2")
        .bind(promoted_task_id)
        .bind(owner.profile.id)
        .execute(&assignment_pool)
        .await
        .expect("private task memo fixture should update");
    let public_after_private_edit = database
        .pending_google_chat_completion_deliveries(source.id, None, 20)
        .await
        .expect("source reply should remain retryable");
    assert_eq!(
        public_after_private_edit[0].reviewed_content.as_deref(),
        Some(reviewed_content)
    );
    assert!(!format!("{:?}", public_after_private_edit[0]).contains("비공개 내부 메모"));
    sqlx::query("UPDATE tasks SET notes = $3 WHERE id = $1 AND user_id = $2")
        .bind(promoted_task_id)
        .bind(owner.profile.id)
        .bind(reviewed_content)
        .execute(&assignment_pool)
        .await
        .expect("task memo fixture should restore for later lifecycle checks");
    assert_eq!(
        completion_deliveries[0].provider_message_name,
        "spaces/company-room/messages/message-1.message-1",
        "the reaction must be attached to the first external request, not the latest comment"
    );
    assert_eq!(completion_deliveries[0].due_at, Some(due_at));
    assert_eq!(completion_deliveries[0].work_kind, "verification");
    assert_eq!(
        completion_deliveries[0].assignee_name.as_deref(),
        Some("개발 담당자")
    );
    assert_eq!(
        completion_deliveries[0].public_summary.as_deref(),
        Some("회사 요청의 개발 범위와 예상 일정을 확인해야 한다.")
    );
    assert_eq!(
        completion_deliveries[0].action_items,
        ["요청 범위를 확인한다.", "예상 일정을 관계자에게 공유한다."]
    );
    assert_eq!(
        completion_deliveries[0].completion_criteria.as_deref(),
        Some("개발 범위와 예상 일정이 관계자에게 공유된다.")
    );
    assert_eq!(
        completion_deliveries[0].reference_links,
        ["https://itsm.example.test/issues/3876"]
    );
    assert!(!format!("{:?}", completion_deliveries[0]).contains("비공개 저널"));
    database
        .record_google_chat_completion_delivery(
            &completion_deliveries[0],
            true,
            false,
            Some("google_chat.completion_reply_provider_unavailable"),
        )
        .await
        .expect("successful completion delivery should persist");
    let completed_group = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Promoted),
        )
        .await
        .expect("completed Chat thread should load");
    let selected_completion = completed_group
        .iter()
        .find(|item| item.completion_requested_at.is_some())
        .expect("the original request should own the completion state");
    assert!(selected_completion.completion_reaction_at.is_some());
    assert!(selected_completion.completion_reply_at.is_none());
    assert!(selected_completion.completion_delivery_error_code.is_some());
    assert_eq!(selected_completion.completion_delivery_attempt_count, 1);
    let partial_receipt = database
        .assignment_receipt(owner.profile.id, first_project.id, pending[0].id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(partial_receipt.reaction, "done");
    assert_eq!(partial_receipt.reply, "failed");
    assert_eq!(partial_receipt.task_id, Some(promoted_task_id));
    assert_eq!(
        database
            .unsettled_project_inflow_for_user(owner.profile.id)
            .await
            .expect("recovery queue")
            .len(),
        1
    );
    assert!(
        database
            .unsettled_project_inflow_for_user(Uuid::now_v7())
            .await
            .expect("other owner recovery queue")
            .is_empty()
    );
    let retry_target = completed_group
        .iter()
        .find(|item| item.id != promoted.id)
        .expect("another message in the promoted thread should remain available");
    let retried = database
        .retry_project_inflow_completion(
            owner.profile.id,
            first_project.id,
            retry_target.id,
            retry_target.version,
        )
        .await
        .expect("completion delivery retry should persist")
        .expect("promoted message should accept a retry");
    assert_eq!(
        retried.id, selected_completion.id,
        "retrying from any message in the thread must preserve the original request target"
    );
    assert!(retried.completion_requested_at.is_some());
    assert!(retried.completion_reaction_at.is_some());
    assert!(retried.completion_reply_at.is_none());
    assert_eq!(retried.completion_delivery_attempt_count, 0);
    let retried_receipt = database
        .assignment_receipt(owner.profile.id, first_project.id, pending[0].id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(retried_receipt.reaction, "done");
    assert_eq!(retried_receipt.reply, "pending");
    let retry_deliveries = database
        .pending_google_chat_completion_deliveries(source.id, Some(retried.id), 20)
        .await
        .expect("retargeted completion delivery should load");
    assert_eq!(retry_deliveries.len(), 1);
    assert_eq!(retry_deliveries[0].inflow_id, retried.id);
    assert!(
        retry_deliveries[0].reaction_completed,
        "manual retry must not repeat the completed reaction"
    );
    assert!(!retry_deliveries[0].reply_completed);
    database
        .record_google_chat_completion_delivery(&retry_deliveries[0], false, true, None)
        .await
        .expect("remaining reply");
    assert!(
        database
            .unsettled_project_inflow_for_user(owner.profile.id)
            .await
            .expect("settled recovery queue")
            .is_empty()
    );
    let settled = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Promoted),
        )
        .await
        .expect("settled items");
    let target = settled
        .iter()
        .find(|item| item.id == retried.id)
        .expect("settled target");
    let completed_retry = database
        .retry_project_inflow_completion(
            owner.profile.id,
            first_project.id,
            target.id,
            target.version,
        )
        .await
        .expect("completed retry")
        .expect("owned completed target");
    assert!(completed_retry.completion_reaction_at.is_some());
    assert!(completed_retry.completion_reply_at.is_some());
    assert!(
        database
            .pending_google_chat_completion_deliveries(source.id, Some(target.id), 20)
            .await
            .expect("completed target must not send twice")
            .is_empty()
    );
    let task_id = promoted
        .promoted_task_id
        .expect("promoted inflow should retain its task");
    let task = database
        .task_for_user(owner.profile.id, task_id)
        .await
        .expect("promoted task should load")
        .expect("promoted task should exist");
    for invalid_note in [
        "   ".to_owned(),
        "가".repeat(2001),
        "숨은\u{0}문자".to_owned(),
    ] {
        assert!(
            database
                .complete_task_with_note(
                    owner.profile.id,
                    task.id,
                    task.version,
                    Some(&invalid_note)
                )
                .await
                .is_err()
        );
    }
    let completed_task = database
        .complete_task_with_note(
            owner.profile.id,
            task.id,
            task.version,
            Some("  거래내역 20건을 확인했어요.\n정산 금액이 모두 일치해요.  "),
        )
        .await
        .expect("promoted task should complete")
        .expect("open promoted task should be version matched");
    let task_completion_deliveries = database
        .pending_google_chat_task_completion_deliveries(source.id, 20)
        .await
        .expect("task completion reply should load");
    assert_eq!(task_completion_deliveries.len(), 1);
    assert_eq!(completed_task.work_kind, "verification");
    assert_eq!(
        completed_task.completion_note.as_deref(),
        Some("거래내역 20건을 확인했어요.\n정산 금액이 모두 일치해요.")
    );
    assert_eq!(
        task_completion_deliveries[0].completion_note,
        completed_task.completion_note
    );
    assert_eq!(task_completion_deliveries[0].work_kind, "verification");
    assert_eq!(task_completion_deliveries[0].task_id, completed_task.id);
    assert_eq!(
        task_completion_deliveries[0].task_version,
        completed_task.version
    );
    let restored_task = database
        .update_task(&TaskUpdate {
            id: completed_task.id,
            user_id: owner.profile.id,
            project_id: completed_task.project_id,
            parent_task_id: completed_task.parent_task_id,
            title: completed_task.title.clone(),
            notes: completed_task.notes.clone(),
            assignee_name: completed_task.assignee_name.clone(),
            status: TaskStatus::Open,
            priority: completed_task.priority,
            due_at: completed_task.due_at,
            expected_version: completed_task.version,
        })
        .await
        .expect("completed task should restore")
        .expect("completed task should remain version matched");
    assert!(
        database
            .pending_google_chat_task_completion_deliveries(source.id, 20)
            .await
            .expect("cancelled stale completion should be readable")
            .is_empty(),
        "restoring the task must cancel its unsent completion reply"
    );
    assert_eq!(restored_task.work_kind, "verification");
    assert!(restored_task.completion_note.is_none());
    let completed_again = database
        .complete_task(owner.profile.id, restored_task.id, restored_task.version)
        .await
        .expect("restored task should complete again")
        .expect("restored task should remain version matched");
    let second_completion_deliveries = database
        .pending_google_chat_task_completion_deliveries(source.id, 20)
        .await
        .expect("second completion reply should load");
    assert_eq!(second_completion_deliveries.len(), 1);
    assert!(second_completion_deliveries[0].completion_note.is_none());
    assert_eq!(
        second_completion_deliveries[0].task_version, completed_again.version,
        "a later completion cycle must use a distinct idempotency version"
    );
    database
        .record_google_chat_task_completion_delivery(&second_completion_deliveries[0], true, None)
        .await
        .expect("successful task completion reply should persist");
    assert!(
        database
            .pending_google_chat_task_completion_deliveries(source.id, 20)
            .await
            .expect("completed delivery queue should be readable")
            .is_empty()
    );
    let follow_up_message = ProviderGoogleChatMessage {
        provider_message_name: "spaces/company-room/messages/message-3.message-3".to_owned(),
        provider_thread_name: Some("spaces/company-room/threads/thread-1".to_owned()),
        sender_provider_name: Some("users/123456789012345678901".to_owned()),
        sender_name: Some("업무 담당자".to_owned()),
        content_text: "이 건은 언제까지 확인할 수 있을까요?".to_owned(),
        received_at: received_at + TimeDuration::seconds(2),
    };
    assert_eq!(
        database
            .apply_google_chat_messages(&connection, &[follow_up_message])
            .await
            .expect("follow-up message should ingest")
            .len(),
        1
    );
    let refreshing_analysis = database
        .project_inflow_analyses(owner.profile.id, first_project.id)
        .await
        .expect("refreshing analysis should load")
        .into_iter()
        .next()
        .expect("refreshing analysis should exist");
    assert_eq!(refreshing_analysis.id, stored_initial_analysis.id);
    assert_eq!(refreshing_analysis.state, InflowAnalysisState::Queued);
    assert_eq!(refreshing_analysis.source_revision, 3);
    assert_eq!(refreshing_analysis.analyzed_revision, Some(2));
    assert_eq!(
        refreshing_analysis.classification,
        Some(InflowClassification::NewTask),
        "a new reply must keep the last ready classification while reanalysis is queued"
    );
    assert_eq!(
        refreshing_analysis.suggested_task_title.as_deref(),
        Some("회사 요청 개발 범위 확인"),
        "a new reply must not blank the last ready task draft"
    );
    assert!(
        database
            .project_inflow_items(
                owner.profile.id,
                first_project.id,
                Some(ProjectInflowStatus::Pending)
            )
            .await
            .expect("completed-thread attention should load")
            .is_empty(),
        "new replies must not put a completed task back in the attention queue"
    );
    database
        .update_task(&TaskUpdate {
            id: completed_again.id,
            user_id: owner.profile.id,
            project_id: completed_again.project_id,
            parent_task_id: completed_again.parent_task_id,
            title: completed_again.title.clone(),
            notes: completed_again.notes.clone(),
            assignee_name: completed_again.assignee_name.clone(),
            status: TaskStatus::Open,
            priority: completed_again.priority,
            due_at: completed_again.due_at,
            expected_version: completed_again.version,
        })
        .await
        .expect("explicit reopen should allow attention again")
        .expect("version matches");
    let pending_follow_ups = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Pending),
        )
        .await
        .expect("pending follow-up attention should remain readable");
    assert_eq!(pending_follow_ups.len(), 1);
    assert_eq!(
        pending_follow_ups[0].promoted_task_id, promoted.promoted_task_id,
        "a reply in an already promoted thread must keep the existing task link"
    );
    assert_eq!(
        pending_follow_ups[0].provider_thread_name,
        promoted.provider_thread_name
    );
    let promoted_with_follow_up = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Promoted),
        )
        .await
        .expect("promoted thread with its follow-up should load");
    assert_eq!(promoted_with_follow_up.len(), 2);
    assert!(promoted_with_follow_up.iter().all(|item| {
        item.promoted_task_id == promoted.promoted_task_id
            && item.provider_thread_name == promoted.provider_thread_name
    }));
    let follow_up_analysis = database
        .claim_next_inflow_analysis(analysis_runner, Duration::from_secs(30))
        .await
        .expect("follow-up analysis should be claimable")
        .expect("the updated Chat thread should requeue analysis");
    assert_eq!(follow_up_analysis.messages.len(), 3);
    assert!(follow_up_analysis.itsm_enrichment_enabled);
    assert_eq!(follow_up_analysis.itsm_project_id.as_deref(), Some("42"));
    assert_eq!(
        follow_up_analysis.linked_task_id, promoted.promoted_task_id,
        "the analyzer should receive the existing task as follow-up context"
    );
    assert!(
        database
            .start_inflow_analysis(
                follow_up_analysis.id,
                analysis_runner,
                Duration::from_secs(30),
            )
            .await
            .expect("follow-up analysis should start")
    );
    assert!(
        database
            .complete_inflow_analysis(
                &follow_up_analysis,
                analysis_runner,
                &InflowAnalysisResult {
                    classification: InflowClassification::FollowUp,
                    confidence: 99,
                    summary: "기존 할 일의 처리 일정을 다시 묻는 후속 질문이다.".to_owned(),
                    suggested_task_title: None,
                    suggested_action_items: Vec::new(),
                    suggested_completion_criteria: None,
                    suggested_assignee_name: None,
                    suggested_due_at: None,
                    suggested_priority: None,
                    assignment_evidence: None,
                    urgent_bug_evidence: None,
                    reference_documents: Vec::new(),
                },
            )
            .await
            .expect("follow-up classification should persist")
    );
    let stored_follow_up_analysis = database
        .project_inflow_analyses(owner.profile.id, first_project.id)
        .await
        .expect("updated analysis should load")
        .into_iter()
        .next()
        .expect("updated analysis should exist");
    assert_eq!(
        stored_follow_up_analysis.classification,
        Some(InflowClassification::FollowUp)
    );
    assert!(stored_follow_up_analysis.suggested_task_title.is_none());
    assert_eq!(
        stored_follow_up_analysis.linked_task_id,
        promoted.promoted_task_id
    );
    assert!(
        database
            .promote_project_inflow_item(&PromoteProjectInflowItem {
                user_id: owner.profile.id,
                project_id: first_project.id,
                item_id: pending_follow_ups[0].id,
                expected_version: pending_follow_ups[0].version,
                analysis_id: stored_follow_up_analysis.id,
                expected_representative_item_id: stored_follow_up_analysis.representative_item_id,
                expected_source_revision: stored_follow_up_analysis.source_revision,
                expected_analyzed_revision: stored_follow_up_analysis
                    .analyzed_revision
                    .expect("ready analysis should have an analyzed revision"),
                task_id: Uuid::now_v7(),
                title: "중복 후속 일감".to_owned(),
                notes: None,
                assignee_name: None,
                priority: 1,
                due_at: None,
            })
            .await
            .expect("linked follow-up promotion should be rejected safely")
            .is_none(),
        "linked follow-up attention must not create a duplicate task"
    );
    let fresh_only_received_at = fresh_only_connection
        .last_provider_message_at
        .expect("fresh-only source should have a provider cursor")
        + TimeDuration::seconds(1);
    assert_eq!(
        database
            .apply_google_chat_messages(
                &fresh_only_connection,
                &[ProviderGoogleChatMessage {
                    provider_message_name:
                        "spaces/company-room/messages/fresh-only-message.fresh-only-message"
                            .to_owned(),
                    provider_thread_name: Some(
                        "spaces/company-room/threads/fresh-only-thread".to_owned(),
                    ),
                    sender_provider_name: Some("users/323456789012345678901".to_owned()),
                    sender_name: Some("다른 프로젝트 담당자".to_owned()),
                    content_text: "ITSM 연결이 없는 프로젝트 요청입니다.".to_owned(),
                    received_at: fresh_only_received_at,
                }],
            )
            .await
            .expect("fresh-only project message should ingest")
            .len(),
        1
    );
    let unconnected_analysis = database
        .claim_next_inflow_analysis(analysis_runner, Duration::from_secs(30))
        .await
        .expect("unconnected project analysis should be claimable")
        .expect("second project should queue one analysis");
    assert_eq!(unconnected_analysis.project_id, second_project.id);
    assert!(
        !unconnected_analysis.itsm_enrichment_enabled,
        "a project without an ITSM connection must not enrich its claimed job"
    );
    assert!(unconnected_analysis.itsm_project_id.is_none());
    assert!(
        database
            .start_inflow_analysis(
                unconnected_analysis.id,
                analysis_runner,
                Duration::from_secs(30),
            )
            .await
            .expect("unconnected project analysis should start")
    );
    assert!(
        database
            .complete_inflow_analysis(
                &unconnected_analysis,
                analysis_runner,
                &InflowAnalysisResult {
                    classification: InflowClassification::Noise,
                    confidence: 98,
                    summary: "프로젝트별 ITSM 연결 경계를 확인하는 테스트 메시지다.".to_owned(),
                    suggested_task_title: None,
                    suggested_action_items: Vec::new(),
                    suggested_completion_criteria: None,
                    suggested_assignee_name: None,
                    suggested_due_at: None,
                    suggested_priority: None,
                    assignment_evidence: None,
                    urgent_bug_evidence: None,
                    reference_documents: Vec::new(),
                },
            )
            .await
            .expect("unconnected project analysis should complete")
    );
    assert!(
        database
            .unsettled_project_inflow_for_user(owner.profile.id)
            .await
            .expect("successful history must stay out of recovery")
            .is_empty()
    );
    // Review is persistent but not a terminal decision. Later replies stay unread.
    let review_items = database
        .apply_google_chat_messages(
            &connection,
            &[ProviderGoogleChatMessage {
                provider_message_name: "spaces/company-room/messages/review-1.review-1".to_owned(),
                provider_thread_name: Some("spaces/company-room/threads/review".to_owned()),
                sender_provider_name: Some("users/123456789012345678901".to_owned()),
                sender_name: Some("요청자".to_owned()),
                content_text: "검토 요청".to_owned(),
                received_at: received_at + TimeDuration::seconds(100),
            }],
        )
        .await
        .expect("review fixture should ingest");
    let review_records = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Pending),
        )
        .await
        .expect("review records should load");
    let review = review_records
        .iter()
        .find(|item| item.id == review_items[0].inflow_id)
        .expect("review record should exist");
    let review_command = ReviewProjectInflowItem {
        user_id: owner.profile.id,
        project_id: first_project.id,
        item_id: review.id,
        expected_version: review.version,
        mark_seen: true,
        reason: None,
        reply_to_source: false,
    };
    assert!(
        database
            .review_project_inflow_item(&ReviewProjectInflowItem {
                project_id: second_project.id,
                ..review_command.clone()
            })
            .await
            .expect("cross-project review should be safe")
            .is_none()
    );
    assert!(
        database
            .review_project_inflow_item(&ReviewProjectInflowItem {
                user_id: Uuid::now_v7(),
                ..review_command.clone()
            })
            .await
            .expect("cross-user review should be safe")
            .is_none()
    );
    let seen = database
        .review_project_inflow_item(&review_command)
        .await
        .expect("review should save")
        .expect("review should exist");
    assert_eq!(seen.status, ProjectInflowStatus::Pending);
    assert!(seen.reviewed_at.is_some());
    assert!(
        database
            .review_project_inflow_item(&review_command)
            .await
            .expect("stale review should be safe")
            .is_none()
    );
    let newer = database
        .apply_google_chat_messages(
            &connection,
            &[ProviderGoogleChatMessage {
                provider_message_name: "spaces/company-room/messages/review-2.review-2".to_owned(),
                provider_thread_name: Some("spaces/company-room/threads/review".to_owned()),
                sender_provider_name: Some("users/123456789012345678901".to_owned()),
                sender_name: Some("요청자".to_owned()),
                content_text: "추가 요청".to_owned(),
                received_at: received_at + TimeDuration::seconds(101),
            }],
        )
        .await
        .expect("new reply should ingest");
    let new_records = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Pending),
        )
        .await
        .expect("new records should load");
    let new_reply = new_records
        .iter()
        .find(|item| item.id == newer[0].inflow_id)
        .expect("new reply should exist");
    assert!(new_reply.reviewed_at.is_none());
    let without_reason = ReviewProjectInflowItem {
        item_id: new_reply.id,
        expected_version: new_reply.version,
        mark_seen: false,
        reply_to_source: true,
        ..review_command.clone()
    };
    assert!(
        database
            .review_project_inflow_item(&without_reason)
            .await
            .is_err()
    );
    assert!(
        database
            .review_project_inflow_item(&ReviewProjectInflowItem {
                reason: Some("x".repeat(2001)),
                ..without_reason.clone()
            })
            .await
            .is_err()
    );
    let dismissed = database
        .review_project_inflow_item(&ReviewProjectInflowItem {
            reason: Some(" 이미 처리한 요청이에요. ".to_owned()),
            ..without_reason
        })
        .await
        .expect("exclusion should save")
        .expect("excluded item should exist");
    assert_eq!(dismissed.status, ProjectInflowStatus::Dismissed);
    assert_eq!(
        dismissed.dismissal_reason.as_deref(),
        Some("이미 처리한 요청이에요.")
    );
    assert_eq!(dismissed.dismissal_reply_status.as_deref(), Some("pending"));
    let replies = database
        .claim_google_chat_dismissal_replies(source.id)
        .await
        .expect("reply should claim");
    assert_eq!(replies.len(), 1);
    assert!(
        database
            .claim_google_chat_dismissal_replies(source.id)
            .await
            .expect("leased reply should not duplicate")
            .is_empty()
    );
    database
        .record_google_chat_dismissal_reply(&replies[0], Some("google_chat.provider_unavailable"))
        .await
        .expect("delivery failure should persist");
    let excluded = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Dismissed),
        )
        .await
        .expect("excluded records should reload");
    let failed = excluded
        .iter()
        .find(|item| item.id == dismissed.id)
        .expect("exclusion must survive failed reply");
    assert_eq!(failed.dismissal_reply_status.as_deref(), Some("failed"));
    assert!(
        database
            .unsettled_project_inflow_for_user(owner.profile.id)
            .await
            .expect("failed reason reply recovery")
            .iter()
            .any(|item| item.id == failed.id)
    );
    assert!(
        database
            .retry_project_inflow_dismissal_reply(
                Uuid::now_v7(),
                first_project.id,
                failed.id,
                failed.version
            )
            .await
            .expect("other user must not retry")
            .is_none()
    );
    database
        .retry_project_inflow_dismissal_reply(
            owner.profile.id,
            first_project.id,
            failed.id,
            failed.version,
        )
        .await
        .expect("owner should retry")
        .expect("reply should requeue");
    let retry = database
        .claim_google_chat_dismissal_replies(source.id)
        .await
        .expect("retry should claim");
    assert_eq!(
        retry[0].id, replies[0].id,
        "provider request ID must remain stable"
    );
    database
        .record_google_chat_dismissal_reply(&retry[0], None)
        .await
        .expect("successful reply should persist");
    assert!(
        database
            .unsettled_project_inflow_for_user(owner.profile.id)
            .await
            .expect("successful reason reply leaves recovery")
            .iter()
            .all(|item| item.id != dismissed.id)
    );
    assert!(
        database
            .claim_google_chat_dismissal_replies(source.id)
            .await
            .expect("sent reply must not resend")
            .is_empty()
    );
    let delivered = database
        .project_inflow_items(
            owner.profile.id,
            first_project.id,
            Some(ProjectInflowStatus::Dismissed),
        )
        .await
        .expect("delivery should reload");
    assert_eq!(
        delivered
            .iter()
            .find(|item| item.id == dismissed.id)
            .unwrap()
            .dismissal_reply_status
            .as_deref(),
        Some("sent")
    );

    database
        .mark_google_chat_source_failure(source.id, "google_chat.authorization_rejected", true)
        .await
        .expect("reauth-required source state should persist");
    assert!(
        !database
            .active_google_chat_source_ids()
            .await
            .expect("periodic source list should remain readable")
            .contains(&source.id),
        "periodic synchronization must continue to exclude reauth-required accounts"
    );
    let reauth_connection = database
        .google_chat_source_sync_connection(source.id)
        .await
        .expect("manual retry connection should remain readable")
        .expect("stored credential should be available for manual revalidation");
    assert!(reauth_connection.account_needs_recovery);
    database
        .apply_google_chat_messages(&reauth_connection, &[])
        .await
        .expect("a successful manual credential check should recover the source");
    assert!(
        database
            .active_google_chat_source_ids()
            .await
            .expect("recovered periodic source list should remain readable")
            .contains(&source.id),
        "a successful manual retry must restore periodic synchronization"
    );
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should accept direct checks");
    assert!(
        sqlx::query(
            "INSERT INTO project_itsm_connections (
                id, user_id, project_id, itsm_project_id, enabled
             ) VALUES ($1, $2, $3, $4, TRUE)",
        )
        .bind(Uuid::now_v7())
        .bind(owner.profile.id)
        .bind(second_project.id)
        .bind("01")
        .execute(&pool)
        .await
        .is_err(),
        "the migration must reject non-canonical ITSM project identifiers"
    );
    let (notes, assignee_name, stored_due_at) =
        sqlx::query_as::<_, (Option<String>, Option<String>, Option<OffsetDateTime>)>(
            "SELECT notes, assignee_name, due_at FROM tasks WHERE id = $1",
        )
        .bind(
            promoted
                .promoted_task_id
                .expect("promoted task should exist"),
        )
        .fetch_one(&pool)
        .await
        .expect("promoted task notes should load");
    let notes = notes.expect("promoted task should keep the organized work description");
    assert!(notes.contains("업무 목적"));
    assert!(notes.contains("개발 범위와 예상 일정을 확인합니다."));
    assert!(!notes.contains("보낸 사람 정보 없음"));
    assert_eq!(assignee_name.as_deref(), Some("개발 담당자"));
    assert_eq!(stored_due_at, Some(due_at));
    let disabled_itsm_connection = database
        .update_project_itsm_connection(&ProjectItsmConnectionUpdate {
            user_id: owner.profile.id,
            project_id: first_project.id,
            enabled: false,
            expected_version: itsm_connection.version,
        })
        .await
        .expect("owned ITSM connection should update")
        .expect("version-matched connection should update");
    assert!(!disabled_itsm_connection.enabled);
    assert_eq!(
        database
            .delete_project_itsm_connection(&DeleteProjectItsmConnection {
                user_id: owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: Uuid::now_v7(),
                expected_version: disabled_itsm_connection.version,
            })
            .await
            .expect("another connection generation should return a conflict"),
        DeleteProjectItsmConnectionOutcome::VersionConflict
    );
    assert_eq!(
        database
            .delete_project_itsm_connection(&DeleteProjectItsmConnection {
                user_id: owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: itsm_connection.id,
                expected_version: itsm_connection.version,
            })
            .await
            .expect("stale deletion should return a conflict"),
        DeleteProjectItsmConnectionOutcome::VersionConflict
    );
    assert_eq!(
        database
            .delete_project_itsm_connection(&DeleteProjectItsmConnection {
                user_id: owner.profile.id,
                project_id: first_project.id,
                expected_connection_id: disabled_itsm_connection.id,
                expected_version: disabled_itsm_connection.version,
            })
            .await
            .expect("version-matched connection should delete"),
        DeleteProjectItsmConnectionOutcome::Deleted
    );
    assert!(
        database
            .project_itsm_connection(owner.profile.id, first_project.id)
            .await
            .expect("deleted connection lookup should succeed")
            .is_none()
    );
    assert_eq!(
        database
            .delete_project(
                owner.profile.id,
                cascade_project.id,
                cascade_project.version,
            )
            .await
            .expect("cascade fixture project should delete"),
        DeleteProjectOutcome::Deleted
    );
    let remaining_cascade_connections = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM project_itsm_connections WHERE project_id = $1",
    )
    .bind(cascade_project.id)
    .fetch_one(&pool)
    .await
    .expect("cascade connection count should load");
    assert_eq!(
        remaining_cascade_connections, 0,
        "deleting a project must cascade its non-secret ITSM connection metadata"
    );
    pool.close().await;
    database.close().await;
}

async fn assert_unused_chat_account_cleanup(
    database: &Database,
    user_id: Uuid,
    unused_id: Uuid,
    in_use_id: Uuid,
) {
    use jimin_storage::google_chat::DeleteGoogleChatAccountOutcome as Outcome;

    let accounts = database
        .google_chat_accounts_for_user(user_id)
        .await
        .unwrap();
    let unused = accounts
        .iter()
        .find(|account| account.id == unused_id)
        .unwrap();
    let in_use = accounts
        .iter()
        .find(|account| account.id == in_use_id)
        .unwrap();
    assert_eq!(unused.connected_space_count, 0);
    assert_eq!(in_use.connected_space_count, 2);
    for (owner, version, expected) in [
        (Uuid::now_v7(), unused.version, Outcome::Changed),
        (user_id, unused.version + 1, Outcome::Changed),
        (user_id, unused.version, Outcome::Deleted),
    ] {
        assert_eq!(
            database
                .delete_google_chat_account(owner, unused.id, version)
                .await
                .unwrap(),
            expected
        );
    }
    assert_eq!(
        database
            .delete_google_chat_account(user_id, in_use.id, in_use.version)
            .await
            .unwrap(),
        Outcome::InUse
    );
    let remaining = database
        .google_chat_accounts_for_user(user_id)
        .await
        .unwrap();
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].id, in_use_id);
    assert_eq!(remaining[0].connected_space_count, 2);
}

fn assert_automatic_webhook_delivery(
    delivery: &AutomaticWebhookDeliveryRow,
    user_id: Uuid,
    project_id: Uuid,
    webhook_id: Uuid,
    event_type: &str,
    entity_id: Uuid,
) {
    assert_eq!(delivery.user_id, user_id);
    assert_eq!(delivery.project_id, project_id);
    assert_eq!(delivery.webhook_id, webhook_id);
    assert_eq!(delivery.provider, "discord");
    assert_eq!(delivery.destination_ciphertext, vec![13; 48]);
    assert_eq!(delivery.destination_nonce, vec![14; 24]);
    assert_eq!(delivery.event_type, event_type);
    assert_eq!(delivery.status, "queued");
    assert_eq!(delivery.attempt_count, 0);
    assert!(delivery.lease_owner.is_none());
    assert!(delivery.lease_expires_at.is_none());
    assert_eq!(delivery.id.get_version_num(), 7);

    let payload = delivery
        .payload
        .as_object()
        .expect("automatic webhook payload should be an object");
    let expected_project_id = project_id.to_string();
    let expected_entity_id = entity_id.to_string();
    let base_keys = ["event", "projectId", "entityId", "occurredAt"];
    let base_keys = base_keys.into_iter().collect::<HashSet<_>>();
    let task_keys = base_keys
        .iter()
        .copied()
        .chain([
            "title",
            "workKind",
            "projectTitle",
            "dueAt",
            "assigneeName",
            "message",
            "notes",
            "actionItems",
            "completionCriteria",
            "referenceLinks",
        ])
        .collect::<HashSet<_>>();
    let actual_keys = payload.keys().map(String::as_str).collect::<HashSet<_>>();
    let completion_keys = task_keys
        .iter()
        .copied()
        .filter(|key| {
            !matches!(
                *key,
                "notes" | "actionItems" | "completionCriteria" | "referenceLinks"
            )
        })
        .collect::<HashSet<_>>();
    let expected_task_keys = if event_type == "task.completed" {
        &completion_keys
    } else {
        &task_keys
    };
    assert!(
        actual_keys == base_keys
            || (event_type.starts_with("task.") && actual_keys == *expected_task_keys),
        "automatic webhooks should expose only their documented projection: {event_type}, {actual_keys:?}"
    );
    assert_eq!(
        payload.get("event").and_then(serde_json::Value::as_str),
        Some(event_type)
    );
    assert_eq!(
        payload.get("projectId").and_then(serde_json::Value::as_str),
        Some(expected_project_id.as_str())
    );
    assert_eq!(
        payload.get("entityId").and_then(serde_json::Value::as_str),
        Some(expected_entity_id.as_str())
    );
    let occurred_at = payload
        .get("occurredAt")
        .and_then(serde_json::Value::as_str)
        .expect("occurredAt should be an RFC 3339 string");
    let occurred_at = OffsetDateTime::parse(occurred_at, &Rfc3339)
        .expect("occurredAt should contain a parseable RFC 3339 timestamp");
    assert!(occurred_at <= OffsetDateTime::now_utc());
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies destination disablement, mutation finalization, idempotency finalization, and claim exclusion together."
)]
async fn disabled_calendar_terminally_resolves_pending_schedule_mutations() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let user_id = provisioned.profile.id;
    let account_id = Uuid::now_v7();
    let calendar_id = Uuid::now_v7();
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::query(
        "INSERT INTO calendar_accounts (
            id, user_id, provider, provider_subject, email, status, granted_scopes,
            refresh_token_ciphertext, refresh_token_nonce, encryption_key_version
        ) VALUES ($1, $2, 'google', $3, $4, 'active', $5, $6, $7, 1)",
    )
    .bind(account_id)
    .bind(user_id)
    .bind(format!("disabled-calendar-{user_id}"))
    .bind(format!("disabled-{user_id}@example.test"))
    .bind(vec![
        "https://www.googleapis.com/auth/calendar.events".to_owned(),
    ])
    .bind(vec![7_u8; 32])
    .bind(vec![8_u8; 24])
    .execute(&pool)
    .await
    .expect("calendar account should persist");
    sqlx::query(
        "INSERT INTO calendars (
            id, account_id, provider_calendar_id, name, time_zone, access_role,
            is_primary, provider_selected, sync_enabled
        ) VALUES ($1, $2, 'primary', '기본 캘린더', 'Asia/Seoul', 'owner', TRUE, TRUE, TRUE)",
    )
    .bind(calendar_id)
    .bind(account_id)
    .execute(&pool)
    .await
    .expect("calendar should persist");
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    let schedule = database
        .create_schedule_entry_with_calendar_outbox(
            &NewScheduleEntry {
                id: Uuid::now_v7(),
                user_id,
                title: "비활성 대상 일정".to_owned(),
                notes: None,
                starts_at: now + TimeDuration::days(1),
                ends_at: now + TimeDuration::days(1) + TimeDuration::hours(1),
                time_zone: "Asia/Seoul".to_owned(),
            },
            &PrimaryCalendarMutationTarget {
                account_id,
                calendar_id,
                provider_calendar_id: "primary".to_owned(),
                time_zone: "Asia/Seoul".to_owned(),
            },
        )
        .await
        .expect("schedule mutation should queue");

    database
        .apply_calendar_list_sync(
            account_id,
            user_id,
            &[ProviderCalendar {
                provider_calendar_id: "primary".to_owned(),
                name: "기본 캘린더".to_owned(),
                description: None,
                time_zone: "Asia/Seoul".to_owned(),
                color_id: None,
                access_role: "owner".to_owned(),
                is_primary: false,
                provider_selected: false,
                visibility: ProviderCalendarVisibility::Hidden,
                provider_etag: None,
            }],
        )
        .await
        .expect("calendar disable sync should apply");
    let mutation_state: (String, Option<String>, String, Option<i16>) = sqlx::query_as(
        "SELECT mutation.status, mutation.last_error_code, idempotency.state,
            idempotency.response_status
         FROM calendar_mutations AS mutation
         INNER JOIN idempotency_records AS idempotency
            ON idempotency.id = mutation.idempotency_record_id
         WHERE mutation.schedule_entry_id = $1",
    )
    .bind(schedule.id)
    .fetch_one(&pool)
    .await
    .expect("terminal mutation state should load");
    assert_eq!(mutation_state.0, "failed");
    assert_eq!(
        mutation_state.1.as_deref(),
        Some("calendar.destination_unavailable")
    );
    assert_eq!(mutation_state.2, "failed");
    assert_eq!(mutation_state.3, Some(409));
    assert!(
        database
            .claim_schedule_calendar_mutations("disabled-calendar-worker", 25)
            .await
            .expect("claim should remain healthy")
            .iter()
            .all(|mutation| mutation.schedule_entry_id != schedule.id)
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test proves expired attempt exhaustion, terminal idempotency, sanitized account visibility, and claim exclusion in one regression."
)]
async fn expired_calendar_mutation_at_attempt_limit_is_terminal_before_reclaim() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let user_id = provisioned.profile.id;
    let account_id = Uuid::now_v7();
    let calendar_id = Uuid::now_v7();
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::query(
        "INSERT INTO calendar_accounts (
            id, user_id, provider, provider_subject, email, status, granted_scopes,
            refresh_token_ciphertext, refresh_token_nonce, encryption_key_version
        ) VALUES ($1, $2, 'google', $3, $4, 'active', $5, $6, $7, 1)",
    )
    .bind(account_id)
    .bind(user_id)
    .bind(format!("exhausted-calendar-{user_id}"))
    .bind(format!("exhausted-{user_id}@example.test"))
    .bind(vec![
        "https://www.googleapis.com/auth/calendar.events".to_owned(),
    ])
    .bind(vec![7_u8; 32])
    .bind(vec![8_u8; 24])
    .execute(&pool)
    .await
    .expect("calendar account should persist");
    sqlx::query(
        "INSERT INTO calendars (
            id, account_id, provider_calendar_id, name, time_zone, access_role,
            is_primary, provider_selected, sync_enabled
        ) VALUES ($1, $2, 'primary', '기본 캘린더', 'Asia/Seoul', 'owner', TRUE, TRUE, TRUE)",
    )
    .bind(calendar_id)
    .bind(account_id)
    .execute(&pool)
    .await
    .expect("calendar should persist");
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    let schedule = database
        .create_schedule_entry_with_calendar_outbox(
            &NewScheduleEntry {
                id: Uuid::now_v7(),
                user_id,
                title: "외부 오류에 노출하면 안 되는 일정".to_owned(),
                notes: Some("민감한 일정 메모".to_owned()),
                starts_at: now + TimeDuration::days(1),
                ends_at: now + TimeDuration::days(1) + TimeDuration::hours(1),
                time_zone: "Asia/Seoul".to_owned(),
            },
            &PrimaryCalendarMutationTarget {
                account_id,
                calendar_id,
                provider_calendar_id: "primary".to_owned(),
                time_zone: "Asia/Seoul".to_owned(),
            },
        )
        .await
        .expect("schedule mutation should queue");
    let mutation_id: Uuid =
        sqlx::query_scalar("SELECT id FROM calendar_mutations WHERE schedule_entry_id = $1")
            .bind(schedule.id)
            .fetch_one(&pool)
            .await
            .expect("queued mutation should load");
    sqlx::query(
        "UPDATE calendar_mutations
         SET status = 'sending', attempt_count = 8, lease_owner = 'crashed-calendar-worker',
             lease_expires_at = NOW() - INTERVAL '1 second', last_error_code = NULL
         WHERE id = $1",
    )
    .bind(mutation_id)
    .execute(&pool)
    .await
    .expect("expired final-attempt lease should persist");

    let claimed = database
        .claim_schedule_calendar_mutations("replacement-calendar-worker", 25)
        .await
        .expect("claim should terminalize exhausted leases first");
    assert!(
        claimed.iter().all(|mutation| mutation.id != mutation_id),
        "attempt nine must never be returned for provider dispatch"
    );
    let terminal_state = sqlx::query_as::<_, ExhaustedCalendarMutationRow>(
        "SELECT mutation.status, mutation.attempt_count, mutation.lease_owner,
            mutation.lease_expires_at, mutation.next_attempt_at, mutation.last_error_code,
            idempotency.state AS idempotency_state, idempotency.response_status,
            idempotency.locked_until,
            idempotency.response_body
         FROM calendar_mutations AS mutation
         INNER JOIN idempotency_records AS idempotency
            ON idempotency.id = mutation.idempotency_record_id
         WHERE mutation.id = $1",
    )
    .bind(mutation_id)
    .fetch_one(&pool)
    .await
    .expect("terminal mutation and idempotency state should load");
    assert_eq!(terminal_state.status, "failed");
    assert_eq!(
        terminal_state.attempt_count, 8,
        "terminalization must not create attempt nine"
    );
    assert!(terminal_state.lease_owner.is_none());
    assert!(terminal_state.lease_expires_at.is_none());
    assert!(terminal_state.next_attempt_at.is_none());
    assert_eq!(
        terminal_state.last_error_code.as_deref(),
        Some("calendar.provider_unavailable")
    );
    assert_eq!(terminal_state.idempotency_state, "failed");
    assert_eq!(terminal_state.response_status, Some(503));
    assert!(terminal_state.locked_until.is_none());
    assert_eq!(terminal_state.response_body, serde_json::json!({}));
    let account_state: (String, Option<String>) =
        sqlx::query_as("SELECT status, last_error_code FROM calendar_accounts WHERE id = $1")
            .bind(account_id)
            .fetch_one(&pool)
            .await
            .expect("visible calendar account error should load");
    assert_eq!(account_state.0, "active");
    assert_eq!(
        account_state.1.as_deref(),
        Some("calendar.provider_unavailable")
    );

    let reclaimed = database
        .claim_schedule_calendar_mutations("another-calendar-worker", 25)
        .await
        .expect("terminal mutation must remain excluded from claims");
    assert!(reclaimed.iter().all(|mutation| mutation.id != mutation_id));
    assert_eq!(
        sqlx::query_scalar::<_, i32>("SELECT attempt_count FROM calendar_mutations WHERE id = $1",)
            .bind(mutation_id)
            .fetch_one(&pool)
            .await
            .expect("terminal attempt count should load"),
        8
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
async fn disconnect_purges_a_connection_without_revocation_material() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let user_id = provisioned.profile.id;
    let account_id = Uuid::now_v7();
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::query(
        "INSERT INTO calendar_accounts (
            id, user_id, provider, provider_subject, email, status
        ) VALUES ($1, $2, 'google', $3, $4, 'connecting')",
    )
    .bind(account_id)
    .bind(user_id)
    .bind(format!("incomplete-calendar-{user_id}"))
    .bind(format!("incomplete-{user_id}@example.test"))
    .execute(&pool)
    .await
    .expect("incomplete connection should persist");

    let outcome = database
        .disconnect_calendar_account(user_id, 1)
        .await
        .expect("local purge must not require a usable refresh credential");
    assert!(matches!(
        outcome,
        DisconnectCalendarAccountOutcome::Disconnected(None)
    ));
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM calendar_accounts WHERE id = $1")
            .bind(account_id)
            .fetch_one(&pool)
            .await
            .expect("account count should load"),
        0
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies configuration, snapshot retention, lease recovery, completion, retry, and safe history together."
)]
async fn project_webhook_queue_keeps_a_safe_delivery_snapshot() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let personal = database
        .workspaces_for_user(provisioned.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            workspace_id: personal.id,
            title: "Webhook 검증".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            project_id: project.id,
            provider: WebhookProvider::Discord,
            destination: encrypted_test_destination(11),
            destination_hint: "Discord 채널".to_owned(),
            mention_directory: GoogleChatMentionDirectory::default(),
            events: vec!["task.created".to_owned(), "task.updated".to_owned()],
        })
        .await
        .expect("webhook should persist");
    for event_type in ["task.created", "task.updated"] {
        assert_eq!(
            database
                .queue_project_webhook_event(
                    provisioned.profile.id,
                    project.id,
                    event_type,
                    &serde_json::json!({ "event": event_type }),
                )
                .await
                .expect("event should queue"),
            1
        );
    }
    assert!(
        database
            .delete_project_webhook(
                provisioned.profile.id,
                project.id,
                webhook.id,
                webhook.version,
            )
            .await
            .expect("webhook should delete")
    );

    let first_worker = "webhook-snapshot-worker-1";
    let claimed = database
        .claim_webhook_deliveries(first_worker, 10)
        .await
        .expect("snapshotted deliveries should remain claimable");
    assert_eq!(claimed.len(), 2);
    assert!(claimed.iter().all(|delivery| {
        delivery.provider == "discord"
            && delivery.destination_ciphertext == [11; 48]
            && delivery.destination_nonce == [12; 24]
    }));
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::query(
        "UPDATE webhook_deliveries SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
    )
    .bind(claimed[0].id)
    .execute(&pool)
    .await
    .expect("simulated crashed worker lease should expire");
    let recovered = database
        .claim_webhook_deliveries("webhook-snapshot-worker-2", 10)
        .await
        .expect("expired delivery should be recovered");
    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].id, claimed[0].id);
    assert_eq!(recovered[0].attempt_count, claimed[0].attempt_count + 1);
    assert!(
        !database
            .complete_webhook_delivery(claimed[0].id, first_worker, claimed[0].attempt_count, 204,)
            .await
            .expect("stale worker completion should be ignored")
    );
    assert!(
        !database
            .fail_webhook_delivery(
                claimed[0].id,
                first_worker,
                claimed[0].attempt_count,
                None,
                "webhook.destination_unavailable",
            )
            .await
            .expect("stale worker failure should be ignored")
    );
    assert!(
        database
            .complete_webhook_delivery(
                recovered[0].id,
                "webhook-snapshot-worker-2",
                recovered[0].attempt_count,
                204,
            )
            .await
            .expect("lease owner should complete recovered delivery")
    );
    assert!(
        database
            .fail_webhook_delivery(
                claimed[1].id,
                first_worker,
                claimed[1].attempt_count,
                Some(503),
                "webhook.destination_rejected",
            )
            .await
            .expect("failed delivery should enter retry wait")
    );
    let history = database
        .webhook_delivery_history(provisioned.profile.id, project.id)
        .await
        .expect("delivery history should load");
    assert_eq!(history.len(), 2);
    assert!(
        history
            .iter()
            .any(|delivery| delivery.status == "delivered")
    );
    assert!(history.iter().any(|delivery| {
        delivery.status == "retry_wait"
            && delivery.response_code == Some(503)
            && delivery.attempt_count == 1
    }));
    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The test exercises every automatic project webhook mutation through public storage methods and verifies the resulting durable contracts together."
)]
async fn automatic_work_mutations_queue_safe_unique_webhook_deliveries() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let user_id = owner.profile.id;
    let personal = database
        .workspaces_for_user(user_id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id,
            workspace_id: personal.id,
            title: "자동 웹훅 검증".to_owned(),
            objective: Some("외부에 노출되면 안 되는 프로젝트 설명".to_owned()),
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id,
            project_id: project.id,
            provider: WebhookProvider::Discord,
            destination: encrypted_test_destination(13),
            destination_hint: "Discord 채널".to_owned(),
            mention_directory: GoogleChatMentionDirectory::default(),
            events: vec![
                "project.updated".to_owned(),
                "task.created".to_owned(),
                "task.updated".to_owned(),
                "task.completed".to_owned(),
                "task.restored".to_owned(),
                "task.deleted".to_owned(),
            ],
        })
        .await
        .expect("automatic event webhook should persist");

    database
        .update_project(&ProjectUpdate {
            id: project.id,
            user_id,
            title: "자동 웹훅 검증 수정".to_owned(),
            objective: Some("외부에 노출되면 안 되는 수정 설명".to_owned()),
            status: ProjectStatus::Active,
            management_mode: None,
            reporting_enabled: None,
            stale_threshold_days: None,
            risk_level: 1,
            next_action: Some("자동 이벤트 확인".to_owned()),
            due_at: None,
            expected_version: project.version,
        })
        .await
        .expect("project update should succeed")
        .expect("current project should update");
    let created_task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "자동 이벤트 할 일".to_owned(),
            notes: Some("외부에 노출되면 안 되는 할 일 메모".to_owned()),
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("linked task should persist");
    let updated_task = database
        .update_task(&TaskUpdate {
            id: created_task.id,
            user_id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "자동 이벤트 할 일 수정".to_owned(),
            notes: Some(
                "담당자: 김경주\n\n1. 요청 내용을 확인한다.\n2. 처리 결과를 공유한다.".to_owned(),
            ),
            assignee_name: Some("김경주".to_owned()),
            status: TaskStatus::Open,
            priority: 2,
            due_at: None,
            expected_version: created_task.version,
        })
        .await
        .expect("task update should succeed")
        .expect("current task should update");
    assert_eq!(updated_task.assignee_name.as_deref(), Some("김경주"));
    assert!(
        updated_task
            .notes
            .as_deref()
            .is_some_and(|notes| notes.contains('\n'))
    );
    let completed_task = database
        .complete_task(user_id, updated_task.id, updated_task.version)
        .await
        .expect("task completion should succeed")
        .expect("open task should complete");
    let restored_task = database
        .update_task(&TaskUpdate {
            id: completed_task.id,
            user_id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: completed_task.title.clone(),
            notes: completed_task.notes.clone(),
            assignee_name: completed_task.assignee_name.clone(),
            status: TaskStatus::Open,
            priority: completed_task.priority,
            due_at: completed_task.due_at,
            expected_version: completed_task.version,
        })
        .await
        .expect("task restore should succeed")
        .expect("completed task should restore");
    assert_eq!(
        database
            .delete_task(user_id, restored_task.id, restored_task.version)
            .await
            .expect("task deletion should succeed"),
        DeleteTaskOutcome::Deleted
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let deliveries = sqlx::query_as::<_, AutomaticWebhookDeliveryRow>(
        "SELECT id, user_id, project_id, webhook_id, provider, destination_ciphertext,
            destination_nonce, event_type, payload,
            status, attempt_count, lease_owner, lease_expires_at
         FROM webhook_deliveries
         WHERE user_id = $1 AND project_id = $2 AND webhook_id = $3",
    )
    .bind(user_id)
    .bind(project.id)
    .bind(webhook.id)
    .fetch_all(&pool)
    .await
    .expect("automatic webhook deliveries should load");
    let expected_events = [
        ("project.updated", project.id),
        ("task.created", created_task.id),
        ("task.updated", created_task.id),
        ("task.completed", created_task.id),
        ("task.restored", created_task.id),
        ("task.deleted", created_task.id),
    ];
    assert_eq!(deliveries.len(), expected_events.len());
    for (event_type, entity_id) in expected_events {
        let matching = deliveries
            .iter()
            .filter(|delivery| delivery.event_type == event_type)
            .collect::<Vec<_>>();
        assert_eq!(matching.len(), 1, "each mutation must queue exactly once");
        assert_automatic_webhook_delivery(
            matching[0],
            user_id,
            project.id,
            webhook.id,
            event_type,
            entity_id,
        );
    }
    assert!(deliveries.iter().all(|delivery| {
        let payload = delivery.payload.to_string();
        !payload.contains("ciphertext")
            && !payload.contains("nonce")
            && !payload.contains("authorization")
    }));

    // The worker sends this immutable delivery ID as both X-Jimin-Delivery
    // and Idempotency-Key, so one logical mutation must have one unique ID.
    let idempotency_keys = deliveries
        .iter()
        .map(|delivery| delivery.id)
        .collect::<HashSet<_>>();
    assert_eq!(idempotency_keys.len(), expected_events.len());
    assert!(
        database
            .webhook_delivery_history(other.profile.id, project.id)
            .await
            .expect("foreign history query should remain safe")
            .is_empty()
    );

    sqlx::query("DELETE FROM webhook_deliveries WHERE webhook_id = $1")
        .bind(webhook.id)
        .execute(&pool)
        .await
        .expect("automatic webhook delivery fixtures should clean up");

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The test verifies destination and mention-directory replacement, delivery snapshots, ownership, and version isolation as one update contract."
)]
async fn project_webhook_update_preserves_secrets_and_queued_mention_snapshots() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let personal = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            title: "웹훅 수정".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: project.id,
            provider: WebhookProvider::GoogleChat,
            destination: encrypted_test_destination(15),
            destination_hint: "Google Chat 공간".to_owned(),
            mention_directory: GoogleChatMentionDirectory {
                users: [("홍길동".to_owned(), "users/12345".to_owned())]
                    .into_iter()
                    .collect(),
            },
            events: vec!["task.created".to_owned()],
        })
        .await
        .expect("webhook should persist");
    assert_eq!(
        database
            .queue_project_webhook_event(
                owner.profile.id,
                project.id,
                "task.created",
                &serde_json::json!({ "message": "@홍길동 확인해 주세요." }),
            )
            .await
            .expect("delivery should queue with the current mention directory"),
        1
    );
    assert!(
        database
            .update_project_webhook(&ProjectWebhookUpdate {
                id: webhook.id,
                user_id: other.profile.id,
                project_id: project.id,
                provider: WebhookProvider::GoogleChat,
                destination: WebhookDestinationUpdate::Keep,
                mention_directory: WebhookMentionDirectoryUpdate::Keep,
                events: webhook.events.clone(),
                enabled: true,
                expected_version: webhook.version,
            })
            .await
            .expect("foreign update should remain safe")
            .is_none()
    );
    assert!(matches!(
        database
            .update_project_webhook(&ProjectWebhookUpdate {
                id: webhook.id,
                user_id: owner.profile.id,
                project_id: project.id,
                provider: WebhookProvider::GoogleChat,
                destination: WebhookDestinationUpdate::Keep,
                mention_directory: WebhookMentionDirectoryUpdate::Keep,
                events: vec!["task.created".to_owned(), "task.created".to_owned()],
                enabled: true,
                expected_version: webhook.version,
            })
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    let kept = database
        .update_project_webhook(&ProjectWebhookUpdate {
            id: webhook.id,
            user_id: owner.profile.id,
            project_id: project.id,
            provider: WebhookProvider::GoogleChat,
            destination: WebhookDestinationUpdate::Replace {
                provider: WebhookProvider::GoogleChat,
                secret: encrypted_test_destination(21),
                hint: "Google Chat 공간".to_owned(),
            },
            mention_directory: WebhookMentionDirectoryUpdate::Replace(GoogleChatMentionDirectory {
                users: [("김개발".to_owned(), "users/67890".to_owned())]
                    .into_iter()
                    .collect(),
            }),
            events: vec!["task.updated".to_owned()],
            enabled: false,
            expected_version: webhook.version,
        })
        .await
        .expect("webhook update should succeed")
        .expect("current webhook should update");
    assert!(!kept.enabled);
    assert!(kept.version > webhook.version);
    assert_eq!(
        kept.mention_directory
            .users
            .get("김개발")
            .map(String::as_str),
        Some("users/67890")
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let replaced_destination: (Vec<u8>, Vec<u8>) = sqlx::query_as(
        "SELECT destination_ciphertext, destination_nonce FROM project_webhooks WHERE id = $1",
    )
    .bind(webhook.id)
    .fetch_one(&pool)
    .await
    .expect("replaced destination should load");
    assert_eq!(replaced_destination, (vec![21; 48], vec![22; 24]));
    let queued_directory: serde_json::Value = sqlx::query_scalar(
        "SELECT mention_directory FROM webhook_deliveries WHERE webhook_id = $1",
    )
    .bind(webhook.id)
    .fetch_one(&pool)
    .await
    .expect("queued mention snapshot should load");
    assert_eq!(
        queued_directory,
        serde_json::json!({ "users": { "홍길동": "users/12345" } })
    );

    let preserved = database
        .update_project_webhook(&ProjectWebhookUpdate {
            id: webhook.id,
            user_id: owner.profile.id,
            project_id: project.id,
            provider: WebhookProvider::GoogleChat,
            destination: WebhookDestinationUpdate::Keep,
            mention_directory: WebhookMentionDirectoryUpdate::Keep,
            events: kept.events.clone(),
            enabled: true,
            expected_version: kept.version,
        })
        .await
        .expect("destination-preserving update should succeed")
        .expect("current webhook should update");
    assert!(preserved.enabled);
    let preserved_destination: (Vec<u8>, Vec<u8>) = sqlx::query_as(
        "SELECT destination_ciphertext, destination_nonce FROM project_webhooks WHERE id = $1",
    )
    .bind(webhook.id)
    .fetch_one(&pool)
    .await
    .expect("preserved destination should load");
    assert_eq!(preserved_destination, replaced_destination);
    assert!(
        database
            .update_project_webhook(&ProjectWebhookUpdate {
                id: webhook.id,
                user_id: owner.profile.id,
                project_id: project.id,
                provider: WebhookProvider::GoogleChat,
                destination: WebhookDestinationUpdate::Keep,
                mention_directory: WebhookMentionDirectoryUpdate::Keep,
                events: preserved.events.clone(),
                enabled: preserved.enabled,
                expected_version: kept.version,
            })
            .await
            .expect("stale update should remain safe")
            .is_none()
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The test verifies that an Agent task restoration, webhook action, audit rows, and delivery commit atomically."
)]
async fn agent_task_reopen_and_webhook_message_commit_as_one_batch() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let personal = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            title: "Agent 웹훅 전송".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: project.id,
            provider: WebhookProvider::GoogleChat,
            destination: encrypted_test_destination(31),
            destination_hint: "Google Chat 공간".to_owned(),
            mention_directory: GoogleChatMentionDirectory {
                users: [("조지민".to_owned(), "users/12345".to_owned())]
                    .into_iter()
                    .collect(),
            },
            events: vec!["chat.message".to_owned()],
        })
        .await
        .expect("webhook should persist");
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "#3863 BO 거래내역 권한 오류 수정".to_owned(),
            notes: Some("BO 거래내역 조회 오류를 수정한다.".to_owned()),
            assignee_name: Some("주홍석".to_owned()),
            priority: 2,
            due_at: None,
        })
        .await
        .expect("task should persist");
    let task = database
        .complete_task(owner.profile.id, task.id, task.version)
        .await
        .expect("task completion should succeed")
        .expect("task should be completed");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: owner.profile.id,
            title: Some("Google Chat 전송".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: owner.profile.id,
            conversation_id,
            content: "#3863을 다시 열고 담당자를 지정한 뒤 Google Chat으로 보내 줘".to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "agent-webhook-audit-test";
    let job = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("agent job should claim")
        .expect("queued job should exist");
    assert_eq!(job.id, queued.job_id);
    assert!(
        database
            .start_agent_job(
                job.id,
                runner_id,
                "thread-agent-webhook-audit",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    let delivery_id = Uuid::now_v7();
    assert!(
        database
            .complete_agent_job_with_actions(
                job.id,
                runner_id,
                Uuid::now_v7(),
                "할 일을 다시 열어 변경하고 연결된 채널로 메시지 전송을 시작했어요.",
                None,
                &[
                    AgentActionCommand::UpdateTask {
                        id: task.id,
                        project_id: task.project_id,
                        parent_task_id: task.parent_task_id,
                        title: task.title.clone(),
                        notes: Some(
                            "BO 거래내역 조회 오류를 수정한다.\n아직도 권한 없다고 뜨잖아요 확인 제대로 안해요?"
                                .to_owned(),
                        ),
                        assignee_name: Some("주홍석".to_owned()),
                        priority: task.priority,
                        due_at: task.due_at,
                        status: TaskStatus::Open,
                        expected_status: TaskStatus::Completed,
                        expected_version: task.version,
                    },
                    AgentActionCommand::SendWebhookMessage {
                        id: delivery_id,
                        project_id: project.id,
                        webhook_id: webhook.id,
                        message: "#3863 아직도 권한 없다고 뜨잖아요 확인 제대로 안해요?"
                            .to_owned(),
                    },
                ],
            )
            .await
            .expect("Agent webhook action should commit")
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let job_audit: (String, i16, Option<String>, Option<Uuid>) = sqlx::query_as(
        "SELECT state, executed_action_count, executed_action_type, executed_entity_id
         FROM agent_jobs WHERE id = $1",
    )
    .bind(job.id)
    .fetch_one(&pool)
    .await
    .expect("job action audit should load");
    assert_eq!(job_audit, ("completed".to_owned(), 2, None, None));
    let ordered_audit: Vec<(i16, String, Uuid)> = sqlx::query_as(
        "SELECT action_index, action_type, entity_id
         FROM agent_job_action_executions WHERE job_id = $1 ORDER BY action_index",
    )
    .bind(job.id)
    .fetch_all(&pool)
    .await
    .expect("ordered Agent action audit should load");
    assert_eq!(
        ordered_audit,
        vec![
            (0, "update_task".to_owned(), task.id),
            (1, "send_webhook_message".to_owned(), delivery_id),
        ]
    );
    let reopened = database
        .open_tasks_for_user(owner.profile.id)
        .await
        .expect("reopened task should load")
        .into_iter()
        .find(|candidate| candidate.id == task.id)
        .expect("task should be open again");
    assert_eq!(reopened.assignee_name.as_deref(), Some("주홍석"));
    assert!(
        reopened
            .notes
            .as_deref()
            .is_some_and(|notes| notes.contains("권한 없다고"))
    );
    let delivery: (String, String, serde_json::Value) =
        sqlx::query_as("SELECT status, event_type, payload FROM webhook_deliveries WHERE id = $1")
            .bind(delivery_id)
            .fetch_one(&pool)
            .await
            .expect("queued Agent webhook delivery should load");
    assert_eq!(delivery.0, "queued");
    assert_eq!(delivery.1, "chat.message");
    assert_eq!(
        delivery.2["message"],
        serde_json::Value::String(
            "#3863 아직도 권한 없다고 뜨잖아요 확인 제대로 안해요?".to_owned()
        )
    );
    let mention_snapshot: serde_json::Value =
        sqlx::query_scalar("SELECT mention_directory FROM webhook_deliveries WHERE id = $1")
            .bind(delivery_id)
            .fetch_one(&pool)
            .await
            .expect("queued Agent webhook mention directory should load");
    assert_eq!(
        mention_snapshot,
        serde_json::json!({
            "users": { "조지민": "users/12345" }
        })
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The test verifies owner isolation and every retry state transition while retaining one delivery ID."
)]
async fn failed_webhook_delivery_retries_with_the_same_id_idempotently() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let personal = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            title: "웹훅 재전송".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: project.id,
            provider: WebhookProvider::Discord,
            destination: encrypted_test_destination(17),
            destination_hint: "Discord 채널".to_owned(),
            mention_directory: GoogleChatMentionDirectory::default(),
            events: vec!["webhook.test".to_owned()],
        })
        .await
        .expect("webhook should persist");
    let delivery_id = database
        .queue_webhook_test(
            owner.profile.id,
            project.id,
            webhook.id,
            &serde_json::json!({"event": "webhook.test"}),
        )
        .await
        .expect("test delivery should queue")
        .expect("enabled webhook should produce a delivery");
    assert_eq!(
        database
            .retry_webhook_delivery(owner.profile.id, project.id, delivery_id)
            .await
            .expect("queued retry should remain safe"),
        RetryWebhookDeliveryOutcome::AlreadyQueued
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::query(
        "UPDATE webhook_deliveries SET status = 'failed', attempt_count = 5, response_code = 503, last_error_code = 'webhook.destination_rejected' WHERE id = $1",
    )
    .bind(delivery_id)
    .execute(&pool)
    .await
    .expect("terminal failure fixture should persist");
    assert_eq!(
        database
            .retry_webhook_delivery(other.profile.id, project.id, delivery_id)
            .await
            .expect("foreign retry should remain safe"),
        RetryWebhookDeliveryOutcome::Conflict
    );
    assert_eq!(
        database
            .retry_webhook_delivery(owner.profile.id, project.id, delivery_id)
            .await
            .expect("failed delivery should requeue"),
        RetryWebhookDeliveryOutcome::Queued
    );
    let queued: (Uuid, String, i32, Option<i32>, Option<String>) = sqlx::query_as(
        "SELECT id, status, attempt_count, response_code, last_error_code FROM webhook_deliveries WHERE id = $1",
    )
    .bind(delivery_id)
    .fetch_one(&pool)
    .await
    .expect("requeued delivery should load");
    assert_eq!(queued, (delivery_id, "queued".to_owned(), 0, None, None));
    assert_eq!(
        database
            .retry_webhook_delivery(owner.profile.id, project.id, delivery_id)
            .await
            .expect("replayed manual retry should remain safe"),
        RetryWebhookDeliveryOutcome::AlreadyQueued
    );
    let retry_worker = "webhook-manual-retry-worker";
    sqlx::query(
        "UPDATE webhook_deliveries SET status = 'sending', attempt_count = 1, lease_owner = $2, lease_expires_at = NOW() + INTERVAL '30 seconds' WHERE id = $1",
    )
        .bind(delivery_id)
        .bind(retry_worker)
        .execute(&pool)
        .await
        .expect("sending fixture should persist");
    assert_eq!(
        database
            .retry_webhook_delivery(owner.profile.id, project.id, delivery_id)
            .await
            .expect("sending retry should remain safe"),
        RetryWebhookDeliveryOutcome::Conflict
    );
    assert!(
        database
            .complete_webhook_delivery(delivery_id, retry_worker, 1, 204)
            .await
            .expect("delivery should complete")
    );
    assert_eq!(
        database
            .retry_webhook_delivery(owner.profile.id, project.id, delivery_id)
            .await
            .expect("delivered retry should remain safe"),
        RetryWebhookDeliveryOutcome::Conflict
    );
    sqlx::query("DELETE FROM webhook_deliveries WHERE id = $1")
        .bind(delivery_id)
        .execute(&pool)
        .await
        .expect("test delivery cleanup should succeed");

    pool.close().await;
    database.close().await;
}

#[tokio::test]
async fn baseline_migration_and_schema_version_are_consistent() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };

    let database_url = SecretString::from(database_url);
    let database = Database::connect_lazy(&database_url, 1, Duration::from_secs(2))
        .expect("test database URL should be valid");

    database
        .migrate()
        .await
        .expect("baseline migration should succeed");

    assert_eq!(
        database.readiness(EXPECTED_SCHEMA_VERSION).await,
        Readiness::Ready {
            schema_version: EXPECTED_SCHEMA_VERSION,
        }
    );
    assert!(matches!(
        database.readiness(EXPECTED_SCHEMA_VERSION + 1).await,
        Readiness::SchemaMismatch { .. }
    ));

    database.close().await;
}

#[tokio::test]
async fn agent_model_catalog_and_user_selection_round_trip() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("model preference migration should succeed");

    let user_id = Uuid::now_v7();
    database
        .provision_login(&provision_login_command(user_id, Uuid::now_v7()))
        .await
        .expect("model preference owner should exist");
    let models = vec![
        AgentModelCatalogEntry {
            id: "provider-default".to_owned(),
            display_name: "Provider Default".to_owned(),
            description: "Default fixture model".to_owned(),
            is_default: true,
            default_reasoning_effort: "medium".to_owned(),
            supported_reasoning_efforts: vec![
                AgentReasoningEffort {
                    id: "low".to_owned(),
                    description: "Fast".to_owned(),
                },
                AgentReasoningEffort {
                    id: "medium".to_owned(),
                    description: "Balanced".to_owned(),
                },
            ],
        },
        AgentModelCatalogEntry {
            id: "provider-fast".to_owned(),
            display_name: "Provider Fast".to_owned(),
            description: "Fast fixture model".to_owned(),
            is_default: false,
            default_reasoning_effort: "low".to_owned(),
            supported_reasoning_efforts: vec![AgentReasoningEffort {
                id: "low".to_owned(),
                description: "Fast".to_owned(),
            }],
        },
    ];
    database
        .replace_agent_model_catalog(&models)
        .await
        .expect("runtime model catalog should persist");

    let initial = database
        .agent_model_settings_for_user(user_id)
        .await
        .expect("model settings should load");
    assert_eq!(initial.models, models);
    assert_eq!(initial.selected_model_id, None);
    assert_eq!(initial.selected_reasoning_effort, None);

    let selected = database
        .set_agent_model_for_user(user_id, Some("provider-fast"), Some("low"))
        .await
        .expect("available model should be selectable");
    assert_eq!(selected.selected_model_id.as_deref(), Some("provider-fast"));
    assert_eq!(selected.selected_reasoning_effort.as_deref(), Some("low"));

    let automatic = database
        .set_agent_model_for_user(user_id, None, Some("medium"))
        .await
        .expect("runtime default should be restorable");
    assert_eq!(automatic.selected_model_id, None);
    assert_eq!(
        automatic.selected_reasoning_effort.as_deref(),
        Some("medium")
    );
    let defaults = database
        .set_agent_model_for_user(user_id, None, None)
        .await
        .expect("automatic reasoning should be restorable");
    assert_eq!(defaults.selected_reasoning_effort, None);
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test exercises one complete session lifecycle."
)]
async fn login_provision_is_atomic_and_the_session_guard_is_user_scoped() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };

    let database_url = SecretString::from(database_url);
    let database = Database::connect_lazy(&database_url, 1, Duration::from_secs(2))
        .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("baseline migration should succeed");

    let user_id = Uuid::now_v7();
    let installation_id = Uuid::now_v7();
    let first = provision_login_command(user_id, installation_id);
    let first_session = first.session_id;
    let provisioned = database
        .provision_login(&first)
        .await
        .expect("first login should provision user, device, and session");

    assert_eq!(provisioned.profile.id, user_id);
    assert_eq!(
        provisioned.device.status,
        jimin_storage::auth::DeviceStatus::Active
    );
    assert!(provisioned.sync_cursor >= 2);
    assert!(
        database
            .is_session_active(
                SessionIdentity::new(
                    user_id,
                    first_session,
                    provisioned.device.id,
                    Uuid::now_v7(),
                )
                .expect("guard identity should be valid"),
            )
            .await
            .expect("guard query should succeed")
    );

    let rotation = database
        .rotate_refresh_token(&RotateRefreshToken {
            session_id: first_session,
            presented_verifier: first.refresh_token_verifier.clone(),
            new_refresh_token_id: Uuid::now_v7(),
            new_refresh_token_verifier: vec![22; 32],
            new_refresh_token_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            request_id: Uuid::now_v7(),
        })
        .await
        .expect("active refresh token should rotate");
    assert!(matches!(rotation, RefreshRotation::Rotated(_)));

    let replay = database
        .rotate_refresh_token(&RotateRefreshToken {
            session_id: first_session,
            presented_verifier: first.refresh_token_verifier.clone(),
            new_refresh_token_id: Uuid::now_v7(),
            new_refresh_token_verifier: vec![33; 32],
            new_refresh_token_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            request_id: Uuid::now_v7(),
        })
        .await
        .expect("rotated token replay should be handled safely");
    assert_eq!(replay, RefreshRotation::Reused);
    assert!(
        !database
            .is_session_active(
                SessionIdentity::new(
                    user_id,
                    first_session,
                    provisioned.device.id,
                    Uuid::now_v7(),
                )
                .expect("guard identity should be valid"),
            )
            .await
            .expect("guard query should succeed")
    );

    let mut expired_login = provision_login_command(Uuid::now_v7(), Uuid::now_v7());
    let expired_at = OffsetDateTime::now_utc() - TimeDuration::days(1);
    expired_login.session_expires_at = expired_at;
    expired_login.refresh_token_expires_at = expired_at;
    let expired_session_id = expired_login.session_id;
    let expired_refresh_verifier = expired_login.refresh_token_verifier.clone();
    database
        .provision_login(&expired_login)
        .await
        .expect("expired login fixture should persist for rejection coverage");
    let expired_refresh = database
        .rotate_refresh_token(&RotateRefreshToken {
            session_id: expired_session_id,
            presented_verifier: expired_refresh_verifier,
            new_refresh_token_id: Uuid::now_v7(),
            new_refresh_token_verifier: vec![44; 32],
            new_refresh_token_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            request_id: Uuid::now_v7(),
        })
        .await
        .expect("expired refresh token should be rejected safely");
    assert_eq!(expired_refresh, RefreshRotation::Rejected);

    let second = provision_login_command(user_id, installation_id);
    let reprovisioned = database
        .provision_login(&second)
        .await
        .expect("same owner/device should re-register safely");

    assert_eq!(reprovisioned.profile.id, provisioned.profile.id);
    assert_eq!(reprovisioned.device.id, provisioned.device.id);
    assert!(reprovisioned.profile.version > provisioned.profile.version);
    assert!(reprovisioned.device.version > provisioned.device.version);
    assert!(
        !database
            .is_session_active(
                SessionIdentity::new(
                    Uuid::now_v7(),
                    first_session,
                    provisioned.device.id,
                    Uuid::now_v7(),
                )
                .expect("guard identity should be valid"),
            )
            .await
            .expect("guard query should succeed")
    );

    database.close().await;
}

#[tokio::test]
async fn pairing_consumes_one_short_lived_token_into_one_device_session() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };

    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("pairing migration should succeed");

    let pairing_id = Uuid::now_v7();
    let pairing_verifier = vec![71; 32];
    let created = database
        .create_device_pairing(&CreateDevicePairing {
            owner_user_id: Uuid::now_v7(),
            pairing_id,
            token_verifier: pairing_verifier.clone(),
            expires_at: OffsetDateTime::now_utc() + TimeDuration::minutes(10),
        })
        .await
        .expect("trusted server should create pairing");
    assert_eq!(created.pairing_id, pairing_id);

    let session_id = Uuid::now_v7();
    let device = DeviceRegistration::new(
        Uuid::now_v7(),
        ClientPlatform::Android,
        "M1 integration test Android",
        "0.1.0-test",
        Some("test-os".to_owned()),
    )
    .expect("test device should be valid");
    let consumed = database
        .consume_device_pairing(&ConsumeDevicePairing {
            pairing_id,
            token_verifier: pairing_verifier.clone(),
            device,
            session_id,
            family_id: Uuid::now_v7(),
            refresh_token_id: Uuid::now_v7(),
            refresh_token_verifier: vec![72; 32],
            session_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            refresh_token_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            request_id: Uuid::now_v7(),
        })
        .await
        .expect("valid pairing should consume safely");
    let PairingConsumption::Consumed(session) = consumed else {
        panic!("valid token should issue a session");
    };
    assert_eq!(session.profile.email, None);
    assert_eq!(session.device.platform, ClientPlatform::Android);
    assert!(
        database
            .is_session_active(
                SessionIdentity::new(
                    session.profile.id,
                    session_id,
                    session.device.id,
                    Uuid::now_v7(),
                )
                .expect("guard identity should be valid"),
            )
            .await
            .expect("guard query should succeed")
    );

    let replay = database
        .consume_device_pairing(&ConsumeDevicePairing {
            pairing_id,
            token_verifier: pairing_verifier,
            device: DeviceRegistration::new(
                Uuid::now_v7(),
                ClientPlatform::Android,
                "M1 replay Android",
                "0.1.0-test",
                None,
            )
            .expect("test device should be valid"),
            session_id: Uuid::now_v7(),
            family_id: Uuid::now_v7(),
            refresh_token_id: Uuid::now_v7(),
            refresh_token_verifier: vec![73; 32],
            session_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            refresh_token_expires_at: OffsetDateTime::now_utc() + TimeDuration::days(30),
            request_id: Uuid::now_v7(),
        })
        .await
        .expect("consumed token should reject without leaking state");
    assert_eq!(replay, PairingConsumption::Rejected);

    database.close().await;
}

#[tokio::test]
async fn manual_schedules_are_scoped_and_version_checked() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("planning migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let now = OffsetDateTime::now_utc();
    let schedule = database
        .create_schedule_entry(&NewScheduleEntry {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            title: "개인 일정".to_owned(),
            notes: Some("직접 등록한 일정".to_owned()),
            starts_at: now + TimeDuration::hours(1),
            ends_at: now + TimeDuration::hours(2),
            time_zone: "Asia/Seoul".to_owned(),
        })
        .await
        .expect("manual schedule should persist");
    let listed = database
        .schedule_entries_in_range(provisioned.profile.id, now, now + TimeDuration::days(1))
        .await
        .expect("schedule query should succeed");
    assert_eq!(listed, vec![schedule.clone()]);
    let updated_schedule = database
        .update_schedule_entry(&ScheduleEntryUpdate {
            id: schedule.id,
            user_id: provisioned.profile.id,
            title: "수정한 개인 일정".to_owned(),
            notes: Some("시간을 직접 변경함".to_owned()),
            starts_at: now + TimeDuration::hours(2),
            ends_at: now + TimeDuration::hours(3),
            time_zone: "Asia/Seoul".to_owned(),
            expected_version: schedule.version,
        })
        .await
        .expect("manual schedule update should succeed")
        .expect("current manual schedule should update");
    assert_eq!(updated_schedule.title, "수정한 개인 일정");
    assert!(
        database
            .update_schedule_entry(&ScheduleEntryUpdate {
                id: schedule.id,
                user_id: provisioned.profile.id,
                title: "오래된 일정 수정".to_owned(),
                notes: None,
                starts_at: now + TimeDuration::hours(3),
                ends_at: now + TimeDuration::hours(4),
                time_zone: "Asia/Seoul".to_owned(),
                expected_version: schedule.version,
            })
            .await
            .expect("stale schedule update should not fail")
            .is_none()
    );
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The ownership, inheritance, mismatch, compatibility, and explicit-clear invariants share one schedule linkage lifecycle."
)]
async fn manual_schedule_links_inherit_owned_task_project_and_reject_mismatches() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("other fixture owner should exist");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("owner workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "일정 연결 프로젝트".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("linked project should persist");
    let unrelated_project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "다른 프로젝트".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("unrelated project should persist");
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "연결할 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("linked task should persist");
    let foreign_task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: other_owner.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "다른 소유자의 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("foreign task should persist");
    let now = OffsetDateTime::now_utc();
    let input = NewScheduleEntry {
        id: Uuid::now_v7(),
        user_id: owner.profile.id,
        title: "집중 작업".to_owned(),
        notes: None,
        starts_at: now + TimeDuration::hours(1),
        ends_at: now + TimeDuration::hours(2),
        time_zone: "Asia/Seoul".to_owned(),
    };
    let linked = database
        .create_schedule_entry_with_linkage(
            &input,
            ScheduleEntryLinkage {
                project_id: None,
                task_id: Some(task.id),
            },
        )
        .await
        .expect("owned task link should inherit its project");
    assert_eq!(linked.project_id, Some(project.id));
    assert_eq!(linked.task_id, Some(task.id));
    let listed = database
        .schedule_entries_with_linkage_in_range(owner.profile.id, now, now + TimeDuration::days(1))
        .await
        .expect("linked schedules should list");
    assert_eq!(listed, vec![linked.clone()]);

    let update = ScheduleEntryUpdate {
        id: linked.entry.id,
        user_id: owner.profile.id,
        title: linked.entry.title.clone(),
        notes: linked.entry.notes.clone(),
        starts_at: linked.entry.starts_at,
        ends_at: linked.entry.ends_at,
        time_zone: linked.entry.time_zone.clone(),
        expected_version: linked.entry.version,
    };
    assert!(matches!(
        database
            .update_schedule_entry_with_linkage(
                &update,
                Some(ScheduleEntryLinkage {
                    project_id: Some(unrelated_project.id),
                    task_id: Some(task.id),
                }),
            )
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    assert!(matches!(
        database
            .update_schedule_entry_with_linkage(
                &update,
                Some(ScheduleEntryLinkage {
                    project_id: None,
                    task_id: Some(foreign_task.id),
                }),
            )
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    let preserved = database
        .update_schedule_entry(&update)
        .await
        .expect("legacy update should preserve links")
        .expect("current schedule should update");
    let reloaded = database
        .schedule_entry_with_linkage_by_id(owner.profile.id, preserved.id)
        .await
        .expect("schedule should reload")
        .expect("linked schedule should exist");
    assert_eq!(reloaded.project_id, Some(project.id));
    assert_eq!(reloaded.task_id, Some(task.id));

    let cleared = database
        .update_schedule_entry_with_linkage(
            &ScheduleEntryUpdate {
                id: reloaded.entry.id,
                user_id: owner.profile.id,
                title: reloaded.entry.title.clone(),
                notes: reloaded.entry.notes.clone(),
                starts_at: reloaded.entry.starts_at,
                ends_at: reloaded.entry.ends_at,
                time_zone: reloaded.entry.time_zone.clone(),
                expected_version: reloaded.entry.version,
            },
            Some(ScheduleEntryLinkage::default()),
        )
        .await
        .expect("explicit null links should clear")
        .expect("current linked schedule should update");
    assert_eq!(cleared.project_id, None);
    assert_eq!(cleared.task_id, None);

    database.close().await;
}

#[tokio::test]
async fn unconnected_schedule_retries_once_for_manual_and_voice_callers() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let mutation_id = Uuid::now_v7();
    let starts_at = (OffsetDateTime::now_utc() + TimeDuration::days(1))
        .replace_nanosecond(0)
        .expect("whole-second start time");
    let ends_at = starts_at + TimeDuration::hours(1);
    let request = NewScheduleEntry {
        id: mutation_id,
        user_id: owner.profile.id,
        title: "  계약 검토 회의  ".to_owned(),
        notes: Some("  법무 의견 확인  ".to_owned()),
        starts_at,
        ends_at,
        time_zone: "  Asia/Seoul  ".to_owned(),
    };

    let created = database
        .create_schedule_entry(&request)
        .await
        .expect("first unconnected schedule request should persist");
    let replayed = database
        .create_schedule_entry(&request)
        .await
        .expect("an exact manual or voice retry should replay safely");
    assert_eq!(replayed, created);
    assert_eq!(created.id, mutation_id);
    assert_eq!(created.title, "계약 검토 회의");
    assert_eq!(created.notes.as_deref(), Some("법무 의견 확인"));
    assert_eq!(created.time_zone, "Asia/Seoul");

    let mismatched = database
        .create_schedule_entry(&NewScheduleEntry {
            title: "다른 일정".to_owned(),
            ..request
        })
        .await;
    assert!(matches!(mismatched, Err(StorageError::IdentityConflict)));
    let foreign_reuse = database
        .create_schedule_entry(&NewScheduleEntry {
            id: mutation_id,
            user_id: other.profile.id,
            title: "계약 검토 회의".to_owned(),
            notes: Some("법무 의견 확인".to_owned()),
            starts_at,
            ends_at,
            time_zone: "Asia/Seoul".to_owned(),
        })
        .await;
    assert!(matches!(foreign_reuse, Err(StorageError::IdentityConflict)));

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let schedule_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM schedule_entries WHERE id = $1")
            .bind(mutation_id)
            .fetch_one(&pool)
            .await
            .expect("schedule count should load");
    let sync_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sync_changes
         WHERE entity_type = 'schedule_entry' AND entity_id = $1",
    )
    .bind(mutation_id)
    .fetch_one(&pool)
    .await
    .expect("schedule sync count should load");
    assert_eq!(schedule_count, 1);
    assert_eq!(sync_count, 1);

    pool.close().await;
    database.close().await;
}

#[tokio::test]
async fn client_mutation_id_replays_one_voice_task_and_rejects_payload_reuse() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let mutation_id = Uuid::now_v7();
    let due_at = (OffsetDateTime::now_utc() + TimeDuration::days(1))
        .replace_nanosecond(0)
        .expect("whole-second due date");
    let request = NewTask {
        id: mutation_id,
        user_id: owner.profile.id,
        project_id: None,
        parent_task_id: None,
        title: "  계약서 검토  ".to_owned(),
        notes: Some("  법무 의견 반영  ".to_owned()),
        assignee_name: None,
        priority: 1,
        due_at: Some(due_at),
    };

    let created = database
        .create_task_idempotently(&request)
        .await
        .expect("first voice task request should persist");
    let replayed = database
        .create_task_idempotently(&request)
        .await
        .expect("an exact client mutation retry should replay safely");
    assert_eq!(replayed, created);
    assert_eq!(created.id, mutation_id);
    assert_eq!(created.title, "계약서 검토");
    assert_eq!(created.notes.as_deref(), Some("법무 의견 반영"));

    let mismatched = database
        .create_task_idempotently(&NewTask {
            title: "다른 할 일".to_owned(),
            ..request
        })
        .await;
    assert!(matches!(mismatched, Err(StorageError::IdentityConflict)));
    let foreign_reuse = database
        .create_task_idempotently(&NewTask {
            id: mutation_id,
            user_id: other.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "계약서 검토".to_owned(),
            notes: Some("법무 의견 반영".to_owned()),
            assignee_name: None,
            priority: 1,
            due_at: Some(due_at),
        })
        .await;
    assert!(matches!(foreign_reuse, Err(StorageError::IdentityConflict)));

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let task_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM tasks WHERE id = $1")
        .bind(mutation_id)
        .fetch_one(&pool)
        .await
        .expect("task count should load");
    let sync_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'task' AND entity_id = $1",
    )
    .bind(mutation_id)
    .fetch_one(&pool)
    .await
    .expect("task sync count should load");
    assert_eq!(task_count, 1);
    assert_eq!(sync_count, 1);

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The regression test keeps hierarchy validation, project rollup, and completion ordering in one lifecycle."
)]
async fn task_hierarchy_is_one_level_and_parent_completion_waits_for_children() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 2, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("owner workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "계층형 작업 프로젝트".to_owned(),
            objective: Some("큰 작업을 실행 가능한 단계로 나눈다.".to_owned()),
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: Some("하위 작업을 완료한다.".to_owned()),
            due_at: None,
        })
        .await
        .expect("hierarchy project should be created");
    let parent_due_at = OffsetDateTime::now_utc() + TimeDuration::days(14);
    let parent = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "A 작업 완료".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 2,
            due_at: Some(parent_due_at),
        })
        .await
        .expect("parent task should be created");
    let child = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: Some(parent.id),
            title: "A-1 상세 기능 구현".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 2,
            due_at: Some(parent_due_at - TimeDuration::days(7)),
        })
        .await
        .expect("child task should be created");
    assert_eq!(child.parent_task_id, Some(parent.id));
    let project_after_split = database
        .projects_for_workspace(owner.profile.id, workspace.id)
        .await
        .expect("project rollup should load")
        .into_iter()
        .find(|candidate| candidate.id == project.id)
        .expect("hierarchy project should remain visible");
    assert_eq!(project_after_split.open_task_count, 2);
    assert_eq!(project_after_split.total_task_count, 1);
    assert_eq!(project_after_split.completed_task_count, 0);
    assert_eq!(project_after_split.unassigned_task_count, 1);
    assert_eq!(project_after_split.progress_percent, 0);

    let too_late = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: Some(parent.id),
            title: "A-2 늦은 상세 기능".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: Some(parent_due_at + TimeDuration::days(1)),
        })
        .await;
    assert!(matches!(too_late, Err(StorageError::InvalidConfiguration)));
    let too_deep = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: Some(child.id),
            title: "A-1-1 허용하지 않는 단계".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await;
    assert!(matches!(too_deep, Err(StorageError::InvalidConfiguration)));
    assert!(matches!(
        database
            .complete_task(owner.profile.id, parent.id, parent.version)
            .await,
        Err(StorageError::InvalidConfiguration)
    ));

    let child = database
        .complete_task(owner.profile.id, child.id, child.version)
        .await
        .expect("child completion should succeed")
        .expect("child should still be current");
    assert_eq!(child.status, TaskStatus::Completed);
    let project_after_child = database
        .projects_for_workspace(owner.profile.id, workspace.id)
        .await
        .expect("updated project rollup should load")
        .into_iter()
        .find(|candidate| candidate.id == project.id)
        .expect("hierarchy project should remain visible");
    assert_eq!(project_after_child.total_task_count, 1);
    assert_eq!(project_after_child.completed_task_count, 1);
    assert_eq!(project_after_child.progress_percent, 100);
    let parent = database
        .complete_task(owner.profile.id, parent.id, parent.version)
        .await
        .expect("parent completion should succeed after its child")
        .expect("parent should still be current");
    assert_eq!(parent.status, TaskStatus::Completed);

    database.close().await;
}

#[tokio::test]
async fn optional_completion_replies_work_for_every_legacy_task_kind() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    for kind in ["general", "verification", "development"] {
        for note in [
            None,
            Some("  요청 내용을 반영했어요.\n결과를 확인해 주세요.  "),
        ] {
            let task = database
                .create_task_with_work_kind(
                    &NewTask {
                        id: Uuid::now_v7(),
                        user_id: owner.profile.id,
                        project_id: None,
                        parent_task_id: None,
                        title: "선택적 완료 답글".to_owned(),
                        notes: None,
                        assignee_name: None,
                        priority: 1,
                        due_at: None,
                    },
                    kind,
                )
                .await
                .expect("task should persist");
            assert!(
                database
                    .complete_task_with_note(Uuid::now_v7(), task.id, task.version, note)
                    .await
                    .expect("foreign owner should not mutate")
                    .is_none()
            );
            assert!(
                database
                    .complete_task_with_note(owner.profile.id, task.id, task.version + 1, note)
                    .await
                    .expect("stale version should not mutate")
                    .is_none()
            );
            let completed = database
                .complete_task_with_note(owner.profile.id, task.id, task.version, note)
                .await
                .expect("completion should succeed")
                .expect("open task should complete");
            assert_eq!(completed.status, TaskStatus::Completed);
            assert_eq!(completed.work_kind, kind);
            assert_eq!(completed.completion_note.as_deref(), note.map(str::trim));
        }
    }
    database.close().await;
}

#[tokio::test]
async fn tasks_are_scoped_and_emit_current_state() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("planning migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let now = OffsetDateTime::now_utc();

    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "오늘 할 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 3,
            due_at: Some(now + TimeDuration::days(1)),
        })
        .await
        .expect("task should persist");
    assert_eq!(
        database
            .open_tasks_for_user(provisioned.profile.id)
            .await
            .expect("open task query should succeed"),
        vec![task.clone()]
    );
    assert!(
        database
            .home_tasks_for_user(provisioned.profile.id, now + TimeDuration::hours(12))
            .await
            .expect("daily home task query should succeed")
            .is_empty()
    );
    assert_eq!(
        database
            .home_tasks_for_user(provisioned.profile.id, now + TimeDuration::days(2))
            .await
            .expect("later home task query should succeed"),
        vec![task.clone()]
    );
    assert!(
        database
            .deadline_tasks_for_user(provisioned.profile.id, now + TimeDuration::hours(12))
            .await
            .expect("early deadline query should succeed")
            .is_empty()
    );
    assert_eq!(
        database
            .deadline_tasks_for_user(provisioned.profile.id, now + TimeDuration::days(2))
            .await
            .expect("deadline attention query should succeed"),
        vec![task.clone()]
    );
    let completed = database
        .complete_task(provisioned.profile.id, task.id, task.version)
        .await
        .expect("complete should succeed")
        .expect("open task should complete");
    assert_eq!(completed.status, TaskStatus::Completed);
    assert_eq!(
        database
            .completed_tasks_for_user(provisioned.profile.id)
            .await
            .expect("completed task query should succeed"),
        vec![completed.clone()]
    );
    assert!(
        database
            .open_tasks_for_user(provisioned.profile.id)
            .await
            .expect("open task query should succeed")
            .is_empty()
    );
    assert!(
        database
            .complete_task(provisioned.profile.id, task.id, task.version)
            .await
            .expect("stale completion should not fail")
            .is_none()
    );
    database.close().await;
}

#[tokio::test]
async fn task_update_reopens_soft_deletes_and_rejects_stale_versions() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = provision_fixture_owner(&database).await;
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner,
            project_id: None,
            parent_task_id: None,
            title: "다시 열 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("task should persist");
    let completed = database
        .complete_task(owner, task.id, task.version)
        .await
        .expect("complete should succeed")
        .expect("open task should complete");
    let reopened = database
        .update_task(&TaskUpdate {
            id: completed.id,
            user_id: owner,
            project_id: None,
            parent_task_id: None,
            title: "다시 연 일".to_owned(),
            notes: Some("수정 내용".to_owned()),
            assignee_name: None,
            status: TaskStatus::Open,
            priority: 2,
            due_at: None,
            expected_version: completed.version,
        })
        .await
        .expect("reopen should succeed")
        .expect("current task should update");
    assert_eq!(reopened.status, TaskStatus::Open);
    assert!(reopened.completed_at.is_none());
    assert_eq!(completed.created_at, task.created_at);
    assert_eq!(reopened.created_at, task.created_at);
    let open = database
        .open_tasks_for_user(owner)
        .await
        .expect("open tasks should include their original registration times");
    assert_eq!(open[0].created_at, task.created_at);
    assert!(
        database
            .completed_tasks_for_user(owner)
            .await
            .expect("reopened task should leave completion history")
            .is_empty()
    );
    assert!(
        database
            .update_task(&TaskUpdate {
                id: completed.id,
                user_id: owner,
                project_id: None,
                parent_task_id: None,
                title: "오래된 수정".to_owned(),
                notes: None,
                assignee_name: None,
                status: TaskStatus::Cancelled,
                priority: 0,
                due_at: None,
                expected_version: completed.version,
            })
            .await
            .expect("stale update should not fail")
            .is_none()
    );
    let cancelled = database
        .update_task(&TaskUpdate {
            id: reopened.id,
            user_id: owner,
            project_id: None,
            parent_task_id: None,
            title: reopened.title.clone(),
            notes: reopened.notes.clone(),
            assignee_name: None,
            status: TaskStatus::Cancelled,
            priority: reopened.priority,
            due_at: reopened.due_at,
            expected_version: reopened.version,
        })
        .await
        .expect("soft delete should succeed")
        .expect("current task should cancel");
    assert_eq!(cancelled.status, TaskStatus::Cancelled);
    assert_eq!(cancelled.created_at, task.created_at);
    database.close().await;
}

#[tokio::test]
async fn project_update_is_scoped_versioned_and_emits_current_state() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("work migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let personal = database
        .workspaces_for_user(provisioned.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let created = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            workspace_id: personal.id,
            title: "개인 운영체제".to_owned(),
            objective: Some("업무 맥락 정리".to_owned()),
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: Some("프로젝트 수정 기능 만들기".to_owned()),
            due_at: None,
        })
        .await
        .expect("project should persist");
    let due_at = OffsetDateTime::now_utc() + TimeDuration::days(7);
    let updated = database
        .update_project(&ProjectUpdate {
            id: created.id,
            user_id: provisioned.profile.id,
            title: "개인 AI 비서".to_owned(),
            objective: Some("업무 판단과 실행 연결".to_owned()),
            status: ProjectStatus::Paused,
            management_mode: Some(ProjectManagementMode::Operation),
            reporting_enabled: Some(false),
            stale_threshold_days: Some(14),
            risk_level: 2,
            next_action: Some("Webhook 계약 확정".to_owned()),
            due_at: Some(due_at),
            expected_version: created.version,
        })
        .await
        .expect("project update should succeed")
        .expect("matching project should update");
    assert_eq!(updated.title, "개인 AI 비서");
    assert_eq!(updated.status, ProjectStatus::Paused);
    assert_eq!(updated.management_mode, ProjectManagementMode::Operation);
    assert!(!updated.reporting_enabled);
    assert_eq!(updated.stale_threshold_days, 14);
    assert_eq!(updated.weekly_created_task_count, 0);
    assert_eq!(updated.weekly_completed_task_count, 0);
    assert_eq!(updated.backlog_delta, 0);
    assert_eq!(updated.risk_level, 2);
    assert_eq!(
        updated.due_at, None,
        "operation projects do not keep a project-level due date"
    );
    assert!(updated.version > created.version);
    let weekly_report = database
        .weekly_report_for_workspace(provisioned.profile.id, personal.id, None)
        .await
        .expect("weekly report query should succeed");
    assert!(
        weekly_report.projects.is_empty(),
        "projects that disabled reporting stay out of the weekly report"
    );
    assert!(
        database
            .update_project(&ProjectUpdate {
                id: created.id,
                user_id: provisioned.profile.id,
                title: "오래된 수정".to_owned(),
                objective: None,
                status: ProjectStatus::Active,
                management_mode: None,
                reporting_enabled: None,
                stale_threshold_days: None,
                risk_level: 0,
                next_action: None,
                due_at: None,
                expected_version: created.version,
            })
            .await
            .expect("stale project update should not fail")
            .is_none()
    );
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The goal contract verifies ownership, optimistic updates, task-derived progress, risk, next action, and achieved state together."
)]
async fn goal_crud_is_owner_scoped_and_versioned() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("other fixture owner should exist");
    let personal = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            title: "개인 AI 비서".to_owned(),
            objective: Some("업무 판단과 실행 연결".to_owned()),
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let target_at = OffsetDateTime::now_utc() + TimeDuration::days(30);
    let created = database
        .create_goal(&NewGoal {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: Some(personal.id),
            project_id: Some(project.id),
            title: "업무 자동화 범위 확대".to_owned(),
            desired_outcome: "매주 반복 업무 시간을 5시간 줄인다.".to_owned(),
            target_at: Some(target_at),
        })
        .await
        .expect("goal should persist");
    assert_eq!(created.status, GoalStatus::Active);
    assert_eq!(created.project_id, Some(project.id));

    let completed_task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "반복 업무 목록 정리".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("completed task fixture should persist");
    database
        .complete_task(owner.profile.id, completed_task.id, completed_task.version)
        .await
        .expect("task completion should persist")
        .expect("open task should complete");
    let overdue_task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "자동화 후보 구현".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 3,
            due_at: Some(OffsetDateTime::now_utc() - TimeDuration::hours(1)),
        })
        .await
        .expect("overdue task fixture should persist");

    let overview = database
        .goal_overview_for_user(owner.profile.id, created.id, OffsetDateTime::now_utc())
        .await
        .expect("goal overview should load")
        .expect("owned goal should have an overview");
    assert_eq!(overview.progress_percent, 50);
    assert_eq!(overview.total_task_count, 2);
    assert_eq!(overview.completed_task_count, 1);
    assert_eq!(overview.completed_last_seven_days, 1);
    assert_eq!(overview.overdue_task_count, 1);
    assert_eq!(overview.health, GoalHealth::AtRisk);
    assert_eq!(
        overview.next_action.as_ref().map(|action| action.kind),
        Some(GoalNextActionKind::Task)
    );
    assert_eq!(
        overview.next_action.as_ref().and_then(|action| action.id),
        Some(overdue_task.id)
    );

    let listed = database
        .goals_for_user(owner.profile.id)
        .await
        .expect("owner goals should load");
    assert_eq!(listed, vec![created.clone()]);
    assert!(
        database
            .goals_for_user(other_owner.profile.id)
            .await
            .expect("other owner goals should load")
            .is_empty()
    );

    let updated = database
        .update_goal(&GoalUpdate {
            id: created.id,
            user_id: owner.profile.id,
            workspace_id: created.workspace_id,
            project_id: created.project_id,
            title: created.title.clone(),
            desired_outcome: created.desired_outcome.clone(),
            status: GoalStatus::Achieved,
            target_at: created.target_at,
            expected_version: created.version,
        })
        .await
        .expect("goal update should succeed")
        .expect("current version should update");
    assert_eq!(updated.status, GoalStatus::Achieved);
    assert!(updated.version > created.version);
    assert!(
        database
            .update_goal(&GoalUpdate {
                id: updated.id,
                user_id: owner.profile.id,
                workspace_id: updated.workspace_id,
                project_id: updated.project_id,
                title: updated.title.clone(),
                desired_outcome: updated.desired_outcome.clone(),
                status: GoalStatus::Paused,
                target_at: updated.target_at,
                expected_version: created.version,
            })
            .await
            .expect("stale goal update should not fail")
            .is_none()
    );

    let achieved = database
        .goal_overview_for_user(owner.profile.id, updated.id, OffsetDateTime::now_utc())
        .await
        .expect("achieved overview should load")
        .expect("achieved goal should remain queryable");
    assert_eq!(achieved.progress_percent, 100);
    assert_eq!(achieved.health, GoalHealth::Achieved);
    assert!(achieved.next_action.is_none());

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies ownership, concurrency, idempotency, task detachment, and sync tombstones as one deletion contract."
)]
async fn project_and_task_deletions_are_scoped_versioned_and_idempotent() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let personal = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace query should succeed")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            title: "삭제할 프로젝트".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let linked_task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "연결된 할 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("linked task should persist");
    let webhook = database
        .create_project_webhook(&NewProjectWebhook {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: project.id,
            provider: WebhookProvider::Discord,
            destination: encrypted_test_destination(19),
            destination_hint: "Discord 채널".to_owned(),
            mention_directory: GoogleChatMentionDirectory::default(),
            events: vec!["project.deleted".to_owned()],
        })
        .await
        .expect("project deletion webhook should persist");

    assert_eq!(
        database
            .delete_project(other.profile.id, project.id, project.version)
            .await
            .expect("foreign deletion should remain safe"),
        DeleteProjectOutcome::AlreadyAbsent
    );
    assert_eq!(
        database
            .delete_project(owner.profile.id, project.id, project.version + 1)
            .await
            .expect("stale deletion should not fail"),
        DeleteProjectOutcome::VersionConflict
    );
    assert_eq!(
        database
            .delete_project(owner.profile.id, project.id, project.version)
            .await
            .expect("owned project should delete"),
        DeleteProjectOutcome::Deleted
    );
    assert_eq!(
        database
            .delete_project(owner.profile.id, project.id, project.version)
            .await
            .expect("replayed deletion should be safe"),
        DeleteProjectOutcome::AlreadyAbsent
    );
    let detached = database
        .task_for_user(owner.profile.id, linked_task.id)
        .await
        .expect("detached task should load")
        .expect("task should remain after project deletion");
    assert!(detached.project_id.is_none());
    assert_eq!(detached.status, TaskStatus::Open);
    assert!(detached.version > linked_task.version);
    assert!(
        database
            .projects_for_workspace(owner.profile.id, personal.id)
            .await
            .expect("project list should load after deletion")
            .is_empty()
    );

    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "삭제할 할 일".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("task should persist");
    assert_eq!(
        database
            .delete_task(other.profile.id, task.id, task.version)
            .await
            .expect("foreign task deletion should remain safe"),
        DeleteTaskOutcome::AlreadyAbsent
    );
    assert_eq!(
        database
            .delete_task(owner.profile.id, task.id, task.version + 1)
            .await
            .expect("stale task deletion should not fail"),
        DeleteTaskOutcome::VersionConflict
    );
    assert_eq!(
        database
            .delete_task(owner.profile.id, task.id, task.version)
            .await
            .expect("owned task should delete"),
        DeleteTaskOutcome::Deleted
    );
    assert_eq!(
        database
            .delete_task(owner.profile.id, task.id, task.version)
            .await
            .expect("replayed task deletion should be safe"),
        DeleteTaskOutcome::AlreadyDeleted
    );
    let deleted = database
        .task_for_user(owner.profile.id, task.id)
        .await
        .expect("soft-deleted task should load")
        .expect("soft-deleted task should remain stored");
    assert_eq!(deleted.status, TaskStatus::Cancelled);
    assert!(deleted.completed_at.is_none());

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let detached_sync_version: i64 = sqlx::query_scalar(
        "SELECT entity_version FROM sync_changes WHERE user_id = $1 AND entity_type = 'task' AND entity_id = $2 ORDER BY sequence DESC LIMIT 1",
    )
    .bind(owner.profile.id)
    .bind(linked_task.id)
    .fetch_one(&pool)
    .await
    .expect("detached task sync change should exist");
    assert_eq!(detached_sync_version, detached.version);
    let project_operation: String = sqlx::query_scalar(
        "SELECT operation FROM sync_changes WHERE user_id = $1 AND entity_type = 'project' AND entity_id = $2 ORDER BY sequence DESC LIMIT 1",
    )
    .bind(owner.profile.id)
    .bind(project.id)
    .fetch_one(&pool)
    .await
    .expect("project tombstone should exist");
    assert_eq!(project_operation, "delete");
    let delivery_snapshot: (String, String, String, Vec<u8>, Vec<u8>) = sqlx::query_as(
        "SELECT event_type, status, provider, destination_ciphertext, destination_nonce FROM webhook_deliveries WHERE user_id = $1 AND project_id = $2 AND webhook_id = $3 ORDER BY created_at DESC LIMIT 1",
    )
    .bind(owner.profile.id)
    .bind(project.id)
    .bind(webhook.id)
    .fetch_one(&pool)
    .await
    .expect("project deletion delivery snapshot should remain queued");
    assert_eq!(
        delivery_snapshot,
        (
            "project.deleted".to_owned(),
            "queued".to_owned(),
            "discord".to_owned(),
            vec![19; 48],
            vec![20; 24],
        )
    );
    let live_webhook_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM project_webhooks WHERE id = $1")
            .bind(webhook.id)
            .fetch_one(&pool)
            .await
            .expect("live webhook cascade should be queryable");
    assert_eq!(live_webhook_count, 0);
    let deleted_project_history = database
        .webhook_delivery_history(owner.profile.id, project.id)
        .await
        .expect("deleted project delivery history should remain available");
    assert_eq!(deleted_project_history.len(), 1);
    assert_eq!(deleted_project_history[0].event_type, "project.deleted");
    assert!(
        database
            .webhook_delivery_history(other.profile.id, project.id)
            .await
            .expect("foreign history query should remain safe")
            .is_empty()
    );
    sqlx::query(
        "UPDATE webhook_deliveries SET status = 'failed', attempt_count = 5, response_code = 503, last_error_code = 'webhook.destination_rejected' WHERE id = $1",
    )
    .bind(deleted_project_history[0].id)
    .execute(&pool)
    .await
    .expect("deleted project terminal delivery fixture should persist");
    assert_eq!(
        database
            .retry_webhook_delivery(other.profile.id, project.id, deleted_project_history[0].id)
            .await
            .expect("foreign deleted-project retry should remain safe"),
        RetryWebhookDeliveryOutcome::Conflict
    );
    assert_eq!(
        database
            .retry_webhook_delivery(owner.profile.id, project.id, deleted_project_history[0].id)
            .await
            .expect("owner should retry a deleted-project delivery snapshot"),
        RetryWebhookDeliveryOutcome::Queued
    );
    sqlx::query("DELETE FROM webhook_deliveries WHERE user_id = $1 AND project_id = $2")
        .bind(owner.profile.id)
        .bind(project.id)
        .execute(&pool)
        .await
        .expect("test delivery snapshot cleanup should succeed");

    pool.close().await;
    database.close().await;
}

#[tokio::test]
async fn new_home_draft_preserves_history_and_delete_purges_only_the_owned_chat() {
    use jimin_storage::agent::DeleteConversationOutcome as Outcome;

    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .unwrap();
    database.migrate().await.unwrap();
    let fixture_pool = sqlx::PgPool::connect(&database_url).await.unwrap();
    let owner = provision_fixture_owner(&database).await;
    let other_owner = provision_fixture_owner(&database).await;
    let old = database
        .create_conversation(&NewConversation {
            id: Uuid::now_v7(),
            user_id: owner,
            title: Some("이전 대화".into()),
            surface: ConversationSurface::Home,
        })
        .await
        .unwrap();
    let turn = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: owner,
            conversation_id: old.id,
            content: "이전 메시지".into(),
        })
        .await
        .unwrap();
    let new = database
        .create_home_draft_preserving_history(&NewConversation {
            id: Uuid::now_v7(),
            user_id: owner,
            title: None,
            surface: ConversationSurface::Home,
        })
        .await
        .unwrap();
    let list = database.active_conversations_for_user(owner).await.unwrap();
    assert!(
        list.iter()
            .any(|it| it.id == new.id && it.surface == ConversationSurface::Home)
    );
    assert!(
        list.iter()
            .any(|it| it.id == old.id && it.surface == ConversationSurface::Chat)
    );
    assert_eq!(
        database
            .delete_conversation_for_user(other_owner, old.id)
            .await
            .unwrap(),
        Outcome::NotFound
    );
    assert_eq!(
        database
            .delete_conversation_for_user(owner, old.id)
            .await
            .unwrap(),
        Outcome::Busy
    );
    sqlx::query("UPDATE agent_jobs SET state = 'completed' WHERE id = $1")
        .bind(turn.job_id)
        .execute(&fixture_pool)
        .await
        .unwrap();
    assert_eq!(
        database
            .delete_conversation_for_user(owner, old.id)
            .await
            .unwrap(),
        Outcome::Deleted
    );
    assert_eq!(
        database
            .delete_conversation_for_user(owner, old.id)
            .await
            .unwrap(),
        Outcome::NotFound
    );
    assert_only_owned_chat_was_purged(&database, &fixture_pool, owner, old.id, new.id).await;
    fixture_pool.close().await;
    database.close().await;
}

async fn assert_only_owned_chat_was_purged(
    database: &Database,
    fixture_pool: &sqlx::PgPool,
    owner: Uuid,
    removed: Uuid,
    retained: Uuid,
) {
    for query in [
        "SELECT count(*) FROM messages WHERE conversation_id = $1",
        "SELECT count(*) FROM agent_jobs WHERE conversation_id = $1",
    ] {
        let count: i64 = sqlx::query_scalar(query)
            .bind(removed)
            .fetch_one(fixture_pool)
            .await
            .unwrap();
        assert_eq!(count, 0);
    }
    assert!(
        database
            .sync_changes_for_user(owner, 0, 100)
            .await
            .unwrap()
            .items
            .iter()
            .any(|change| change.entity_id == removed && change.operation == "delete")
    );
    let list = database.active_conversations_for_user(owner).await.unwrap();
    assert_eq!(
        list.into_iter().map(|it| it.id).collect::<Vec<_>>(),
        [retained]
    );
}

#[tokio::test]
async fn a_new_home_conversation_replaces_the_previous_home_across_devices() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("conversation surface migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let chat = database
        .create_conversation(&NewConversation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            title: Some("별도 대화".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("chat conversation should persist");
    let first_home = database
        .create_conversation(&NewConversation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            title: Some("첫 홈 요청".to_owned()),
            surface: ConversationSurface::Home,
        })
        .await
        .expect("first home conversation should persist");
    let latest_home = database
        .create_conversation(&NewConversation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            title: None,
            surface: ConversationSurface::Home,
        })
        .await
        .expect("empty new home conversation should replace the prior home");

    let active = database
        .active_conversations_for_user(owner.profile.id)
        .await
        .expect("another device should load active conversations");
    assert_eq!(active.len(), 2);
    assert!(active.iter().any(|conversation| {
        conversation.id == chat.id && conversation.surface == ConversationSurface::Chat
    }));
    assert!(active.iter().any(|conversation| {
        conversation.id == latest_home.id
            && conversation.surface == ConversationSurface::Home
            && conversation.title.is_none()
            && conversation.last_message_at.is_none()
    }));
    assert!(
        !active
            .iter()
            .any(|conversation| conversation.id == first_home.id)
    );
    assert_eq!(
        database
            .archive_conversation_for_user(owner.profile.id, latest_home.id)
            .await
            .expect("the owner should archive the completed home request"),
        ArchiveConversationOutcome::Archived
    );
    assert_eq!(
        database
            .archive_conversation_for_user(owner.profile.id, latest_home.id)
            .await
            .expect("archiving the same request should be idempotent"),
        ArchiveConversationOutcome::AlreadyArchived
    );
    let active = database
        .active_conversations_for_user(owner.profile.id)
        .await
        .expect("archived home requests should leave the active surface");
    assert!(
        active
            .iter()
            .all(|conversation| conversation.id != latest_home.id)
    );

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies one durable agent turn lifecycle and its replay path."
)]
async fn queued_agent_turn_is_leased_and_completed_once() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("agent migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let conversation_id = Uuid::now_v7();
    let client_message_id = Uuid::now_v7();
    let created_conversation = database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: None,
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let replayed_conversation = database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: None,
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("same client conversation should be replayed");
    assert_eq!(replayed_conversation.id, created_conversation.id);
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id,
            user_id: provisioned.profile.id,
            conversation_id,
            content: "오늘 일정을 정리해줘".to_owned(),
        })
        .await
        .expect("turn should queue");
    let titled_conversation = database
        .active_conversations_for_user(provisioned.profile.id)
        .await
        .expect("conversation title should reload")
        .into_iter()
        .find(|conversation| conversation.id == conversation_id)
        .expect("queued conversation should stay active");
    assert_eq!(
        titled_conversation.title.as_deref(),
        Some("오늘 일정을 정리해줘")
    );
    let replayed = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id,
            user_id: provisioned.profile.id,
            conversation_id,
            content: "오늘 일정을 정리해줘".to_owned(),
        })
        .await
        .expect("same client turn should be replayed");
    assert_eq!(replayed.job_id, queued.job_id);
    assert_eq!(replayed.message_id, queued.message_id);
    let runner_id = "integration-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("claim query should succeed")
        .expect("queued job should be claimed");
    assert_eq!(claim.id, queued.job_id);
    assert_eq!(claim.input_content, "오늘 일정을 정리해줘");
    assert!(claim.codex_thread_id.is_none());
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-integration-1",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    let assistant_message_id = Uuid::now_v7();
    assert!(
        database
            .append_agent_response_delta(claim.id, runner_id, assistant_message_id, "오늘 일정은 ",)
            .await
            .expect("first response delta should persist")
    );
    let streaming_messages = database
        .conversation_messages_for_user(provisioned.profile.id, conversation_id)
        .await
        .expect("streaming messages should load")
        .expect("owner should read messages");
    assert_eq!(streaming_messages.len(), 2);
    assert_eq!(
        streaming_messages[1].role,
        ConversationMessageRole::Assistant
    );
    assert_eq!(
        streaming_messages[1].status,
        jimin_storage::agent::ConversationMessageStatus::Streaming
    );
    assert_eq!(streaming_messages[1].content, "오늘 일정은 ");
    assert!(
        database
            .complete_agent_job(
                claim.id,
                runner_id,
                assistant_message_id,
                "오늘 일정은 오후 3시에 하나 있어요.",
                Some(&AssistantPresentation {
                    kind: AssistantPresentationKind::Summary,
                    title: "오늘 일정".to_owned(),
                    items: Vec::new(),
                    layout: AssistantPresentationLayout::default(),
                    sections: Vec::new(),
                    focus_item_id: None,
                }),
            )
            .await
            .expect("job should complete")
    );
    let messages = database
        .conversation_messages_for_user(provisioned.profile.id, conversation_id)
        .await
        .expect("message query should succeed")
        .expect("owner should read messages");
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].role, ConversationMessageRole::User);
    assert_eq!(messages[1].role, ConversationMessageRole::Assistant);
    assert_eq!(messages[1].content, "오늘 일정은 오후 3시에 하나 있어요.");
    assert_eq!(
        messages[1]
            .presentation
            .as_ref()
            .map(|presentation| presentation.title.as_str()),
        Some("오늘 일정")
    );
    assert_eq!(
        database
            .agent_job_for_user(provisioned.profile.id, claim.id)
            .await
            .expect("job query should succeed")
            .expect("owner should read job")
            .state,
        AgentJobState::Completed
    );
    let latest = database
        .latest_agent_job_for_conversation_for_user(provisioned.profile.id, conversation_id)
        .await
        .expect("latest job query should succeed")
        .expect("owner should read the latest conversation job");
    assert_eq!(latest.id, queued.job_id);
    assert_eq!(latest.state, AgentJobState::Completed);
    assert!(
        database
            .claim_next_agent_job(runner_id, Duration::from_secs(30))
            .await
            .expect("claim query should succeed")
            .is_none()
    );

    database.close().await;
}

#[tokio::test]
async fn failed_agent_turn_finalizes_its_streamed_assistant_message() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("agent migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: Some("추가 정보 질문".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            conversation_id,
            content: "내일 미팅 추가".to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "failed-message-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("claim query should succeed")
        .expect("queued job should be claimed");
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-failed-message-1",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    assert!(
        database
            .append_agent_response_delta(
                claim.id,
                runner_id,
                Uuid::now_v7(),
                "시작 시간과 종료 시간을 알려주세요.",
            )
            .await
            .expect("response delta should persist")
    );

    assert!(
        database
            .fail_agent_job(claim.id, runner_id, "agent_invalid_structured_response")
            .await
            .expect("job failure should persist")
    );
    assert_eq!(
        database
            .agent_job_for_user(provisioned.profile.id, queued.job_id)
            .await
            .expect("job query should succeed")
            .expect("owner should read job")
            .state,
        AgentJobState::Failed
    );
    let messages = database
        .conversation_messages_for_user(provisioned.profile.id, conversation_id)
        .await
        .expect("message query should succeed")
        .expect("owner should read messages");
    let assistant = messages
        .iter()
        .find(|message| message.role == ConversationMessageRole::Assistant)
        .expect("streamed assistant message should remain visible");
    assert_eq!(
        assistant.status,
        jimin_storage::agent::ConversationMessageStatus::Failed
    );
    assert_eq!(assistant.content, "시작 시간과 종료 시간을 알려주세요.");
    assert!(assistant.completed_at.is_some());

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies one approval lifecycle and its idempotency."
)]
async fn approved_conversation_action_creates_one_task_and_finalizes_the_job() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("action approval migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: Some("할 일 추가".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let due_at = (OffsetDateTime::now_utc() + TimeDuration::days(1))
        .replace_nanosecond(0)
        .expect("whole-second due date");
    let queued = database
        .enqueue_agent_action_turn(
            &NewAgentTurn {
                job_id: Uuid::now_v7(),
                message_id: Uuid::now_v7(),
                client_message_id: Uuid::now_v7(),
                user_id: provisioned.profile.id,
                conversation_id,
                content: "내일 할 일에 장보기 추가해 줘".to_owned(),
            },
            PendingAgentAction::CreateTask {
                title: "장보기".to_owned(),
                due_at: Some(due_at),
            },
        )
        .await
        .expect("action should wait for approval");
    assert_eq!(queued.state, AgentJobState::WaitingApproval);
    assert!(
        database
            .claim_next_agent_job("integration-agent", Duration::from_secs(30))
            .await
            .expect("waiting approval must not be claimed")
            .is_none()
    );
    let pending = database
        .agent_job_for_user(provisioned.profile.id, queued.job_id)
        .await
        .expect("job should load")
        .expect("owner should read job");
    assert!(matches!(
        pending.pending_action,
        Some(PendingAgentAction::CreateTask { ref title, due_at: Some(stored_due_at) })
            if title == "장보기" && stored_due_at == due_at
    ));
    assert!(
        database
            .resolve_agent_action(
                provisioned.profile.id,
                queued.job_id,
                PendingAgentActionDecision::Approve,
            )
            .await
            .expect("approval should resolve")
    );
    assert!(
        !database
            .resolve_agent_action(
                provisioned.profile.id,
                queued.job_id,
                PendingAgentActionDecision::Approve,
            )
            .await
            .expect("repeat approval should be safe")
    );
    let tasks = database
        .open_tasks_for_user(provisioned.profile.id)
        .await
        .expect("task should be visible");
    assert!(
        tasks
            .iter()
            .any(|task| task.title == "장보기" && task.due_at == Some(due_at))
    );
    let completed = database
        .agent_job_for_user(provisioned.profile.id, queued.job_id)
        .await
        .expect("job should load")
        .expect("owner should read completed job");
    assert_eq!(completed.state, AgentJobState::Completed);
    assert!(completed.pending_action.is_none());
    let messages = database
        .conversation_messages_for_user(provisioned.profile.id, conversation_id)
        .await
        .expect("messages should load")
        .expect("owner should read messages");
    assert!(
        messages
            .iter()
            .any(|message| message.content == "장보기 할 일을 추가했어요.")
    );

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies one complete structured action transaction and its audit trail."
)]
async fn structured_agent_action_and_completion_message_commit_together() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("agent action execution migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: Some("AI 실행".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            conversation_id,
            content: "내일 할 일에 일어나기를 추가해 줘".to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "structured-action-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("claim query should succeed")
        .expect("queued job should be claimed");
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-structured-action",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    let task_id = Uuid::now_v7();
    let due_at = (OffsetDateTime::now_utc() + TimeDuration::days(1))
        .replace_nanosecond(0)
        .expect("whole-second due date");
    assert!(
        database
            .complete_agent_job_with_action(
                claim.id,
                runner_id,
                Uuid::now_v7(),
                "일어나기 할 일을 추가했어요.",
                Some(&AssistantPresentation {
                    kind: AssistantPresentationKind::Summary,
                    title: "할 일을 추가했어요".to_owned(),
                    items: Vec::new(),
                    layout: AssistantPresentationLayout::Stack,
                    sections: Vec::new(),
                    focus_item_id: None,
                }),
                &AgentActionCommand::CreateTask {
                    id: task_id,
                    project_id: None,
                    parent_task_id: None,
                    title: "일어나기".to_owned(),
                    notes: None,
                    assignee_name: None,
                    priority: 1,
                    due_at: Some(due_at),
                },
            )
            .await
            .expect("action and result should commit")
    );

    let tasks = database
        .open_tasks_for_user(provisioned.profile.id)
        .await
        .expect("created task should load");
    assert!(tasks.iter().any(|task| {
        task.id == task_id && task.title == "일어나기" && task.due_at == Some(due_at)
    }));
    let messages = database
        .conversation_messages_for_user(provisioned.profile.id, conversation_id)
        .await
        .expect("messages should load")
        .expect("owner should read messages");
    assert_eq!(
        messages.last().map(|message| message.content.as_str()),
        Some("일어나기 할 일을 추가했어요.")
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let audit: (Option<String>, Option<Uuid>, bool) = sqlx::query_as(
        "SELECT executed_action_type, executed_entity_id, executed_at IS NOT NULL FROM agent_jobs WHERE id = $1",
    )
    .bind(queued.job_id)
    .fetch_one(&pool)
    .await
    .expect("action audit should load");
    assert_eq!(audit.0.as_deref(), Some("create_task"));
    assert_eq!(audit.1, Some(task_id));
    assert!(audit.2);

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies project deletion, task detachment, sync tombstone, and agent audit in one transaction."
)]
async fn structured_agent_project_delete_commits_a_sync_tombstone() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let personal = database
        .workspaces_for_user(provisioned.profile.id)
        .await
        .expect("workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            workspace_id: personal.id,
            title: "비스킷링크".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Completion,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project should persist");
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "연결 일감".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .expect("linked task should persist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: Some("프로젝트 제거".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            conversation_id,
            content: "개인 프로젝트에서 비스킷링크 프로젝트 제거해".to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "project-delete-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("claim should succeed")
        .expect("queued job should be claimed");
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-project-delete",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    assert!(
        database
            .complete_agent_job_with_action(
                claim.id,
                runner_id,
                Uuid::now_v7(),
                "비스킷링크 프로젝트를 제거했어요.",
                Some(&AssistantPresentation {
                    kind: AssistantPresentationKind::Summary,
                    title: "프로젝트를 제거했어요".to_owned(),
                    items: Vec::new(),
                    layout: AssistantPresentationLayout::Stack,
                    sections: Vec::new(),
                    focus_item_id: None,
                }),
                &AgentActionCommand::DeleteProject {
                    id: project.id,
                    expected_version: project.version,
                },
            )
            .await
            .expect("deletion and result should commit")
    );
    assert!(
        database
            .projects_for_workspace(provisioned.profile.id, personal.id)
            .await
            .expect("projects should load")
            .is_empty()
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let detached_project_id: Option<Uuid> =
        sqlx::query_scalar("SELECT project_id FROM tasks WHERE id = $1")
            .bind(task.id)
            .fetch_one(&pool)
            .await
            .expect("detached task should load");
    assert_eq!(detached_project_id, None);
    let sync_operation: String = sqlx::query_scalar(
        "SELECT operation FROM sync_changes WHERE user_id = $1 AND entity_type = 'project' AND entity_id = $2 ORDER BY sequence DESC LIMIT 1",
    )
    .bind(provisioned.profile.id)
    .bind(project.id)
    .fetch_one(&pool)
    .await
    .expect("project tombstone should load");
    assert_eq!(sync_operation, "delete");
    let audit: (Option<String>, Option<Uuid>) = sqlx::query_as(
        "SELECT executed_action_type, executed_entity_id FROM agent_jobs WHERE id = $1",
    )
    .bind(queued.job_id)
    .fetch_one(&pool)
    .await
    .expect("agent audit should load");
    assert_eq!(audit, (Some("delete_project".to_owned()), Some(project.id)));
    let ordered_audit: (String, Uuid) = sqlx::query_as(
        "SELECT action_type, entity_id FROM agent_job_action_executions WHERE job_id = $1 AND action_index = 0",
    )
    .bind(queued.job_id)
    .fetch_one(&pool)
    .await
    .expect("ordered agent audit should load");
    assert_eq!(ordered_audit, ("delete_project".to_owned(), project.id));

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies batch mutation atomicity and the ordered audit trail."
)]
async fn structured_agent_batch_actions_commit_as_one_turn() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("batch action migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let first = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "회의록 정리".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 2,
            due_at: None,
        })
        .await
        .expect("first task should persist");
    let second = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "배포 확인".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 2,
            due_at: None,
        })
        .await
        .expect("second task should persist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: Some("여러 건 완료".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            conversation_id,
            content: "두 할 일을 모두 완료해 줘".to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "structured-batch-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("claim query should succeed")
        .expect("queued job should be claimed");
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-structured-batch",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    let actions = vec![
        AgentActionCommand::SetTaskStatus {
            id: first.id,
            status: TaskStatus::Completed,
            expected_version: first.version,
        },
        AgentActionCommand::SetTaskStatus {
            id: second.id,
            status: TaskStatus::Completed,
            expected_version: second.version,
        },
    ];
    assert!(
        database
            .complete_agent_job_with_actions(
                claim.id,
                runner_id,
                Uuid::now_v7(),
                "할 일 2개를 완료했어요.",
                Some(&AssistantPresentation {
                    kind: AssistantPresentationKind::Summary,
                    title: "할 일 2개를 완료했어요".to_owned(),
                    items: Vec::new(),
                    layout: AssistantPresentationLayout::Stack,
                    sections: Vec::new(),
                    focus_item_id: None,
                }),
                &actions,
            )
            .await
            .expect("batch and result should commit")
    );
    assert!(
        database
            .open_tasks_for_user(provisioned.profile.id)
            .await
            .expect("tasks should load")
            .is_empty()
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let audit: (i16, Option<String>, Option<Uuid>) = sqlx::query_as(
        "SELECT executed_action_count, executed_action_type, executed_entity_id FROM agent_jobs WHERE id = $1",
    )
    .bind(queued.job_id)
    .fetch_one(&pool)
    .await
    .expect("batch audit should load");
    assert_eq!(audit, (2, None, None));
    let action_audit: Vec<(i16, String, Uuid)> = sqlx::query_as(
        "SELECT action_index, action_type, entity_id FROM agent_job_action_executions WHERE job_id = $1 ORDER BY action_index",
    )
    .bind(queued.job_id)
    .fetch_all(&pool)
    .await
    .expect("ordered action audit should load");
    assert_eq!(
        action_audit,
        vec![
            (0, "complete_task".to_owned(), first.id),
            (1, "complete_task".to_owned(), second.id),
        ]
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test verifies that an interrupted provider turn is finalized without replay."
)]
async fn expired_running_turn_is_failed_without_replaying_the_provider_call() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database
        .migrate()
        .await
        .expect("agent migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: provisioned.profile.id,
            title: Some("중단 복구".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: provisioned.profile.id,
            conversation_id,
            content: "중단된 요청을 다시 보내지 마".to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "recovery-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("claim query should succeed")
        .expect("queued job should be claimed");
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-recovery-1",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::query(
        "UPDATE agent_jobs SET claim_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
    )
    .bind(queued.job_id)
    .execute(&pool)
    .await
    .expect("lease should expire for recovery test");

    assert_eq!(
        database
            .fail_expired_running_agent_jobs("agent.recovery_required")
            .await
            .expect("interrupted job should be finalized"),
        1
    );
    assert_eq!(
        database
            .agent_job_for_user(provisioned.profile.id, queued.job_id)
            .await
            .expect("job query should succeed")
            .expect("owner should read job")
            .state,
        AgentJobState::Failed
    );
    let (error_code,): (Option<String>,) =
        sqlx::query_as("SELECT error_code FROM agent_jobs WHERE id = $1")
            .bind(queued.job_id)
            .fetch_one(&pool)
            .await
            .expect("recovery error code should persist");
    assert_eq!(error_code.as_deref(), Some("agent.recovery_required"));
    assert!(
        database
            .claim_next_agent_job(runner_id, Duration::from_secs(30))
            .await
            .expect("failed job must never be requeued")
            .is_none()
    );
    assert_eq!(
        database
            .fail_expired_running_agent_jobs("agent.recovery_required")
            .await
            .expect("recovery should be idempotent"),
        0
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test proves atomic queueing, lease recovery, deduplication, and assistant integration."
)]
async fn connected_schedules_use_one_durable_google_mutation_stream() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let user_id = provisioned.profile.id;
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let account_id = Uuid::now_v7();
    let calendar_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO calendar_accounts (
            id, user_id, provider, provider_subject, email, status, granted_scopes,
            refresh_token_ciphertext, refresh_token_nonce, encryption_key_version
        ) VALUES ($1, $2, 'google', $3, $4, 'active', $5, $6, $7, 1)",
    )
    .bind(account_id)
    .bind(user_id)
    .bind(format!("calendar-subject-{user_id}"))
    .bind(format!("calendar-{user_id}@example.test"))
    .bind(vec![
        "https://www.googleapis.com/auth/calendar.events".to_owned(),
    ])
    .bind(vec![7_u8; 32])
    .bind(vec![8_u8; 24])
    .execute(&pool)
    .await
    .expect("calendar account should persist");
    sqlx::query(
        "INSERT INTO calendars (
            id, account_id, provider_calendar_id, name, time_zone, access_role,
            is_primary, provider_selected, sync_enabled
        ) VALUES ($1, $2, 'primary', '기본 캘린더', 'Asia/Seoul', 'owner', TRUE, TRUE, TRUE)",
    )
    .bind(calendar_id)
    .bind(account_id)
    .execute(&pool)
    .await
    .expect("provider calendar should persist");
    let target = PrimaryCalendarMutationTarget {
        account_id,
        calendar_id,
        provider_calendar_id: "primary".to_owned(),
        time_zone: "Asia/Seoul".to_owned(),
    };
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    let schedule = database
        .create_schedule_entry_with_calendar_outbox(
            &NewScheduleEntry {
                id: Uuid::now_v7(),
                user_id,
                title: "Google 반영 일정".to_owned(),
                notes: Some("중복 없이 반영".to_owned()),
                starts_at: now + TimeDuration::days(1),
                ends_at: now + TimeDuration::days(1) + TimeDuration::hours(1),
                time_zone: "Asia/Seoul".to_owned(),
            },
            &target,
        )
        .await
        .expect("connected create should commit locally and journal atomically");
    let provider_event_id = provider_event_id_for_schedule(schedule.id);
    let replayed_schedule = database
        .create_schedule_entry_with_calendar_outbox(
            &NewScheduleEntry {
                id: schedule.id,
                user_id,
                title: schedule.title.clone(),
                notes: schedule.notes.clone(),
                starts_at: schedule.starts_at,
                ends_at: schedule.ends_at,
                time_zone: schedule.time_zone.clone(),
            },
            &target,
        )
        .await
        .expect("same client mutation should return the original schedule");
    assert_eq!(replayed_schedule, schedule);
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM calendar_mutations WHERE schedule_entry_id = $1",
        )
        .bind(schedule.id)
        .fetch_one(&pool)
        .await
        .expect("mutation count should load"),
        1
    );
    let claimed = database
        .claim_schedule_calendar_mutations("calendar-worker-a", 10)
        .await
        .expect("create should be claimable");
    let claimed_mutation = claimed
        .iter()
        .find(|mutation| mutation.schedule_entry_id == schedule.id)
        .cloned()
        .expect("this schedule's create should be claimed");
    assert_eq!(
        claimed
            .iter()
            .filter(|mutation| mutation.schedule_entry_id == schedule.id)
            .count(),
        1
    );
    assert_eq!(
        claimed_mutation.operation,
        ScheduleCalendarMutationOperation::Create
    );
    assert_eq!(claimed_mutation.provider_event_id, provider_event_id);
    let concurrently_claimed = database
        .claim_schedule_calendar_mutations("calendar-worker-b", 25)
        .await
        .expect("leased mutation should not be double claimed");
    assert!(
        concurrently_claimed
            .iter()
            .all(|mutation| mutation.id != claimed_mutation.id)
    );
    assert!(matches!(
        database
            .disconnect_calendar_account(user_id, 1)
            .await
            .expect("an active claim should block disconnect"),
        DisconnectCalendarAccountOutcome::MutationInProgress
    ));
    assert!(
        database
            .begin_schedule_calendar_mutation_dispatch(
                claimed_mutation.id,
                claimed_mutation.attempt_count,
                "calendar-worker-a",
            )
            .await
            .expect("dispatch transition should persist")
            .is_some()
    );
    assert!(matches!(
        database
            .disconnect_calendar_account(user_id, 1)
            .await
            .expect("a sending provider call should block disconnect"),
        DisconnectCalendarAccountOutcome::MutationInProgress
    ));
    assert!(
        database
            .fail_schedule_calendar_mutation(
                claimed_mutation.id,
                claimed_mutation.attempt_count,
                "calendar-worker-a",
                "calendar.provider_unavailable",
                true,
            )
            .await
            .expect("retry should persist")
    );
    assert_eq!(
        database
            .calendar_account_for_user(user_id)
            .await
            .expect("connection should load")
            .expect("connection should remain active")
            .last_error_code
            .as_deref(),
        Some("calendar.provider_unavailable")
    );
    sqlx::query("UPDATE calendar_mutations SET next_attempt_at = NOW() WHERE id = $1")
        .bind(claimed_mutation.id)
        .execute(&pool)
        .await
        .expect("retry should become due");
    let retried = database
        .claim_schedule_calendar_mutations("calendar-worker-b", 25)
        .await
        .expect("retry should be claimable");
    let retried = retried
        .into_iter()
        .find(|mutation| mutation.id == claimed_mutation.id)
        .expect("this schedule's retry should be reclaimed");
    assert_eq!(retried.provider_event_id, provider_event_id);
    assert_eq!(retried.attempt_count, 2);
    assert!(
        database
            .begin_schedule_calendar_mutation_dispatch(
                retried.id,
                retried.attempt_count,
                "calendar-worker-b",
            )
            .await
            .expect("retry dispatch transition should persist")
            .is_some()
    );
    assert!(
        database
            .complete_schedule_calendar_mutation(
                retried.id,
                retried.attempt_count,
                "calendar-worker-b",
                Some("provider-etag-1"),
            )
            .await
            .expect("retried create should complete")
    );
    assert!(
        database
            .calendar_account_for_user(user_id)
            .await
            .expect("connection should load")
            .expect("connection should remain")
            .last_error_code
            .is_none()
    );

    sqlx::query(
        "INSERT INTO calendar_events (
            id, user_id, calendar_id, provider_event_id, provider_etag,
            provider_status, event_type, title, description_text, time_kind,
            start_at, end_at, source_time_zone, is_editable, sync_state
        ) VALUES ($1, $2, $3, $4, 'provider-etag-1', 'confirmed', 'default',
            'Google 반영 일정', '중복 없이 반영', 'date_time', $5, $6,
            'Asia/Seoul', TRUE, 'synced')",
    )
    .bind(Uuid::now_v7())
    .bind(user_id)
    .bind(calendar_id)
    .bind(&provider_event_id)
    .bind(schedule.starts_at)
    .bind(schedule.ends_at)
    .execute(&pool)
    .await
    .expect("provider read model should persist");
    let visible = database
        .schedule_entries_in_range(
            user_id,
            schedule.starts_at - TimeDuration::hours(1),
            schedule.ends_at + TimeDuration::hours(1),
        )
        .await
        .expect("schedule range should load");
    assert_eq!(
        visible.len(),
        1,
        "provider projection must not duplicate the canonical schedule"
    );
    assert_eq!(visible[0].id, schedule.id);

    let updated = database
        .update_schedule_entry(&ScheduleEntryUpdate {
            id: schedule.id,
            user_id,
            title: "수정된 Google 일정".to_owned(),
            notes: None,
            starts_at: schedule.starts_at + TimeDuration::hours(1),
            ends_at: schedule.ends_at + TimeDuration::hours(1),
            time_zone: schedule.time_zone.clone(),
            expected_version: schedule.version,
        })
        .await
        .expect("linked update should succeed")
        .expect("linked schedule should exist");
    assert!(updated.version > schedule.version);
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM calendar_mutations WHERE schedule_entry_id = $1",
        )
        .bind(schedule.id)
        .fetch_one(&pool)
        .await
        .expect("mutation count should load"),
        2
    );
    let update_mutation = database
        .claim_schedule_calendar_mutations("calendar-worker-c", 25)
        .await
        .expect("linked update should be claimable")
        .into_iter()
        .find(|mutation| {
            mutation.schedule_entry_id == schedule.id
                && mutation.operation == ScheduleCalendarMutationOperation::Update
        })
        .expect("this schedule's update should be claimed");
    assert!(
        database
            .begin_schedule_calendar_mutation_dispatch(
                update_mutation.id,
                update_mutation.attempt_count,
                "calendar-worker-c",
            )
            .await
            .expect("update dispatch should start")
            .is_some()
    );
    assert!(
        database
            .fail_schedule_calendar_mutation(
                update_mutation.id,
                update_mutation.attempt_count,
                "calendar-worker-c",
                "calendar.event_not_found",
                false,
            )
            .await
            .expect("event-level failure should persist")
    );
    let account_state: (String, Option<String>) =
        sqlx::query_as("SELECT status, last_error_code FROM calendar_accounts WHERE id = $1")
            .bind(account_id)
            .fetch_one(&pool)
            .await
            .expect("calendar account state should load");
    assert_eq!(account_state.0, "active");
    assert_eq!(account_state.1.as_deref(), Some("calendar.event_not_found"));
    assert!(
        database
            .cancel_schedule_entry(user_id, schedule.id, updated.version)
            .await
            .expect("linked delete should succeed")
            .is_some()
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM calendar_mutations WHERE schedule_entry_id = $1",
        )
        .bind(schedule.id)
        .fetch_one(&pool)
        .await
        .expect("mutation count should load"),
        3
    );

    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id,
            title: Some("일정 비서".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id,
            conversation_id,
            content: "내일 회의 일정을 추가해 줘".to_owned(),
        })
        .await
        .expect("assistant turn should queue");
    let runner_id = "calendar-assistant-test";
    let job = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("assistant job should claim")
        .expect("assistant job should exist");
    assert!(
        database
            .start_agent_job(
                job.id,
                runner_id,
                "thread-calendar",
                Duration::from_secs(30)
            )
            .await
            .expect("assistant job should start")
    );
    let assistant_schedule_id = Uuid::now_v7();
    assert!(
        database
            .complete_agent_job_with_actions(
                job.id,
                runner_id,
                Uuid::now_v7(),
                "회의 일정을 추가했어요.",
                None,
                &[AgentActionCommand::CreateSchedule {
                    id: assistant_schedule_id,
                    project_id: None,
                    task_id: None,
                    title: "회의".to_owned(),
                    notes: None,
                    starts_at: now + TimeDuration::days(2),
                    ends_at: now + TimeDuration::days(2) + TimeDuration::hours(1),
                    time_zone: "Asia/Seoul".to_owned(),
                    allow_schedule_conflict: false,
                }],
            )
            .await
            .expect("assistant schedule and outbox should commit together")
    );
    assert_eq!(job.id, queued.job_id);
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM calendar_mutations WHERE schedule_entry_id = $1 AND operation = 'create'",
        )
        .bind(assistant_schedule_id)
        .fetch_one(&pool)
        .await
        .expect("assistant mutation count should load"),
        1
    );

    let approval_conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: approval_conversation_id,
            user_id,
            title: Some("승인 일정".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("approval conversation should persist");
    let approval = database
        .enqueue_agent_action_turn(
            &NewAgentTurn {
                job_id: Uuid::now_v7(),
                message_id: Uuid::now_v7(),
                client_message_id: Uuid::now_v7(),
                user_id,
                conversation_id: approval_conversation_id,
                content: "승인 후 회의를 추가해 줘".to_owned(),
            },
            PendingAgentAction::CreateSchedule {
                title: "승인 회의".to_owned(),
                starts_at: now + TimeDuration::days(3),
                ends_at: now + TimeDuration::days(3) + TimeDuration::hours(1),
                time_zone: "Asia/Seoul".to_owned(),
            },
        )
        .await
        .expect("approval action should queue");
    assert!(
        database
            .resolve_agent_action(
                user_id,
                approval.job_id,
                PendingAgentActionDecision::Approve,
            )
            .await
            .expect("approved schedule should persist")
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*)
             FROM calendar_mutations AS mutation
             INNER JOIN schedule_entries AS schedule ON schedule.id = mutation.schedule_entry_id
             WHERE schedule.user_id = $1 AND schedule.title = '승인 회의'
               AND mutation.operation = 'create'",
        )
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .expect("approved assistant mutation count should load"),
        1
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration test proves the complete shared Google credential purge boundary."
)]
async fn calendar_disconnect_is_versioned_idempotent_and_preserves_manual_schedules() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let provisioned = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let user_id = provisioned.profile.id;
    let personal_workspace_id = database
        .workspaces_for_user(user_id)
        .await
        .expect("owner workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist")
        .id;
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    let manual_schedule = database
        .create_schedule_entry(&NewScheduleEntry {
            id: Uuid::now_v7(),
            user_id,
            title: "직접 만든 일정".to_owned(),
            notes: None,
            starts_at: now + TimeDuration::days(1),
            ends_at: now + TimeDuration::days(1) + TimeDuration::hours(1),
            time_zone: "Asia/Seoul".to_owned(),
        })
        .await
        .expect("manual schedule should persist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let account_id = Uuid::now_v7();
    let calendar_id = Uuid::now_v7();
    let event_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO calendar_accounts (
            id, user_id, provider, provider_subject, email, status, granted_scopes,
            refresh_token_ciphertext, refresh_token_nonce, encryption_key_version
        ) VALUES ($1, $2, 'google', $3, $4, 'active', $5, $6, $7, 1)",
    )
    .bind(account_id)
    .bind(user_id)
    .bind(format!("calendar-subject-{user_id}"))
    .bind(format!("calendar-{user_id}@example.test"))
    .bind(vec![
        "https://www.googleapis.com/auth/calendar.events".to_owned(),
    ])
    .bind(vec![7_u8; 32])
    .bind(vec![8_u8; 24])
    .execute(&pool)
    .await
    .expect("calendar account should persist");
    sqlx::query(
        "INSERT INTO calendars (
            id, account_id, provider_calendar_id, name, time_zone, access_role,
            is_primary, provider_selected, sync_enabled
        ) VALUES ($1, $2, 'primary', '기본 캘린더', 'Asia/Seoul', 'owner', TRUE, TRUE, TRUE)",
    )
    .bind(calendar_id)
    .bind(account_id)
    .execute(&pool)
    .await
    .expect("provider calendar should persist");
    let linked_schedule = database
        .create_schedule_entry_with_calendar_outbox(
            &NewScheduleEntry {
                id: Uuid::now_v7(),
                user_id,
                title: "연결된 직접 일정".to_owned(),
                notes: None,
                starts_at: now + TimeDuration::days(2),
                ends_at: now + TimeDuration::days(2) + TimeDuration::hours(1),
                time_zone: "Asia/Seoul".to_owned(),
            },
            &PrimaryCalendarMutationTarget {
                account_id,
                calendar_id,
                provider_calendar_id: "primary".to_owned(),
                time_zone: "Asia/Seoul".to_owned(),
            },
        )
        .await
        .expect("linked schedule should journal before disconnect");
    sqlx::query(
        "INSERT INTO calendar_events (
            id, user_id, calendar_id, provider_event_id, provider_status, event_type,
            title, time_kind, start_at, end_at, source_time_zone, is_editable, sync_state
        ) VALUES (
            $1, $2, $3, 'provider-event', 'confirmed', 'default',
            '가져온 일정', 'date_time', $4, $5, 'Asia/Seoul', TRUE, 'synced'
        )",
    )
    .bind(event_id)
    .bind(user_id)
    .bind(calendar_id)
    .bind(now + TimeDuration::hours(2))
    .bind(now + TimeDuration::hours(3))
    .execute(&pool)
    .await
    .expect("provider event should persist");
    let idempotency_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO idempotency_records (
            id, user_id, idempotency_key, operation, request_hash, state
        ) VALUES ($1, $2, $3, 'calendar.update', $4, 'pending')",
    )
    .bind(idempotency_id)
    .bind(user_id)
    .bind(format!("calendar-disconnect-{idempotency_id}"))
    .bind(vec![9_u8; 32])
    .execute(&pool)
    .await
    .expect("idempotency fixture should persist");
    sqlx::query(
        "INSERT INTO calendar_mutations (
            id, user_id, event_id, operation, status, idempotency_record_id,
            desired_payload, expected_event_version, provider_event_id
        ) VALUES ($1, $2, $3, 'update', 'queued', $4, $5, 1, 'provider-event')",
    )
    .bind(Uuid::now_v7())
    .bind(user_id)
    .bind(event_id)
    .bind(idempotency_id)
    .bind(serde_json::json!({ "title": "변경 대기" }))
    .execute(&pool)
    .await
    .expect("pending provider mutation should persist");
    let authorization_id = Uuid::now_v7();
    let mut state_verifier = authorization_id.as_bytes().to_vec();
    state_verifier.extend_from_slice(authorization_id.as_bytes());
    sqlx::query(
        "INSERT INTO calendar_oauth_authorizations (
            id, user_id, session_id, device_id, state_verifier,
            pkce_verifier_ciphertext, pkce_nonce, encryption_key_version,
            client_kind, status, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'macos', 'pending', $8)",
    )
    .bind(authorization_id)
    .bind(user_id)
    .bind(provisioned.session_id)
    .bind(provisioned.device.id)
    .bind(state_verifier)
    .bind(vec![10_u8; 32])
    .bind(vec![11_u8; 24])
    .bind(now + TimeDuration::minutes(10))
    .execute(&pool)
    .await
    .expect("pending authorization should persist");
    let gmail_account_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO gmail_accounts (
            id, user_id, workspace_id, provider_subject, email, status,
            granted_scopes, refresh_token_ciphertext, refresh_token_nonce,
            encryption_key_version
        ) VALUES (
            $1, $2, $3, $4, $5, 'active', $6, $7, $8, 1
        )",
    )
    .bind(gmail_account_id)
    .bind(user_id)
    .bind(personal_workspace_id)
    .bind(format!("gmail-subject-{user_id}"))
    .bind(format!("gmail-{user_id}@example.test"))
    .bind(vec![
        "https://www.googleapis.com/auth/gmail.readonly".to_owned(),
    ])
    .bind(vec![12_u8; 32])
    .bind(vec![13_u8; 24])
    .execute(&pool)
    .await
    .expect("Gmail account should persist");
    sqlx::query(
        "INSERT INTO gmail_sync_states (account_id, workspace_id, status)
         VALUES ($1, $2, 'idle')",
    )
    .bind(gmail_account_id)
    .bind(personal_workspace_id)
    .execute(&pool)
    .await
    .expect("Gmail sync state should persist");
    sqlx::query(
        "INSERT INTO gmail_messages (
            id, account_id, workspace_id, provider_message_id,
            provider_thread_id, subject
        ) VALUES (
            $1, $2, $3, 'provider-message', 'provider-thread', '연결 메일'
        )",
    )
    .bind(Uuid::now_v7())
    .bind(gmail_account_id)
    .bind(personal_workspace_id)
    .execute(&pool)
    .await
    .expect("Gmail metadata should persist");

    assert!(matches!(
        database
            .disconnect_calendar_account(user_id, 2)
            .await
            .expect("version mismatch should be classified"),
        DisconnectCalendarAccountOutcome::VersionConflict
    ));
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM calendar_accounts WHERE user_id = $1",)
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("account count should load"),
        1
    );

    let detached = database
        .disconnect_calendar_account(user_id, 1)
        .await
        .expect("disconnect should succeed");
    let DisconnectCalendarAccountOutcome::Disconnected(connection) = detached else {
        panic!("the active connection should be detached");
    };
    let connection = connection.expect("valid revocation material should be returned");
    assert_eq!(connection.account_id, account_id);
    assert_eq!(connection.refresh_token.ciphertext, vec![7_u8; 32]);
    assert!(matches!(
        database
            .disconnect_calendar_account(user_id, 1)
            .await
            .expect("repeat disconnect should be safe"),
        DisconnectCalendarAccountOutcome::AlreadyDisconnected
    ));
    let account_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM calendar_accounts WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("calendar account count should load");
    let calendar_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM calendars WHERE account_id = $1")
            .bind(account_id)
            .fetch_one(&pool)
            .await
            .expect("calendar count should load");
    let event_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM calendar_events WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("calendar event count should load");
    let mutation_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM calendar_mutations WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("calendar mutation count should load");
    let gmail_state_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM gmail_sync_states WHERE account_id = $1")
            .bind(gmail_account_id)
            .fetch_one(&pool)
            .await
            .expect("Gmail sync state count should load");
    let gmail_message_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM gmail_messages WHERE account_id = $1")
            .bind(gmail_account_id)
            .fetch_one(&pool)
            .await
            .expect("Gmail message count should load");
    assert_eq!(account_count, 0);
    assert_eq!(calendar_count, 0);
    assert_eq!(event_count, 0);
    assert_eq!(mutation_count, 0);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM idempotency_records WHERE user_id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("calendar idempotency records should be purged"),
        0
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM schedule_calendar_links WHERE user_id = $1",
        )
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .expect("schedule links should be purged"),
        0
    );
    assert_eq!(gmail_state_count, 1);
    assert_eq!(gmail_message_count, 1);
    let authorization_status: String =
        sqlx::query_scalar("SELECT status FROM calendar_oauth_authorizations WHERE id = $1")
            .bind(authorization_id)
            .fetch_one(&pool)
            .await
            .expect("authorization status should load");
    let authorization_still_has_pkce: bool = sqlx::query_scalar(
        "SELECT pkce_verifier_ciphertext IS NOT NULL
             OR pkce_nonce IS NOT NULL
             OR encryption_key_version IS NOT NULL
         FROM calendar_oauth_authorizations WHERE id = $1",
    )
    .bind(authorization_id)
    .fetch_one(&pool)
    .await
    .expect("authorization secret lifetime should load");
    assert_eq!(authorization_status, "cancelled");
    assert!(!authorization_still_has_pkce);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM schedule_entries WHERE id = $1")
            .bind(manual_schedule.id)
            .fetch_one(&pool)
            .await
            .expect("manual schedule count should load"),
        1
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM schedule_entries WHERE id = $1")
            .bind(linked_schedule.id)
            .fetch_one(&pool)
            .await
            .expect("linked manual schedule should remain after disconnect"),
        1
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM sync_changes
             WHERE user_id = $1 AND operation = 'delete'
               AND ((entity_type = 'calendar_account' AND entity_id = $2)
                 OR (entity_type = 'calendar_event' AND entity_id = $3))",
        )
        .bind(user_id)
        .bind(account_id)
        .bind(event_id)
        .fetch_one(&pool)
        .await
        .expect("disconnect tombstones should load"),
        2
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "This regression keeps multi-account ownership, workspace context, idempotency, and provider isolation in one transaction-backed scenario."
)]
async fn gmail_accounts_are_workspace_scoped_and_delete_only_the_selected_mailbox() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("other fixture owner should exist");
    let workspaces = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("owner workspaces should load");
    let personal = workspaces
        .iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let company = workspaces
        .iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Company)
        .expect("company workspace should exist");
    let other_personal = database
        .workspaces_for_user(other_owner.profile.id)
        .await
        .expect("other owner workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("other personal workspace should exist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let personal_account =
        insert_test_gmail_account(&pool, owner.profile.id, personal.id, "personal").await;
    let company_account =
        insert_test_gmail_account(&pool, owner.profile.id, company.id, "company").await;
    let shared_provider_id = format!("shared-provider-message-{}", owner.profile.id);
    let now = OffsetDateTime::now_utc();
    database
        .apply_gmail_inbox_sync(
            personal_account,
            owner.profile.id,
            personal.id,
            &[ProviderGmailMessage {
                provider_message_id: shared_provider_id.clone(),
                provider_thread_id: "personal-thread".to_owned(),
                received_at: Some(now),
                sender: Some("개인 발신자 <personal@example.test>".to_owned()),
                subject: Some("개인 메일".to_owned()),
                snippet: Some("개인 업무 공간 전용".to_owned()),
                body_text: Some("개인 업무 공간 전용 본문".to_owned()),
                reference_links: Vec::new(),
                list_id: None,
                list_unsubscribe: false,
                precedence: None,
                auto_submitted: None,
                is_unread: true,
            }],
        )
        .await
        .expect("personal inbox should sync");
    database
        .apply_gmail_inbox_sync(
            company_account,
            owner.profile.id,
            company.id,
            &[ProviderGmailMessage {
                provider_message_id: shared_provider_id.clone(),
                provider_thread_id: "company-thread".to_owned(),
                received_at: Some(now),
                sender: Some("회사 발신자 <company@example.test>".to_owned()),
                subject: Some("회사 메일".to_owned()),
                snippet: Some("회사 업무 공간 전용".to_owned()),
                body_text: Some("회사 업무 공간 전용 본문".to_owned()),
                reference_links: Vec::new(),
                list_id: None,
                list_unsubscribe: false,
                precedence: None,
                auto_submitted: None,
                is_unread: true,
            }],
        )
        .await
        .expect("company inbox should sync");
    database
        .apply_gmail_inbox_sync(
            personal_account,
            owner.profile.id,
            personal.id,
            &[ProviderGmailMessage {
                provider_message_id: shared_provider_id.clone(),
                provider_thread_id: "personal-thread".to_owned(),
                received_at: Some(now),
                sender: Some("개인 발신자 <personal@example.test>".to_owned()),
                subject: Some("수정된 개인 메일".to_owned()),
                snippet: Some("중복 동기화는 갱신돼요.".to_owned()),
                body_text: Some("중복 동기화는 갱신되는 본문입니다.".to_owned()),
                reference_links: Vec::new(),
                list_id: None,
                list_unsubscribe: false,
                precedence: None,
                auto_submitted: None,
                is_unread: false,
            }],
        )
        .await
        .expect("repeated personal sync should be idempotent");

    let accounts = database
        .gmail_accounts_for_user(owner.profile.id)
        .await
        .expect("Gmail accounts should load");
    assert_eq!(accounts.len(), 2);
    assert!(accounts.iter().any(|account| {
        account.workspace_id == personal.id
            && account.workspace_scope == "personal"
            && account.workspace_name == personal.name
    }));
    assert!(accounts.iter().any(|account| {
        account.workspace_id == company.id
            && account.workspace_scope == "company"
            && account.workspace_name == company.name
    }));
    let personal_messages = database
        .recent_gmail_messages_for_workspace(owner.profile.id, personal.id)
        .await
        .expect("personal messages should load");
    let company_messages = database
        .recent_gmail_messages_for_workspace(owner.profile.id, company.id)
        .await
        .expect("company messages should load");
    assert_eq!(personal_messages.len(), 1);
    assert_eq!(
        personal_messages[0].subject.as_deref(),
        Some("수정된 개인 메일")
    );
    assert_eq!(company_messages.len(), 1);
    assert_eq!(company_messages[0].subject.as_deref(), Some("회사 메일"));
    assert!(
        database
            .recent_gmail_messages_for_user(owner.profile.id)
            .await
            .expect("global context should remain conservative")
            .is_empty()
    );
    assert!(matches!(
        database
            .recent_gmail_messages_for_workspace(owner.profile.id, other_personal.id)
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    assert!(matches!(
        database
            .apply_gmail_inbox_sync(personal_account, owner.profile.id, company.id, &[])
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM gmail_messages WHERE provider_message_id = $1",
        )
        .bind(&shared_provider_id)
        .fetch_one(&pool)
        .await
        .expect("message count should load"),
        2
    );

    let calendar_account_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO calendar_accounts (
            id, user_id, provider, provider_subject, email, status, granted_scopes
        ) VALUES ($1, $2, 'google', $3, $4, 'active', '{}')",
    )
    .bind(calendar_account_id)
    .bind(owner.profile.id)
    .bind(format!("calendar-preserved-{}", owner.profile.id))
    .bind(format!(
        "calendar-preserved-{}@example.test",
        owner.profile.id
    ))
    .execute(&pool)
    .await
    .expect("Calendar account should persist");
    let chat_account_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO google_chat_accounts (
            id, user_id, provider_subject, email, status, granted_scopes
        ) VALUES ($1, $2, $3, $4, 'active', '{}')",
    )
    .bind(chat_account_id)
    .bind(owner.profile.id)
    .bind(format!("chat-preserved-{}", owner.profile.id))
    .bind(format!("chat-preserved-{}@example.test", owner.profile.id))
    .execute(&pool)
    .await
    .expect("Chat account should persist");
    let personal_version = accounts
        .iter()
        .find(|account| account.id == personal_account)
        .expect("personal account should be listed")
        .version;
    assert!(matches!(
        database
            .delete_gmail_account(owner.profile.id, personal_account, personal_version)
            .await
            .expect("selected Gmail account should delete"),
        DeleteGmailAccountOutcome::Deleted
    ));
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM gmail_sync_states WHERE account_id = $1",
        )
        .bind(personal_account)
        .fetch_one(&pool)
        .await
        .expect("deleted Gmail sync state count should load"),
        0
    );
    let remaining_accounts = database
        .gmail_accounts_for_user(owner.profile.id)
        .await
        .expect("remaining account should load");
    assert_eq!(remaining_accounts.len(), 1);
    assert_eq!(remaining_accounts[0].id, company_account);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM calendar_accounts WHERE id = $1")
            .bind(calendar_account_id)
            .fetch_one(&pool)
            .await
            .expect("Calendar account count should load"),
        1
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM google_chat_accounts WHERE id = $1")
            .bind(chat_account_id)
            .fetch_one(&pool)
            .await
            .expect("Chat account count should load"),
        1
    );
    assert_eq!(
        database
            .recent_gmail_messages_for_workspace(owner.profile.id, company.id)
            .await
            .expect("company message should remain")
            .len(),
        1
    );
    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The reconnect regression verifies identity pinning, token preservation, and expired-PKCE cleanup together."
)]
async fn gmail_reconnect_rejects_a_different_identity_and_preserves_the_refresh_token() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let personal = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("owner workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let account_id =
        insert_test_gmail_account(&pool, owner.profile.id, personal.id, "reconnect").await;
    sqlx::query(
        "UPDATE gmail_sync_states
         SET provider_history_id = '777'
         WHERE account_id = $1 AND workspace_id = $2",
    )
    .bind(account_id)
    .bind(personal.id)
    .execute(&pool)
    .await
    .expect("reconnect cursor fixture should persist");
    let provider_subject = GoogleSubject::parse(format!("reconnect-subject-{}", owner.profile.id))
        .expect("provider subject should be valid");

    let mismatch_authorization_id = Uuid::now_v7();
    let mut mismatch_state = mismatch_authorization_id.as_bytes().to_vec();
    mismatch_state.extend_from_slice(mismatch_authorization_id.as_bytes());
    database
        .create_gmail_oauth_authorization(&CreateGmailOAuthAuthorization {
            id: mismatch_authorization_id,
            user_id: owner.profile.id,
            workspace_id: personal.id,
            reconnect_account_id: Some(account_id),
            session_id: owner.session_id,
            device_id: owner.device.id,
            state_verifier: mismatch_state.clone(),
            pkce_verifier: EncryptedGmailSecret {
                ciphertext: vec![32_u8; 48],
                nonce: vec![33_u8; 24],
                key_version: 1,
            },
            client_kind: ClientPlatform::Macos,
            expires_at: OffsetDateTime::now_utc() + TimeDuration::minutes(10),
        })
        .await
        .expect("reconnect authorization should persist");
    let claimed = database
        .claim_gmail_oauth_authorization(&mismatch_state)
        .await
        .expect("authorization claim should load")
        .expect("authorization should be claimable");
    assert_eq!(
        claimed
            .expected_provider_subject
            .as_ref()
            .map(GoogleSubject::as_str),
        Some(provider_subject.as_str())
    );
    assert!(matches!(
        database
            .complete_gmail_oauth_authorization(&CompleteGmailOAuthAuthorization {
                authorization_id: mismatch_authorization_id,
                account_id: Uuid::now_v7(),
                user_id: owner.profile.id,
                workspace_id: personal.id,
                provider_subject: GoogleSubject::parse("different-google-identity")
                    .expect("different provider subject should be valid"),
                email: EmailAddress::parse("different@example.test")
                    .expect("different email should be valid"),
                granted_scopes: vec!["https://www.googleapis.com/auth/gmail.readonly".to_owned()],
                refresh_token: None,
            })
            .await,
        Err(StorageError::IdentityConflict)
    ));

    let reconnect_authorization_id = Uuid::now_v7();
    let mut reconnect_state = reconnect_authorization_id.as_bytes().to_vec();
    reconnect_state.extend_from_slice(reconnect_authorization_id.as_bytes());
    database
        .create_gmail_oauth_authorization(&CreateGmailOAuthAuthorization {
            id: reconnect_authorization_id,
            user_id: owner.profile.id,
            workspace_id: personal.id,
            reconnect_account_id: Some(account_id),
            session_id: owner.session_id,
            device_id: owner.device.id,
            state_verifier: reconnect_state.clone(),
            pkce_verifier: EncryptedGmailSecret {
                ciphertext: vec![42_u8; 48],
                nonce: vec![43_u8; 24],
                key_version: 1,
            },
            client_kind: ClientPlatform::Android,
            expires_at: OffsetDateTime::now_utc() + TimeDuration::minutes(10),
        })
        .await
        .expect("second reconnect authorization should persist");
    database
        .claim_gmail_oauth_authorization(&reconnect_state)
        .await
        .expect("second authorization claim should load")
        .expect("second authorization should be claimable");
    let reconnected = database
        .complete_gmail_oauth_authorization(&CompleteGmailOAuthAuthorization {
            authorization_id: reconnect_authorization_id,
            account_id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            provider_subject,
            email: EmailAddress::parse(format!(
                "reconnect-updated-{}@example.test",
                owner.profile.id
            ))
            .expect("updated email should be valid"),
            granted_scopes: vec!["https://www.googleapis.com/auth/gmail.readonly".to_owned()],
            refresh_token: None,
        })
        .await
        .expect("matching reconnect should complete");
    assert_eq!(reconnected.id, account_id);
    let connection = database
        .gmail_sync_connection(account_id, owner.profile.id, personal.id)
        .await
        .expect("sync connection should load")
        .expect("sync connection should remain active");
    assert_eq!(connection.refresh_token.ciphertext, vec![b'r'; 32]);
    assert_eq!(
        connection.refresh_token.nonce,
        vec![b'r'.wrapping_add(1); 24]
    );
    assert_eq!(connection.provider_history_id.as_deref(), Some("777"));
    let expired_authorization_id = Uuid::now_v7();
    let mut expired_state = expired_authorization_id.as_bytes().to_vec();
    expired_state.extend_from_slice(expired_authorization_id.as_bytes());
    sqlx::query(
        "INSERT INTO gmail_oauth_authorizations (
            id, user_id, workspace_id, session_id, device_id, state_verifier,
            pkce_verifier_ciphertext, pkce_nonce, encryption_key_version,
            client_kind, status, expires_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, 1, 'macos', 'pending', $9
        )",
    )
    .bind(expired_authorization_id)
    .bind(owner.profile.id)
    .bind(personal.id)
    .bind(owner.session_id)
    .bind(owner.device.id)
    .bind(expired_state)
    .bind(vec![52_u8; 48])
    .bind(vec![53_u8; 24])
    .bind(OffsetDateTime::now_utc() - TimeDuration::minutes(1))
    .execute(&pool)
    .await
    .expect("expired authorization fixture should persist");
    assert!(
        database
            .expire_gmail_oauth_authorizations()
            .await
            .expect("expired authorization cleanup should succeed")
            >= 1
    );
    let (expired_status, has_pkce): (String, bool) = sqlx::query_as(
        "SELECT status,
            pkce_verifier_ciphertext IS NOT NULL
              OR pkce_nonce IS NOT NULL
              OR encryption_key_version IS NOT NULL
         FROM gmail_oauth_authorizations
         WHERE id = $1",
    )
    .bind(expired_authorization_id)
    .fetch_one(&pool)
    .await
    .expect("expired authorization should load");
    assert_eq!(expired_status, "expired");
    assert!(!has_pkce);
    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(clippy::too_many_lines)] // Keep the complete create, isolate, decide, and replay lifecycle visible.
async fn recommendation_decisions_are_scoped_versioned_and_idempotent() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let other_owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("second fixture owner should exist");
    let recommendation_id = Uuid::now_v7();
    let recommendation = database
        .create_recommendation(&NewRecommendation {
            id: recommendation_id,
            user_id: owner.profile.id,
            workspace_id: None,
            project_id: None,
            goal_id: None,
            signal_id: None,
            title: "마감이 가까운 일을 먼저 정리하세요".to_owned(),
            rationale: "오늘이 기한인 열린 일이 있습니다.".to_owned(),
            expected_effect: "마감 지연 위험을 줄입니다.".to_owned(),
            risk_summary: Some("다른 일의 시작이 늦어질 수 있습니다.".to_owned()),
            confidence: 94,
            urgency: 3,
            impact: 2,
            risk_level: 1,
            effort_minutes: Some(20),
            suggested_action_kind: Some(SuggestedActionKind::Review),
            suggested_entity_id: None,
            valid_until: Some(OffsetDateTime::now_utc() + TimeDuration::days(1)),
        })
        .await
        .expect("recommendation should persist");
    assert_eq!(recommendation.status, RecommendationStatus::Pending);

    let active = database
        .active_recommendations_for_user(owner.profile.id, OffsetDateTime::now_utc(), 10)
        .await
        .expect("owner recommendations should load");
    assert_eq!(active.len(), 1);
    assert_eq!(active[0].id, recommendation_id);
    assert!(
        database
            .active_recommendations_for_user(other_owner.profile.id, OffsetDateTime::now_utc(), 10,)
            .await
            .expect("other owner recommendations should load")
            .is_empty()
    );

    let revisit_at = OffsetDateTime::now_utc() + TimeDuration::hours(1);
    let DecideRecommendationOutcome::Applied(deferred) = database
        .decide_recommendation(&DecideRecommendation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            recommendation_id,
            decision: RecommendationDecision::Defer,
            reason: Some("점심 이후 다시 확인합니다.".to_owned()),
            revisit_at: Some(revisit_at),
            expected_version: recommendation.version,
        })
        .await
        .expect("defer decision should persist")
    else {
        panic!("defer decision should be applied");
    };
    assert!(
        database
            .active_recommendations_for_user(owner.profile.id, OffsetDateTime::now_utc(), 10)
            .await
            .expect("deferred inbox should load")
            .is_empty()
    );
    let revisited = database
        .active_recommendations_for_user(
            owner.profile.id,
            revisit_at + TimeDuration::seconds(1),
            10,
        )
        .await
        .expect("due deferred recommendation should load");
    assert_eq!(revisited[0].status, RecommendationStatus::Deferred);

    let decision_id = Uuid::now_v7();
    let command = DecideRecommendation {
        id: decision_id,
        user_id: owner.profile.id,
        recommendation_id,
        decision: RecommendationDecision::Approve,
        reason: Some("오늘 먼저 확인합니다.".to_owned()),
        revisit_at: None,
        expected_version: deferred.version,
    };
    let DecideRecommendationOutcome::Applied(approved) = database
        .decide_recommendation(&command)
        .await
        .expect("decision should persist")
    else {
        panic!("first decision should be applied");
    };
    assert_eq!(approved.status, RecommendationStatus::Executed);
    assert_eq!(approved.version, deferred.version + 2);

    assert!(matches!(
        database
            .decide_recommendation(&command)
            .await
            .expect("identical decision should replay"),
        DecideRecommendationOutcome::Replayed(replayed)
            if replayed.status == RecommendationStatus::Executed
    ));
    assert!(matches!(
        database
            .decide_recommendation(&DecideRecommendation {
                decision: RecommendationDecision::Reject,
                ..command
            })
            .await
            .expect("conflicting replay should be classified"),
        DecideRecommendationOutcome::VersionConflict
    ));
    assert!(matches!(
        database
            .decide_recommendation(&DecideRecommendation {
                id: Uuid::now_v7(),
                user_id: other_owner.profile.id,
                recommendation_id,
                decision: RecommendationDecision::Approve,
                reason: None,
                revisit_at: None,
                expected_version: 1,
            })
            .await
            .expect("cross-owner lookup should not leak existence"),
        DecideRecommendationOutcome::NotFound
    ));

    database.close().await;
}

#[tokio::test]
#[allow(clippy::too_many_lines)] // Keep every allowed and forbidden failed-state transition in one regression test.
async fn failed_recommendations_only_accept_a_fresh_analysis_request() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let now = OffsetDateTime::now_utc();

    let mut failed_recommendations = Vec::new();
    for suffix in ["retry", "approve", "reject", "defer"] {
        let recommendation = database
            .create_recommendation(&NewRecommendation {
                id: Uuid::now_v7(),
                user_id: owner.profile.id,
                workspace_id: None,
                project_id: None,
                goal_id: None,
                signal_id: None,
                title: format!("실패한 제안 {suffix}"),
                rationale: "이전 분석이 완료되지 않았습니다.".to_owned(),
                expected_effect: "분석을 다시 요청할 수 있습니다.".to_owned(),
                risk_summary: Some("실패 상태에서는 다른 결정을 허용하지 않습니다.".to_owned()),
                confidence: 80,
                urgency: 2,
                impact: 2,
                risk_level: 1,
                effort_minutes: Some(10),
                suggested_action_kind: Some(SuggestedActionKind::RequestAnalysis),
                suggested_entity_id: None,
                valid_until: Some(now + TimeDuration::days(1)),
            })
            .await
            .expect("recommendation should persist");
        let version = sqlx::query_scalar::<_, i64>(
            "UPDATE recommendations
             SET status = 'failed'
             WHERE id = $1 AND user_id = $2
             RETURNING version",
        )
        .bind(recommendation.id)
        .bind(owner.profile.id)
        .fetch_one(&pool)
        .await
        .expect("recommendation should enter failed state");
        failed_recommendations.push((recommendation.id, version));
    }

    let (retry_id, retry_version) = failed_recommendations[0];
    let DecideRecommendationOutcome::Applied(retried) = database
        .decide_recommendation(&DecideRecommendation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            recommendation_id: retry_id,
            decision: RecommendationDecision::RequestAnalysis,
            reason: Some("최신 상태로 다시 분석합니다.".to_owned()),
            revisit_at: None,
            expected_version: retry_version,
        })
        .await
        .expect("failed recommendation retry should be evaluated")
    else {
        panic!("request_analysis should be the only allowed failed-state transition");
    };
    assert_eq!(
        retried.status,
        RecommendationStatus::AnalysisRequested,
        "retry should return the recommendation to the analysis queue"
    );

    for ((recommendation_id, expected_version), decision) in
        failed_recommendations.into_iter().skip(1).zip([
            RecommendationDecision::Approve,
            RecommendationDecision::Reject,
            RecommendationDecision::Defer,
        ])
    {
        let outcome = database
            .decide_recommendation(&DecideRecommendation {
                id: Uuid::now_v7(),
                user_id: owner.profile.id,
                recommendation_id,
                decision,
                reason: Some("실패 상태 전이 보호를 확인합니다.".to_owned()),
                revisit_at: matches!(decision, RecommendationDecision::Defer)
                    .then_some(now + TimeDuration::hours(1)),
                expected_version,
            })
            .await
            .expect("disallowed decision should be classified");
        assert!(
            matches!(outcome, DecideRecommendationOutcome::VersionConflict),
            "failed recommendations must reject {decision:?}"
        );
        let status = sqlx::query_scalar::<_, String>(
            "SELECT status FROM recommendations WHERE id = $1 AND user_id = $2",
        )
        .bind(recommendation_id)
        .bind(owner.profile.id)
        .fetch_one(&pool)
        .await
        .expect("recommendation status should load");
        assert_eq!(status, "failed");
    }

    pool.close().await;
    database.close().await;
}

#[tokio::test]
async fn approved_action_without_inline_executor_stays_in_the_active_decision_inbox() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let now = OffsetDateTime::now_utc();
    let recommendation = database
        .create_recommendation(&NewRecommendation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: None,
            project_id: None,
            goal_id: None,
            signal_id: None,
            title: "후속 확인 일을 추가하세요".to_owned(),
            rationale: "담당자가 정해지지 않은 업무가 있습니다.".to_owned(),
            expected_effect: "업무 소유자를 분명히 정할 수 있습니다.".to_owned(),
            risk_summary: Some("담당자를 확인하기 전에는 자동 생성하지 않습니다.".to_owned()),
            confidence: 90,
            urgency: 2,
            impact: 2,
            risk_level: 1,
            effort_minutes: Some(10),
            suggested_action_kind: Some(SuggestedActionKind::CreateTask),
            suggested_entity_id: None,
            valid_until: Some(now + TimeDuration::days(1)),
        })
        .await
        .expect("recommendation should persist");

    let DecideRecommendationOutcome::Applied(approved) = database
        .decide_recommendation(&DecideRecommendation {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            recommendation_id: recommendation.id,
            decision: RecommendationDecision::Approve,
            reason: Some("실행 준비가 되면 생성합니다.".to_owned()),
            revisit_at: None,
            expected_version: recommendation.version,
        })
        .await
        .expect("approval should persist")
    else {
        panic!("approval should be applied");
    };
    assert_eq!(approved.status, RecommendationStatus::Approved);

    let active = database
        .active_decisions_for_user(owner.profile.id, now, 10)
        .await
        .expect("approved action awaiting an executor should remain visible");
    assert_eq!(active.len(), 1);
    assert_eq!(active[0].id, recommendation.id);
    assert_eq!(active[0].status, RecommendationStatus::Approved);

    database.close().await;
}

#[tokio::test]
#[allow(clippy::too_many_lines)] // Verify three owner decisions and the assistant completion audit share one transaction.
async fn agent_recommendation_actions_commit_decisions_and_turn_audit_atomically() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let now = OffsetDateTime::now_utc();
    let create_recommendation = |id, title: &str| NewRecommendation {
        id,
        user_id: owner.profile.id,
        workspace_id: None,
        project_id: None,
        goal_id: None,
        signal_id: None,
        title: title.to_owned(),
        rationale: "소유자의 명시적인 판단이 필요합니다.".to_owned(),
        expected_effect: "다음 행동을 분명히 정할 수 있습니다.".to_owned(),
        risk_summary: Some("결정을 미루면 후속 작업이 늦어질 수 있습니다.".to_owned()),
        confidence: 95,
        urgency: 2,
        impact: 2,
        risk_level: 1,
        effort_minutes: Some(10),
        suggested_action_kind: Some(SuggestedActionKind::Review),
        suggested_entity_id: None,
        valid_until: Some(now + TimeDuration::days(2)),
    };
    let approved = database
        .create_recommendation(&create_recommendation(
            Uuid::now_v7(),
            "계약 검토 범위를 승인하세요",
        ))
        .await
        .expect("approval recommendation should persist");
    let rejected = database
        .create_recommendation(&create_recommendation(
            Uuid::now_v7(),
            "불필요한 자동화를 검토하세요",
        ))
        .await
        .expect("rejection recommendation should persist");
    let deferred = database
        .create_recommendation(&create_recommendation(
            Uuid::now_v7(),
            "다음 주 예산을 확인하세요",
        ))
        .await
        .expect("defer recommendation should persist");

    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: owner.profile.id,
            title: Some("결정 처리".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: owner.profile.id,
            conversation_id,
            content: "첫 번째는 승인하고, 두 번째는 거절하고, 세 번째는 내일 다시 보여 줘"
                .to_owned(),
        })
        .await
        .expect("turn should queue");
    let runner_id = "recommendation-decision-agent";
    let claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("job should claim")
        .expect("queued job should exist");
    assert_eq!(claim.id, queued.job_id);
    assert!(
        database
            .start_agent_job(
                claim.id,
                runner_id,
                "thread-recommendation-decisions",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );

    let approve_decision_id = Uuid::now_v7();
    let reject_decision_id = Uuid::now_v7();
    let defer_decision_id = Uuid::now_v7();
    let revisit_at = now + TimeDuration::days(1);
    let actions = [
        AgentActionCommand::ApproveRecommendation {
            decision_id: approve_decision_id,
            recommendation_id: approved.id,
            expected_version: approved.version,
            reason: Some("계약 범위를 확인했습니다.".to_owned()),
        },
        AgentActionCommand::RejectRecommendation {
            decision_id: reject_decision_id,
            recommendation_id: rejected.id,
            expected_version: rejected.version,
            reason: Some("현재는 자동화하지 않습니다.".to_owned()),
        },
        AgentActionCommand::DeferRecommendation {
            decision_id: defer_decision_id,
            recommendation_id: deferred.id,
            expected_version: deferred.version,
            reason: Some("내일 예산을 확인합니다.".to_owned()),
            revisit_at,
        },
    ];
    let assistant_message_id = Uuid::now_v7();
    assert!(
        database
            .complete_agent_job_with_actions(
                claim.id,
                runner_id,
                assistant_message_id,
                "결정 3건을 처리했어요.",
                Some(&AssistantPresentation {
                    kind: AssistantPresentationKind::Summary,
                    title: "결정 3건을 처리했어요".to_owned(),
                    items: Vec::new(),
                    layout: AssistantPresentationLayout::Stack,
                    sections: Vec::new(),
                    focus_item_id: None,
                }),
                &actions,
            )
            .await
            .expect("decisions and assistant turn should commit")
    );

    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let statuses: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT id, status
         FROM recommendations
         WHERE id = ANY($1)
         ORDER BY id",
    )
    .bind(vec![approved.id, rejected.id, deferred.id])
    .fetch_all(&pool)
    .await
    .expect("recommendation statuses should load");
    assert_eq!(statuses.len(), 3);
    assert!(statuses.contains(&(approved.id, "executed".to_owned())));
    assert!(statuses.contains(&(rejected.id, "rejected".to_owned())));
    assert!(statuses.contains(&(deferred.id, "deferred".to_owned())));

    let decision_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)
         FROM recommendation_decisions
         WHERE id = ANY($1)",
    )
    .bind(vec![
        approve_decision_id,
        reject_decision_id,
        defer_decision_id,
    ])
    .fetch_one(&pool)
    .await
    .expect("recommendation decisions should load");
    assert_eq!(decision_count, 3);
    let review_result_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)
         FROM recommendation_action_results
         WHERE id = $1 AND recommendation_id = $2 AND status = 'succeeded'",
    )
    .bind(approve_decision_id)
    .bind(approved.id)
    .fetch_one(&pool)
    .await
    .expect("approved review result should load");
    assert_eq!(review_result_count, 1);

    let action_audit: Vec<(i16, String, Uuid)> = sqlx::query_as(
        "SELECT action_index, action_type, entity_id
         FROM agent_job_action_executions
         WHERE job_id = $1
         ORDER BY action_index",
    )
    .bind(queued.job_id)
    .fetch_all(&pool)
    .await
    .expect("agent action audit should load");
    assert_eq!(
        action_audit,
        vec![
            (0, "approve_recommendation".to_owned(), approved.id),
            (1, "reject_recommendation".to_owned(), rejected.id),
            (2, "defer_recommendation".to_owned(), deferred.id),
        ]
    );
    let completion: (String, i16, i64) = sqlx::query_as(
        "SELECT state, executed_action_count,
            (SELECT COUNT(*) FROM messages
             WHERE id = $2 AND agent_job_id = $1
               AND role = 'assistant' AND status = 'completed')
         FROM agent_jobs
         WHERE id = $1",
    )
    .bind(queued.job_id)
    .bind(assistant_message_id)
    .fetch_one(&pool)
    .await
    .expect("completed job audit should load");
    assert_eq!(completion, ("completed".to_owned(), 3, 1));

    let stale = database
        .create_recommendation(&create_recommendation(
            Uuid::now_v7(),
            "오래된 결정을 거절하세요",
        ))
        .await
        .expect("stale recommendation fixture should persist");
    let stale_queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: owner.profile.id,
            conversation_id,
            content: "이 결정은 거절해 줘".to_owned(),
        })
        .await
        .expect("stale turn should queue");
    let stale_claim = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("stale job should claim")
        .expect("stale queued job should exist");
    assert_eq!(stale_claim.id, stale_queued.job_id);
    assert!(
        database
            .start_agent_job(
                stale_claim.id,
                runner_id,
                "thread-stale-recommendation-decision",
                Duration::from_secs(30),
            )
            .await
            .expect("stale job should start")
    );
    let stale_decision_id = Uuid::now_v7();
    let stale_message_id = Uuid::now_v7();
    assert!(matches!(
        database
            .complete_agent_job_with_action(
                stale_claim.id,
                runner_id,
                stale_message_id,
                "결정을 거절했어요.",
                None,
                &AgentActionCommand::RejectRecommendation {
                    decision_id: stale_decision_id,
                    recommendation_id: stale.id,
                    expected_version: stale.version + 1,
                    reason: None,
                },
            )
            .await,
        Err(StorageError::IdentityConflict)
    ));
    let rolled_back: (String, i64, i64, String) = sqlx::query_as(
        "SELECT job.state,
            (SELECT COUNT(*) FROM messages WHERE id = $2),
            (SELECT COUNT(*) FROM recommendation_decisions WHERE id = $3),
            recommendation.status
         FROM agent_jobs AS job
         INNER JOIN recommendations AS recommendation ON recommendation.id = $4
         WHERE job.id = $1",
    )
    .bind(stale_queued.job_id)
    .bind(stale_message_id)
    .bind(stale_decision_id)
    .bind(stale.id)
    .fetch_one(&pool)
    .await
    .expect("rolled-back decision state should load");
    assert_eq!(
        rolled_back,
        ("running".to_owned(), 0, 0, "pending".to_owned())
    );

    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(clippy::too_many_lines)] // Verify conflict persistence, agent execution, and automatic inbox cleanup as one lifecycle.
async fn resolved_conversation_schedule_conflict_leaves_the_active_decision_inbox() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: owner.profile.id,
            title: Some("일정 조정".to_owned()),
            surface: ConversationSurface::Chat,
        })
        .await
        .expect("conversation should persist");
    let queued = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: owner.profile.id,
            conversation_id,
            content: "그럼 오후 4시에 추가해 줘".to_owned(),
        })
        .await
        .expect("turn should queue");
    let now = OffsetDateTime::now_utc();
    let recommendation = database
        .record_schedule_request_conflict(&NewScheduleRequestConflict {
            user_id: owner.profile.id,
            conversation_id,
            agent_job_id: queued.job_id,
            conflicting_schedule_id: None,
            rationale: "오후 3시에는 회사 회의가 있어 치과 일정을 추가하지 않았어요.".to_owned(),
            expected_effect: "오후 4시로 조정하면 두 일정을 모두 준비할 수 있어요.".to_owned(),
            risk_summary: "이동 시간을 함께 확인해 주세요.".to_owned(),
            valid_until: now + TimeDuration::days(1),
        })
        .await
        .expect("schedule conflict should enter the decision inbox");
    assert_eq!(recommendation.status, RecommendationStatus::Pending);
    assert_eq!(
        recommendation.suggested_action_kind,
        Some(SuggestedActionKind::RequestAnalysis)
    );
    assert_eq!(recommendation.suggested_entity_id, Some(conversation_id));
    assert_eq!(
        database
            .active_recommendations_for_user(owner.profile.id, now, 10)
            .await
            .expect("active recommendations should load")
            .len(),
        1
    );

    let decisions = database
        .active_decisions_for_user(owner.profile.id, now, 10)
        .await
        .expect("active decisions should load");
    assert_eq!(decisions.len(), 1);
    assert_eq!(decisions[0].id, recommendation.id);

    let runner_id = "schedule-conflict-resolution";
    let claimed = database
        .claim_next_agent_job(runner_id, Duration::from_secs(30))
        .await
        .expect("job should claim")
        .expect("queued job should exist");
    assert!(
        database
            .start_agent_job(
                claimed.id,
                runner_id,
                "thread-schedule-conflict",
                Duration::from_secs(30),
            )
            .await
            .expect("job should start")
    );
    assert!(
        database
            .complete_agent_job_with_actions(
                claimed.id,
                runner_id,
                Uuid::now_v7(),
                "치과 일정을 추가했어요.",
                None,
                &[AgentActionCommand::CreateSchedule {
                    id: Uuid::now_v7(),
                    project_id: None,
                    task_id: None,
                    title: "치과".to_owned(),
                    notes: None,
                    starts_at: now + TimeDuration::hours(4),
                    ends_at: now + TimeDuration::hours(5),
                    time_zone: "Asia/Seoul".to_owned(),
                    allow_schedule_conflict: false,
                }],
            )
            .await
            .expect("resolved schedule action should commit")
    );

    assert!(
        database
            .active_recommendations_for_user(owner.profile.id, now, 10)
            .await
            .expect("resolved inbox should load")
            .is_empty()
    );
    assert!(
        database
            .active_decisions_for_user(owner.profile.id, now, 10)
            .await
            .expect("resolved decisions should load")
            .is_empty()
    );
    let history = database
        .recommendation_history_for_user(owner.profile.id, 10)
        .await
        .expect("decision history should load");
    assert_eq!(history[0].id, recommendation.id);
    assert_eq!(history[0].status, RecommendationStatus::Expired);
    let decision_history = database
        .decision_history_for_user(owner.profile.id, 10)
        .await
        .expect("decision history should load");
    assert_eq!(decision_history.len(), 1);
    assert_eq!(decision_history[0].id, recommendation.id);
    assert_eq!(decision_history[0].status, RecommendationStatus::Expired);
    database.close().await;
}

#[tokio::test]
#[allow(clippy::too_many_lines)] // Keep brief filtering and the review-action lifecycle in one scenario.
async fn work_brief_refresh_generates_one_actionable_recommendation_per_active_signal() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let now = OffsetDateTime::now_utc();
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            project_id: None,
            parent_task_id: None,
            title: "마감된 계약서 검토".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 3,
            due_at: Some(now - TimeDuration::hours(1)),
        })
        .await
        .expect("overdue task should persist");

    let generated = database
        .refresh_work_brief(owner.profile.id, now)
        .await
        .expect("work brief should refresh");
    assert_eq!(generated.len(), 1);
    assert_eq!(generated[0].suggested_entity_id, Some(task.id));
    assert_eq!(generated[0].status, RecommendationStatus::Pending);
    let active_decisions = database
        .active_decisions_for_user(owner.profile.id, now, 10)
        .await
        .expect("structured work risks should enter decisions");
    assert_eq!(active_decisions.len(), 1);
    assert_eq!(active_decisions[0].id, generated[0].id);

    let repeated = database
        .refresh_work_brief(owner.profile.id, now + TimeDuration::minutes(1))
        .await
        .expect("repeated refresh should be idempotent");
    assert_eq!(repeated.len(), 1);
    assert_eq!(repeated[0].id, generated[0].id);

    let decision = DecideRecommendation {
        id: Uuid::now_v7(),
        user_id: owner.profile.id,
        recommendation_id: generated[0].id,
        decision: RecommendationDecision::Approve,
        reason: None,
        revisit_at: None,
        expected_version: generated[0].version,
    };
    let outcome = database
        .decide_recommendation(&decision)
        .await
        .expect("recommendation decision should persist");
    let DecideRecommendationOutcome::Applied(executed) = outcome else {
        panic!("review approval should be applied");
    };
    assert_eq!(executed.status, RecommendationStatus::Executed);
    let replayed = database
        .decide_recommendation(&decision)
        .await
        .expect("recommendation decision should replay");
    let DecideRecommendationOutcome::Replayed(replayed) = replayed else {
        panic!("identical review approval should replay");
    };
    assert_eq!(replayed.status, RecommendationStatus::Executed);
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let action_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM recommendation_action_results
         WHERE recommendation_id = $1 AND action_type = 'review' AND status = 'succeeded'",
    )
    .bind(generated[0].id)
    .fetch_one(&pool)
    .await
    .expect("action result should be queryable");
    assert_eq!(action_count, 1);
    pool.close().await;
    let history = database
        .recommendation_history_for_user(owner.profile.id, 20)
        .await
        .expect("recommendation history should load");
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].id, generated[0].id);
    assert_eq!(history[0].status, RecommendationStatus::Executed);
    let decision_history = database
        .decision_history_for_user(owner.profile.id, 20)
        .await
        .expect("review history should remain auditable");
    assert_eq!(decision_history.len(), 1);
    assert_eq!(decision_history[0].id, generated[0].id);
    assert_eq!(decision_history[0].status, RecommendationStatus::Executed);
    assert!(
        database
            .refresh_work_brief(owner.profile.id, now + TimeDuration::minutes(2))
            .await
            .expect("handled advice should not be recreated")
            .is_empty()
    );

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The context regression keeps schedule, goal, and workspace-scoped Gmail fixtures visible together."
)]
async fn work_brief_keeps_workspace_gmail_out_of_the_user_global_context() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        1,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let personal_workspace_id = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("owner workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist")
        .id;
    let gmail_account_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO gmail_accounts (
            id, user_id, workspace_id, provider_subject, email, status,
            granted_scopes
        ) VALUES ($1, $2, $3, $4, $5, 'active', $6)",
    )
    .bind(gmail_account_id)
    .bind(owner.profile.id)
    .bind(personal_workspace_id)
    .bind(format!("brief-gmail-subject-{}", owner.profile.id))
    .bind(format!("brief-gmail-{}@example.test", owner.profile.id))
    .bind(vec![
        "https://www.googleapis.com/auth/gmail.readonly".to_owned(),
    ])
    .execute(
        &sqlx::PgPool::connect(&database_url)
            .await
            .expect("test database should be reachable"),
    )
    .await
    .expect("Gmail account should persist");
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole-second fixture time");
    database
        .create_schedule_entry(&NewScheduleEntry {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            title: "주간 계획 검토".to_owned(),
            notes: None,
            starts_at: now + TimeDuration::hours(1),
            ends_at: now + TimeDuration::hours(2),
            time_zone: "Asia/Seoul".to_owned(),
        })
        .await
        .expect("upcoming schedule should persist");
    let goal = database
        .create_goal(&NewGoal {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: None,
            project_id: None,
            title: "이번 주 핵심 업무 마무리".to_owned(),
            desired_outcome: "우선순위가 높은 업무를 끝낸다.".to_owned(),
            target_at: Some(now + TimeDuration::days(3)),
        })
        .await
        .expect("goal should persist");
    database
        .apply_gmail_inbox_sync(
            gmail_account_id,
            owner.profile.id,
            personal_workspace_id,
            &[ProviderGmailMessage {
                provider_message_id: format!("brief-message-{}", owner.profile.id),
                provider_thread_id: format!("brief-thread-{}", owner.profile.id),
                received_at: Some(now),
                sender: Some("업무 담당자 <owner@example.test>".to_owned()),
                subject: Some("확인이 필요한 요청".to_owned()),
                snippet: Some("오늘 안에 확인해 주세요.".to_owned()),
                body_text: Some("오늘 안에 확인해 주세요.".to_owned()),
                reference_links: Vec::new(),
                list_id: None,
                list_unsubscribe: false,
                precedence: None,
                auto_submitted: None,
                is_unread: true,
            }],
        )
        .await
        .expect("inbox metadata should persist");

    let generated = database
        .refresh_work_brief(owner.profile.id, now)
        .await
        .expect("context-aware work brief should refresh");

    assert_eq!(generated.len(), 2);
    assert!(generated.iter().any(|item| item.goal_id == Some(goal.id)));
    assert!(
        generated
            .iter()
            .any(|item| item.title.contains("주간 계획 검토"))
    );
    assert!(
        generated
            .iter()
            .all(|item| item.title != "읽지 않은 메일을 확인하세요")
    );

    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The integration scenario intentionally verifies the complete meeting analysis and review transaction."
)]
async fn meeting_analysis_moves_from_transcript_to_owner_review() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let setup_pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test setup pool should connect");
    let database =
        Database::connect_lazy(&SecretString::from(database_url), 1, Duration::from_secs(2))
            .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let meeting_id = Uuid::now_v7();
    database
        .create_meeting(&NewMeeting {
            id: meeting_id,
            user_id: owner.profile.id,
            workspace_id: None,
            project_id: None,
            title: "출시 준비 회의".to_owned(),
            purpose: Some("출시 전 계약 검토 범위와 담당자를 확정한다.".to_owned()),
            participants: vec!["조지민".to_owned(), "김경주".to_owned()],
            transcript: "지민: 내일까지 계약 흐름을 검토해요.\n담당자: 오전에 확인할게요."
                .to_owned(),
            started_at: Some(OffsetDateTime::now_utc()),
            duration_seconds: Some(900),
        })
        .await
        .expect("meeting should persist");
    let runner = "meeting-integration-runner";
    let claimed = database
        .claim_next_meeting_analysis(runner, Duration::from_secs(30))
        .await
        .expect("analysis queue should load")
        .expect("new meeting should be claimable");
    assert_eq!(claimed.meeting_id, meeting_id);
    assert!(
        database
            .start_meeting_analysis(claimed.id, runner, Duration::from_secs(30))
            .await
            .expect("analysis should start")
    );
    let target_entity_id = Uuid::now_v7();
    let rejected_target_entity_id = Uuid::now_v7();
    let stale_target_entity_id = Uuid::now_v7();
    database
        .complete_meeting_analysis(
            &claimed,
            runner,
            &MeetingAnalysisResult {
                summary: "계약 등록 흐름을 출시 전에 다시 확인하기로 했어요.".to_owned(),
                topics: vec!["출시 준비".to_owned()],
                risks: vec!["검토가 늦어지면 출시 일정에 영향을 줄 수 있어요.".to_owned()],
                follow_up: Some("다음 회의에서 검토 결과를 확인해요.".to_owned()),
                decisions: vec![NewMeetingDecision {
                    id: Uuid::now_v7(),
                    content: "계약 등록 흐름을 다시 검토한다.".to_owned(),
                    rationale: None,
                    source_excerpt: "내일까지 계약 흐름을 검토해요.".to_owned(),
                    source_timestamp_seconds: None,
                }],
                action_items: vec![
                    NewMeetingActionItem {
                        id: Uuid::now_v7(),
                        target_entity_id,
                        kind: MeetingActionKind::Task,
                        project_id: None,
                        title: "계약 등록 흐름 검토".to_owned(),
                        notes: Some("출시 전 주요 경로를 확인해요.".to_owned()),
                        assignee_name: None,
                        priority: 2,
                        due_at: Some(OffsetDateTime::now_utc() + TimeDuration::days(1)),
                        starts_at: None,
                        ends_at: None,
                        time_zone: None,
                        source_excerpt: "내일까지 계약 흐름을 검토해요.".to_owned(),
                        confidence: 95,
                    },
                    NewMeetingActionItem {
                        id: Uuid::now_v7(),
                        target_entity_id: rejected_target_entity_id,
                        kind: MeetingActionKind::Task,
                        project_id: None,
                        title: "불필요한 검토 후보".to_owned(),
                        notes: None,
                        assignee_name: None,
                        priority: 0,
                        due_at: None,
                        starts_at: None,
                        ends_at: None,
                        time_zone: None,
                        source_excerpt: "추가 검토가 필요할 수도 있어요.".to_owned(),
                        confidence: 60,
                    },
                    NewMeetingActionItem {
                        id: Uuid::now_v7(),
                        target_entity_id: stale_target_entity_id,
                        kind: MeetingActionKind::Task,
                        project_id: None,
                        title: "교정 전 제안".to_owned(),
                        notes: None,
                        assignee_name: None,
                        priority: 1,
                        due_at: None,
                        starts_at: None,
                        ends_at: None,
                        time_zone: None,
                        source_excerpt: "교정 전에 생성된 제안이에요.".to_owned(),
                        confidence: 70,
                    },
                ],
            },
        )
        .await
        .expect("analysis should persist");

    let detail = database
        .meeting_detail_for_user(owner.profile.id, meeting_id)
        .await
        .expect("meeting detail should load")
        .expect("meeting should remain visible");
    assert_eq!(detail.meeting.status, MeetingStatus::ReviewReady);
    assert_eq!(detail.decisions.len(), 1);
    assert_eq!(detail.action_items.len(), 3);
    let suggested = detail
        .action_items
        .iter()
        .find(|item| item.target_entity_id == target_entity_id)
        .expect("primary suggestion should exist");
    assert_eq!(suggested.status, MeetingActionStatus::Suggested);
    let stale_suggestion = detail
        .action_items
        .iter()
        .find(|item| item.target_entity_id == stale_target_entity_id)
        .expect("stale candidate should exist")
        .clone();
    assert_eq!(
        detail.meeting.purpose.as_deref(),
        Some("출시 전 계약 검토 범위와 담당자를 확정한다.")
    );
    assert_eq!(detail.meeting.participants, ["조지민", "김경주"]);

    let reviewed = database
        .update_meeting_action_item(&MeetingActionItemUpdate {
            id: suggested.id,
            meeting_id,
            user_id: owner.profile.id,
            expected_version: suggested.version,
            kind: MeetingActionKind::Task,
            title: "계약 등록 흐름 최종 검토".to_owned(),
            notes: Some("출시 전에 누락 조항까지 확인해요.".to_owned()),
            assignee_name: Some("김경주".to_owned()),
            priority: 3,
            due_at: Some(OffsetDateTime::now_utc() + TimeDuration::days(2)),
            starts_at: None,
            ends_at: None,
            time_zone: None,
        })
        .await
        .expect("suggestion update should persist")
        .expect("current suggestion version should match");
    assert_eq!(reviewed.assignee_name.as_deref(), Some("김경주"));
    assert_eq!(reviewed.priority, 3);

    database
        .decide_meeting_action_item(
            owner.profile.id,
            meeting_id,
            reviewed.id,
            MeetingActionStatus::Applied,
        )
        .await
        .expect("reviewed suggestion should be applied");
    let rejected_item_id = detail
        .action_items
        .iter()
        .find(|item| item.target_entity_id == rejected_target_entity_id)
        .expect("rejectable suggestion should exist")
        .id;
    database
        .decide_meeting_action_item(
            owner.profile.id,
            meeting_id,
            rejected_item_id,
            MeetingActionStatus::Rejected,
        )
        .await
        .expect("unused suggestion should be rejected");

    let first_speaker_id = Uuid::now_v7();
    let second_speaker_id = Uuid::now_v7();
    let preserved_segment_id = Uuid::now_v7();
    let removed_segment_id = Uuid::now_v7();
    let replacement_segment_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO meeting_speakers (
            id, meeting_id, speaker_key, display_name, ordinal
         ) VALUES
            ($1, $2, 'SPEAKER_00', '조지민', 0),
            ($3, $2, 'SPEAKER_01', '김경주', 1)",
    )
    .bind(first_speaker_id)
    .bind(meeting_id)
    .bind(second_speaker_id)
    .execute(&setup_pool)
    .await
    .expect("normalized speaker fixture should persist");
    sqlx::query(
        "INSERT INTO meeting_transcript_segments (
            id, meeting_id, speaker_id, ordinal,
            starts_at_milliseconds, ends_at_milliseconds,
            text, confidence, is_final
         ) VALUES
            ($1, $2, $3, 0, 0, 1500, '계약 초안을 검토해요.', 92, FALSE),
            ($4, $2, $5, 1, 2000, 3500, '내일까지 확인할게요.', 85, TRUE)",
    )
    .bind(preserved_segment_id)
    .bind(meeting_id)
    .bind(first_speaker_id)
    .bind(removed_segment_id)
    .bind(second_speaker_id)
    .execute(&setup_pool)
    .await
    .expect("normalized segment fixture should persist");

    let before_edit = database
        .meeting_detail_for_user(owner.profile.id, meeting_id)
        .await
        .expect("meeting should reload before transcript edit")
        .expect("meeting should exist before transcript edit");
    let edit = MeetingTranscriptEdit {
        meeting_id,
        user_id: owner.profile.id,
        expected_version: before_edit.meeting.version,
        speakers: vec![
            EditedMeetingSpeaker {
                speaker_key: "SPEAKER_00".to_owned(),
                display_name: Some("조지민".to_owned()),
                ordinal: 0,
            },
            EditedMeetingSpeaker {
                speaker_key: "SPEAKER_01".to_owned(),
                display_name: Some("김경주".to_owned()),
                ordinal: 1,
            },
        ],
        segments: vec![
            EditedMeetingTranscriptSegment {
                id: preserved_segment_id,
                speaker_key: "SPEAKER_00".to_owned(),
                ordinal: 0,
                starts_at_milliseconds: 0,
                ends_at_milliseconds: 1_500,
                text: "계약 범위를 정해요.".to_owned(),
            },
            EditedMeetingTranscriptSegment {
                id: replacement_segment_id,
                speaker_key: "SPEAKER_01".to_owned(),
                ordinal: 1,
                starts_at_milliseconds: 2_000,
                ends_at_milliseconds: 3_500,
                text: "내일까지 확인할게요.".to_owned(),
            },
        ],
    };
    let committed_version = match database
        .replace_meeting_transcript_for_user(&edit)
        .await
        .expect("transcript edit should persist")
    {
        MeetingTranscriptUpdateOutcome::Updated(version) => version,
        outcome => panic!("unexpected transcript update outcome: {outcome:?}"),
    };
    assert!(committed_version > edit.expected_version);
    assert_eq!(
        database
            .replace_meeting_transcript_for_user(&edit)
            .await
            .expect("stale transcript edit should be classified"),
        MeetingTranscriptUpdateOutcome::Conflict
    );
    let mut foreign_edit = edit.clone();
    foreign_edit.user_id = Uuid::now_v7();
    assert_eq!(
        database
            .replace_meeting_transcript_for_user(&foreign_edit)
            .await
            .expect("foreign transcript edit should be hidden"),
        MeetingTranscriptUpdateOutcome::NotFound
    );
    let edited = database
        .meeting_detail_for_user(owner.profile.id, meeting_id)
        .await
        .expect("edited meeting should reload")
        .expect("edited meeting should exist");
    assert_eq!(edited.meeting.version, committed_version);
    assert!(edited.meeting.analyzed_at.is_none());
    assert_eq!(
        edited.meeting.summary.as_deref(),
        Some("계약 등록 흐름을 출시 전에 다시 확인하기로 했어요.")
    );
    assert_eq!(
        edited.meeting.transcript,
        "[00:00] 조지민: 계약 범위를 정해요.\n[00:02] 김경주: 내일까지 확인할게요."
    );
    assert_eq!(edited.speakers.len(), 2);
    assert_eq!(edited.transcript_segments.len(), 2);
    let preserved_segment = edited
        .transcript_segments
        .iter()
        .find(|segment| segment.id == preserved_segment_id)
        .expect("existing segment should retain its identity");
    assert_eq!(preserved_segment.confidence, Some(92));
    assert!(!preserved_segment.is_final);
    let replacement_segment = edited
        .transcript_segments
        .iter()
        .find(|segment| segment.id == replacement_segment_id)
        .expect("newly split segment should persist");
    assert_eq!(replacement_segment.confidence, None);
    assert!(replacement_segment.is_final);
    assert!(
        edited
            .transcript_segments
            .iter()
            .all(|segment| segment.id != removed_segment_id)
    );
    assert!(
        database
            .update_meeting_action_item(&MeetingActionItemUpdate {
                id: stale_suggestion.id,
                meeting_id,
                user_id: owner.profile.id,
                expected_version: stale_suggestion.version,
                kind: stale_suggestion.kind,
                title: "교정 전 제안을 수정하면 안 돼요.".to_owned(),
                notes: stale_suggestion.notes.clone(),
                assignee_name: stale_suggestion.assignee_name.clone(),
                priority: stale_suggestion.priority,
                due_at: stale_suggestion.due_at,
                starts_at: stale_suggestion.starts_at,
                ends_at: stale_suggestion.ends_at,
                time_zone: stale_suggestion.time_zone.clone(),
            })
            .await
            .expect("stale suggestion update should be classified")
            .is_none()
    );
    assert!(matches!(
        database
            .decide_meeting_action_item(
                owner.profile.id,
                meeting_id,
                stale_suggestion.id,
                MeetingActionStatus::Applied,
            )
            .await
            .expect_err("stale suggestion must not be applied"),
        StorageError::IdentityConflict
    ));

    assert!(matches!(
        database
            .retry_meeting_analysis(owner.profile.id, meeting_id, edited.meeting.version + 1,)
            .await
            .expect("stale reanalysis should be classified"),
        MeetingAnalysisRetryOutcome::Conflict
    ));
    assert!(matches!(
        database
            .retry_meeting_analysis(Uuid::now_v7(), meeting_id, edited.meeting.version)
            .await
            .expect("foreign reanalysis should be hidden"),
        MeetingAnalysisRetryOutcome::NotFound
    ));
    let requeued = database
        .retry_meeting_analysis(owner.profile.id, meeting_id, edited.meeting.version)
        .await
        .expect("reviewed meeting should be requeued");
    let MeetingAnalysisRetryOutcome::Requeued(requeued) = requeued else {
        panic!("reviewed meeting should be requeued");
    };
    assert_eq!(requeued.status, MeetingStatus::Queued);
    assert_eq!(
        requeued.summary.as_deref(),
        Some("계약 등록 흐름을 출시 전에 다시 확인하기로 했어요.")
    );
    let preserved = database
        .meeting_detail_for_user(owner.profile.id, meeting_id)
        .await
        .expect("requeued meeting should load")
        .expect("requeued meeting should exist");
    assert_eq!(preserved.decisions.len(), 1);
    assert_eq!(preserved.action_items.len(), 3);

    let reanalysis = database
        .claim_next_meeting_analysis(runner, Duration::from_secs(30))
        .await
        .expect("reanalysis queue should load")
        .expect("edited meeting should be claimable");
    assert_eq!(reanalysis.meeting_id, meeting_id);
    assert!(
        database
            .start_meeting_analysis(reanalysis.id, runner, Duration::from_secs(30))
            .await
            .expect("reanalysis should start")
    );
    let new_target_entity_id = Uuid::now_v7();
    let duplicate_applied_target_entity_id = Uuid::now_v7();
    database
        .complete_meeting_analysis(
            &reanalysis,
            runner,
            &MeetingAnalysisResult {
                summary: "교정된 회의록을 기준으로 다시 분석했어요.".to_owned(),
                topics: vec!["계약 범위".to_owned()],
                risks: Vec::new(),
                follow_up: None,
                decisions: vec![NewMeetingDecision {
                    id: Uuid::now_v7(),
                    content: "계약 범위를 확정한다.".to_owned(),
                    rationale: None,
                    source_excerpt: "계약 범위를 정해요.".to_owned(),
                    source_timestamp_seconds: Some(0),
                }],
                action_items: vec![
                    NewMeetingActionItem {
                        id: Uuid::now_v7(),
                        target_entity_id: new_target_entity_id,
                        kind: MeetingActionKind::Task,
                        project_id: None,
                        title: "교정된 계약 범위 확인".to_owned(),
                        notes: None,
                        assignee_name: Some("김경주".to_owned()),
                        priority: 2,
                        due_at: Some(OffsetDateTime::now_utc() + TimeDuration::days(1)),
                        starts_at: None,
                        ends_at: None,
                        time_zone: None,
                        source_excerpt: "내일까지 확인할게요.".to_owned(),
                        confidence: 93,
                    },
                    NewMeetingActionItem {
                        id: Uuid::now_v7(),
                        target_entity_id: duplicate_applied_target_entity_id,
                        kind: MeetingActionKind::Task,
                        project_id: None,
                        title: "  계약   등록 흐름 최종 검토  ".to_owned(),
                        notes: None,
                        assignee_name: Some("김경주".to_owned()),
                        priority: 3,
                        due_at: None,
                        starts_at: None,
                        ends_at: None,
                        time_zone: None,
                        source_excerpt: "이미 적용한 일과 같은 제안이에요.".to_owned(),
                        confidence: 90,
                    },
                ],
            },
        )
        .await
        .expect("replacement analysis should persist");
    let analyzed = database
        .meeting_detail_for_user(owner.profile.id, meeting_id)
        .await
        .expect("reanalyzed meeting should load")
        .expect("reanalyzed meeting should exist");
    assert_eq!(analyzed.meeting.status, MeetingStatus::ReviewReady);
    assert_eq!(analyzed.decisions.len(), 1);
    assert_eq!(analyzed.decisions[0].content, "계약 범위를 확정한다.");
    assert_eq!(analyzed.action_items.len(), 2);
    assert!(analyzed.action_items.iter().any(|item| {
        item.target_entity_id == target_entity_id && item.status == MeetingActionStatus::Applied
    }));
    assert!(analyzed.action_items.iter().any(|item| {
        item.target_entity_id == new_target_entity_id
            && item.status == MeetingActionStatus::Suggested
    }));
    assert!(
        analyzed
            .action_items
            .iter()
            .all(|item| item.target_entity_id != rejected_target_entity_id)
    );
    assert!(
        analyzed
            .action_items
            .iter()
            .all(|item| item.target_entity_id != stale_target_entity_id)
    );
    assert!(
        analyzed
            .action_items
            .iter()
            .all(|item| item.target_entity_id != duplicate_applied_target_entity_id)
    );

    database.close().await;
    setup_pool.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "This integration test intentionally exercises the full revision, decision, promotion, deletion, and workspace lifecycle in one fixture."
)]
async fn gmail_inflow_preserves_workspace_revision_decisions_and_promotion_lifecycle() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let android = database
        .provision_login(&provision_android_login_command(
            owner.profile.id,
            Uuid::now_v7(),
        ))
        .await
        .expect("Android notification fixture should exist");
    let push_token = EncryptedPushToken {
        ciphertext: vec![71; 48],
        nonce: vec![72; 24],
        fingerprint: vec![73; 32],
    };
    database
        .register_push_token(
            Uuid::now_v7(),
            owner.profile.id,
            android.device.id,
            &push_token,
        )
        .await
        .expect("Gmail notification token should register");
    let workspaces = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspaces should load");
    let personal = workspaces
        .iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let company = workspaces
        .iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Company)
        .expect("company workspace should exist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let account =
        insert_test_gmail_account(&pool, owner.profile.id, personal.id, "inflow-primary").await;
    let duplicate_account =
        insert_test_gmail_account(&pool, owner.profile.id, personal.id, "inflow-duplicate").await;
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole second fixture");
    // This scenario models live mail after connection, not an initial history import.
    sqlx::query("UPDATE gmail_accounts SET created_at = $2 - INTERVAL '2 minutes' WHERE id = $1")
        .bind(account)
        .bind(now)
        .execute(&pool)
        .await
        .expect("live Gmail fixture cutoff");
    let thread_id = format!("inflow-thread-{}", owner.profile.id);
    let partial_account = database
        .apply_gmail_inbox_sync_with_skipped_count(
            account,
            owner.profile.id,
            personal.id,
            &[
                gmail_provider_message("newest", &thread_id, now, "업무 요청", "동일 본문"),
                gmail_provider_message(
                    "oldest",
                    &thread_id,
                    now - TimeDuration::minutes(1),
                    "과거 요청",
                    "과거 본문",
                ),
            ],
            11,
        )
        .await
        .expect("good messages should commit despite more than ten malformed provider entries");
    assert_eq!(
        partial_account.last_error_code.as_deref(),
        Some("gmail.partial_message_failures")
    );
    let initial =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &thread_id).await;
    assert!(
        initial.provider_message_id.contains("newest"),
        "newest-first ingestion must not leave the oldest representative"
    );
    let runner = format!("gmail-test-{}", owner.profile.id);
    let job = prepare_gmail_inflow_analysis(
        &pool,
        owner.profile.id,
        personal.id,
        account,
        &thread_id,
        &runner,
    )
    .await;
    database
        .complete_gmail_inflow_analysis(&job, &runner, &new_task_gmail_analysis("업무 요청 정리"))
        .await
        .expect("analysis should complete");
    let ready =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &thread_id).await;
    let feed_now = OffsetDateTime::now_utc();
    let mail_alerts = database
        .inflow_notifications(
            owner.profile.id,
            (feed_now - TimeDuration::minutes(5)).unix_timestamp() * 1_000,
            Uuid::nil(),
            feed_now,
        )
        .await
        .expect("native notification feed should include ready Gmail work");
    assert_eq!(mail_alerts.len(), 1);
    assert_eq!(mail_alerts[0].id, ready.id);
    assert_eq!(mail_alerts[0].item_type, "gmail_inflow");
    assert!(!mail_alerts[0].existing_task);
    let weekly_report = database
        .weekly_report_for_workspace_at(owner.profile.id, personal.id, None, now)
        .await
        .expect("weekly report should include current Gmail attention");
    assert_eq!(weekly_report.actionable_chat_inflow_count, 0);
    assert_eq!(weekly_report.actionable_gmail_inflow_count, 1);
    assert_eq!(
        database
            .queue_due_push_reminders(now)
            .await
            .expect("ready Gmail attention should queue one notification"),
        1
    );
    assert_eq!(
        database
            .queue_due_push_reminders(now)
            .await
            .expect("unchanged Gmail attention should remain idempotent"),
        0
    );
    let deliveries = database
        .claim_push_deliveries("gmail-inflow-push-test-worker", 10)
        .await
        .expect("Gmail attention notification should be claimable");
    assert_eq!(deliveries.len(), 1);
    assert_eq!(deliveries[0].item_id, ready.id);
    assert_eq!(deliveries[0].item_type, "gmail_inflow");
    assert_eq!(deliveries[0].destination, "home");
    assert_eq!(deliveries[0].device_id, android.device.id);
    database
        .complete_push_delivery(
            deliveries[0].id,
            "gmail-inflow-push-test-worker",
            deliveries[0].attempt_count,
            200,
        )
        .await
        .expect("Gmail attention notification should complete");
    assert!(
        database
            .decide_gmail_inflow_candidate(
                owner.profile.id,
                personal.id,
                ready.id,
                ready.version,
                "defer",
                Some(now + TimeDuration::days(1)),
            )
            .await
            .expect("defer should persist")
    );
    assert!(
        database
            .gmail_inflow_candidate_page(
                owner.profile.id,
                personal.id,
                GmailInflowStatus::Attention,
                100,
                None,
            )
            .await
            .expect("attention should load")
            .items
            .iter()
            .all(|candidate| candidate.id != ready.id)
    );
    sqlx::query(
        "UPDATE gmail_inflow_candidates SET deferred_until = NOW() - INTERVAL '1 second'
         WHERE id = $1",
    )
    .bind(ready.id)
    .execute(&pool)
    .await
    .expect("fixture deferral should expire");
    let released =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &thread_id).await;
    assert_eq!(released.status, "pending");
    assert!(
        database
            .decide_gmail_inflow_candidate(
                owner.profile.id,
                personal.id,
                released.id,
                released.version,
                "dismiss",
                None,
            )
            .await
            .expect("dismiss should persist")
    );
    database
        .apply_gmail_inbox_sync(
            account,
            owner.profile.id,
            personal.id,
            &[gmail_provider_message(
                "reply",
                &thread_id,
                now + TimeDuration::minutes(1),
                "업무 요청",
                "동일 본문",
            )],
        )
        .await
        .expect("new thread revision should persist");
    let reopened =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &thread_id).await;
    assert_eq!(reopened.status, "pending");
    assert_eq!(
        reopened.analysis_state,
        jimin_storage::gmail_inflow::GmailInflowAnalysisState::Queued
    );
    let second_job = prepare_gmail_inflow_analysis(
        &pool,
        owner.profile.id,
        personal.id,
        account,
        &thread_id,
        &runner,
    )
    .await;
    database
        .complete_gmail_inflow_analysis(
            &second_job,
            &runner,
            &new_task_gmail_analysis("업무 요청 처리"),
        )
        .await
        .expect("new revision analysis should complete");
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: personal.id,
            title: "Gmail 업무".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("personal project should persist");
    let foreign_project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: company.id,
            title: "회사 전용".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("company project should persist");
    let promotable =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &thread_id).await;
    let command = |project_id, expected_version| PromoteGmailInflowCandidate {
        user_id: owner.profile.id,
        workspace_id: personal.id,
        candidate_id: promotable.id,
        expected_version,
        project_id,
        title: "업무 요청 처리".to_owned(),
        notes: Some("메일에서 정리한 업무".to_owned()),
        assignee_name: Some("조지민".to_owned()),
        priority: 2,
        due_at: Some(now + TimeDuration::days(2)),
    };
    assert!(
        !database
            .promote_gmail_inflow_candidate(&command(foreign_project.id, promotable.version))
            .await
            .expect("cross-workspace project must not promote")
    );
    assert!(
        !database
            .promote_gmail_inflow_candidate(&command(project.id, promotable.version - 1))
            .await
            .expect("stale version must not promote")
    );
    assert!(
        database
            .promote_gmail_inflow_candidate_with_work_kind(
                &command(project.id, promotable.version),
                "development"
            )
            .await
            .expect("owned project should promote")
    );
    assert_eq!(
        database
            .task_for_user(owner.profile.id, promotable.id)
            .await
            .expect("promoted Gmail task should load")
            .expect("promoted task should exist")
            .work_kind,
        "development"
    );
    database
        .apply_gmail_inbox_sync(
            account,
            owner.profile.id,
            personal.id,
            &[gmail_provider_message(
                "promoted-reply",
                &thread_id,
                now + TimeDuration::minutes(2),
                "업무 요청 후속",
                "추가 확인 내용",
            )],
        )
        .await
        .expect("a reply on a promoted thread must not violate revision checks");
    let queued_promoted_revision: (String, String, i32, Option<i32>, Option<Uuid>) =
        sqlx::query_as(
            "SELECT decision_status, analysis_state, source_revision, analyzed_revision,
                promoted_task_id
         FROM gmail_inflow_candidates WHERE id = $1",
        )
        .bind(promotable.id)
        .fetch_one(&pool)
        .await
        .expect("promoted candidate should remain queryable");
    assert_eq!(queued_promoted_revision.0, "pending");
    assert_eq!(queued_promoted_revision.1, "queued");
    assert!(
        queued_promoted_revision
            .3
            .is_some_and(|analyzed| analyzed < queued_promoted_revision.2),
        "a promoted reply must remain visibly unanalyzed until the worker processes it"
    );
    let promoted_reply_job = prepare_gmail_inflow_analysis(
        &pool,
        owner.profile.id,
        personal.id,
        account,
        &thread_id,
        &runner,
    )
    .await;
    database
        .complete_gmail_inflow_analysis(
            &promoted_reply_job,
            &runner,
            &GmailInflowAnalysisResult {
                classification: GmailInflowClassification::FollowUp,
                confidence: 96,
                summary: "등록된 업무의 후속 확인이에요.".to_owned(),
                suggested_task_title: None,
                suggested_action_items: Vec::new(),
                suggested_completion_criteria: None,
                suggested_assignee_name: None,
                suggested_due_at: None,
                suggested_priority: None,
            },
        )
        .await
        .expect("promoted reply analysis should complete");
    let analyzed_promoted_revision: (String, String, i32, i32, Option<Uuid>) = sqlx::query_as(
        "SELECT decision_status, analysis_state, source_revision, analyzed_revision,
                promoted_task_id
         FROM gmail_inflow_candidates WHERE id = $1",
    )
    .bind(promotable.id)
    .fetch_one(&pool)
    .await
    .expect("reanalyzed promoted candidate should remain queryable");
    assert_eq!(analyzed_promoted_revision.0, "pending");
    assert_eq!(analyzed_promoted_revision.1, "ready");
    assert_eq!(analyzed_promoted_revision.2, analyzed_promoted_revision.3);
    assert_eq!(analyzed_promoted_revision.4, Some(promotable.id));
    assert!(
        database
            .gmail_inflow_candidate_page(
                owner.profile.id,
                personal.id,
                GmailInflowStatus::Attention,
                100,
                None,
            )
            .await
            .expect("promoted follow-up should load")
            .items
            .iter()
            .any(|candidate| {
                candidate.id == promotable.id && candidate.promoted_task_id == Some(promotable.id)
            }),
        "a new reply must return the linked task thread to owner attention"
    );
    let duplicate_thread = format!("duplicate-thread-{}", owner.profile.id);
    database
        .apply_gmail_inbox_sync(
            duplicate_account,
            owner.profile.id,
            personal.id,
            &[gmail_provider_message(
                "duplicate",
                &duplicate_thread,
                now + TimeDuration::minutes(2),
                "업무 요청",
                "동일 본문",
            )],
        )
        .await
        .expect("duplicate account message should persist");
    let duplicate_candidate =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &duplicate_thread)
            .await;
    assert_eq!(duplicate_candidate.status, "pending");
    assert_eq!(
        duplicate_candidate.analysis_state,
        jimin_storage::gmail_inflow::GmailInflowAnalysisState::Queued
    );
    let duplicate_job = prepare_gmail_inflow_analysis(
        &pool,
        owner.profile.id,
        personal.id,
        duplicate_account,
        &duplicate_thread,
        &runner,
    )
    .await;
    database
        .complete_gmail_inflow_analysis(
            &duplicate_job,
            &runner,
            &GmailInflowAnalysisResult {
                classification: GmailInflowClassification::Duplicate,
                confidence: 80,
                summary: "기존 요청과 비슷해 보여 검토가 필요해요.".to_owned(),
                suggested_task_title: None,
                suggested_action_items: Vec::new(),
                suggested_completion_criteria: None,
                suggested_assignee_name: None,
                suggested_due_at: None,
                suggested_priority: None,
            },
        )
        .await
        .expect("similar content analysis should complete");
    let reviewable_duplicate =
        gmail_candidate_for_thread(&database, owner.profile.id, personal.id, &duplicate_thread)
            .await;
    assert_eq!(reviewable_duplicate.status, "pending");
    assert!(
        database
            .gmail_inflow_candidate_page(
                owner.profile.id,
                personal.id,
                GmailInflowStatus::Attention,
                100,
                None,
            )
            .await
            .expect("review candidates should load")
            .items
            .iter()
            .any(|candidate| candidate.id == reviewable_duplicate.id),
        "similar subject/body content must remain visible for owner review"
    );
    sqlx::query("DELETE FROM tasks WHERE id = $1")
        .bind(promotable.id)
        .execute(&pool)
        .await
        .expect("promoted task deletion should preserve source history");
    sqlx::query("DELETE FROM projects WHERE id = $1")
        .bind(project.id)
        .execute(&pool)
        .await
        .expect("promoted project deletion should preserve source history");
    let lifecycle: (String, Option<Uuid>, Option<Uuid>) = sqlx::query_as(
        "SELECT decision_status, promoted_project_id, promoted_task_id
         FROM gmail_inflow_candidates WHERE id = $1",
    )
    .bind(promotable.id)
    .fetch_one(&pool)
    .await
    .expect("source history should remain");
    assert_eq!(lifecycle, ("pending".to_owned(), None, None));
    assert!(
        database
            .gmail_inflow_candidate_page(
                owner.profile.id,
                company.id,
                GmailInflowStatus::All,
                100,
                None,
            )
            .await
            .expect("company candidates should load")
            .items
            .iter()
            .all(|candidate| candidate.id != promotable.id)
    );
    database.close().await;
    pool.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The pagination regression keeps the representative-message mutation between page reads in one isolated database fixture."
)]
async fn gmail_inflow_attention_moves_replied_threads_to_a_fresh_first_page() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspaces should load")
        .into_iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let account =
        insert_test_gmail_account(&pool, owner.profile.id, workspace.id, "pagination").await;
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole second fixture");
    let messages = (0..105)
        .map(|index| {
            gmail_provider_message(
                &format!("page-{index:03}"),
                &format!("page-thread-{index:03}-{}", owner.profile.id),
                now + TimeDuration::seconds(index),
                &format!("업무 {index}"),
                &format!("본문 {index}"),
            )
        })
        .collect::<Vec<_>>();
    database
        .apply_gmail_inbox_sync(account, owner.profile.id, workspace.id, &messages)
        .await
        .expect("candidate batch should persist");
    sqlx::query(
        "UPDATE gmail_inflow_candidates
         SET analysis_state = 'ready', classification = 'new_task',
             confidence = 90, summary = '업무 요청',
             suggested_task_title = '업무', suggested_action_items = ARRAY['확인'],
             suggested_completion_criteria = '확인 완료', suggested_priority = 1,
             analyzed_revision = source_revision, analyzed_at = NOW()
         WHERE account_id = $1",
    )
    .bind(account)
    .execute(&pool)
    .await
    .expect("fixture candidates should become attention-ready");
    let first = database
        .gmail_inflow_candidate_page(
            owner.profile.id,
            workspace.id,
            GmailInflowStatus::Attention,
            100,
            None,
        )
        .await
        .expect("first page should load");
    assert_eq!(first.items.len(), 100);
    let oldest_thread: String = sqlx::query_scalar(
        "SELECT provider_thread_id FROM gmail_inflow_candidates
         WHERE account_id = $1
         ORDER BY created_at ASC, id ASC
         LIMIT 1",
    )
    .bind(account)
    .fetch_one(&pool)
    .await
    .expect("oldest candidate should exist");
    database
        .apply_gmail_inbox_sync(
            account,
            owner.profile.id,
            workspace.id,
            &[gmail_provider_message(
                "late-reply",
                &oldest_thread,
                now + TimeDuration::days(1),
                "늦게 온 후속 요청",
                "대표 메일이 바뀌어도 페이지 위치는 유지한다.",
            )],
        )
        .await
        .expect("representative reply should update");
    sqlx::query(
        "UPDATE gmail_inflow_candidates
         SET analysis_state = 'ready', classification = 'new_task',
             confidence = 90, summary = '후속 업무 요청',
             suggested_task_title = '후속 업무',
             suggested_action_items = ARRAY['확인'],
             suggested_completion_criteria = '확인 완료', suggested_priority = 1,
             analyzed_revision = source_revision, analyzed_at = NOW()
         WHERE account_id = $1 AND provider_thread_id = $2",
    )
    .bind(account)
    .bind(&oldest_thread)
    .execute(&pool)
    .await
    .expect("updated representative should remain attention-ready");
    let second = database
        .gmail_inflow_candidate_page(
            owner.profile.id,
            workspace.id,
            GmailInflowStatus::Attention,
            100,
            first.next_cursor,
        )
        .await
        .expect("second page should load");
    assert_eq!(second.items.len(), 4);
    assert!(second.next_cursor.is_none());
    let ids = first
        .items
        .iter()
        .chain(&second.items)
        .map(|item| item.id)
        .collect::<HashSet<_>>();
    assert_eq!(ids.len(), 104);
    let refreshed = database
        .gmail_inflow_candidate_page(
            owner.profile.id,
            workspace.id,
            GmailInflowStatus::Attention,
            100,
            None,
        )
        .await
        .expect("fresh first page should load");
    assert_eq!(
        refreshed
            .items
            .first()
            .map(|candidate| candidate.provider_thread_id.as_str()),
        Some(oldest_thread.as_str())
    );
    let assistant = database
        .gmail_inflow_attention_for_user(owner.profile.id)
        .await
        .unwrap();
    assert_eq!(
        assistant.first().map(|candidate| candidate.id),
        refreshed.items.first().map(|candidate| candidate.id)
    );
    assert!(
        database
            .gmail_inflow_attention_for_user(Uuid::now_v7())
            .await
            .unwrap()
            .is_empty()
    );
    database.close().await;
    pool.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "The History regression keeps baseline, concurrent CAS, replay, rebuild, failure, and workspace isolation in one account lifecycle."
)]
async fn gmail_history_cursor_is_atomic_idempotent_and_workspace_scoped() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        4,
        Duration::from_secs(2),
    )
    .expect("test database URL should be valid");
    database.migrate().await.expect("migration should succeed");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist");
    let workspaces = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspaces should load");
    let personal = workspaces
        .iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Personal)
        .expect("personal workspace should exist");
    let company = workspaces
        .iter()
        .find(|workspace| workspace.scope == WorkspaceScope::Company)
        .expect("company workspace should exist");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("test database should be reachable");
    let personal_account =
        insert_test_gmail_account(&pool, owner.profile.id, personal.id, "history-personal").await;
    let company_account =
        insert_test_gmail_account(&pool, owner.profile.id, company.id, "history-company").await;
    let now = OffsetDateTime::now_utc()
        .replace_nanosecond(0)
        .expect("whole second fixture");
    let thread_id = format!("history-thread-{}", owner.profile.id);
    let baseline_messages = [gmail_provider_message(
        "history-baseline",
        &thread_id,
        now,
        "기준 메일",
        "초기 기준점을 저장한다.",
    )];
    let baseline = database
        .apply_gmail_history_sync(&ApplyGmailHistorySync {
            account_id: personal_account,
            user_id: owner.profile.id,
            workspace_id: personal.id,
            mode: GmailHistorySyncMode::Baseline,
            expected_provider_history_id: None,
            next_provider_history_id: "100",
            messages: &baseline_messages,
            skipped_message_count: 0,
        })
        .await
        .expect("baseline should persist");
    assert!(matches!(baseline, ApplyGmailHistorySyncOutcome::Applied(_)));
    let personal_connection = database
        .gmail_sync_connection(personal_account, owner.profile.id, personal.id)
        .await
        .expect("personal connection should load")
        .expect("personal connection should exist");
    assert_eq!(
        personal_connection.provider_history_id.as_deref(),
        Some("100")
    );
    assert!(
        database
            .gmail_sync_connection(personal_account, owner.profile.id, company.id)
            .await
            .expect("foreign workspace lookup should remain safe")
            .is_none()
    );
    assert_eq!(
        database
            .gmail_sync_connection(company_account, owner.profile.id, company.id)
            .await
            .expect("company connection should load")
            .expect("company connection should exist")
            .provider_history_id,
        None
    );
    assert!(matches!(
        database
            .apply_gmail_history_sync(&ApplyGmailHistorySync {
                account_id: personal_account,
                user_id: owner.profile.id,
                workspace_id: company.id,
                mode: GmailHistorySyncMode::Baseline,
                expected_provider_history_id: None,
                next_provider_history_id: "100",
                messages: &[],
                skipped_message_count: 0,
            })
            .await,
        Err(StorageError::InvalidConfiguration)
    ));

    let reply_messages = [gmail_provider_message(
        "history-reply",
        &thread_id,
        now + TimeDuration::minutes(1),
        "기준 메일 후속",
        "동시에 실행되어도 한 번만 저장한다.",
    )];
    let first_command = ApplyGmailHistorySync {
        account_id: personal_account,
        user_id: owner.profile.id,
        workspace_id: personal.id,
        mode: GmailHistorySyncMode::Incremental,
        expected_provider_history_id: Some("100"),
        next_provider_history_id: "101",
        messages: &reply_messages,
        skipped_message_count: 0,
    };
    let second_command = ApplyGmailHistorySync {
        next_provider_history_id: "102",
        ..first_command
    };
    let (first, second) = tokio::join!(
        database.apply_gmail_history_sync(&first_command),
        database.apply_gmail_history_sync(&second_command)
    );
    let outcomes = [
        first.expect("first concurrent sync should return an outcome"),
        second.expect("second concurrent sync should return an outcome"),
    ];
    assert_eq!(
        outcomes
            .iter()
            .filter(|outcome| matches!(outcome, ApplyGmailHistorySyncOutcome::Applied(_)))
            .count(),
        1
    );
    assert_eq!(
        outcomes
            .iter()
            .filter(|outcome| matches!(outcome, ApplyGmailHistorySyncOutcome::CursorConflict))
            .count(),
        1
    );
    let current_history_id = database
        .gmail_sync_connection(personal_account, owner.profile.id, personal.id)
        .await
        .expect("updated connection should load")
        .expect("updated connection should exist")
        .provider_history_id
        .expect("incremental sync should advance the cursor");
    assert!(matches!(current_history_id.as_str(), "101" | "102"));
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM gmail_messages
             WHERE account_id = $1 AND provider_message_id = $2",
        )
        .bind(personal_account)
        .bind(&reply_messages[0].provider_message_id)
        .fetch_one(&pool)
        .await
        .expect("reply count should load"),
        1
    );
    assert_eq!(
        sqlx::query_scalar::<_, i32>(
            "SELECT source_revision FROM gmail_inflow_candidates
             WHERE account_id = $1 AND provider_thread_id = $2",
        )
        .bind(personal_account)
        .bind(&thread_id)
        .fetch_one(&pool)
        .await
        .expect("candidate revision should load"),
        2
    );
    assert!(matches!(
        database
            .apply_gmail_history_sync(&ApplyGmailHistorySync {
                next_provider_history_id: "103",
                ..first_command
            })
            .await
            .expect("stale replay should return a conflict"),
        ApplyGmailHistorySyncOutcome::CursorConflict
    ));
    assert_eq!(
        sqlx::query_scalar::<_, i32>(
            "SELECT source_revision FROM gmail_inflow_candidates
             WHERE account_id = $1 AND provider_thread_id = $2",
        )
        .bind(personal_account)
        .bind(&thread_id)
        .fetch_one(&pool)
        .await
        .expect("replayed candidate revision should load"),
        2
    );

    let mut invalid_message = gmail_provider_message(
        "history-invalid",
        "history-invalid-thread",
        now,
        "잘못된 메일",
        "커서를 먼저 바꾸면 안 된다.",
    );
    invalid_message.provider_message_id = "invalid\nmessage".to_owned();
    let invalid_messages = [invalid_message];
    assert!(matches!(
        database
            .apply_gmail_history_sync(&ApplyGmailHistorySync {
                account_id: personal_account,
                user_id: owner.profile.id,
                workspace_id: personal.id,
                mode: GmailHistorySyncMode::Rebuild,
                expected_provider_history_id: Some(&current_history_id),
                next_provider_history_id: "200",
                messages: &invalid_messages,
                skipped_message_count: 0,
            })
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    assert_eq!(
        database
            .gmail_sync_connection(personal_account, owner.profile.id, personal.id)
            .await
            .expect("connection after invalid rebuild should load")
            .expect("connection after invalid rebuild should exist")
            .provider_history_id
            .as_deref(),
        Some(current_history_id.as_str())
    );
    let rebuild_messages = [gmail_provider_message(
        "history-rebuild",
        "history-rebuild-thread",
        now + TimeDuration::minutes(2),
        "복구 기준 메일",
        "오래된 커서를 새 기준점으로 교체한다.",
    )];
    assert!(matches!(
        database
            .apply_gmail_history_sync(&ApplyGmailHistorySync {
                account_id: personal_account,
                user_id: owner.profile.id,
                workspace_id: personal.id,
                mode: GmailHistorySyncMode::Rebuild,
                expected_provider_history_id: Some(&current_history_id),
                next_provider_history_id: "200",
                messages: &rebuild_messages,
                skipped_message_count: 0,
            })
            .await
            .expect("valid rebuild should persist"),
        ApplyGmailHistorySyncOutcome::Applied(_)
    ));
    let retryable_account = database
        .mark_gmail_sync_failure(
            personal_account,
            owner.profile.id,
            personal.id,
            "gmail.provider_unavailable",
            false,
        )
        .await
        .expect("retryable failure should persist")
        .expect("retryable account should remain visible");
    assert_eq!(retryable_account.status, GmailAccountStatus::Error);
    assert_eq!(
        database
            .gmail_sync_connection(personal_account, owner.profile.id, personal.id)
            .await
            .expect("failed connection should load")
            .expect("retryable account should remain eligible")
            .provider_history_id
            .as_deref(),
        Some("200")
    );
    assert_eq!(
        database
            .gmail_sync_connection(company_account, owner.profile.id, company.id)
            .await
            .expect("company connection should remain isolated")
            .expect("company connection should exist")
            .provider_history_id,
        None
    );

    database
        .mark_gmail_sync_failure(
            personal_account,
            owner.profile.id,
            personal.id,
            "gmail.authorization_rejected",
            true,
        )
        .await
        .expect("legacy authorization failure should persist");
    assert!(
        database
            .gmail_account_for_user(owner.profile.id, personal_account)
            .await
            .expect("legacy account metadata should load")
            .expect("legacy account should remain visible")
            .can_retry_stored_credential,
        "an account with a complete encrypted refresh credential may offer one explicit retry"
    );
    for failure_code in ["gmail.provider_unavailable", "gmail.api_not_enabled"] {
        let preserved_account = database
            .mark_gmail_sync_failure(
                personal_account,
                owner.profile.id,
                personal.id,
                failure_code,
                false,
            )
            .await
            .expect("manual recovery failure should persist")
            .expect("reauth account should remain visible");
        assert_eq!(
            preserved_account.status,
            GmailAccountStatus::ReauthRequired,
            "{failure_code} must not cross the existing reauthorization boundary"
        );
        assert_eq!(
            preserved_account.last_error_code.as_deref(),
            Some(failure_code)
        );
    }
    assert!(
        database
            .gmail_sync_connection(personal_account, owner.profile.id, personal.id)
            .await
            .expect("automatic eligibility should load safely")
            .is_none(),
        "periodic synchronization must continue excluding reauth-required accounts"
    );
    let recovery_connection = database
        .gmail_manual_sync_connection(personal_account, owner.profile.id, personal.id)
        .await
        .expect("manual recovery connection should load")
        .expect("stored refresh credentials should be available for one explicit retry");
    assert_eq!(
        recovery_connection.provider_history_id.as_deref(),
        Some("200")
    );
    assert!(
        database
            .active_gmail_sync_identities()
            .await
            .expect("periodic identities should load")
            .iter()
            .all(|identity| identity.account_id != personal_account),
        "manual recovery must not make the account eligible for the periodic worker"
    );
    assert!(matches!(
        database
            .apply_gmail_history_sync(&ApplyGmailHistorySync {
                account_id: personal_account,
                user_id: owner.profile.id,
                workspace_id: personal.id,
                mode: GmailHistorySyncMode::Incremental,
                expected_provider_history_id: Some("200"),
                next_provider_history_id: "201",
                messages: &[],
                skipped_message_count: 0,
            })
            .await,
        Err(StorageError::InvalidConfiguration)
    ));
    let recovered = database
        .apply_manual_gmail_history_sync(&ApplyGmailHistorySync {
            account_id: personal_account,
            user_id: owner.profile.id,
            workspace_id: personal.id,
            mode: GmailHistorySyncMode::Incremental,
            expected_provider_history_id: Some("200"),
            next_provider_history_id: "201",
            messages: &[],
            skipped_message_count: 0,
        })
        .await
        .expect("manual recovery should apply after provider validation");
    assert!(matches!(
        recovered,
        ApplyGmailHistorySyncOutcome::Applied(_)
    ));
    assert_eq!(
        database
            .gmail_sync_connection(personal_account, owner.profile.id, personal.id)
            .await
            .expect("recovered account should be eligible again")
            .expect("successful manual recovery should reactivate the account")
            .provider_history_id
            .as_deref(),
        Some("201")
    );
    sqlx::query(
        "\
        UPDATE gmail_accounts
        SET status = 'reauth_required',
            refresh_token_ciphertext = NULL,
            refresh_token_nonce = NULL,
            encryption_key_version = NULL,
            last_error_code = 'gmail.authorization_rejected'
        WHERE id = $1 AND user_id = $2 AND workspace_id = $3",
    )
    .bind(company_account)
    .bind(owner.profile.id)
    .bind(company.id)
    .execute(&pool)
    .await
    .expect("migration-style account should be configurable");
    let migrated_account = database
        .gmail_account_for_user(owner.profile.id, company_account)
        .await
        .expect("migration-style account metadata should load")
        .expect("migration-style account should remain visible");
    assert!(!migrated_account.can_retry_stored_credential);
    assert!(
        database
            .gmail_manual_sync_connection(company_account, owner.profile.id, company.id)
            .await
            .expect("credential-less recovery lookup should remain safe")
            .is_none(),
        "a migration-created account without a credential must reconnect instead of retrying"
    );
    database.close().await;
    pool.close().await;
}

fn gmail_provider_message(
    marker: &str,
    thread_id: &str,
    received_at: OffsetDateTime,
    subject: &str,
    body: &str,
) -> ProviderGmailMessage {
    ProviderGmailMessage {
        provider_message_id: format!("{marker}-{}", Uuid::now_v7()),
        provider_thread_id: thread_id.to_owned(),
        received_at: Some(received_at),
        sender: Some("요청자 <requester@example.test>".to_owned()),
        subject: Some(subject.to_owned()),
        snippet: Some(body.to_owned()),
        body_text: Some(body.to_owned()),
        reference_links: vec!["https://example.test/spec".to_owned()],
        list_id: None,
        list_unsubscribe: false,
        precedence: None,
        auto_submitted: None,
        is_unread: true,
    }
}

fn new_task_gmail_analysis(title: &str) -> GmailInflowAnalysisResult {
    GmailInflowAnalysisResult {
        classification: GmailInflowClassification::NewTask,
        confidence: 95,
        summary: "실제 업무 요청이에요.".to_owned(),
        suggested_task_title: Some(title.to_owned()),
        suggested_action_items: vec!["요청 내용을 확인한다.".to_owned()],
        suggested_completion_criteria: Some("처리 결과를 공유한다.".to_owned()),
        suggested_assignee_name: Some("조지민".to_owned()),
        suggested_due_at: None,
        suggested_priority: Some(2),
    }
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "Notification eligibility and revision deduplication share one isolated lifecycle fixture."
)]
async fn inflow_notifications_skip_history_read_noise_and_cross_owner() {
    let Ok(database_url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database = Database::connect_lazy(
        &SecretString::from(database_url.clone()),
        2,
        Duration::from_secs(2),
    )
    .expect("test pool");
    database.migrate().await.expect("test migrations");
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("owner");
    let android = database
        .provision_login(&provision_android_login_command(
            owner.profile.id,
            Uuid::now_v7(),
        ))
        .await
        .expect("android");
    database
        .register_push_token(
            Uuid::now_v7(),
            owner.profile.id,
            android.device.id,
            &EncryptedPushToken {
                ciphertext: vec![71; 48],
                nonce: vec![72; 24],
                fingerprint: vec![73; 32],
            },
        )
        .await
        .expect("push registration");
    let workspace = database
        .workspaces_for_user(owner.profile.id)
        .await
        .expect("workspace")
        .remove(0);
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: owner.profile.id,
            workspace_id: workspace.id,
            title: "알림 프로젝트".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: false,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .expect("project");
    let pool = sqlx::PgPool::connect(&database_url)
        .await
        .expect("fixture connection");
    let account = Uuid::now_v7();
    let source = Uuid::now_v7();
    let task = Uuid::now_v7();
    sqlx::query("INSERT INTO google_chat_accounts (id, user_id, provider_subject, email, status) VALUES ($1, $2, '100', 'notification@example.test', 'active')")
        .bind(account).bind(owner.profile.id).execute(&pool).await.expect("account");
    sqlx::query("INSERT INTO project_google_chat_sources (id,user_id,project_id,account_id,space_name,display_name,created_at) VALUES ($1,$2,$3,$4,'spaces/notification-test','알림 테스트',NOW()-INTERVAL '1 hour')")
        .bind(source).bind(owner.profile.id).bind(project.id).bind(account).execute(&pool).await.expect("source");
    sqlx::query("INSERT INTO tasks (id,user_id,project_id,title,status,priority) VALUES ($1,$2,$3,'기존 일감','open',1)")
        .bind(task).bind(owner.profile.id).bind(project.id).execute(&pool).await.expect("task");
    let fresh = Uuid::now_v7();
    let update = Uuid::now_v7();
    let ignored_reply = Uuid::now_v7();
    let closed_reply = Uuid::now_v7();
    let closed_task = Uuid::now_v7();
    sqlx::query("INSERT INTO tasks (id,user_id,project_id,title,status,priority,completed_at) VALUES ($1,$2,$3,'완료된 일감','completed',1,NOW())")
        .bind(closed_task).bind(owner.profile.id).bind(project.id).execute(&pool).await.expect("closed task");
    sqlx::query("INSERT INTO project_inflow_items (id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,status,received_at,reviewed_at) VALUES ($1,$2,$3,$4,'spaces/notification-test/messages/ignored-first','spaces/notification-test/threads/ignored','이미 제외한 대화','dismissed',NOW()-INTERVAL '10 minutes',NOW()-INTERVAL '5 minutes')")
        .bind(Uuid::now_v7()).bind(owner.profile.id).bind(project.id).bind(source).execute(&pool).await.expect("excluded thread");
    for (id, marker, sender, classification, old, read, linked) in [
        (fresh, "fresh", "users/200", "question", false, false, None),
        (
            ignored_reply,
            "ignored",
            "users/200",
            "question",
            false,
            false,
            None,
        ),
        (
            closed_reply,
            "closed",
            "users/200",
            "follow_up",
            false,
            false,
            Some(closed_task),
        ),
        (
            update,
            "update",
            "users/200",
            "status_update",
            false,
            false,
            Some(task),
        ),
        (
            Uuid::now_v7(),
            "history",
            "users/200",
            "question",
            true,
            false,
            None,
        ),
        (
            Uuid::now_v7(),
            "owner",
            "users/100",
            "question",
            false,
            false,
            None,
        ),
        (
            Uuid::now_v7(),
            "read",
            "users/200",
            "question",
            false,
            true,
            None,
        ),
        (
            Uuid::now_v7(),
            "noise",
            "users/200",
            "noise",
            false,
            false,
            None,
        ),
    ] {
        sqlx::query("INSERT INTO project_inflow_items (id,user_id,project_id,source_id,provider_message_name,provider_thread_name,sender_provider_name,content_text,received_at,reviewed_at,promoted_task_id) VALUES ($1,$2,$3,$4,$5,$6,$7,'확인할 대화',CASE WHEN $8 THEN NOW()-INTERVAL '2 hours' ELSE NOW()-INTERVAL '1 minute' END,CASE WHEN $9 THEN NOW() ELSE NULL END,$10)")
            .bind(id).bind(owner.profile.id).bind(project.id).bind(source).bind(format!("spaces/notification-test/messages/{marker}")).bind(format!("spaces/notification-test/threads/{marker}")).bind(sender).bind(old).bind(read).bind(linked).execute(&pool).await.expect("message");
        sqlx::query("INSERT INTO project_inflow_analyses (id,user_id,project_id,source_id,conversation_key,representative_item_id,state,classification,confidence,summary,source_revision,analyzed_revision,analyzed_at,linked_task_id) VALUES ($1,$2,$3,$4,$5,$1,'ready',$6,90,'확인할 업무 요약',1,1,NOW(),$7)")
            .bind(id).bind(owner.profile.id).bind(project.id).bind(source).bind(format!("thread:spaces/notification-test/threads/{marker}")).bind(classification).bind(linked).execute(&pool).await.expect("analysis");
    }
    let now = OffsetDateTime::now_utc();
    for pending in [
        database
            .pending_project_inflow_for_user(owner.profile.id)
            .await
            .expect("home"),
        database
            .project_inflow_items(
                owner.profile.id,
                project.id,
                Some(ProjectInflowStatus::Pending),
            )
            .await
            .expect("project"),
    ] {
        assert!(pending.iter().any(|item| item.id == fresh));
        assert!(pending.iter().any(|item| item.id == update));
        assert!(
            !pending.iter().any(|item| item.id == ignored_reply),
            "a reply must not reopen an excluded thread"
        );
        assert!(
            !pending.iter().any(|item| item.id == closed_reply),
            "a closed task must not need review"
        );
    }
    assert_eq!(
        database
            .project_inflow_items(
                owner.profile.id,
                project.id,
                Some(ProjectInflowStatus::Dismissed)
            )
            .await
            .expect("history")
            .len(),
        1
    );
    let after = (now - TimeDuration::minutes(5)).unix_timestamp() * 1000;
    let notifications = database
        .inflow_notifications(owner.profile.id, after, Uuid::nil(), now)
        .await
        .expect("feed");
    assert_eq!(
        notifications.len(),
        2,
        "only a live request and an unread existing-task reply should notify"
    );
    assert!(
        notifications
            .iter()
            .any(|item| item.id == update && item.existing_task)
    );
    assert!(
        database
            .inflow_notifications(Uuid::now_v7(), after, Uuid::nil(), now)
            .await
            .expect("owner-scoped feed")
            .is_empty()
    );
    assert!(
        database
            .inflow_notifications(owner.profile.id, -1, Uuid::nil(), now)
            .await
            .is_err()
    );
    assert_eq!(
        database.queue_due_push_reminders(now).await.expect("queue"),
        2
    );
    assert_eq!(
        database.queue_due_push_reminders(now).await.expect("dedup"),
        0
    );
    sqlx::query("UPDATE project_inflow_analyses SET summary = '같은 대화 재분석' WHERE id = $1")
        .bind(fresh)
        .execute(&pool)
        .await
        .expect("reanalysis");
    assert_eq!(
        database
            .queue_due_push_reminders(now)
            .await
            .expect("revision dedup"),
        0,
        "reanalysis of the same message must not notify twice"
    );
    sqlx::query("UPDATE project_inflow_items SET reviewed_at = NOW() WHERE id = $1")
        .bind(fresh)
        .execute(&pool)
        .await
        .expect("review");
    database
        .queue_due_push_reminders(now)
        .await
        .expect("cancel read delivery");
    let claimed = database
        .claim_push_deliveries("notification-test", 10)
        .await
        .expect("claim");
    assert_eq!(claimed.len(), 1);
    assert_eq!(claimed[0].item_id, update);
    assert!(claimed[0].title.starts_with("일감에 새 답글 · "));
    database
        .complete_task(owner.profile.id, task, 1)
        .await
        .expect("complete linked task")
        .expect("version matches");
    assert!(
        !database
            .pending_project_inflow_for_user(owner.profile.id)
            .await
            .expect("updated home list")
            .iter()
            .any(|item| item.id == update)
    );
    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "One Chat fixture checks the visible read model and safe retry boundaries."
)]
async fn chat_attention_keeps_unread_conversations_despite_history_and_automation() {
    let Ok(url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let db = Database::connect_lazy(&SecretString::from(url.clone()), 2, Duration::from_secs(2))
        .unwrap();
    db.migrate().await.unwrap();
    let owner = db
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .unwrap();
    let user = owner.profile.id;
    let workspace = db.workspaces_for_user(user).await.unwrap().remove(0);
    let project = db
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: user,
            workspace_id: workspace.id,
            title: "유입 테스트".to_owned(),
            objective: None,
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: false,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .unwrap();
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    let account = Uuid::now_v7();
    let source = Uuid::now_v7();
    sqlx::query("INSERT INTO google_chat_accounts (id,user_id,provider_subject,email,status) VALUES ($1,$2,'100','attention@example.test','active')")
        .bind(account).bind(user).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO project_google_chat_sources (id,user_id,project_id,account_id,space_name,display_name) VALUES ($1,$2,$3,$4,'spaces/attention','유입 테스트')")
        .bind(source).bind(user).bind(project.id).bind(account).execute(&pool).await.unwrap();
    let old = Uuid::now_v7();
    let actual = Uuid::now_v7();
    for (id, marker, thread, status, received) in [
        (old, "old", "old", "pending", "2026-07-01T00:00:00Z"),
        (
            Uuid::now_v7(),
            "automatic",
            "recent",
            "dismissed",
            "2026-08-01T00:00:00Z",
        ),
        (
            actual,
            "actual",
            "recent",
            "pending",
            "2026-08-02T00:00:00Z",
        ),
    ] {
        sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,status,received_at) VALUES($1,$2,$3,$4,$5,$6,'업무 요청',$7,$8::text::timestamptz)")
            .bind(id).bind(user).bind(project.id).bind(source)
            .bind(format!("spaces/attention/messages/{marker}"))
            .bind(format!("spaces/attention/threads/{thread}")).bind(status).bind(received)
            .execute(&pool).await.unwrap();
    }
    sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,status,received_at,reviewed_at)
        SELECT ('00000000-0000-7000-8000-' || lpad(n::text,12,'0'))::uuid,$1,$2,$3,'spaces/attention/messages/seen-' || n,'spaces/attention/threads/seen','확인한 대화','pending',TIMESTAMPTZ '2026-09-01',TIMESTAMPTZ '2026-09-02' FROM generate_series(1,200) n")
        .bind(user).bind(project.id).bind(source).execute(&pool).await.unwrap();
    let home = db.pending_project_inflow_for_user(user).await.unwrap();
    assert!(
        home.iter().any(|item| item.id == old),
        "read traffic must not crowd out older unread work"
    );
    assert!(
        home.iter().any(|item| item.id == actual),
        "an automated dismissal is message-scoped"
    );
    let project_items = db
        .project_inflow_items(user, project.id, None)
        .await
        .unwrap();
    assert!(
        project_items.iter().any(|item| item.id == old),
        "history must not crowd out unread work"
    );
    assert!(project_items.iter().any(|item| item.id == actual));

    sqlx::query("INSERT INTO project_inflow_analyses (id,user_id,project_id,source_id,conversation_key,representative_item_id,state,classification,confidence,summary,suggested_task_title,suggested_priority,suggested_action_items,suggested_completion_criteria,analyzed_revision,analyzed_at,updated_at)
        VALUES ($1,$2,$3,$4,'thread:spaces/attention/threads/old',$5,'ready','new_task',90,'보존된 분석','결제 조회 오류 수정',1,ARRAY['오류 확인'],'오류 해결',1,TIMESTAMPTZ '2026-07-01',TIMESTAMPTZ '2026-07-01')")
        .bind(Uuid::now_v7()).bind(user).bind(project.id).bind(source).bind(old).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO project_inflow_analyses (id,user_id,project_id,source_id,conversation_key,representative_item_id,state)
        SELECT gen_random_uuid(),$1,$2,$3,'thread:spaces/attention/threads/filler-' || n,$4,'failed' FROM generate_series(1,301) n")
        .bind(user).bind(project.id).bind(source).bind(old).execute(&pool).await.unwrap();
    let result = db
        .project_inflow_analyses_for_items(user, &[old])
        .await
        .unwrap();
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].summary.as_deref(), Some("보존된 분석"));
    let inbox = db.project_inflow_queue_for_user(user).await.unwrap();
    assert!(inbox.iter().any(|row| {
        row.representative.id == old && !row.reviewed() && row.suggested_priority() == Some(2)
    }));
    assert!(inbox.iter().any(|row| row.representative.id == actual));
    assert!(
        db.project_inflow_queue_for_user(Uuid::now_v7())
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        db.project_inflow_analyses_for_items(Uuid::now_v7(), &[old])
            .await
            .unwrap()
            .is_empty()
    );

    db.mark_owned_google_chat_source_failure(
        Uuid::now_v7(),
        project.id,
        source,
        "google_chat.authorization_rejected",
        true,
    )
    .await
    .unwrap();
    db.mark_owned_google_chat_source_failure(
        user,
        Uuid::now_v7(),
        source,
        "google_chat.authorization_rejected",
        true,
    )
    .await
    .unwrap();
    assert!(
        db.active_google_chat_source_ids()
            .await
            .unwrap()
            .contains(&source)
    );

    let exact = db
        .project_inflow_item(user, project.id, actual)
        .await
        .unwrap()
        .unwrap();
    assert!(
        db.retry_project_inflow_analysis(user, project.id, actual, exact.version)
            .await
            .unwrap()
    );
    assert!(
        !db.retry_project_inflow_analysis(user, project.id, actual, exact.version)
            .await
            .unwrap()
    );
    let recovered = db
        .project_inflow_analyses_for_items(user, &[actual])
        .await
        .unwrap();
    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].state, InflowAnalysisState::Queued);

    sqlx::query("INSERT INTO project_inflow_analyses(id,user_id,project_id,source_id,conversation_key,representative_item_id,state,claim_owner,claim_expires_at,attempt_count,created_at)
        VALUES($1,$2,$3,$4,'thread:spaces/attention/threads/exhausted',$5,'claimed','interrupted',TIMESTAMPTZ '2026-08-01',8,TIMESTAMPTZ '2026-08-01')")
        .bind(Uuid::now_v7()).bind(user).bind(project.id).bind(source).bind(old).execute(&pool).await.unwrap();
    assert_eq!(
        db.fail_expired_running_inflow_analyses("inflow.recovery_required")
            .await
            .unwrap(),
        1
    );
    let job = db
        .claim_next_inflow_analysis("following-worker", Duration::from_mins(1))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(job.representative_item_id, actual);

    let closed = Uuid::now_v7();
    sqlx::query("INSERT INTO tasks (id,user_id,project_id,title,status,priority,completed_at) VALUES ($1,$2,$3,'완료 업무','completed',1,TIMESTAMPTZ '2026-10-01')")
        .bind(closed).bind(user).bind(project.id).execute(&pool).await.unwrap();
    let (older_reply, new_request, previous_dismissal, new_after_dismissal) = (
        Uuid::now_v7(),
        Uuid::now_v7(),
        Uuid::now_v7(),
        Uuid::now_v7(),
    );
    for (id, marker, thread, received, linked) in [
        (
            older_reply,
            "older-reply",
            "completed",
            "2026-09-30T00:00:00Z",
            Some(closed),
        ),
        (
            new_request,
            "new-request",
            "completed",
            "2026-10-02T00:00:00Z",
            Some(closed),
        ),
        (
            previous_dismissal,
            "dismissed-request",
            "dismissed",
            "2026-10-01T00:00:00Z",
            None,
        ),
        (
            new_after_dismissal,
            "new-after-dismissal",
            "dismissed",
            "2026-10-03T00:00:00Z",
            None,
        ),
    ] {
        sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,received_at,promoted_task_id) VALUES($1,$2,$3,$4,$5,$6,'별개의 결과물을 요청합니다',$7::text::timestamptz,$8)")
            .bind(id).bind(user).bind(project.id).bind(source)
            .bind(format!("spaces/attention/messages/{marker}"))
            .bind(format!("spaces/attention/threads/{thread}")).bind(received).bind(linked)
            .execute(&pool).await.unwrap();
    }
    sqlx::query("UPDATE project_inflow_items SET status='dismissed',reviewed_at=TIMESTAMPTZ '2026-10-01T03:00:00Z' WHERE id=$1")
        .bind(previous_dismissal).execute(&pool).await.unwrap();
    let ready_id = Uuid::now_v7();
    for (analysis_id, item_id, thread, linked) in [
        (ready_id, new_request, "completed", Some(closed)),
        (Uuid::now_v7(), new_after_dismissal, "dismissed", None),
    ] {
        sqlx::query("INSERT INTO project_inflow_analyses (id,user_id,project_id,source_id,conversation_key,representative_item_id,state,classification,confidence,summary,suggested_task_title,suggested_action_items,suggested_completion_criteria,suggested_priority,analyzed_revision,analyzed_at,linked_task_id)
            VALUES ($1,$2,$3,$4,$5,$6,'ready','new_task',90,'독립 업무','새 업무',ARRAY['별개 검증을 진행한다'],'결과 전달',1,1,NOW(),$7)")
            .bind(analysis_id).bind(user).bind(project.id).bind(source)
            .bind(format!("thread:spaces/attention/threads/{thread}")).bind(item_id).bind(linked)
            .execute(&pool).await.unwrap();
    }
    let visible = db.pending_project_inflow_for_user(user).await.unwrap();
    assert!(
        !visible
            .iter()
            .any(|item| item.id == older_reply || item.id == previous_dismissal)
    );
    assert!(visible.iter().any(|item| item.id == new_after_dismissal));
    let new = visible.iter().find(|item| item.id == new_request).unwrap();
    assert!(new.promoted_task_id.is_none());
    let refreshing_reply = Uuid::now_v7();
    sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,received_at,promoted_task_id) VALUES($1,$2,$3,$4,'spaces/attention/messages/refreshing','spaces/attention/threads/completed','추가 문맥',TIMESTAMPTZ '2026-10-03',$5)")
        .bind(refreshing_reply).bind(user).bind(project.id).bind(source).bind(closed)
        .execute(&pool).await.unwrap();
    sqlx::query("UPDATE project_inflow_analyses SET representative_item_id=$2,source_revision=2,state='queued' WHERE id=$1")
        .bind(ready_id).bind(refreshing_reply).execute(&pool).await.unwrap();
    let refreshing = db.pending_project_inflow_for_user(user).await.unwrap();
    assert!(
        refreshing
            .iter()
            .any(|row| row.id == refreshing_reply && row.promoted_task_id.is_none())
    );
    let retained = db
        .project_inflow_analyses_for_items(user, &[refreshing_reply])
        .await
        .unwrap();
    assert_eq!(retained[0].summary.as_deref(), Some("독립 업무"));
    assert_eq!(retained[0].state, InflowAnalysisState::Queued);
    sqlx::query("UPDATE project_inflow_analyses SET representative_item_id=$2,analyzed_revision=2,state='ready' WHERE id=$1")
        .bind(ready_id).bind(new.id).execute(&pool).await.unwrap();
    let created = db
        .promote_project_inflow_item(&PromoteProjectInflowItem {
            user_id: user,
            project_id: project.id,
            item_id: new.id,
            expected_version: new.version,
            analysis_id: ready_id,
            expected_representative_item_id: new.id,
            expected_source_revision: 2,
            expected_analyzed_revision: 2,
            task_id: Uuid::now_v7(),
            title: "별개 신규 업무".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(created.status, ProjectInflowStatus::Promoted);
    assert_ne!(created.promoted_task_id, Some(closed));
    let untouched = db
        .project_inflow_item(user, project.id, older_reply)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(untouched.promoted_task_id, Some(closed));
    assert_eq!(untouched.status, ProjectInflowStatus::Pending);

    let hidden_old_reply = Uuid::now_v7();
    let legacy_reply = Uuid::now_v7();
    for (id, marker, thread, received, status, updated) in [
        (
            hidden_old_reply,
            "hidden-old",
            "dismissed",
            "2026-10-02",
            "pending",
            "2026-10-02",
        ),
        (
            Uuid::now_v7(),
            "legacy-decision",
            "legacy",
            "2026-01-01",
            "dismissed",
            "2026-01-01",
        ),
        (
            legacy_reply,
            "legacy-reply",
            "legacy",
            "2026-10-03",
            "pending",
            "2026-10-03",
        ),
    ] {
        sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,received_at,status,updated_at) VALUES($1,$2,$3,$4,$5,$6,'이전 대화',$7::text::timestamptz,$8,$9::text::timestamptz)")
            .bind(id).bind(user).bind(project.id).bind(source)
            .bind(format!("spaces/attention/messages/{marker}"))
            .bind(format!("spaces/attention/threads/{thread}")).bind(received).bind(status).bind(updated)
            .execute(&pool).await.unwrap();
    }
    let visible = db.pending_project_inflow_for_user(user).await.unwrap();
    assert!(
        !visible
            .iter()
            .any(|row| row.id == hidden_old_reply || row.id == legacy_reply)
    );
    let new = visible
        .iter()
        .find(|row| row.id == new_after_dismissal)
        .unwrap();
    let analysis = db
        .project_inflow_analyses_for_items(user, &[new.id])
        .await
        .unwrap()
        .remove(0);
    let linked = Uuid::now_v7();
    let promoted = db
        .promote_project_inflow_item(&PromoteProjectInflowItem {
            user_id: user,
            project_id: project.id,
            item_id: new.id,
            expected_version: new.version,
            analysis_id: analysis.id,
            expected_representative_item_id: new.id,
            expected_source_revision: 1,
            expected_analyzed_revision: 1,
            task_id: linked,
            title: "이전 제외와 별개인 새 업무".to_owned(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .unwrap()
        .unwrap();
    assert!(
        promoted.completion_requested_at.is_some(),
        "the reaction must target the actual new request"
    );
    let hidden = db
        .project_inflow_item(user, project.id, hidden_old_reply)
        .await
        .unwrap()
        .unwrap();
    assert!(hidden.promoted_task_id.is_none());
    assert!(hidden.completion_requested_at.is_none());

    let follow_up = Uuid::now_v7();
    sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,received_at,promoted_task_id) VALUES($1,$2,$3,$4,'spaces/attention/messages/follow-up','spaces/attention/threads/dismissed','새 일감 관련 요청',TIMESTAMPTZ '2026-10-04',$5)")
        .bind(follow_up).bind(user).bind(project.id).bind(source).bind(linked)
        .execute(&pool).await.unwrap();
    assert!(
        db.pending_project_inflow_for_user(user)
            .await
            .unwrap()
            .iter()
            .any(|row| row.id == follow_up)
    );

    let closed_while_running = Uuid::now_v7();
    let only_routine_reply = Uuid::now_v7();
    for (id, marker, status, received, reviewed) in [
        (
            closed_while_running,
            "dismissed-while-running",
            "dismissed",
            "2026-10-01",
            Some("2026-10-02"),
        ),
        (
            only_routine_reply,
            "routine-only",
            "pending",
            "2026-10-03",
            None,
        ),
    ] {
        sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,status,received_at,reviewed_at) VALUES($1,$2,$3,$4,$5,'spaces/attention/threads/late-result','테스트 대화',$6,$7::text::timestamptz,$8::text::timestamptz)")
            .bind(id).bind(user).bind(project.id).bind(source)
            .bind(format!("spaces/attention/messages/{marker}")).bind(status).bind(received).bind(reviewed)
            .execute(&pool).await.unwrap();
    }
    sqlx::query("INSERT INTO project_inflow_analyses (id,user_id,project_id,source_id,conversation_key,representative_item_id,state,classification,confidence,summary,suggested_task_title,suggested_action_items,suggested_completion_criteria,suggested_priority,source_revision,analyzed_revision,analyzed_at)
        VALUES ($1,$2,$3,$4,'thread:spaces/attention/threads/late-result',$5,'queued','new_task',90,'제외된 분석','이전 업무',ARRAY['이전 검증을 진행한다'],'결과 전달',1,2,1,TIMESTAMPTZ '2026-10-02 21:00:00Z')")
        .bind(Uuid::now_v7()).bind(user).bind(project.id).bind(source).bind(only_routine_reply)
        .execute(&pool).await.unwrap();
    assert!(
        !db.pending_project_inflow_for_user(user)
            .await
            .unwrap()
            .iter()
            .any(|row| row.id == only_routine_reply)
    );

    // A retry that waits for the row lock must observe the new review decision.
    let mut review = pool.begin().await.unwrap();
    sqlx::query(
        "UPDATE project_inflow_items SET status='dismissed', reviewed_at=NOW() WHERE id=$1",
    )
    .bind(old)
    .execute(&mut *review)
    .await
    .unwrap();
    let retry = db.retry_project_inflow_analysis(user, project.id, old, 1);
    tokio::pin!(retry);
    assert!(
        tokio::time::timeout(Duration::from_millis(35), retry.as_mut())
            .await
            .is_err()
    );
    review.commit().await.unwrap();
    assert!(!retry.await.unwrap());
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "One isolated task lifecycle checks compatibility, report parity and safe notification retry."
)]
async fn workflow_report_and_delivery_recovery_preserve_owned_task_lifecycle() {
    use jimin_storage::{planning::TaskWorkflowUpdate, report_evidence::ReportEvidenceQuery};
    let Ok(url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(url.clone()), 2, Duration::from_secs(2))
            .unwrap();
    database.migrate().await.unwrap();
    let owner = database
        .provision_login(&provision_android_login_command(
            Uuid::now_v7(),
            Uuid::now_v7(),
        ))
        .await
        .unwrap();
    let user = owner.profile.id;
    let workspace = database.workspaces_for_user(user).await.unwrap().remove(0);
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: user,
            workspace_id: workspace.id,
            title: "상태 및 리포트 검증".into(),
            objective: None,
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .unwrap();
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: user,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "응답 확인".into(),
            notes: Some("초기 설명".into()),
            assignee_name: None,
            priority: 2,
            due_at: Some(OffsetDateTime::now_utc() + TimeDuration::hours(2)),
        })
        .await
        .unwrap();
    let mut update = TaskUpdate {
        id: task.id,
        user_id: user,
        project_id: Some(project.id),
        parent_task_id: None,
        title: task.title.clone(),
        notes: task.notes.clone(),
        assignee_name: None,
        status: TaskStatus::Open,
        priority: 2,
        due_at: task.due_at,
        expected_version: task.version,
    };
    assert!(
        database
            .update_task_with_workflow(
                &update,
                None,
                Some(&TaskWorkflowUpdate {
                    state: "waiting".into(),
                    waiting_reason: None
                })
            )
            .await
            .is_err()
    );
    let waiting = database
        .update_task_with_workflow(
            &update,
            None,
            Some(&TaskWorkflowUpdate {
                state: "waiting".into(),
                waiting_reason: Some("요청자의 문구 확인을 기다려요.".into()),
            }),
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(waiting.workflow_state, "waiting");
    assert_eq!(waiting.version, task.version + 1);
    assert!(
        database
            .update_task_with_workflow(
                &update,
                None,
                Some(&TaskWorkflowUpdate {
                    state: "in_progress".into(),
                    waiting_reason: None
                })
            )
            .await
            .unwrap()
            .is_none()
    );
    update.expected_version = waiting.version;
    update.notes = Some("이전 버전 클라이언트 설명 수정".into());
    let legacy = database.update_task(&update).await.unwrap().unwrap();
    assert_eq!(legacy.workflow_state, "waiting");
    assert_eq!(legacy.waiting_reason, waiting.waiting_reason);
    let report = database
        .weekly_report_for_workspace(user, workspace.id, Some(project.id))
        .await
        .unwrap();
    let query = ReportEvidenceQuery {
        user_id: user,
        project_id: project.id,
        metric: "created".into(),
        period_start: report.period_start,
        period_end: report.period_end,
        after: None,
    };
    let evidence = database.weekly_report_evidence(&query).await.unwrap();
    assert_eq!(
        i64::try_from(evidence.len()).unwrap(),
        report.projects[0].created_task_count
    );
    assert_eq!(evidence[0].id, task.id);
    let waiting_evidence = database
        .weekly_report_evidence(&ReportEvidenceQuery {
            metric: "waiting".into(),
            ..query
        })
        .await
        .unwrap();
    assert_eq!(waiting_evidence[0].waiting_reason, waiting.waiting_reason);
    assert!(
        database
            .weekly_report_evidence(&ReportEvidenceQuery {
                user_id: Uuid::now_v7(),
                project_id: project.id,
                metric: "backlog".into(),
                period_start: report.period_start,
                period_end: report.period_end,
                after: None
            })
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        database
            .weekly_report_evidence(&ReportEvidenceQuery {
                user_id: user,
                project_id: project.id,
                metric: "injection".into(),
                period_start: report.period_start,
                period_end: report.period_end,
                after: None
            })
            .await
            .is_err()
    );
    database
        .register_push_token(
            Uuid::now_v7(),
            user,
            owner.device.id,
            &EncryptedPushToken {
                ciphertext: vec![71; 48],
                nonce: vec![72; 24],
                fingerprint: vec![73; 32],
            },
        )
        .await
        .unwrap();
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    let failed = Uuid::now_v7();
    sqlx::query("INSERT INTO push_deliveries(id,user_id,device_id,item_type,item_id,item_version,destination,title,body,target_at,notify_at,status) VALUES($1,$2,$3,'task',$4,$5,'home','테스트 일감','확인해 주세요.',$6,NOW(),'failed')")
      .bind(failed).bind(user).bind(owner.device.id).bind(task.id).bind(legacy.version).bind(task.due_at).execute(&pool).await.unwrap();
    let recovery = database.delivery_recovery_for_user(user).await.unwrap();
    assert_eq!(recovery.len(), 1);
    assert!(recovery[0].can_retry);
    assert!(
        database
            .delivery_recovery_for_user(Uuid::now_v7())
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        !database
            .retry_failed_push_delivery(Uuid::now_v7(), failed)
            .await
            .unwrap()
    );
    assert!(
        database
            .retry_failed_push_delivery(user, failed)
            .await
            .unwrap()
    );
    assert!(
        !database
            .retry_failed_push_delivery(user, failed)
            .await
            .unwrap()
    );
    update.expected_version = legacy.version;
    update.status = TaskStatus::Completed;
    let completed = database.update_task(&update).await.unwrap().unwrap();
    assert!(completed.completed_at.is_some());
    database
        .queue_due_push_reminders(OffsetDateTime::now_utc())
        .await
        .unwrap();
    let state: String = sqlx::query_scalar("SELECT status FROM push_deliveries WHERE id=$1")
        .bind(failed)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        state, "cancelled",
        "a retried obsolete task notification must never be dispatched"
    );
    update.expected_version = completed.version;
    update.status = TaskStatus::Open;
    let reopened = database.update_task(&update).await.unwrap().unwrap();
    assert_eq!(reopened.workflow_state, "waiting");
    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "Atomic change approval verifies source/item/task concurrency guards and bounded public projection together."
)]
async fn reply_change_approval_is_atomic_revision_guarded_and_does_not_create_tasks() {
    use jimin_storage::inflow_changes::ApproveInflowChange;
    let Ok(url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(url.clone()), 2, Duration::from_secs(2))
            .unwrap();
    database.migrate().await.unwrap();
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .unwrap();
    let user = owner.profile.id;
    let workspace = database.workspaces_for_user(user).await.unwrap().remove(0);
    let project = database
        .create_project(&NewProject {
            id: Uuid::now_v7(),
            user_id: user,
            workspace_id: workspace.id,
            title: "변경 승인".into(),
            objective: None,
            management_mode: ProjectManagementMode::Operation,
            reporting_enabled: true,
            stale_threshold_days: 7,
            risk_level: 0,
            next_action: None,
            due_at: None,
        })
        .await
        .unwrap();
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: user,
            project_id: Some(project.id),
            parent_task_id: None,
            title: "기존 일감".into(),
            notes: Some("현재 내용".into()),
            assignee_name: Some("담당자".into()),
            priority: 2,
            due_at: None,
        })
        .await
        .unwrap();
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    let account = Uuid::now_v7();
    let source = Uuid::now_v7();
    let item = Uuid::now_v7();
    let later = Uuid::now_v7();
    let analysis = Uuid::now_v7();
    sqlx::query("INSERT INTO google_chat_accounts(id,user_id,provider_subject,email,status) VALUES($1,$2,'100','change@example.test','active')").bind(account).bind(user).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO project_google_chat_sources(id,user_id,project_id,account_id,space_name,display_name) VALUES($1,$2,$3,$4,'spaces/change','변경 대화')").bind(source).bind(user).bind(project.id).bind(account).execute(&pool).await.unwrap();
    for (id, received) in [
        (item, OffsetDateTime::now_utc() - TimeDuration::minutes(1)),
        (later, OffsetDateTime::now_utc()),
    ] {
        sqlx::query("INSERT INTO project_inflow_items(id,user_id,project_id,source_id,provider_message_name,provider_thread_name,content_text,received_at,promoted_task_id) VALUES($1,$2,$3,$4,$5,'spaces/change/threads/1','결과 문서 공유 부탁드립니다.',$6,$7)").bind(id).bind(user).bind(project.id).bind(source).bind(format!("spaces/change/messages/{id}")).bind(received).bind(task.id).execute(&pool).await.unwrap();
    }
    sqlx::query("INSERT INTO project_inflow_analyses(id,user_id,project_id,source_id,conversation_key,representative_item_id,state,classification,confidence,summary,source_revision,analyzed_revision,analyzed_at,linked_task_id) VALUES($1,$2,$3,$4,'thread:spaces/change/threads/1',$5,'ready','follow_up',95,'문서 공유 요청 추가',2,2,NOW(),$6)").bind(analysis).bind(user).bind(project.id).bind(source).bind(item).bind(task.id).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO task_assignment_public_details(task_id,user_id,summary,reference_links) VALUES($1,$2,'기존 설명',ARRAY['https://example.test/document'])").bind(task.id).bind(user).execute(&pool).await.unwrap();
    let version: i64 = sqlx::query_scalar("SELECT version FROM project_inflow_items WHERE id=$1")
        .bind(item)
        .fetch_one(&pool)
        .await
        .unwrap();
    let mut command = ApproveInflowChange {
        user_id: user,
        item_id: item,
        expected_item_version: version,
        task_id: task.id,
        expected_task_version: task.version,
        source_revision: 3,
        notes: "상세 변경 내용 ".repeat(700),
        due_at: Some(OffsetDateTime::now_utc() + TimeDuration::days(1)),
    };
    assert!(!database.approve_inflow_change(&command).await.unwrap());
    command.source_revision = 2;
    command.user_id = Uuid::now_v7();
    assert!(!database.approve_inflow_change(&command).await.unwrap());
    command.user_id = user;
    command.expected_task_version += 1;
    assert!(!database.approve_inflow_change(&command).await.unwrap());
    command.expected_task_version = task.version;
    assert!(database.approve_inflow_change(&command).await.unwrap());
    assert!(!database.approve_inflow_change(&command).await.unwrap());
    let updated = database
        .task_for_user(user, task.id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(updated.notes.as_deref(), Some(command.notes.trim()));
    assert_eq!(
        updated.due_at.map(OffsetDateTime::unix_timestamp),
        command.due_at.map(OffsetDateTime::unix_timestamp)
    );
    assert_eq!(updated.version, task.version + 1);
    let counts:(i64,i64)=sqlx::query_as("SELECT (SELECT COUNT(*) FROM tasks WHERE user_id=$1),(SELECT COUNT(*) FROM inflow_change_reviews WHERE user_id=$1)").bind(user).fetch_one(&pool).await.unwrap();
    assert_eq!(counts, (1, 1));
    let later_unread: bool =
        sqlx::query_scalar("SELECT reviewed_at IS NULL FROM project_inflow_items WHERE id=$1")
            .bind(later)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(
        later_unread,
        "later replies are not silently marked reviewed"
    );
    let public:(Option<String>,Vec<String>,Vec<String>)=sqlx::query_as("SELECT summary,action_items,reference_links FROM task_assignment_public_details WHERE task_id=$1").bind(task.id).fetch_one(&pool).await.unwrap();
    assert_eq!(
        format!("{}{}", public.0.unwrap(), public.1.join("")),
        command.notes.trim()
    );
    assert_eq!(public.2, vec!["https://example.test/document"]);
    pool.close().await;
    database.close().await;
}

#[tokio::test]
async fn agent_first_assignment_queues_redmine_start_date() {
    let Ok(url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(url.clone()), 2, Duration::from_secs(2))
            .unwrap();
    database.migrate().await.unwrap();
    let user = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .unwrap()
        .profile
        .id;
    let task = database
        .create_task(&NewTask {
            id: Uuid::now_v7(),
            user_id: user,
            project_id: None,
            parent_task_id: None,
            title: "첫 담당자 배정".into(),
            notes: None,
            assignee_name: None,
            priority: 1,
            due_at: None,
        })
        .await
        .unwrap();
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    sqlx::query("INSERT INTO task_itsm_links(task_id,user_id,enabled,issue_url,issue_id) VALUES($1,$2,TRUE,'https://itsm.example/issues/42',42)")
        .bind(task.id).bind(user).execute(&pool).await.unwrap();
    let conversation_id = Uuid::now_v7();
    database
        .create_conversation(&NewConversation {
            id: conversation_id,
            user_id: user,
            title: None,
            surface: ConversationSurface::Chat,
        })
        .await
        .unwrap();
    let turn = database
        .enqueue_agent_turn(&NewAgentTurn {
            job_id: Uuid::now_v7(),
            message_id: Uuid::now_v7(),
            client_message_id: Uuid::now_v7(),
            user_id: user,
            conversation_id,
            content: "담당자 지정".into(),
        })
        .await
        .unwrap();
    let runner = "redmine-start-assign-test";
    let lease = Duration::from_secs(30);
    let job = database
        .claim_next_agent_job(runner, lease)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(job.id, turn.job_id);
    assert!(
        database
            .start_agent_job(job.id, runner, "thread-redmine-start", lease)
            .await
            .unwrap()
    );
    assert!(
        database
            .complete_agent_job_with_actions(
                job.id,
                runner,
                Uuid::now_v7(),
                "담당자를 배정했어요.",
                None,
                &[AgentActionCommand::UpdateTask {
                    id: task.id,
                    project_id: task.project_id,
                    parent_task_id: task.parent_task_id,
                    title: task.title,
                    notes: task.notes,
                    assignee_name: Some("김경주".into()),
                    priority: task.priority,
                    due_at: None,
                    status: TaskStatus::Open,
                    expected_status: TaskStatus::Open,
                    expected_version: task.version,
                }],
            )
            .await
            .unwrap()
    );
    let delivery = database
        .claim_itsm_sync("itsm-agent-test")
        .await
        .unwrap()
        .unwrap();
    assert!(delivery.assignment_start_on.is_some());
    assert!(!delivery.sync_deadline);
    assert_eq!(delivery.assignee_names, ["김경주"]);
    pool.close().await;
    database.close().await;
}

#[tokio::test]
#[allow(
    clippy::too_many_lines,
    reason = "one ticket lifecycle exercises lease recovery, owner isolation and shared completion together"
)]
async fn itsm_sync_preserves_task_completion_shared_deadlines_and_retry_fences() {
    let Ok(url) = std::env::var("JIMIN_TEST_DATABASE_URL") else {
        return;
    };
    let database =
        Database::connect_lazy(&SecretString::from(url.clone()), 2, Duration::from_secs(2))
            .unwrap();
    database.migrate().await.unwrap();
    let owner = database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .unwrap();
    let user = owner.profile.id;
    let due = OffsetDateTime::parse("2026-10-21T15:30:00Z", &Rfc3339).unwrap();
    let mut tasks = Vec::new();
    for (title, deadline) in [("첫 작업", due), ("둘째 작업", due + TimeDuration::days(2))] {
        tasks.push(
            database
                .create_task(&NewTask {
                    id: Uuid::now_v7(),
                    user_id: user,
                    project_id: None,
                    parent_task_id: None,
                    title: title.into(),
                    notes: None,
                    assignee_name: (title == "둘째 작업").then(|| "조 지민".into()),
                    priority: 1,
                    due_at: Some(deadline),
                })
                .await
                .unwrap(),
        );
    }
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    for task in &tasks {
        sqlx::query("INSERT INTO task_itsm_links(task_id,user_id,enabled,issue_url,issue_id) VALUES($1,$2,TRUE,'https://itsm.example/issues/42',42)")
            .bind(task.id).bind(user).execute(&pool).await.unwrap();
    }
    // Editing a pre-existing named task is not a new assignment.
    tasks[1] = database
        .update_task(&TaskUpdate {
            id: tasks[1].id,
            user_id: user,
            project_id: None,
            parent_task_id: None,
            title: "둘째 작업 제목 정정".into(),
            notes: None,
            assignee_name: tasks[1].assignee_name.clone(),
            status: TaskStatus::Open,
            priority: tasks[1].priority,
            due_at: tasks[1].due_at,
            expected_version: tasks[1].version,
        })
        .await
        .unwrap()
        .unwrap();
    let worker = "itsm-test";
    let ordinary_edit = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert_eq!(ordinary_edit.assignment_start_on, None);
    assert!(
        database
            .finish_itsm_sync(&ordinary_edit, worker, None, false, false)
            .await
            .unwrap()
    );
    let first = database
        .update_task(&TaskUpdate {
            id: tasks[0].id,
            user_id: user,
            project_id: None,
            parent_task_id: None,
            title: "첫 작업 수정".into(),
            notes: None,
            assignee_name: Some("조지민".into()),
            status: TaskStatus::Open,
            priority: 1,
            due_at: Some(due),
            expected_version: tasks[0].version,
        })
        .await
        .unwrap()
        .unwrap();
    let old = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert_eq!(old.linked_count, 2);
    assert_eq!(old.due_at, Some(due + TimeDuration::days(2)));
    assert!(old.assignment_start_on.is_some());
    assert_eq!(
        old.assignee_names
            .iter()
            .map(String::as_str)
            .collect::<std::collections::BTreeSet<_>>(),
        std::collections::BTreeSet::from(["조지민", "조 지민"])
    );
    assert!(!old.should_complete);
    assert!(
        database
            .claim_itsm_sync("another-worker")
            .await
            .unwrap()
            .is_none()
    );
    let reassigned = database
        .update_task(&TaskUpdate {
            id: first.id,
            user_id: user,
            project_id: None,
            parent_task_id: None,
            title: first.title.clone(),
            notes: None,
            assignee_name: Some("김경주".into()),
            status: TaskStatus::Open,
            priority: first.priority,
            due_at: first.due_at,
            expected_version: first.version,
        })
        .await
        .unwrap()
        .unwrap();
    assert!(!database.itsm_sync_is_current(&old, worker).await.unwrap());
    assert!(
        database
            .finish_itsm_sync(&old, worker, None, false, true)
            .await
            .unwrap()
    );
    let after_first = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert!(!after_first.should_complete);
    assert_eq!(after_first.assignment_start_on, old.assignment_start_on);
    assert_eq!(after_first.attempt_count, 1);
    assert!(
        after_first
            .assignee_names
            .iter()
            .any(|name| name == "김경주")
    );
    assert!(
        after_first
            .assignee_names
            .iter()
            .all(|name| name != "조지민")
    );
    database
        .complete_task(user, reassigned.id, reassigned.version)
        .await
        .unwrap()
        .unwrap();
    database
        .complete_task(user, tasks[1].id, tasks[1].version)
        .await
        .unwrap()
        .unwrap();
    database
        .finish_itsm_sync(&after_first, worker, None, false, false)
        .await
        .unwrap();
    let completed = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert!(completed.should_complete);
    assert_eq!(completed.assignment_start_on, old.assignment_start_on);
    database
        .finish_itsm_sync(
            &completed,
            worker,
            Some("itsm.workflow_blocked"),
            false,
            true,
        )
        .await
        .unwrap();
    assert_eq!(
        database
            .task_for_user(user, first.id)
            .await
            .unwrap()
            .unwrap()
            .status,
        TaskStatus::Completed
    );
    assert!(
        !database
            .retry_itsm_sync(Uuid::now_v7(), completed.id)
            .await
            .unwrap()
    );
    let recovery = database.delivery_recovery_for_user(user).await.unwrap();
    let failure = recovery.iter().find(|item| item.kind == "itsm").unwrap();
    assert!(failure.can_retry);
    assert_eq!(failure.error_code.as_deref(), Some("itsm.workflow_blocked"));
    assert!(
        database
            .delivery_recovery_for_user(Uuid::now_v7())
            .await
            .unwrap()
            .is_empty()
    );
    assert!(database.retry_itsm_sync(user, completed.id).await.unwrap());
    let expired = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert_eq!(expired.assignment_start_on, None);
    sqlx::query(
        "UPDATE itsm_issue_sync_jobs SET lease_until=NOW()-INTERVAL '1 second' WHERE id=$1",
    )
    .bind(expired.id)
    .execute(&pool)
    .await
    .unwrap();
    let current = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert!(
        !database
            .itsm_sync_is_current(&expired, worker)
            .await
            .unwrap()
    );
    assert!(
        !database
            .finish_itsm_sync(&expired, worker, None, false, false)
            .await
            .unwrap()
    );
    assert!(
        database
            .finish_itsm_sync(&current, worker, None, false, false)
            .await
            .unwrap()
    );
    assert!(
        database
            .delivery_recovery_for_user(user)
            .await
            .unwrap()
            .iter()
            .all(|item| item.kind != "itsm")
    );
    let sync_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sync_changes WHERE user_id=$1 AND entity_type='itsm_issue_sync'",
    )
    .bind(user)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        sync_count > 0,
        "provider outcomes must refresh home on other signed-in devices"
    );
    // Clearing a previously assigned date is an explicit change, not a legacy no-deadline import.
    let task = database
        .task_for_user(user, tasks[1].id)
        .await
        .unwrap()
        .unwrap();
    database
        .update_task(&TaskUpdate {
            id: task.id,
            user_id: user,
            project_id: None,
            parent_task_id: None,
            title: task.title,
            notes: None,
            assignee_name: None,
            status: TaskStatus::Completed,
            priority: 1,
            due_at: None,
            expected_version: task.version,
        })
        .await
        .unwrap()
        .unwrap();
    let task = database
        .task_for_user(user, first.id)
        .await
        .unwrap()
        .unwrap();
    database
        .update_task(&TaskUpdate {
            id: task.id,
            user_id: user,
            project_id: None,
            parent_task_id: None,
            title: task.title,
            notes: None,
            assignee_name: None,
            status: TaskStatus::Completed,
            priority: 1,
            due_at: None,
            expected_version: task.version,
        })
        .await
        .unwrap()
        .unwrap();
    let cleared = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert!(cleared.sync_deadline);
    assert_eq!(cleared.due_at, None);
    database
        .finish_itsm_sync(&cleared, worker, None, false, false)
        .await
        .unwrap();
    for original in &tasks[..1] {
        let task = database
            .task_for_user(user, original.id)
            .await
            .unwrap()
            .unwrap();
        database
            .update_task(&TaskUpdate {
                id: task.id,
                user_id: user,
                project_id: None,
                parent_task_id: None,
                title: task.title,
                notes: None,
                assignee_name: Some("김경주".into()),
                status: TaskStatus::Cancelled,
                priority: 1,
                due_at: None,
                expected_version: task.version,
            })
            .await
            .unwrap()
            .unwrap();
    }
    let before_deletion = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert!(
        before_deletion.assignee_names.is_empty(),
        "cancelled assignees must not leak into sync"
    );
    let last = database
        .task_for_user(user, tasks[1].id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        database
            .delete_task(user, last.id, last.version)
            .await
            .unwrap(),
        DeleteTaskOutcome::Deleted
    );
    assert!(
        !database
            .itsm_sync_is_current(&before_deletion, worker)
            .await
            .unwrap()
    );
    database
        .finish_itsm_sync(&before_deletion, worker, None, false, false)
        .await
        .unwrap();
    let cancelled = database.claim_itsm_sync(worker).await.unwrap().unwrap();
    assert_eq!(
        cancelled.linked_count, 0,
        "cancelling all work must not clear the remote date or close the ticket"
    );
    assert!(!cancelled.should_complete);
    assert!(cancelled.assignee_names.is_empty());
    pool.close().await;
    database.close().await;
}

async fn prepare_gmail_inflow_analysis(
    pool: &sqlx::PgPool,
    user_id: Uuid,
    workspace_id: Uuid,
    account_id: Uuid,
    thread_id: &str,
    runner: &str,
) -> jimin_storage::gmail_inflow::ClaimedGmailInflowAnalysis {
    let (id, source_revision): (Uuid, i32) = sqlx::query_as(
        "UPDATE gmail_inflow_candidates
         SET analysis_state = 'running', claim_owner = $2,
             claim_expires_at = NOW() + INTERVAL '5 minutes'
         WHERE account_id = $1 AND provider_thread_id = $3
         RETURNING id, source_revision",
    )
    .bind(account_id)
    .bind(runner)
    .bind(thread_id)
    .fetch_one(pool)
    .await
    .expect("fixture candidate should enter running state");
    let messages = sqlx::query_as::<_, jimin_storage::gmail_inflow::GmailInflowMessage>(
        "SELECT id, sender, subject, snippet, body_text, reference_links,
            received_at, list_id, list_unsubscribe, precedence, auto_submitted
         FROM gmail_messages
         WHERE account_id = $1 AND workspace_id = $2 AND provider_thread_id = $3
         ORDER BY received_at ASC NULLS FIRST, id ASC",
    )
    .bind(account_id)
    .bind(workspace_id)
    .bind(thread_id)
    .fetch_all(pool)
    .await
    .expect("fixture messages should load");
    jimin_storage::gmail_inflow::ClaimedGmailInflowAnalysis {
        id,
        user_id,
        account_id,
        account_email: "owner@example.test".to_owned(),
        workspace_id,
        workspace_name: "개인".to_owned(),
        workspace_scope: "personal".to_owned(),
        provider_thread_id: thread_id.to_owned(),
        source_revision,
        messages,
        processing_model_id: None,
        processing_reasoning_effort: None,
    }
}

async fn gmail_candidate_for_thread(
    database: &Database,
    user_id: Uuid,
    workspace_id: Uuid,
    thread_id: &str,
) -> jimin_storage::gmail_inflow::GmailInflowCandidate {
    database
        .gmail_inflow_candidate_page(user_id, workspace_id, GmailInflowStatus::All, 100, None)
        .await
        .expect("candidates should load")
        .items
        .into_iter()
        .find(|candidate| candidate.provider_thread_id == thread_id)
        .expect("candidate should exist")
}

async fn provision_fixture_owner(database: &Database) -> Uuid {
    database
        .provision_login(&provision_login_command(Uuid::now_v7(), Uuid::now_v7()))
        .await
        .expect("fixture owner should exist")
        .profile
        .id
}

fn provision_login_command(user_id: Uuid, installation_id: Uuid) -> ProvisionLogin {
    provision_login_for_platform(user_id, installation_id, ClientPlatform::Macos)
}

fn provision_android_login_command(user_id: Uuid, installation_id: Uuid) -> ProvisionLogin {
    provision_login_for_platform(user_id, installation_id, ClientPlatform::Android)
}

fn provision_login_for_platform(
    user_id: Uuid,
    installation_id: Uuid,
    platform: ClientPlatform,
) -> ProvisionLogin {
    let device_name = match platform {
        ClientPlatform::Android => "M1 integration test Android",
        ClientPlatform::Ios => "M1 integration test iPhone",
        ClientPlatform::Macos => "M1 integration test Mac",
    };
    let device = DeviceRegistration::new(
        installation_id,
        platform,
        device_name,
        "0.1.0-test",
        Some("test-os".to_owned()),
    )
    .expect("test device should be valid");
    let now = OffsetDateTime::now_utc();
    let session_id = Uuid::now_v7();
    let mut refresh_token_verifier = session_id.as_bytes().to_vec();
    refresh_token_verifier.extend_from_slice(session_id.as_bytes());
    ProvisionLogin {
        user_id,
        google_subject: GoogleSubject::parse(format!("integration-subject-{user_id}"))
            .expect("test Google subject should be valid"),
        email: EmailAddress::parse(format!("m1-{user_id}@example.test"))
            .expect("test email should be valid"),
        display_name: Some("M1 integration test owner".to_owned()),
        device,
        session_id,
        family_id: Uuid::now_v7(),
        refresh_token_id: Uuid::now_v7(),
        refresh_token_verifier,
        session_expires_at: now + TimeDuration::days(30),
        refresh_token_expires_at: now + TimeDuration::days(30),
        request_id: Uuid::now_v7(),
    }
}
