//! Fixed, read-only questions the conversational assistant can ask of owned OS records.
//! The model cannot supply the principal, SQL, a URL or an external action.
use crate::{Database, StorageError};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use time::{
    Date, OffsetDateTime,
    macros::{format_description, offset},
};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvidenceKind {
    Monthly,
    Briefing,
    Records,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiveSource {
    Chat,
    Mail,
    Report,
}

impl ArchiveSource {
    const fn name(self) -> &'static str {
        match self {
            Self::Chat => "chat",
            Self::Mail => "mail",
            Self::Report => "report",
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EvidenceQuery {
    pub kind: EvidenceKind,
    pub project_id: Option<Uuid>,
    pub workspace_id: Option<Uuid>,
    pub from_date: Option<String>,
    pub through_date: Option<String>,
    pub search: Option<String>,
    pub archive_source: Option<ArchiveSource>,
    #[serde(default = "first_page")]
    pub page: u32,
}

const fn first_page() -> u32 {
    1
}
const PAGE_SIZE: i64 = 10;
const KST: time::UtcOffset = offset!(+9);
// Reuse the same terminal/dismissed-thread rule as Home, including a genuinely
// independent new request after a completed one. Historical receipt dates do
// not depend on whether a user has opened the card.
const MONTHLY_SQL: &str = crate::google_chat::google_chat_attention_query!(
    "WITH actionable_chat AS (
       SELECT item.id FROM project_inflow_analyses a JOIN project_inflow_items item
         ON item.id=a.representative_item_id AND item.user_id=a.user_id AND item.project_id=a.project_id AND item.source_id=a.source_id
       JOIN projects p ON p.id=item.project_id AND p.user_id=item.user_id
       WHERE a.user_id=$1 AND ($2::uuid IS NULL OR item.project_id=$2) AND ($3::uuid IS NULL OR p.workspace_id=$3)
         AND a.state='ready' AND a.analyzed_revision=a.source_revision AND a.classification='new_task' AND item.status='pending' AND ",
    concat!("), ", include_str!("assistant_evidence/monthly.sql"))
);

fn day_bound(
    value: Option<&str>,
    exclusive_end: bool,
) -> Result<Option<OffsetDateTime>, StorageError> {
    value
        .map(|raw| {
            let date = Date::parse(raw, format_description!("[year]-[month]-[day]"))
                .map_err(|_| StorageError::InvalidConfiguration)?;
            let day = if exclusive_end {
                date.next_day().ok_or(StorageError::InvalidConfiguration)?
            } else {
                date
            };
            Ok(day.midnight().assume_offset(KST))
        })
        .transpose()
}

impl EvidenceQuery {
    fn date_range(
        &self,
        as_of: OffsetDateTime,
    ) -> Result<(Option<OffsetDateTime>, Option<OffsetDateTime>), StorageError> {
        let from = day_bound(self.from_date.as_deref(), false)?;
        let before = day_bound(self.through_date.as_deref(), true)?;
        if from.zip(before).is_some_and(|(start, end)| start >= end) {
            return Err(StorageError::InvalidConfiguration);
        }
        if self.kind == EvidenceKind::Briefing && from.is_none() && before.is_none() {
            let today = as_of.to_offset(KST).date().midnight().assume_offset(KST);
            return Ok((
                Some(today - time::Duration::days(7)),
                Some(today + time::Duration::days(8)),
            ));
        }
        Ok((from, before))
    }
}

impl Database {
    /// Reads the requested evidence from one consistent, strictly owned snapshot.
    ///
    /// # Errors
    /// Rejects invalid dates and unknown/mismatched projects or workspaces rather than
    /// falling back to a broader scope. A failed read is never reported as an empty result.
    pub async fn assistant_work_evidence(
        &self,
        owner: Uuid,
        query: &EvidenceQuery,
        as_of: OffsetDateTime,
    ) -> Result<Value, StorageError> {
        let (from, before) = query.date_range(as_of)?;
        let term = query
            .search
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty());
        if query.page == 0
            || term.is_some_and(|s| s.chars().count() > 160)
            || (query.kind == EvidenceKind::Monthly && term.is_some())
            || (query.kind != EvidenceKind::Records && query.archive_source.is_some())
        {
            return Err(StorageError::InvalidConfiguration);
        }
        let unavailable = |_| StorageError::PersistenceUnavailable;
        let mut tx = self.pool().begin().await.map_err(unavailable)?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            .execute(&mut *tx)
            .await
            .map_err(unavailable)?;
        sqlx::query("SET LOCAL statement_timeout = '5s'")
            .execute(&mut *tx)
            .await
            .map_err(unavailable)?;
        sqlx::query("SET LOCAL TIME ZONE 'Asia/Seoul'")
            .execute(&mut *tx)
            .await
            .map_err(unavailable)?;
        let scope: Option<Value> = sqlx::query_scalar(
            "SELECT jsonb_build_object('projectId',p.id,'project',p.title,'workspaceId',w.id,'workspace',w.name,'scope',w.scope)
             FROM (SELECT 1) anchor
             LEFT JOIN projects p ON p.id=$2 AND p.user_id=$1
             LEFT JOIN workspaces w ON w.id=coalesce($3,p.workspace_id) AND w.user_id=$1
             WHERE ($2::uuid IS NULL OR p.id IS NOT NULL) AND ($3::uuid IS NULL OR w.id IS NOT NULL)
               AND ($2::uuid IS NULL OR $3::uuid IS NULL OR p.workspace_id=$3)")
            .bind(owner).bind(query.project_id).bind(query.workspace_id).fetch_optional(&mut *tx).await.map_err(unavailable)?;
        let scope = scope.ok_or(StorageError::InvalidConfiguration)?;
        let mut result: Value = match query.kind {
            EvidenceKind::Monthly => {
                sqlx::query_scalar(MONTHLY_SQL)
                    .bind(owner)
                    .bind(query.project_id)
                    .bind(query.workspace_id)
                    .bind(from)
                    .bind(before)
                    .fetch_one(&mut *tx)
                    .await
            }
            EvidenceKind::Records if query.archive_source.is_some() => {
                sqlx::query_scalar(include_str!("assistant_evidence/archive.sql"))
                    .bind(owner)
                    .bind(query.project_id)
                    .bind(query.workspace_id)
                    .bind(from)
                    .bind(before)
                    .bind(term)
                    .bind(PAGE_SIZE)
                    .bind(i64::from(query.page - 1) * PAGE_SIZE)
                    .bind(query.archive_source.map(ArchiveSource::name))
                    .fetch_one(&mut *tx)
                    .await
            }
            EvidenceKind::Briefing | EvidenceKind::Records => {
                sqlx::query_scalar(include_str!("assistant_evidence/records.sql"))
                    .bind(owner)
                    .bind(query.project_id)
                    .bind(query.workspace_id)
                    .bind(from)
                    .bind(before)
                    .bind(term)
                    .bind(PAGE_SIZE)
                    .bind(i64::from(query.page - 1) * PAGE_SIZE)
                    .bind(as_of)
                    .bind(query.kind == EvidenceKind::Briefing)
                    .fetch_one(&mut *tx)
                    .await
            }
        }
        .map_err(unavailable)?;
        tx.commit().await.map_err(unavailable)?;
        result["scope"] = scope;
        result["asOf"] = json!(as_of.unix_timestamp());
        result["fromDate"] = json!(from.map(|v| v.date().to_string()));
        result["throughDate"] = json!(
            before
                .and_then(|v| v.date().previous_day())
                .map(|v| v.to_string())
        );
        result["page"] = json!(query.page);
        Ok(result)
    }
}
