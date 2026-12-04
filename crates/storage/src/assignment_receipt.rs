use crate::{Database, StorageError};
use serde::Serialize;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Debug, Serialize, sqlx::FromRow, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentReceipt {
    pub version: i64,
    pub registration: String,
    pub task_id: Option<Uuid>,
    pub task_title: Option<String>,
    pub reaction: String,
    pub reply: String,
    #[sqlx(skip)]
    pub deliveries: Vec<AssignmentDelivery>,
}

#[derive(Debug, Serialize, sqlx::FromRow, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentDelivery {
    pub id: Uuid,
    pub kind: String,
    pub status: String,
}

impl Database {
    /// Reads the result of one owned Chat promotion. No external actions run here.
    ///
    /// # Errors
    /// Returns a storage error when the read fails.
    pub async fn assignment_receipt(
        &self,
        user: Uuid,
        project: Uuid,
        item: Uuid,
    ) -> Result<Option<AssignmentReceipt>, StorageError> {
        let mut receipt = sqlx::query_as::<_, AssignmentReceipt>(
            "SELECT i.version, i.status AS registration, t.id AS task_id, t.title AS task_title,
                CASE WHEN src.completion_reaction_at IS NOT NULL THEN 'done'
                     WHEN src.completion_delivery_error_code IS NOT NULL THEN 'failed'
                     WHEN src.completion_requested_at IS NOT NULL THEN 'pending'
                     ELSE 'not_requested' END AS reaction,
                CASE WHEN src.completion_reply_at IS NOT NULL THEN 'done'
                     WHEN src.completion_delivery_error_code IS NOT NULL THEN 'failed'
                     WHEN src.completion_requested_at IS NOT NULL THEN 'pending'
                     ELSE 'not_requested' END AS reply
             FROM project_inflow_items i
             JOIN projects p ON p.id=i.project_id AND p.user_id=i.user_id
             LEFT JOIN tasks t ON t.id=i.promoted_task_id AND t.user_id=i.user_id AND t.project_id=i.project_id
             LEFT JOIN LATERAL (
                SELECT s.completion_requested_at,s.completion_reaction_at,
                       s.completion_reply_at,s.completion_delivery_error_code
                FROM project_inflow_items s
                WHERE s.user_id=i.user_id AND s.project_id=i.project_id
                  AND s.source_id=i.source_id AND s.promoted_task_id=t.id
                  AND s.status='promoted' AND s.completion_requested_at IS NOT NULL
                ORDER BY s.completion_requested_at DESC,s.id LIMIT 1
             ) src ON TRUE
             WHERE i.user_id=$1 AND i.project_id=$2 AND i.id=$3",
        )
        .bind(user)
        .bind(project)
        .bind(item)
        .fetch_optional(self.pool())
        .await
        .map_err(|_| StorageError::PersistenceUnavailable)?;
        if let Some(value) = receipt.as_mut()
            && let Some(task) = value.task_id
        {
            value.deliveries = sqlx::query_as(
                "SELECT d.id,'webhook'::TEXT AS kind,d.status
                   FROM webhook_deliveries d JOIN tasks t ON t.id=$3::UUID
                  WHERE d.user_id=$1 AND d.project_id=$2 AND d.provider='google_chat'
                    AND d.created_at>=t.created_at AND d.event_type='task.created'
                    AND d.payload->>'entityId'=($3::UUID)::TEXT
                 UNION ALL
                 SELECT j.id,'itsm'::TEXT AS kind,j.status
                   FROM task_itsm_links l JOIN itsm_issue_sync_jobs j ON j.issue_url=l.issue_url
                  WHERE l.user_id=$1 AND l.task_id=$3::UUID AND l.enabled
                 ORDER BY kind,id",
            )
            .bind(user)
            .bind(project)
            .bind(task)
            .fetch_all(self.pool())
            .await
            .map_err(|_| StorageError::PersistenceUnavailable)?;
        }
        Ok(receipt)
    }
}
