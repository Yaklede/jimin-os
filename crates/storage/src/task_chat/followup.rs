//! Owner-approved deadline check-ins, never an automatic external send.
use super::{
    Database, Postgres, ReplyContext, StorageError, Transaction, Uuid, classify, reply_contexts,
};
use serde::Serialize;
use utoipa::ToSchema;

const CANDIDATES: &str = include_str!("followup_candidates.sql");

#[derive(sqlx::FromRow, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeadlineFollowup {
    pub task_id: Uuid,
    pub version: i64,
    pub assignment_id: Uuid,
    pub room_name: String,
    pub completion_hint: Option<String>,
}

impl Database {
    /// Lists only eligible assigned tasks owned by this user. No outbound side effects.
    /// # Errors
    /// Returns a classified persistence failure.
    pub async fn deadline_followups(
        &self,
        user: Uuid,
    ) -> Result<Vec<DeadlineFollowup>, StorageError> {
        sqlx::query_as(CANDIDATES)
            .bind(user)
            .bind(None::<Uuid>)
            .bind(None::<Uuid>)
            .fetch_all(self.pool())
            .await
            .map_err(classify)
    }

    /// Locks the task and checks the exact draft version and original assignment.
    /// # Errors
    /// Invalid input, stale approvals or database failures do not create an outbox row.
    pub async fn approve_deadline_followup(
        &self,
        user: Uuid,
        task: Uuid,
        version: i64,
        assignment: Uuid,
        message: &str,
    ) -> Result<Option<Uuid>, StorageError> {
        let message = message.trim();
        if message.is_empty() || message.chars().count() > 1200 || version < 1 {
            return Err(StorageError::InvalidConfiguration);
        }
        let mut tx = self.pool().begin().await.map_err(classify)?;
        let current: Option<i64> =
            sqlx::query_scalar("SELECT version FROM tasks WHERE user_id=$1 AND id=$2 FOR UPDATE")
                .bind(user)
                .bind(task)
                .fetch_optional(&mut *tx)
                .await
                .map_err(classify)?;
        if current != Some(version) {
            return Ok(None);
        }
        let candidate = sqlx::query_as::<_, DeadlineFollowup>(CANDIDATES)
            .bind(user)
            .bind(task)
            .bind(None::<Uuid>)
            .fetch_optional(&mut *tx)
            .await
            .map_err(classify)?;
        if candidate.is_none_or(|c| c.assignment_id != assignment) {
            return Ok(None);
        }
        let id = Uuid::now_v7();
        sqlx::query("INSERT INTO webhook_deliveries(id,user_id,project_id,webhook_id,provider,destination_ciphertext,destination_nonce,mention_directory,event_type,payload,status)
            SELECT $1,d.user_id,d.project_id,d.webhook_id,d.provider,d.destination_ciphertext,d.destination_nonce,d.mention_directory,'task.deadline_followup',
            jsonb_build_object('taskChatKind','deadline_followup','taskChatSourceId',a.source_id,'assignmentId',a.delivery_id,'entityId',a.task_id,'message',$3::text),'queued'
            FROM webhook_deliveries d JOIN task_chat_deliveries a ON a.delivery_id=d.id WHERE d.id=$2")
            .bind(id).bind(assignment).bind(message).execute(&mut *tx).await.map_err(classify)?;
        sqlx::query("INSERT INTO task_chat_deliveries(delivery_id,user_id,project_id,source_id,task_id,task_version,kind)
            SELECT $1,user_id,project_id,source_id,task_id,$3,'deadline_followup' FROM task_chat_deliveries WHERE delivery_id=$2")
            .bind(id).bind(assignment).bind(version).execute(&mut *tx).await.map_err(classify)?;
        tx.commit().await.map_err(classify)?;
        Ok(Some(id))
    }

    /// Checks current completion, reminder and routing state again under the active send lease.
    /// # Errors
    /// Returns a classified persistence failure.
    pub async fn deadline_followup_ready(
        &self,
        id: Uuid,
        worker: &str,
        attempt: i32,
    ) -> Result<bool, StorageError> {
        let row: Option<(Uuid,Uuid,i64,Uuid)>=sqlx::query_as("SELECT f.user_id,f.task_id,f.task_version,(d.payload->>'assignmentId')::uuid FROM task_chat_deliveries f JOIN webhook_deliveries d ON d.id=f.delivery_id WHERE f.delivery_id=$1 AND f.kind='deadline_followup' AND d.status='sending' AND d.lease_owner=$2 AND d.attempt_count=$3 AND d.lease_expires_at>NOW()")
            .bind(id).bind(worker).bind(attempt).fetch_optional(self.pool()).await.map_err(classify)?;
        let Some((owner, task, version, assignment)) = row else {
            return Ok(false);
        };
        Ok(sqlx::query_as::<_, DeadlineFollowup>(CANDIDATES)
            .bind(owner)
            .bind(task)
            .bind(id)
            .fetch_optional(self.pool())
            .await
            .map_err(classify)?
            .is_some_and(|c| c.version == version && c.assignment_id == assignment))
    }

    /// Releases the active lease without creating a false delivery or retry alert.
    /// # Errors
    /// Returns a classified persistence failure.
    pub async fn skip_deadline_followup(
        &self,
        id: Uuid,
        worker: &str,
        attempt: i32,
    ) -> Result<(), StorageError> {
        sqlx::query("UPDATE webhook_deliveries SET status='skipped',next_attempt_at=NULL,lease_owner=NULL,lease_expires_at=NULL,last_error_code=NULL
            WHERE id=$1 AND event_type='task.deadline_followup' AND status='sending' AND lease_owner=$2 AND attempt_count=$3 AND lease_expires_at>NOW()")
            .bind(id).bind(worker).bind(attempt).execute(self.pool()).await.map_err(classify)?;
        Ok(())
    }
}

pub(super) async fn context(
    tx: &mut Transaction<'_, Postgres>,
    owner: Uuid,
    source: Uuid,
    id: Uuid,
) -> Result<Option<ReplyContext>, StorageError> {
    let row:Option<(Uuid,serde_json::Value)>=sqlx::query_as("SELECT a.delivery_id,d.payload FROM task_chat_deliveries f
        JOIN webhook_deliveries d ON d.id=f.delivery_id AND d.user_id=f.user_id AND d.project_id=f.project_id
        JOIN task_chat_deliveries a ON a.delivery_id::text=d.payload->>'assignmentId' AND a.kind='assignment'
          AND a.task_id=f.task_id AND a.project_id=f.project_id AND a.source_id=f.source_id AND a.user_id=f.user_id
        WHERE f.delivery_id=$1 AND f.kind='deadline_followup' AND f.user_id=$2 AND f.source_id=$3")
        .bind(id).bind(owner).bind(source).fetch_optional(&mut **tx).await.map_err(classify)?;
    let Some((assignment, payload)) = row else {
        return Ok(None);
    };
    let Some(mut ctx) = reply_contexts(tx, owner, source, Some(assignment), None, true)
        .await?
        .into_iter()
        .next()
    else {
        return Ok(None);
    };
    if !ctx.thread_name.as_deref().is_some_and(|t| {
        crate::scheduled_chat_reply::valid_resource(t, "threads")
            && t.starts_with(&format!("{}/threads/", ctx.space_name))
    }) {
        return Ok(None);
    }
    ctx.delivery_id = id;
    ctx.payload = payload;
    Ok(Some(ctx))
}
