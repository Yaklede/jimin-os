//! Server-owned schedule and task persistence used before any external
//! calendar provider is linked.

use sqlx::{Postgres, Transaction};
use time::{OffsetDateTime, UtcOffset, format_description::well_known::Rfc3339};
use uuid::Uuid;

use crate::{
    Database, StorageError,
    auth::append_change,
    calendar::PrimaryCalendarMutationTarget,
    calendar_mutation::{
        ScheduleCalendarMutationOperation, ScheduleCalendarMutationPayload,
        attach_schedule_and_queue_create, queue_linked_schedule_mutation,
    },
    google_chat::{
        cancel_google_chat_task_completion_in_transaction,
        queue_google_chat_task_completion_in_transaction,
    },
    webhook::{
        project_event_payload, queue_project_event_in_transaction,
        queue_project_event_with_google_chat,
    },
};

const MAX_TITLE_CHARS: usize = 200;
const MAX_NOTES_CHARS: usize = 10_000;
const MAX_ASSIGNEE_NAME_CHARS: usize = 80;
const MAX_WEBHOOK_PROJECT_CHARS: usize = 120;
const MAX_WEBHOOK_SECTION_CHARS: usize = 400;
const MAX_WEBHOOK_REFERENCE_CHARS: usize = 420;
const MAX_WEBHOOK_MESSAGE_CHARS: usize = 1_600;
const MAX_WEBHOOK_ACTION_ITEMS: usize = 20;
/// Number of completed task records returned in a project history page.
pub const PROJECT_HISTORY_PAGE_SIZE: i64 = 30;

/// Completed history query, scoped to one owned project.
pub struct ProjectHistoryQuery {
    pub page: u32,
    pub title: Option<String>,
    pub issue_id: Option<i64>,
    pub assignee: Option<String>,
    pub completed_from: Option<OffsetDateTime>,
    pub completed_before: Option<OffsetDateTime>,
    pub anchor_task_id: Option<Uuid>,
}

/// Complete counts and a bounded page of matching tasks.
pub struct ProjectHistoryPage {
    pub tasks: Vec<Task>,
    pub page: u32,
    pub total_count: i64,
    pub filtered_count: i64,
    pub assignees: Vec<String>,
}

// The same matching predicate drives the count and the bounded page.
macro_rules! project_history_filter {
    () => {r"
    ($3::text IS NULL OR strpos(lower(t.title), lower($3)) > 0)
    AND ($4::bigint IS NULL
      OR EXISTS (SELECT 1 FROM task_itsm_links l
                WHERE l.task_id=t.id AND l.user_id=t.user_id AND l.enabled AND l.issue_id=$4)
      OR t.title ~ ('(^|[^0-9])#' || $4::text || '([^0-9]|$)')
      OR concat_ws(' ', t.title, t.notes) ~ ('/issues/' || $4::text || '([^0-9]|$)'))
    AND ($5::text IS NULL OR EXISTS (
      SELECT 1 FROM regexp_split_to_table(coalesce(t.assignee_name, ''), '[,，]') AS members(name)
      WHERE lower(btrim(name))=lower($5)))
    AND ($6::timestamptz IS NULL OR t.completed_at >= $6)
    AND ($7::timestamptz IS NULL OR t.completed_at < $7)"};
}

/// Structured task context shared by webhook payloads and provider replies.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TaskAssignmentDetails {
    /// Explicitly approved outbound content; never inferred from internal notes.
    pub reviewed_content: Option<String>,
    /// A bounded, explicitly public summary. Imported evidence is never stored here.
    pub notes: Option<String>,
    /// Reviewed public action items stored independently from editable notes.
    pub action_items: Vec<String>,
    /// Reviewed public completion criteria stored independently from editable notes.
    pub completion_criteria: Option<String>,
    /// Unique HTTP(S) references explicitly allowlisted from source evidence.
    pub reference_links: Vec<String>,
}

/// Input used to render a bounded task-assignment message consistently.
pub struct TaskAssignmentMessageInput<'a> {
    pub work_kind: &'a str,
    pub project_title: &'a str,
    pub task_title: &'a str,
    pub public_summary: Option<&'a str>,
    pub action_items: &'a [String],
    pub completion_criteria: Option<&'a str>,
    pub reference_links: &'a [String],
    pub assignee_name: Option<&'a str>,
    pub priority: i16,
    pub due_at: Option<OffsetDateTime>,
}

#[derive(sqlx::FromRow)]
struct TaskAssignmentPublicDetailsRow {
    reviewed_content: Option<String>,
    summary: Option<String>,
    action_items: Vec<String>,
    completion_criteria: Option<String>,
    reference_links: Vec<String>,
}

/// Validated manual schedule input. Provider-originated entries will use a
/// separate adapter path so clients cannot spoof a provider source.
pub struct NewScheduleEntry {
    pub id: Uuid,
    pub user_id: Uuid,
    pub title: String,
    pub notes: Option<String>,
    pub starts_at: OffsetDateTime,
    pub ends_at: OffsetDateTime,
    pub time_zone: String,
}

/// A version-checked replacement of one owned manual schedule entry.
pub struct ScheduleEntryUpdate {
    pub id: Uuid,
    pub user_id: Uuid,
    pub title: String,
    pub notes: Option<String>,
    pub starts_at: OffsetDateTime,
    pub ends_at: OffsetDateTime,
    pub time_zone: String,
    pub expected_version: i64,
}

/// Optional work context attached to a manual schedule entry.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ScheduleEntryLinkage {
    pub project_id: Option<Uuid>,
    pub task_id: Option<Uuid>,
}

impl NewScheduleEntry {
    /// Validates a bounded personal schedule entry before it reaches SQL.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for invalid client data.
    pub fn validate(&self) -> Result<(), StorageError> {
        if !is_v7(self.id)
            || !valid_text(&self.title, MAX_TITLE_CHARS, false)
            || !self
                .notes
                .as_deref()
                .is_none_or(|value| valid_text(value, MAX_NOTES_CHARS, true))
            || !valid_time_zone(&self.time_zone)
            || self.ends_at <= self.starts_at
        {
            return Err(StorageError::InvalidConfiguration);
        }
        Ok(())
    }
}

impl ScheduleEntryLinkage {
    /// Rejects malformed identifiers before checking ownership in storage.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for non-v7 identifiers.
    pub fn validate(self) -> Result<(), StorageError> {
        if self.project_id.is_some_and(|value| !is_v7(value))
            || self.task_id.is_some_and(|value| !is_v7(value))
        {
            return Err(StorageError::InvalidConfiguration);
        }
        Ok(())
    }
}

impl ScheduleEntryUpdate {
    /// Validates an editable schedule entry before database access.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for malformed IDs,
    /// text, time ranges, time zones, or optimistic version values.
    pub fn validate(&self) -> Result<(), StorageError> {
        if !is_v7(self.id)
            || !is_v7(self.user_id)
            || !valid_text(&self.title, MAX_TITLE_CHARS, false)
            || !self
                .notes
                .as_deref()
                .is_none_or(|value| valid_text(value, MAX_NOTES_CHARS, true))
            || !valid_time_zone(&self.time_zone)
            || self.ends_at <= self.starts_at
            || self.expected_version <= 0
        {
            return Err(StorageError::InvalidConfiguration);
        }
        Ok(())
    }
}

/// Validated personal task input.
pub struct NewTask {
    pub id: Uuid,
    pub user_id: Uuid,
    pub project_id: Option<Uuid>,
    pub parent_task_id: Option<Uuid>,
    pub title: String,
    pub notes: Option<String>,
    pub assignee_name: Option<String>,
    pub priority: i16,
    pub due_at: Option<OffsetDateTime>,
}

/// A version-checked replacement of the mutable task fields.
pub struct TaskUpdate {
    pub id: Uuid,
    pub user_id: Uuid,
    pub project_id: Option<Uuid>,
    pub parent_task_id: Option<Uuid>,
    pub title: String,
    pub notes: Option<String>,
    pub assignee_name: Option<String>,
    pub status: TaskStatus,
    pub priority: i16,
    pub due_at: Option<OffsetDateTime>,
    pub expected_version: i64,
}

/// Additive metadata; omitted by older clients so existing workflow is preserved.
pub struct TaskWorkflowUpdate {
    pub state: String,
    pub waiting_reason: Option<String>,
}

impl TaskWorkflowUpdate {
    /// Validates workflow metadata without altering existing lifecycle states.
    ///
    /// # Errors
    /// Waiting requires a non-empty reason; other states must not retain one.
    pub fn validate(&self) -> Result<(), StorageError> {
        match self.state.as_str() {
            "waiting"
                if self
                    .waiting_reason
                    .as_deref()
                    .is_some_and(|value| valid_text(value, 1000, false)) =>
            {
                Ok(())
            }
            "not_started" | "in_progress" if self.waiting_reason.is_none() => Ok(()),
            _ => Err(StorageError::InvalidConfiguration),
        }
    }
}

impl NewTask {
    /// Validates a bounded task before it reaches SQL.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for invalid client data.
    pub fn validate(&self) -> Result<(), StorageError> {
        if !is_v7(self.id)
            || !self.project_id.is_none_or(is_v7)
            || !self.parent_task_id.is_none_or(is_v7)
            || self.parent_task_id == Some(self.id)
            || !valid_text(&self.title, MAX_TITLE_CHARS, false)
            || !self
                .notes
                .as_deref()
                .is_none_or(|value| valid_text(value, MAX_NOTES_CHARS, true))
            || !self
                .assignee_name
                .as_deref()
                .is_none_or(|value| valid_text(value, MAX_ASSIGNEE_NAME_CHARS, false))
            || !(0..=3).contains(&self.priority)
        {
            return Err(StorageError::InvalidConfiguration);
        }
        Ok(())
    }
}

impl TaskUpdate {
    /// Validates all mutable task fields before database access.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for malformed IDs,
    /// text, priority, or optimistic version values.
    pub fn validate(&self) -> Result<(), StorageError> {
        if !is_v7(self.id)
            || !is_v7(self.user_id)
            || !self.project_id.is_none_or(is_v7)
            || !self.parent_task_id.is_none_or(is_v7)
            || self.parent_task_id == Some(self.id)
            || !valid_text(&self.title, MAX_TITLE_CHARS, false)
            || !self
                .notes
                .as_deref()
                .is_none_or(|value| valid_text(value, MAX_NOTES_CHARS, true))
            || !self
                .assignee_name
                .as_deref()
                .is_none_or(|value| valid_text(value, MAX_ASSIGNEE_NAME_CHARS, false))
            || !(0..=3).contains(&self.priority)
            || self.expected_version <= 0
        {
            return Err(StorageError::InvalidConfiguration);
        }
        Ok(())
    }
}

/// A personal schedule entry that is safe to return to its owning device.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScheduleEntry {
    pub id: Uuid,
    pub title: String,
    pub notes: Option<String>,
    pub starts_at: OffsetDateTime,
    pub ends_at: OffsetDateTime,
    pub time_zone: String,
    pub status: ScheduleStatus,
    pub source: ScheduleSource,
    pub editable: bool,
    pub version: i64,
}

/// A schedule entry together with its optional project and task context.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkedScheduleEntry {
    pub entry: ScheduleEntry,
    pub project_id: Option<Uuid>,
    pub task_id: Option<Uuid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScheduleStatus {
    Confirmed,
    Cancelled,
}

/// Origin used to explain whether an item belongs to Jimin OS directly or a
/// connected read-only Google Calendar source.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScheduleSource {
    Manual,
    GoogleCalendar,
}

/// A personal task that is safe to return to its owning device.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Task {
    pub id: Uuid,
    pub project_id: Option<Uuid>,
    pub parent_task_id: Option<Uuid>,
    pub title: String,
    pub notes: Option<String>,
    pub assignee_name: Option<String>,
    pub status: TaskStatus,
    pub priority: i16,
    pub due_at: Option<OffsetDateTime>,
    pub completed_at: Option<OffsetDateTime>,
    pub work_kind: String,
    pub completion_note: Option<String>,
    pub workflow_state: String,
    pub waiting_reason: Option<String>,
    pub created_at: OffsetDateTime,
    pub version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskStatus {
    Open,
    Completed,
    Cancelled,
}

/// Result of an idempotent task deletion request. Tasks are soft deleted so
/// audit and sync history remain available.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeleteTaskOutcome {
    Deleted,
    AlreadyDeleted,
    AlreadyAbsent,
    VersionConflict,
}

#[derive(sqlx::FromRow)]
struct ScheduleRow {
    id: Uuid,
    title: String,
    notes: Option<String>,
    starts_at: OffsetDateTime,
    ends_at: OffsetDateTime,
    time_zone: String,
    status: String,
    source: String,
    editable: bool,
    version: i64,
}

#[derive(sqlx::FromRow)]
struct LinkedScheduleRow {
    id: Uuid,
    title: String,
    notes: Option<String>,
    starts_at: OffsetDateTime,
    ends_at: OffsetDateTime,
    time_zone: String,
    status: String,
    source: String,
    editable: bool,
    version: i64,
    project_id: Option<Uuid>,
    task_id: Option<Uuid>,
}

#[derive(sqlx::FromRow)]
pub(crate) struct TaskRow {
    id: Uuid,
    project_id: Option<Uuid>,
    parent_task_id: Option<Uuid>,
    title: String,
    notes: Option<String>,
    assignee_name: Option<String>,
    status: String,
    priority: i16,
    due_at: Option<OffsetDateTime>,
    completed_at: Option<OffsetDateTime>,
    work_kind: String,
    completion_note: Option<String>,
    workflow_state: String,
    waiting_reason: Option<String>,
    created_at: OffsetDateTime,
    version: i64,
}

impl TryFrom<ScheduleRow> for ScheduleEntry {
    type Error = StorageError;

    fn try_from(row: ScheduleRow) -> Result<Self, Self::Error> {
        let status = match row.status.as_str() {
            "confirmed" => ScheduleStatus::Confirmed,
            "cancelled" => ScheduleStatus::Cancelled,
            _ => return Err(StorageError::PersistenceUnavailable),
        };
        let source = match row.source.as_str() {
            "manual" => ScheduleSource::Manual,
            "google_calendar" => ScheduleSource::GoogleCalendar,
            _ => return Err(StorageError::PersistenceUnavailable),
        };
        Ok(Self {
            id: row.id,
            title: row.title,
            notes: row.notes,
            starts_at: row.starts_at,
            ends_at: row.ends_at,
            time_zone: row.time_zone,
            status,
            source,
            editable: row.editable,
            version: row.version,
        })
    }
}

impl TryFrom<LinkedScheduleRow> for LinkedScheduleEntry {
    type Error = StorageError;

    fn try_from(row: LinkedScheduleRow) -> Result<Self, Self::Error> {
        let entry = ScheduleEntry::try_from(ScheduleRow {
            id: row.id,
            title: row.title,
            notes: row.notes,
            starts_at: row.starts_at,
            ends_at: row.ends_at,
            time_zone: row.time_zone,
            status: row.status,
            source: row.source,
            editable: row.editable,
            version: row.version,
        })?;
        Ok(Self {
            entry,
            project_id: row.project_id,
            task_id: row.task_id,
        })
    }
}

impl TryFrom<TaskRow> for Task {
    type Error = StorageError;

    fn try_from(row: TaskRow) -> Result<Self, Self::Error> {
        let status = match row.status.as_str() {
            "open" => TaskStatus::Open,
            "completed" => TaskStatus::Completed,
            "cancelled" => TaskStatus::Cancelled,
            _ => return Err(StorageError::PersistenceUnavailable),
        };
        Ok(Self {
            id: row.id,
            project_id: row.project_id,
            parent_task_id: row.parent_task_id,
            title: row.title,
            notes: row.notes,
            assignee_name: row.assignee_name,
            status,
            priority: row.priority,
            due_at: row.due_at,
            completed_at: row.completed_at,
            work_kind: row.work_kind,
            completion_note: row.completion_note,
            workflow_state: row.workflow_state,
            waiting_reason: row.waiting_reason,
            created_at: row.created_at,
            version: row.version,
        })
    }
}

impl Database {
    /// Creates a manual schedule entry using its client-generated ID as the
    /// idempotency key. An exact retry returns the existing entry without
    /// appending another sync change; reusing the ID for another owner or
    /// payload is rejected.
    ///
    /// # Errors
    ///
    /// Returns an identity-conflict error when the idempotency key has already
    /// been used with different schedule data, and a classified persistence
    /// error when the atomic write cannot commit.
    pub async fn create_schedule_entry(
        &self,
        entry: &NewScheduleEntry,
    ) -> Result<ScheduleEntry, StorageError> {
        Ok(self
            .create_schedule_entry_with_linkage(entry, ScheduleEntryLinkage::default())
            .await?
            .entry)
    }

    /// Creates a manual schedule with optional owned project and task links.
    ///
    /// A task link inherits its project when the caller omits `project_id`.
    /// Supplying a different project from the task's project is rejected.
    ///
    /// # Errors
    ///
    /// Returns an invalid-configuration error for malformed or cross-owner
    /// links, an identity conflict for a non-identical idempotent retry, or a
    /// classified persistence error.
    pub async fn create_schedule_entry_with_linkage(
        &self,
        entry: &NewScheduleEntry,
        linkage: ScheduleEntryLinkage,
    ) -> Result<LinkedScheduleEntry, StorageError> {
        entry.validate()?;
        linkage.validate()?;
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let linkage =
            resolve_schedule_linkage_in_transaction(&mut transaction, entry.user_id, linkage)
                .await?;
        let row = sqlx::query_as::<_, LinkedScheduleRow>(
            "\
            INSERT INTO schedule_entries (
                id, user_id, project_id, task_id, title, notes, starts_at, ends_at,
                time_zone, source, status
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, 'manual', 'confirmed'
            )
            ON CONFLICT (id) DO NOTHING
            RETURNING id, title, notes, starts_at, ends_at, time_zone, status, source,
                TRUE AS editable, version, project_id, task_id",
        )
        .bind(entry.id)
        .bind(entry.user_id)
        .bind(linkage.project_id)
        .bind(linkage.task_id)
        .bind(entry.title.trim())
        .bind(
            entry
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(entry.starts_at)
        .bind(entry.ends_at)
        .bind(entry.time_zone.trim())
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(row) = row else {
            let existing = sqlx::query_as::<_, LinkedScheduleRow>(
                "\
                SELECT id, title, notes, starts_at, ends_at, time_zone, status, source,
                    TRUE AS editable, version, project_id, task_id
                FROM schedule_entries
                WHERE id = $1
                  AND user_id = $2
                  AND source = 'manual'
                  AND status = 'confirmed'",
            )
            .bind(entry.id)
            .bind(entry.user_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(classify)?;
            let existing = existing
                .map(LinkedScheduleEntry::try_from)
                .transpose()?
                .filter(|existing| {
                    schedule_matches_new(&existing.entry, entry)
                        && existing.project_id == linkage.project_id
                        && existing.task_id == linkage.task_id
                })
                .ok_or(StorageError::IdentityConflict)?;
            transaction.commit().await.map_err(classify)?;
            return Ok(existing);
        };
        let created = LinkedScheduleEntry::try_from(row)?;
        append_change(
            &mut transaction,
            entry.user_id,
            "schedule_entry",
            created.entry.id,
            created.entry.version,
        )
        .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(created)
    }

    /// Creates a server-owned schedule and durably journals its Google create
    /// in the same transaction. The returned schedule remains the canonical UI
    /// record while the provider worker reconciles the deterministic event ID.
    ///
    /// # Errors
    ///
    /// Returns an invalid-configuration error for malformed schedule data or
    /// an ownership mismatch, and a persistence error when the atomic write
    /// cannot commit.
    pub async fn create_schedule_entry_with_calendar_outbox(
        &self,
        entry: &NewScheduleEntry,
        target: &PrimaryCalendarMutationTarget,
    ) -> Result<ScheduleEntry, StorageError> {
        Ok(self
            .create_schedule_entry_with_calendar_outbox_and_linkage(
                entry,
                target,
                ScheduleEntryLinkage::default(),
            )
            .await?
            .entry)
    }

    /// Creates a linked manual schedule and atomically queues its Google
    /// Calendar projection.
    ///
    /// # Errors
    ///
    /// Returns an invalid-configuration error for malformed or cross-owner
    /// links, an identity conflict for a non-identical retry, or a classified
    /// persistence error.
    pub async fn create_schedule_entry_with_calendar_outbox_and_linkage(
        &self,
        entry: &NewScheduleEntry,
        target: &PrimaryCalendarMutationTarget,
        linkage: ScheduleEntryLinkage,
    ) -> Result<LinkedScheduleEntry, StorageError> {
        entry.validate()?;
        linkage.validate()?;
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let linkage =
            resolve_schedule_linkage_in_transaction(&mut transaction, entry.user_id, linkage)
                .await?;
        let row = sqlx::query_as::<_, LinkedScheduleRow>(
            "\
            INSERT INTO schedule_entries (
                id, user_id, project_id, task_id, title, notes, starts_at, ends_at,
                time_zone, source, status
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, 'manual', 'confirmed'
            )
            ON CONFLICT (id) DO NOTHING
            RETURNING id, title, notes, starts_at, ends_at, time_zone, status, source,
                TRUE AS editable, version, project_id, task_id",
        )
        .bind(entry.id)
        .bind(entry.user_id)
        .bind(linkage.project_id)
        .bind(linkage.task_id)
        .bind(entry.title.trim())
        .bind(
            entry
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(entry.starts_at)
        .bind(entry.ends_at)
        .bind(entry.time_zone.trim())
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(row) = row else {
            let existing = sqlx::query_as::<_, LinkedScheduleRow>(
                "\
                SELECT schedule.id, schedule.title, schedule.notes, schedule.starts_at,
                    schedule.ends_at, schedule.time_zone, schedule.status, schedule.source,
                    TRUE AS editable, schedule.version, schedule.project_id, schedule.task_id
                FROM schedule_entries AS schedule
                INNER JOIN schedule_calendar_links AS link
                    ON link.schedule_entry_id = schedule.id
                WHERE schedule.id = $1
                  AND schedule.user_id = $2
                  AND schedule.source = 'manual'
                  AND schedule.status = 'confirmed'
                  AND link.user_id = $2
                  AND link.account_id = $3
                  AND link.calendar_id = $4
                  AND EXISTS (
                      SELECT 1 FROM calendar_mutations AS mutation
                      WHERE mutation.schedule_entry_id = schedule.id
                        AND mutation.operation = 'create'
                  )",
            )
            .bind(entry.id)
            .bind(entry.user_id)
            .bind(target.account_id)
            .bind(target.calendar_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(classify)?;
            let existing = existing
                .map(LinkedScheduleEntry::try_from)
                .transpose()?
                .filter(|existing| {
                    schedule_matches_new(&existing.entry, entry)
                        && existing.project_id == linkage.project_id
                        && existing.task_id == linkage.task_id
                })
                .ok_or(StorageError::IdentityConflict)?;
            transaction.commit().await.map_err(classify)?;
            return Ok(existing);
        };
        let created = LinkedScheduleEntry::try_from(row)?;
        let payload = calendar_payload(&created.entry);
        attach_schedule_and_queue_create(
            &mut transaction,
            entry.user_id,
            created.entry.id,
            created.entry.version,
            target,
            &payload,
        )
        .await?;
        append_change(
            &mut transaction,
            entry.user_id,
            "schedule_entry",
            created.entry.id,
            created.entry.version,
        )
        .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(created)
    }

    /// Lists the owning user's confirmed schedule entries that overlap the
    /// requested half-open UTC window.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for an invalid range or a
    /// classified persistence error for unavailable storage.
    pub async fn schedule_entries_in_range(
        &self,
        user_id: Uuid,
        range_start: OffsetDateTime,
        range_end: OffsetDateTime,
    ) -> Result<Vec<ScheduleEntry>, StorageError> {
        Ok(self
            .schedule_entries_with_linkage_in_range(user_id, range_start, range_end)
            .await?
            .into_iter()
            .map(|linked| linked.entry)
            .collect())
    }

    /// Lists visible schedule entries and returns work links for manual rows.
    /// Provider-only rows remain compatible and return null links.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for an invalid range or a
    /// classified persistence error for unavailable storage.
    pub async fn schedule_entries_with_linkage_in_range(
        &self,
        user_id: Uuid,
        range_start: OffsetDateTime,
        range_end: OffsetDateTime,
    ) -> Result<Vec<LinkedScheduleEntry>, StorageError> {
        if range_end <= range_start {
            return Err(StorageError::InvalidConfiguration);
        }
        let rows = sqlx::query_as::<_, LinkedScheduleRow>(
            "\
            SELECT *
            FROM (
                SELECT id, title, notes, starts_at, ends_at, time_zone, status, source,
                    TRUE AS editable, version, project_id, task_id
                FROM schedule_entries
                WHERE user_id = $1
                  AND status = 'confirmed'
                  AND starts_at < $2
                  AND ends_at > $3
                UNION ALL
                SELECT id, title, description_text AS notes, start_at AS starts_at, end_at AS ends_at,
                    source_time_zone AS time_zone, 'confirmed'::TEXT AS status,
                    'google_calendar'::TEXT AS source,
                    EXISTS (
                        SELECT 1 FROM calendars
                        WHERE calendars.id = calendar_events.calendar_id
                          AND calendars.access_role IN ('owner', 'writer')
                    ) AS editable, version, NULL::UUID AS project_id,
                    NULL::UUID AS task_id
                FROM calendar_events
                WHERE user_id = $1
                  AND provider_deleted_at IS NULL
                  AND provider_status IN ('confirmed', 'tentative')
                  AND time_kind = 'date_time'
                  AND start_at < $2
                  AND end_at > $3
                  AND NOT EXISTS (
                      SELECT 1 FROM schedule_calendar_links AS link
                      WHERE link.calendar_id = calendar_events.calendar_id
                        AND link.provider_event_id = calendar_events.provider_event_id
                  )
                UNION ALL
                SELECT id, title, description_text AS notes,
                    (start_date::timestamp AT TIME ZONE 'UTC') AS starts_at,
                    (end_date::timestamp AT TIME ZONE 'UTC') AS ends_at,
                    'UTC'::TEXT AS time_zone, 'confirmed'::TEXT AS status,
                    'google_calendar'::TEXT AS source, FALSE AS editable, version,
                    NULL::UUID AS project_id, NULL::UUID AS task_id
                FROM calendar_events
                WHERE user_id = $1
                  AND provider_deleted_at IS NULL
                  AND provider_status IN ('confirmed', 'tentative')
                  AND time_kind = 'date'
                  AND start_date < $4
                  AND end_date > $5
                  AND NOT EXISTS (
                      SELECT 1 FROM schedule_calendar_links AS link
                      WHERE link.calendar_id = calendar_events.calendar_id
                        AND link.provider_event_id = calendar_events.provider_event_id
                  )
            ) AS schedule
            ORDER BY schedule.starts_at ASC, schedule.id ASC",
        )
        .bind(user_id)
        .bind(range_end)
        .bind(range_start)
        .bind(range_end.date())
        .bind(range_start.date())
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter()
            .map(LinkedScheduleEntry::try_from)
            .collect()
    }

    /// Returns one visible schedule entry from either the manual or connected
    /// Google read model after a mutation has been reconciled.
    /// Loads one visible schedule entry owned by the current user.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error or invalid-input error.
    pub async fn schedule_entry_by_id(
        &self,
        user_id: Uuid,
        schedule_entry_id: Uuid,
    ) -> Result<Option<ScheduleEntry>, StorageError> {
        Ok(self
            .schedule_entry_with_linkage_by_id(user_id, schedule_entry_id)
            .await?
            .map(|linked| linked.entry))
    }

    /// Loads one visible schedule entry with its optional work context.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error or invalid-input error.
    pub async fn schedule_entry_with_linkage_by_id(
        &self,
        user_id: Uuid,
        schedule_entry_id: Uuid,
    ) -> Result<Option<LinkedScheduleEntry>, StorageError> {
        if !is_v7(user_id) || !is_v7(schedule_entry_id) {
            return Err(StorageError::InvalidConfiguration);
        }
        let row = sqlx::query_as::<_, LinkedScheduleRow>(
            "\
            SELECT * FROM (
                SELECT id, title, notes, starts_at, ends_at, time_zone, status, source,
                    TRUE AS editable, version, project_id, task_id
                FROM schedule_entries
                WHERE id = $1 AND user_id = $2 AND status = 'confirmed'
                UNION ALL
                SELECT id, title, description_text AS notes, start_at AS starts_at,
                    end_at AS ends_at, source_time_zone AS time_zone,
                    'confirmed'::TEXT AS status, 'google_calendar'::TEXT AS source,
                    EXISTS (
                        SELECT 1 FROM calendars
                        WHERE calendars.id = calendar_events.calendar_id
                          AND calendars.access_role IN ('owner', 'writer')
                    ) AS editable, version, NULL::UUID AS project_id,
                    NULL::UUID AS task_id
                FROM calendar_events
                WHERE id = $1 AND user_id = $2
                  AND provider_deleted_at IS NULL
                  AND provider_status IN ('confirmed', 'tentative')
                  AND time_kind = 'date_time'
                  AND NOT EXISTS (
                      SELECT 1 FROM schedule_calendar_links AS link
                      WHERE link.calendar_id = calendar_events.calendar_id
                        AND link.provider_event_id = calendar_events.provider_event_id
                  )
            ) AS schedule
            LIMIT 1",
        )
        .bind(schedule_entry_id)
        .bind(user_id)
        .fetch_optional(self.pool())
        .await
        .map_err(classify)?;
        row.map(LinkedScheduleEntry::try_from).transpose()
    }

    /// Replaces the editable fields of one owned manual schedule entry when
    /// its version still matches. Provider-backed entries are intentionally
    /// read-only in this storage path.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for invalid input and a
    /// classified persistence error when storage is unavailable.
    pub async fn update_schedule_entry(
        &self,
        update: &ScheduleEntryUpdate,
    ) -> Result<Option<ScheduleEntry>, StorageError> {
        Ok(self
            .update_schedule_entry_with_linkage(update, None)
            .await?
            .map(|linked| linked.entry))
    }

    /// Replaces an owned schedule and optionally replaces its work links.
    ///
    /// Passing `None` preserves existing links for backward-compatible
    /// clients. Passing `Some` applies the supplied links, including clearing
    /// both links with [`ScheduleEntryLinkage::default`].
    ///
    /// # Errors
    ///
    /// Returns an invalid-configuration error for malformed or cross-owner
    /// links and a classified persistence error when storage is unavailable.
    pub async fn update_schedule_entry_with_linkage(
        &self,
        update: &ScheduleEntryUpdate,
        linkage: Option<ScheduleEntryLinkage>,
    ) -> Result<Option<LinkedScheduleEntry>, StorageError> {
        update.validate()?;
        if let Some(linkage) = linkage {
            linkage.validate()?;
        }
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let replace_linkage = linkage.is_some();
        let linkage = match linkage {
            Some(linkage) => {
                resolve_schedule_linkage_in_transaction(&mut transaction, update.user_id, linkage)
                    .await?
            }
            None => ScheduleEntryLinkage::default(),
        };
        let row = sqlx::query_as::<_, LinkedScheduleRow>(
            "\
            UPDATE schedule_entries
            SET title = $4,
                notes = $5,
                starts_at = $6,
                ends_at = $7,
                time_zone = $8,
                project_id = CASE WHEN $9 THEN $10 ELSE project_id END,
                task_id = CASE WHEN $9 THEN $11 ELSE task_id END
            WHERE id = $1
              AND user_id = $2
              AND version = $3
              AND source = 'manual'
              AND status = 'confirmed'
            RETURNING id, title, notes, starts_at, ends_at, time_zone, status, source,
                TRUE AS editable, version, project_id, task_id",
        )
        .bind(update.id)
        .bind(update.user_id)
        .bind(update.expected_version)
        .bind(update.title.trim())
        .bind(
            update
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(update.starts_at)
        .bind(update.ends_at)
        .bind(update.time_zone.trim())
        .bind(replace_linkage)
        .bind(linkage.project_id)
        .bind(linkage.task_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(row) = row else {
            transaction.commit().await.map_err(classify)?;
            return Ok(None);
        };
        let entry = LinkedScheduleEntry::try_from(row)?;
        append_change(
            &mut transaction,
            update.user_id,
            "schedule_entry",
            entry.entry.id,
            entry.entry.version,
        )
        .await?;
        queue_linked_schedule_mutation(
            &mut transaction,
            update.user_id,
            entry.entry.id,
            entry.entry.version,
            ScheduleCalendarMutationOperation::Update,
            &calendar_payload(&entry.entry),
        )
        .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(Some(entry))
    }

    /// Cancels one owned manual schedule entry with optimistic concurrency and
    /// appends the matching device change. Rows remain available for audit and
    /// future recovery instead of being physically deleted.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for unsafe IDs or
    /// versions and a classified persistence error when storage is unavailable.
    pub async fn cancel_schedule_entry(
        &self,
        user_id: Uuid,
        schedule_entry_id: Uuid,
        expected_version: i64,
    ) -> Result<Option<i64>, StorageError> {
        if !is_v7(user_id) || !is_v7(schedule_entry_id) || expected_version <= 0 {
            return Err(StorageError::InvalidConfiguration);
        }
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let row = sqlx::query_as::<_, ScheduleRow>(
            "\
            UPDATE schedule_entries
            SET status = 'cancelled'
            WHERE id = $1
              AND user_id = $2
              AND version = $3
              AND source = 'manual'
              AND status = 'confirmed'
            RETURNING id, title, notes, starts_at, ends_at, time_zone, status, source,
                TRUE AS editable, version",
        )
        .bind(schedule_entry_id)
        .bind(user_id)
        .bind(expected_version)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let cancelled = row.map(ScheduleEntry::try_from).transpose()?;
        if let Some(entry) = cancelled.as_ref() {
            append_change(
                &mut transaction,
                user_id,
                "schedule_entry",
                schedule_entry_id,
                entry.version,
            )
            .await?;
            queue_linked_schedule_mutation(
                &mut transaction,
                user_id,
                schedule_entry_id,
                entry.version,
                ScheduleCalendarMutationOperation::Delete,
                &calendar_payload(entry),
            )
            .await?;
        }
        transaction.commit().await.map_err(classify)?;
        Ok(cancelled.map(|entry| entry.version))
    }

    /// Creates an open personal task and appends its matching sync change in
    /// the same transaction.
    ///
    /// # Errors
    ///
    /// Returns a classified storage error without exposing personal task text.
    pub async fn create_task(&self, task: &NewTask) -> Result<Task, StorageError> {
        self.create_task_with_work_kind(task, "general").await
    }

    /// Creates a task and its assignment event with the selected work type atomically.
    ///
    /// # Errors
    /// Returns a validation or persistence error without logging task content.
    pub async fn create_task_with_work_kind(
        &self,
        task: &NewTask,
        work_kind: &str,
    ) -> Result<Task, StorageError> {
        validate_work_kind(work_kind)?;
        task.validate()?;
        if let Some(project_id) = task.project_id
            && !self
                .project_exists_for_user(task.user_id, project_id)
                .await?
        {
            return Err(StorageError::InvalidConfiguration);
        }
        let user_id = task.user_id;
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        validate_task_hierarchy_in_transaction(
            &mut transaction,
            task.user_id,
            task.id,
            task.project_id,
            task.parent_task_id,
            task.due_at,
        )
        .await?;
        let row = sqlx::query_as::<_, TaskRow>(
            "\
            INSERT INTO tasks (
                id, user_id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, work_kind
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9, $10)
            RETURNING id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version",
        )
        .bind(task.id)
        .bind(task.user_id)
        .bind(task.project_id)
        .bind(task.parent_task_id)
        .bind(task.title.trim())
        .bind(
            task.notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(
            task.assignee_name
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(task.priority)
        .bind(task.due_at)
        .bind(work_kind)
        .fetch_one(&mut *transaction)
        .await
        .map_err(classify)?;
        let task = Task::try_from(row)?;
        append_change(&mut transaction, user_id, "task", task.id, task.version).await?;
        queue_task_webhook_in_transaction(&mut transaction, user_id, &task, "task.created").await?;
        transaction.commit().await.map_err(classify)?;
        Ok(task)
    }

    /// Creates a personal task using the client-generated task ID as the
    /// idempotency key. An exact retry returns the existing task without
    /// appending another sync change; reusing the ID for a different payload
    /// or owner is rejected.
    ///
    /// # Errors
    ///
    /// Returns an identity-conflict error when the idempotency key has already
    /// been used with different task data, and a classified persistence error
    /// when the atomic write cannot commit.
    pub async fn create_task_idempotently(&self, task: &NewTask) -> Result<Task, StorageError> {
        task.validate()?;
        if let Some(project_id) = task.project_id
            && !self
                .project_exists_for_user(task.user_id, project_id)
                .await?
        {
            return Err(StorageError::InvalidConfiguration);
        }
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        validate_task_hierarchy_in_transaction(
            &mut transaction,
            task.user_id,
            task.id,
            task.project_id,
            task.parent_task_id,
            task.due_at,
        )
        .await?;
        let row = sqlx::query_as::<_, TaskRow>(
            "\
            INSERT INTO tasks (
                id, user_id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9)
            ON CONFLICT (id) DO NOTHING
            RETURNING id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version",
        )
        .bind(task.id)
        .bind(task.user_id)
        .bind(task.project_id)
        .bind(task.parent_task_id)
        .bind(task.title.trim())
        .bind(
            task.notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(
            task.assignee_name
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(task.priority)
        .bind(task.due_at)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(row) = row else {
            let existing = sqlx::query_as::<_, TaskRow>(
                "\
                SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                    status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
                FROM tasks
                WHERE id = $1 AND user_id = $2 AND status = 'open'",
            )
            .bind(task.id)
            .bind(task.user_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(classify)?;
            let existing = existing
                .map(Task::try_from)
                .transpose()?
                .filter(|existing| task_matches_new(existing, task))
                .ok_or(StorageError::IdentityConflict)?;
            transaction.commit().await.map_err(classify)?;
            return Ok(existing);
        };
        let created = Task::try_from(row)?;
        append_change(
            &mut transaction,
            task.user_id,
            "task",
            created.id,
            created.version,
        )
        .await?;
        queue_task_webhook_in_transaction(&mut transaction, task.user_id, &created, "task.created")
            .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(created)
    }

    /// Lists active tasks in priority and due-date order for a personal home
    /// screen. Completed and cancelled tasks remain queryable through future
    /// history endpoints but do not clutter this read model.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error when storage is unavailable.
    pub async fn open_tasks_for_user(&self, user_id: Uuid) -> Result<Vec<Task>, StorageError> {
        let rows = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1 AND status = 'open'
            ORDER BY priority DESC, due_at NULLS LAST, created_at ASC, id ASC",
        )
        .bind(user_id)
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter().map(Task::try_from).collect()
    }

    /// Lists the owning user's completed task history with the most recently
    /// completed work first. Reopened and cancelled tasks are not part of the
    /// completed history because their completion timestamp is cleared.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error when storage is unavailable.
    pub async fn completed_tasks_for_user(&self, user_id: Uuid) -> Result<Vec<Task>, StorageError> {
        let rows = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1 AND status = 'completed'
            ORDER BY completed_at DESC NULLS LAST, id DESC",
        )
        .bind(user_id)
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter().map(Task::try_from).collect()
    }

    /// Loads one task owned by the current user so callers can compare state
    /// transitions without exposing another user's work item.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error when storage is unavailable.
    pub async fn task_for_user(
        &self,
        user_id: Uuid,
        task_id: Uuid,
    ) -> Result<Option<Task>, StorageError> {
        if !is_v7(user_id) || !is_v7(task_id) {
            return Err(StorageError::InvalidConfiguration);
        }
        let row = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1 AND id = $2",
        )
        .bind(user_id)
        .bind(task_id)
        .fetch_optional(self.pool())
        .await
        .map_err(classify)?;
        row.map(Task::try_from).transpose()
    }

    /// Lists the open tasks that belong on the daily home before the supplied
    /// exclusive local-day boundary. Undated tasks remain in the active daily
    /// queue, while explicitly future-dated tasks stay out of today's view.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error when storage is unavailable.
    pub async fn home_tasks_for_user(
        &self,
        user_id: Uuid,
        before: OffsetDateTime,
    ) -> Result<Vec<Task>, StorageError> {
        let rows = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1
              AND status = 'open'
              AND (due_at IS NULL OR due_at < $2)
            ORDER BY priority DESC, due_at NULLS LAST, created_at ASC, id ASC",
        )
        .bind(user_id)
        .bind(before)
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter().map(Task::try_from).collect()
    }

    /// Lists open dated tasks that need deadline attention before the supplied
    /// exclusive boundary. Undated work stays in the normal daily queue.
    ///
    /// # Errors
    ///
    /// Returns a classified persistence error when storage is unavailable.
    pub async fn deadline_tasks_for_user(
        &self,
        user_id: Uuid,
        before: OffsetDateTime,
    ) -> Result<Vec<Task>, StorageError> {
        let rows = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1
              AND status = 'open'
              AND due_at IS NOT NULL
              AND due_at < $2
            ORDER BY due_at ASC, priority DESC, created_at ASC, id ASC",
        )
        .bind(user_id)
        .bind(before)
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter().map(Task::try_from).collect()
    }

    /// Lists open tasks for one project owned by the current user.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] when the project is not
    /// part of the user's work context.
    pub async fn open_tasks_for_project(
        &self,
        user_id: Uuid,
        project_id: Uuid,
    ) -> Result<Vec<Task>, StorageError> {
        if !self.project_exists_for_user(user_id, project_id).await? {
            return Err(StorageError::InvalidConfiguration);
        }
        let rows = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1 AND project_id = $2 AND status = 'open'
            ORDER BY priority DESC, due_at NULLS LAST, created_at ASC, id ASC",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter().map(Task::try_from).collect()
    }

    /// Lists the active and completed history for one owned project. Cancelled
    /// entries remain in storage and sync history but are omitted from the
    /// user's project view.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] when the project is not
    /// part of the user's work context.
    pub async fn tasks_for_project(
        &self,
        user_id: Uuid,
        project_id: Uuid,
    ) -> Result<Vec<Task>, StorageError> {
        if !self.project_exists_for_user(user_id, project_id).await? {
            return Err(StorageError::InvalidConfiguration);
        }
        let rows = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE user_id = $1 AND project_id = $2 AND status IN ('open', 'completed')
            ORDER BY
                CASE status WHEN 'open' THEN 0 ELSE 1 END,
                priority DESC,
                due_at NULLS LAST,
                completed_at DESC NULLS LAST,
                created_at ASC,
                id ASC",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(self.pool())
        .await
        .map_err(classify)?;
        rows.into_iter().map(Task::try_from).collect()
    }

    /// Lists completed tasks in stable completion order and applies filters before pagination.
    ///
    /// # Errors
    ///
    /// Returns an invalid configuration for an unknown project, or a persistence error.
    pub async fn project_completed_history(
        &self,
        user_id: Uuid,
        project_id: Uuid,
        query: &ProjectHistoryQuery,
    ) -> Result<ProjectHistoryPage, StorageError> {
        if !self.project_exists_for_user(user_id, project_id).await? || query.page == 0 {
            return Err(StorageError::InvalidConfiguration);
        }
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            .execute(&mut *transaction)
            .await
            .map_err(classify)?;
        let counts_sql = concat!(
            "SELECT count(*), count(*) FILTER (WHERE ",
            project_history_filter!(),
            ")
             FROM tasks t WHERE t.user_id=$1 AND t.project_id=$2 AND t.status='completed'"
        );
        let (total_count, filtered_count): (i64, i64) = sqlx::query_as(counts_sql)
            .bind(user_id)
            .bind(project_id)
            .bind(query.title.as_deref())
            .bind(query.issue_id)
            .bind(query.assignee.as_deref())
            .bind(query.completed_from)
            .bind(query.completed_before)
            .fetch_one(&mut *transaction)
            .await
            .map_err(classify)?;
        let last_page =
            ((filtered_count + PROJECT_HISTORY_PAGE_SIZE - 1) / PROJECT_HISTORY_PAGE_SIZE).max(1);
        let mut page = i64::from(query.page).min(last_page);
        if let Some(anchor) = query.anchor_task_id {
            let index: Option<i64> = sqlx::query_scalar(
                "SELECT position FROM (
                    SELECT id, row_number() OVER (ORDER BY completed_at DESC NULLS LAST, id DESC) AS position
                    FROM tasks WHERE user_id=$1 AND project_id=$2 AND status='completed'
                 ) ordered WHERE id=$3",
            )
            .bind(user_id)
            .bind(project_id)
            .bind(anchor)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(classify)?;
            if let Some(index) = index {
                page = (index - 1) / PROJECT_HISTORY_PAGE_SIZE + 1;
            }
        }
        let items_sql = concat!(
            "SELECT t.id, t.project_id, t.parent_task_id, t.title, t.notes, t.assignee_name,
                t.status, t.priority, t.due_at, t.completed_at, t.work_kind, t.completion_note, t.workflow_state, t.waiting_reason, t.created_at, t.version
             FROM tasks t
             WHERE t.user_id=$1 AND t.project_id=$2 AND t.status='completed' AND ", project_history_filter!(), "
             ORDER BY t.completed_at DESC NULLS LAST, t.id DESC LIMIT $8 OFFSET $9"
        );
        let rows = sqlx::query_as::<_, TaskRow>(items_sql)
            .bind(user_id)
            .bind(project_id)
            .bind(query.title.as_deref())
            .bind(query.issue_id)
            .bind(query.assignee.as_deref())
            .bind(query.completed_from)
            .bind(query.completed_before)
            .bind(PROJECT_HISTORY_PAGE_SIZE)
            .bind((page - 1) * PROJECT_HISTORY_PAGE_SIZE)
            .fetch_all(&mut *transaction)
            .await
            .map_err(classify)?;
        let assignees = sqlx::query_scalar(
            "SELECT DISTINCT btrim(name) AS assignee
             FROM tasks t CROSS JOIN LATERAL regexp_split_to_table(t.assignee_name, '[,，]') AS members(name)
             WHERE t.user_id=$1 AND t.project_id=$2 AND t.status='completed' AND btrim(name)<>''
             ORDER BY assignee",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(&mut *transaction)
        .await
        .map_err(classify)?;
        transaction.commit().await.map_err(classify)?;
        Ok(ProjectHistoryPage {
            tasks: rows
                .into_iter()
                .map(Task::try_from)
                .collect::<Result<_, _>>()?,
            page: u32::try_from(page).map_err(|_| StorageError::InvalidConfiguration)?,
            total_count,
            filtered_count,
            assignees,
        })
    }

    /// Replaces the mutable fields of one owned task when its version still
    /// matches. A cancelled status is a soft delete so sync and audit history
    /// remain intact.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for invalid input and a
    /// classified persistence error when storage is unavailable.
    pub async fn update_task(&self, update: &TaskUpdate) -> Result<Option<Task>, StorageError> {
        self.update_task_with_work_kind(update, None).await
    }

    /// Updates the selected work type without clearing it for older clients.
    ///
    /// # Errors
    /// Returns a validation or persistence error; version conflicts return no task.
    pub async fn update_task_with_work_kind(
        &self,
        update: &TaskUpdate,
        work_kind: Option<&str>,
    ) -> Result<Option<Task>, StorageError> {
        self.update_task_with_workflow(update, work_kind, None)
            .await
    }

    /// Applies workflow and content in one version-checked transaction.
    ///
    /// # Errors
    /// Returns validation or persistence errors; conflicts return no task.
    #[allow(
        clippy::too_many_lines,
        reason = "Ownership, hierarchy, workflow and outbound changes must commit in one transaction."
    )]
    pub async fn update_task_with_workflow(
        &self,
        update: &TaskUpdate,
        work_kind: Option<&str>,
        workflow: Option<&TaskWorkflowUpdate>,
    ) -> Result<Option<Task>, StorageError> {
        workflow.map(TaskWorkflowUpdate::validate).transpose()?;
        work_kind.map(validate_work_kind).transpose()?;
        update.validate()?;
        if let Some(project_id) = update.project_id
            && !self
                .project_exists_for_user(update.user_id, project_id)
                .await?
        {
            return Err(StorageError::InvalidConfiguration);
        }
        let status = task_status_name(update.status);
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let previous_task = sqlx::query_as::<_, (String, Option<String>)>(
            "SELECT status, assignee_name FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE",
        )
        .bind(update.id)
        .bind(update.user_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        validate_task_hierarchy_in_transaction(
            &mut transaction,
            update.user_id,
            update.id,
            update.project_id,
            update.parent_task_id,
            update.due_at,
        )
        .await?;
        if update.status == TaskStatus::Completed {
            crate::completion_reviews::ensure_no_pending(
                &mut transaction,
                update.user_id,
                update.id,
            )
            .await?;
            ensure_no_open_child_tasks(&mut transaction, update.user_id, update.id).await?;
        }
        let row = sqlx::query_as::<_, TaskRow>(
            "\
            UPDATE tasks
            SET project_id = $4,
                parent_task_id = $5,
                title = $6,
                notes = $7,
                assignee_name = $8,
                status = $9,
                priority = $10,
                due_at = $11,
                work_kind = COALESCE($12, work_kind),
                workflow_state = COALESCE($13, workflow_state),
                waiting_reason = CASE WHEN $13 IS NULL THEN waiting_reason ELSE $14 END,
                completion_note = CASE WHEN $9 = 'completed' THEN completion_note ELSE NULL END,
                completed_at = CASE
                    WHEN $9 = 'completed' THEN COALESCE(completed_at, NOW())
                    ELSE NULL
                END
            WHERE id = $1 AND user_id = $2 AND version = $3
            RETURNING id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version",
        )
        .bind(update.id)
        .bind(update.user_id)
        .bind(update.expected_version)
        .bind(update.project_id)
        .bind(update.parent_task_id)
        .bind(update.title.trim())
        .bind(
            update
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(
            update
                .assignee_name
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty()),
        )
        .bind(status)
        .bind(update.priority)
        .bind(update.due_at)
        .bind(work_kind)
        .bind(workflow.map(|value| value.state.as_str()))
        .bind(workflow.and_then(|value| value.waiting_reason.as_deref()).map(str::trim))
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(row) = row else {
            transaction.commit().await.map_err(classify)?;
            return Ok(None);
        };
        let task = Task::try_from(row)?;
        append_change(
            &mut transaction,
            update.user_id,
            "task",
            task.id,
            task.version,
        )
        .await?;
        let previous_status = previous_task.as_ref().map(|(status, _)| status.as_str());
        let first_assignment = task.status == TaskStatus::Open
            && task.assignee_name.is_some()
            && previous_task
                .as_ref()
                .is_some_and(|(status, assignee)| status == "open" && assignee.is_none());
        queue_task_update_side_effects(
            &mut transaction,
            update.user_id,
            previous_status,
            &task,
            first_assignment,
        )
        .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(Some(task))
    }

    /// Soft deletes one owned task with optimistic concurrency. Repeating a
    /// successful deletion is safe, and missing or foreign tasks are handled
    /// identically to avoid disclosing another user's data.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for malformed IDs or
    /// versions and a classified persistence error when storage is unavailable.
    pub async fn delete_task(
        &self,
        user_id: Uuid,
        task_id: Uuid,
        expected_version: i64,
    ) -> Result<DeleteTaskOutcome, StorageError> {
        if !is_v7(user_id) || !is_v7(task_id) || expected_version <= 0 {
            return Err(StorageError::InvalidConfiguration);
        }
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let current = sqlx::query_as::<_, TaskRow>(
            "\
            SELECT id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
            FROM tasks
            WHERE id = $1 AND user_id = $2
            FOR UPDATE",
        )
        .bind(task_id)
        .bind(user_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(current) = current else {
            transaction.commit().await.map_err(classify)?;
            return Ok(DeleteTaskOutcome::AlreadyAbsent);
        };
        let current = Task::try_from(current)?;
        if current.status == TaskStatus::Cancelled {
            transaction.commit().await.map_err(classify)?;
            return Ok(DeleteTaskOutcome::AlreadyDeleted);
        }
        if current.version != expected_version {
            transaction.commit().await.map_err(classify)?;
            return Ok(DeleteTaskOutcome::VersionConflict);
        }
        ensure_no_active_child_tasks(&mut transaction, user_id, task_id).await?;

        let deleted = sqlx::query_as::<_, TaskRow>(
            "\
            UPDATE tasks
            SET status = 'cancelled', completed_at = NULL
            WHERE id = $1 AND user_id = $2 AND version = $3
            RETURNING id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version",
        )
        .bind(task_id)
        .bind(user_id)
        .bind(expected_version)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(classify)?;
        let Some(deleted) = deleted else {
            transaction.rollback().await.map_err(classify)?;
            return Ok(DeleteTaskOutcome::VersionConflict);
        };
        let deleted = Task::try_from(deleted)?;
        append_change(
            &mut transaction,
            user_id,
            "task",
            deleted.id,
            deleted.version,
        )
        .await?;
        crate::itsm_sync::queue_task_itsm_sync(&mut transaction, user_id, deleted.id, false)
            .await?;
        if let Some(project_id) = deleted.project_id {
            let payload = project_event_payload("task.deleted", project_id, deleted.id)?;
            queue_project_event_in_transaction(
                &mut transaction,
                user_id,
                project_id,
                "task.deleted",
                &payload,
            )
            .await?;
        }
        cancel_google_chat_task_completion_in_transaction(&mut transaction, user_id, task_id)
            .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(DeleteTaskOutcome::Deleted)
    }

    /// Completes one open task with optimistic version matching. A missing,
    /// already-completed, or concurrently changed task returns `Ok(None)` so
    /// the HTTP layer can reload current state without leaking another user's
    /// task.
    ///
    /// # Errors
    ///
    /// Returns [`StorageError::InvalidConfiguration`] for an invalid expected
    /// version or a classified persistence error when storage is unavailable.
    pub async fn complete_task(
        &self,
        user_id: Uuid,
        task_id: Uuid,
        expected_version: i64,
    ) -> Result<Option<Task>, StorageError> {
        self.complete_task_with_note(user_id, task_id, expected_version, None)
            .await
    }

    /// Stores an optional completion reply for any task and queues its source reply atomically.
    ///
    /// # Errors
    /// Returns a validation/persistence error; concurrent updates return no task.
    pub async fn complete_task_with_note(
        &self,
        user_id: Uuid,
        task_id: Uuid,
        expected_version: i64,
        completion_note: Option<&str>,
    ) -> Result<Option<Task>, StorageError> {
        if !is_v7(user_id)
            || !is_v7(task_id)
            || expected_version <= 0
            || completion_note
                .is_some_and(|value| value.trim().is_empty() || !valid_text(value, 2000, true))
        {
            return Err(StorageError::InvalidConfiguration);
        }
        let mut transaction = self.pool().begin().await.map_err(classify)?;
        let task = complete_task_in_transaction(
            &mut transaction,
            user_id,
            task_id,
            expected_version,
            completion_note,
        )
        .await?;
        transaction.commit().await.map_err(classify)?;
        Ok(task)
    }
}

pub(crate) async fn complete_task_in_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
    expected_version: i64,
    completion_note: Option<&str>,
) -> Result<Option<Task>, StorageError> {
    complete_task_with_feedback_in_transaction(
        transaction,
        user_id,
        task_id,
        expected_version,
        completion_note,
        None,
    )
    .await
}

pub(crate) async fn complete_task_with_feedback_in_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
    expected_version: i64,
    completion_note: Option<&str>,
    feedback_source: Option<crate::task_chat::CompletionFeedback>,
) -> Result<Option<Task>, StorageError> {
    crate::completion_reviews::ensure_no_pending(transaction, user_id, task_id).await?;
    ensure_no_open_child_tasks(transaction, user_id, task_id).await?;
    let row = sqlx::query_as::<_, TaskRow>(
            "\
            UPDATE tasks
            SET status = 'completed', completed_at = NOW(), completion_note = $4
            WHERE id = $1 AND user_id = $2 AND status = 'open' AND version = $3
            RETURNING id, project_id, parent_task_id, title, notes, assignee_name,
                status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version",
        )
        .bind(task_id)
        .bind(user_id)
        .bind(expected_version)
        .bind(completion_note.map(str::trim))
        .fetch_optional(&mut **transaction)
        .await
        .map_err(classify)?;
    let Some(row) = row else {
        return Ok(None);
    };
    let task = Task::try_from(row)?;
    append_change(transaction, user_id, "task", task.id, task.version).await?;
    queue_task_webhook_with_feedback(
        transaction,
        user_id,
        &task,
        "task.completed",
        feedback_source,
        false,
    )
    .await?;
    queue_google_chat_task_completion_in_transaction(transaction, user_id, task.id, task.version)
        .await?;
    Ok(Some(task))
}

/// Validates legacy work-kind values retained for existing clients and stored tasks.
///
/// # Errors
/// Returns invalid configuration for unknown work types.
pub fn validate_work_kind(value: &str) -> Result<(), StorageError> {
    if matches!(value, "general" | "verification" | "development") {
        Ok(())
    } else {
        Err(StorageError::InvalidConfiguration)
    }
}

pub(crate) async fn validate_task_hierarchy_in_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
    project_id: Option<Uuid>,
    parent_task_id: Option<Uuid>,
    due_at: Option<OffsetDateTime>,
) -> Result<(), StorageError> {
    if let Some(parent_id) = parent_task_id {
        let parent =
            sqlx::query_as::<_, (Option<Uuid>, Option<Uuid>, Option<OffsetDateTime>, String)>(
                "\
            SELECT project_id, parent_task_id, due_at, status
            FROM tasks
            WHERE id = $1 AND user_id = $2
            FOR SHARE",
            )
            .bind(parent_id)
            .bind(user_id)
            .fetch_optional(&mut **transaction)
            .await
            .map_err(classify)?;
        let Some((parent_project_id, parent_parent_id, parent_due_at, parent_status)) = parent
        else {
            return Err(StorageError::InvalidConfiguration);
        };
        if parent_project_id != project_id
            || parent_parent_id.is_some()
            || parent_status == "cancelled"
            || due_at
                .zip(parent_due_at)
                .is_some_and(|(child_due_at, parent_due_at)| child_due_at > parent_due_at)
        {
            return Err(StorageError::InvalidConfiguration);
        }
    }

    let invalid_child = sqlx::query_scalar::<_, bool>(
        "\
        SELECT EXISTS (
            SELECT 1
            FROM tasks
            WHERE user_id = $1
              AND parent_task_id = $2
              AND status <> 'cancelled'
              AND (
                  $3::uuid IS NOT NULL
                  OR project_id IS DISTINCT FROM $4::uuid
                  OR (
                      $5::timestamptz IS NOT NULL
                      AND due_at IS NOT NULL
                      AND due_at > $5::timestamptz
                  )
              )
        )",
    )
    .bind(user_id)
    .bind(task_id)
    .bind(parent_task_id)
    .bind(project_id)
    .bind(due_at)
    .fetch_one(&mut **transaction)
    .await
    .map_err(classify)?;
    if invalid_child {
        return Err(StorageError::InvalidConfiguration);
    }
    Ok(())
}

async fn ensure_no_open_child_tasks(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
) -> Result<(), StorageError> {
    let has_open_children = sqlx::query_scalar::<_, bool>(
        "\
        SELECT EXISTS (
            SELECT 1 FROM tasks
            WHERE user_id = $1 AND parent_task_id = $2 AND status = 'open'
        )",
    )
    .bind(user_id)
    .bind(task_id)
    .fetch_one(&mut **transaction)
    .await
    .map_err(classify)?;
    if has_open_children {
        return Err(StorageError::InvalidConfiguration);
    }
    Ok(())
}

async fn ensure_no_active_child_tasks(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
) -> Result<(), StorageError> {
    let has_active_children = sqlx::query_scalar::<_, bool>(
        "\
        SELECT EXISTS (
            SELECT 1 FROM tasks
            WHERE user_id = $1
              AND parent_task_id = $2
              AND status IN ('open', 'completed')
        )",
    )
    .bind(user_id)
    .bind(task_id)
    .fetch_one(&mut **transaction)
    .await
    .map_err(classify)?;
    if has_active_children {
        return Err(StorageError::InvalidConfiguration);
    }
    Ok(())
}

fn is_v7(value: Uuid) -> bool {
    value.get_version_num() == 7
}

fn valid_text(value: &str, maximum: usize, allow_empty: bool) -> bool {
    (allow_empty || !value.trim().is_empty())
        && value.chars().count() <= maximum
        && !value.chars().any(|character| {
            character.is_control() && !(allow_empty && matches!(character, '\n' | '\r' | '\t'))
        })
}

fn valid_time_zone(value: &str) -> bool {
    !value.trim().is_empty() && value.len() <= 80 && !value.chars().any(char::is_control)
}

async fn resolve_schedule_linkage_in_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    requested: ScheduleEntryLinkage,
) -> Result<ScheduleEntryLinkage, StorageError> {
    let mut project_id = requested.project_id;
    if let Some(requested_project_id) = requested.project_id {
        let owned = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS (
                SELECT 1 FROM projects
                WHERE id = $1 AND user_id = $2
            )",
        )
        .bind(requested_project_id)
        .bind(user_id)
        .fetch_one(&mut **transaction)
        .await
        .map_err(classify)?;
        if !owned {
            return Err(StorageError::InvalidConfiguration);
        }
    }
    if let Some(task_id) = requested.task_id {
        let task = sqlx::query_as::<_, (Option<Uuid>,)>(
            "SELECT project_id
             FROM tasks
             WHERE id = $1 AND user_id = $2 AND status <> 'cancelled'",
        )
        .bind(task_id)
        .bind(user_id)
        .fetch_optional(&mut **transaction)
        .await
        .map_err(classify)?
        .ok_or(StorageError::InvalidConfiguration)?;
        if requested.project_id.is_some() && requested.project_id != task.0 {
            return Err(StorageError::InvalidConfiguration);
        }
        if project_id.is_none() {
            project_id = task.0;
        }
    }
    Ok(ScheduleEntryLinkage {
        project_id,
        task_id: requested.task_id,
    })
}

fn calendar_payload(entry: &ScheduleEntry) -> ScheduleCalendarMutationPayload {
    ScheduleCalendarMutationPayload {
        title: entry.title.clone(),
        notes: entry.notes.clone(),
        starts_at: entry.starts_at,
        ends_at: entry.ends_at,
        time_zone: entry.time_zone.clone(),
    }
}

fn schedule_matches_new(existing: &ScheduleEntry, requested: &NewScheduleEntry) -> bool {
    existing.title == requested.title.trim()
        && existing.notes.as_deref()
            == requested
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
        && existing.starts_at == requested.starts_at
        && existing.ends_at == requested.ends_at
        && existing.time_zone == requested.time_zone.trim()
}

fn task_matches_new(existing: &Task, requested: &NewTask) -> bool {
    existing.project_id == requested.project_id
        && existing.parent_task_id == requested.parent_task_id
        && existing.title == requested.title.trim()
        && existing.notes.as_deref()
            == requested
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
        && existing.assignee_name.as_deref()
            == requested
                .assignee_name
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
        && existing.priority == requested.priority
        && existing.due_at == requested.due_at
}

pub(crate) async fn queue_task_webhook_in_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task: &Task,
    event_type: &str,
) -> Result<(), StorageError> {
    let first_assignment = event_type == "task.created"
        && task.status == TaskStatus::Open
        && task.assignee_name.is_some();
    queue_task_webhook_with_feedback(
        transaction,
        user_id,
        task,
        event_type,
        None,
        first_assignment,
    )
    .await
}

async fn queue_task_webhook_with_feedback(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task: &Task,
    event_type: &str,
    feedback_source: Option<crate::task_chat::CompletionFeedback>,
    first_assignment: bool,
) -> Result<(), StorageError> {
    crate::itsm_sync::queue_task_itsm_sync(transaction, user_id, task.id, first_assignment).await?;
    let Some(project_id) = task.project_id else {
        return Ok(());
    };
    let project_title = sqlx::query_scalar::<_, String>(
        "SELECT title FROM projects WHERE id = $1 AND user_id = $2",
    )
    .bind(project_id)
    .bind(user_id)
    .fetch_optional(&mut **transaction)
    .await
    .map_err(classify)?
    .ok_or(StorageError::PersistenceUnavailable)?;
    let mut payload = project_event_payload(event_type, project_id, task.id)?;
    let object = payload
        .as_object_mut()
        .ok_or(StorageError::PersistenceUnavailable)?;
    object.insert("title".to_owned(), serde_json::json!(task.title));
    object.insert("workKind".to_owned(), serde_json::json!(task.work_kind));
    object.insert(
        "projectTitle".to_owned(),
        serde_json::Value::String(project_title.clone()),
    );
    object.insert(
        "dueAt".to_owned(),
        task.due_at
            .map(|value| value.format(&Rfc3339))
            .transpose()
            .map_err(|_| StorageError::PersistenceUnavailable)?
            .map_or(serde_json::Value::Null, serde_json::Value::String),
    );
    object.insert(
        "assigneeName".to_owned(),
        task.assignee_name
            .clone()
            .map_or(serde_json::Value::Null, serde_json::Value::String),
    );
    let details = if event_type == "task.completed" {
        TaskAssignmentDetails::default()
    } else {
        task_assignment_details_for_task(transaction, user_id, task.id, task.notes.as_deref())
            .await?
    };
    if event_type != "task.completed" {
        insert_task_assignment_payload_fields(object, &details);
    }
    object.insert(
        "message".to_owned(),
        serde_json::Value::String(task_event_message(
            event_type,
            &project_title,
            task,
            &details,
        )),
    );
    let routed = crate::task_chat::queue_task_delivery(
        transaction,
        user_id,
        task,
        event_type,
        &payload,
        feedback_source,
    )
    .await?;
    queue_project_event_with_google_chat(
        transaction,
        user_id,
        project_id,
        event_type,
        &payload,
        !routed,
    )
    .await?;
    Ok(())
}

fn insert_task_assignment_payload_fields(
    object: &mut serde_json::Map<String, serde_json::Value>,
    details: &TaskAssignmentDetails,
) {
    object.insert(
        "notes".to_owned(),
        details
            .reviewed_content
            .as_ref()
            .or(details.notes.as_ref())
            .cloned()
            .map_or(serde_json::Value::Null, serde_json::Value::String),
    );
    object.insert(
        "actionItems".to_owned(),
        serde_json::json!(if details.reviewed_content.is_some() {
            &[][..]
        } else {
            &details.action_items[..]
        }),
    );
    object.insert(
        "completionCriteria".to_owned(),
        details
            .reviewed_content
            .is_none()
            .then(|| details.completion_criteria.clone())
            .flatten()
            .map_or(serde_json::Value::Null, serde_json::Value::String),
    );
    object.insert(
        "referenceLinks".to_owned(),
        serde_json::json!(&details.reference_links),
    );
}

async fn task_assignment_details_for_task(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
    fallback_notes: Option<&str>,
) -> Result<TaskAssignmentDetails, StorageError> {
    let stored = sqlx::query_as::<_, TaskAssignmentPublicDetailsRow>(
        "SELECT summary, action_items, completion_criteria, reference_links, reviewed_content
         FROM task_assignment_public_details
         WHERE task_id = $1 AND user_id = $2",
    )
    .bind(task_id)
    .bind(user_id)
    .fetch_optional(&mut **transaction)
    .await
    .map_err(classify)?;
    Ok(stored.map_or_else(
        || task_assignment_details(fallback_notes, &[], None, &[]),
        |details| {
            let mut public = task_assignment_details(
                details.summary.as_deref(),
                &details.action_items,
                details.completion_criteria.as_deref(),
                &details.reference_links,
            );
            public.reviewed_content = details.reviewed_content;
            public
        },
    ))
}

pub(crate) async fn queue_owned_task_webhook_by_id_in_transaction(
    transaction: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    task_id: Uuid,
    event_type: &str,
    first_assignment: bool,
) -> Result<(), StorageError> {
    let row = sqlx::query_as::<_, TaskRow>(
        "\
        SELECT id, project_id, parent_task_id, title, notes, assignee_name,
            status, priority, due_at, completed_at, work_kind, completion_note, workflow_state, waiting_reason, created_at, version
        FROM tasks
        WHERE id = $1 AND user_id = $2",
    )
    .bind(task_id)
    .bind(user_id)
    .fetch_optional(&mut **transaction)
    .await
    .map_err(classify)?
    .ok_or(StorageError::IdentityConflict)?;
    let task = Task::try_from(row)?;
    if first_assignment {
        queue_task_webhook_with_feedback(transaction, user_id, &task, event_type, None, true).await
    } else {
        queue_task_webhook_in_transaction(transaction, user_id, &task, event_type).await
    }
}

fn task_event_message(
    event_type: &str,
    project_title: &str,
    task: &Task,
    details: &TaskAssignmentDetails,
) -> String {
    if event_type == "task.completed" {
        return format!("{} · 완료되었어요.", task.title.trim());
    }
    let action = match event_type {
        "task.created" if task.assignee_name.is_some() => "새 할 일이 배정됐어요.",
        "task.created" => "새 할 일이 등록됐어요.",
        "task.completed" => "할 일을 완료했어요.",
        "task.restored" => "완료한 일을 다시 열었어요.",
        "task.deleted" => "할 일이 삭제됐어요.",
        _ => "할 일이 변경됐어요.",
    };
    format_task_message(
        action,
        &TaskAssignmentMessageInput {
            work_kind: &task.work_kind,
            project_title,
            task_title: &task.title,
            public_summary: details.notes.as_deref(),
            action_items: &details.action_items,
            completion_criteria: details.completion_criteria.as_deref(),
            reference_links: &details.reference_links,
            assignee_name: task.assignee_name.as_deref(),
            priority: task.priority,
            due_at: task.due_at,
        },
        details.reviewed_content.as_deref(),
    )
}

/// Renders the same detailed, bounded assignment body used by automatic
/// project webhooks. Provider adapters can use this for source-thread replies
/// without maintaining a second summary format.
#[must_use]
pub fn format_task_assignment_message(input: &TaskAssignmentMessageInput<'_>) -> String {
    format_reviewed_task_assignment_message(input, None)
}

/// Renders the reviewed outbound snapshot, preserving edits and line breaks.
/// `None` retains the legacy structured AI projection; an empty approved string
/// intentionally sends no description instead of restoring the old AI text.
#[must_use]
pub fn format_reviewed_task_assignment_message(
    input: &TaskAssignmentMessageInput<'_>,
    reviewed_content: Option<&str>,
) -> String {
    let action = if input.assignee_name.is_some() {
        "새 할 일이 배정됐어요."
    } else {
        "새 할 일이 등록됐어요."
    };
    format_task_message(action, input, reviewed_content)
}

fn format_task_message(
    action: &str,
    input: &TaskAssignmentMessageInput<'_>,
    reviewed_content: Option<&str>,
) -> String {
    let assignee = input.assignee_name.unwrap_or("미정");
    let title = concise_webhook_text(input.task_title, MAX_TITLE_CHARS)
        .unwrap_or_else(|| "새 할 일".to_owned());
    let project_title = concise_webhook_text(input.project_title, MAX_WEBHOOK_PROJECT_CHARS)
        .unwrap_or_else(|| "프로젝트".to_owned());
    let lines = [
        action.to_owned(),
        String::new(),
        format!("프로젝트: {project_title}"),
        format!("할 일: {title}"),
        format!("담당자: {assignee}"),
        format!(
            "마감: {}",
            input
                .due_at
                .map_or_else(|| "정하지 않음".to_owned(), korean_deadline)
        ),
        format!("우선순위: {}", task_priority_name(input.priority)),
    ];
    let mut message = lines.join("\n");
    let details = task_assignment_details(
        input.public_summary,
        input.action_items,
        input.completion_criteria,
        input.reference_links,
    );
    let references = webhook_reference_block(&details.reference_links);
    let details_limit = MAX_WEBHOOK_MESSAGE_CHARS.saturating_sub(
        references
            .as_ref()
            .map_or(0, |block| block.chars().count() + 2),
    );
    if let Some(content) = reviewed_content {
        let content = content.replace("\r\n", "\n").replace('\r', "\n");
        let available = details_limit.saturating_sub(message.chars().count() + 8);
        if let Some(content) = concise_webhook_section(&[content], available) {
            message.push_str("\n\n업무 내용\n");
            message.push_str(&content);
        }
    } else {
        append_task_detail_blocks(&mut message, &details, details_limit);
    }
    if let Some(references) = references
        && message.chars().count() + references.chars().count() + 2 <= MAX_WEBHOOK_MESSAGE_CHARS
    {
        message.push_str("\n\n");
        message.push_str(&references);
    }
    message
}

/// Validates explicit public assignment fields for webhook payloads and
/// provider-specific replies. Editable notes are never parsed for headings.
#[must_use]
pub fn task_assignment_details(
    public_summary: Option<&str>,
    action_items: &[String],
    completion_criteria: Option<&str>,
    reference_links: &[String],
) -> TaskAssignmentDetails {
    TaskAssignmentDetails {
        reviewed_content: None,
        notes: public_summary
            .and_then(|value| concise_webhook_text(value, MAX_WEBHOOK_SECTION_CHARS)),
        action_items: action_items
            .iter()
            .filter_map(|value| concise_webhook_text(value, MAX_WEBHOOK_SECTION_CHARS))
            .take(MAX_WEBHOOK_ACTION_ITEMS)
            .collect(),
        completion_criteria: completion_criteria
            .and_then(|value| concise_webhook_text(value, MAX_WEBHOOK_SECTION_CHARS)),
        reference_links: allowlisted_reference_links(reference_links),
    }
}

fn append_task_detail_blocks(
    message: &mut String,
    details: &TaskAssignmentDetails,
    maximum: usize,
) {
    let summary = details
        .notes
        .as_ref()
        .map_or_else(Vec::new, |value| vec![value.clone()]);
    let completion = details
        .completion_criteria
        .as_ref()
        .map_or_else(Vec::new, |value| vec![value.clone()]);
    let action_items = details
        .action_items
        .iter()
        .map(|value| {
            let value = value.trim_start();
            let value = value
                .strip_prefix("- ")
                .or_else(|| value.strip_prefix("• "))
                .or_else(|| value.strip_prefix("* "))
                .unwrap_or(value);
            format!("- {value}")
        })
        .collect::<Vec<_>>();
    let blocks = [
        ("업무 목적", summary.as_slice()),
        ("처리할 내용", action_items.as_slice()),
        ("완료 기준", completion.as_slice()),
    ];
    let mut remaining_blocks = blocks.iter().filter(|(_, lines)| !lines.is_empty()).count();
    for (heading, lines) in blocks {
        if lines.is_empty() || message.chars().count() >= maximum {
            continue;
        }
        remaining_blocks = remaining_blocks.saturating_sub(1);
        let separator_length = 2;
        let heading_length = heading.chars().count() + 1;
        let reserve = remaining_blocks.saturating_mul(96);
        let available = maximum
            .saturating_sub(message.chars().count())
            .saturating_sub(separator_length + heading_length + reserve)
            .min(MAX_WEBHOOK_SECTION_CHARS);
        let Some(content) = concise_webhook_section(lines, available) else {
            continue;
        };
        message.push_str("\n\n");
        message.push_str(heading);
        message.push('\n');
        message.push_str(&content);
    }
}

fn concise_webhook_section(lines: &[String], maximum: usize) -> Option<String> {
    if maximum < 24 {
        return None;
    }
    let content = lines
        .iter()
        .map(|line| line.trim())
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    let content = content.trim();
    if content.is_empty() {
        return None;
    }
    let truncated = content.chars().count() > maximum;
    let take = if truncated {
        maximum.saturating_sub(1)
    } else {
        maximum
    };
    let mut result = content.chars().take(take).collect::<String>();
    if truncated {
        result = result.trim_end().to_owned();
        result.push('…');
    }
    Some(result)
}

fn webhook_reference_block(references: &[String]) -> Option<String> {
    let mut block = "관련 자료".to_owned();
    let mut included = 0;
    for reference in references.iter().take(3) {
        let line = format!("\n- {reference}");
        if block.chars().count() + line.chars().count() > MAX_WEBHOOK_REFERENCE_CHARS {
            break;
        }
        block.push_str(&line);
        included += 1;
    }
    (included > 0).then_some(block)
}

fn concise_webhook_text(value: &str, maximum: usize) -> Option<String> {
    let value = value
        .replace("보낸 사람 정보 없음:", "")
        .replace("보낸 사람 정보 없음：", "")
        .replace("보낸 사람 정보 없음", "")
        .replace("보낸사람 정보 없음:", "")
        .replace("보낸사람 정보 없음", "");
    let compact = value
        .split_whitespace()
        .filter(|part| {
            !part.starts_with("http://") && !part.starts_with("https://") && !part.starts_with('@')
        })
        .collect::<Vec<_>>()
        .join(" ");
    let compact = compact.trim();
    if compact.is_empty() {
        return None;
    }
    let mut result = compact.chars().take(maximum).collect::<String>();
    if compact.chars().count() > maximum {
        result.push('…');
    }
    Some(result)
}

const fn task_priority_name(priority: i16) -> &'static str {
    match priority {
        0 | 1 => "일반",
        2 => "우선 처리",
        _ => "가장 먼저",
    }
}

fn allowlisted_reference_links(values: &[String]) -> Vec<String> {
    let mut links = Vec::new();
    for value in values {
        let candidate = value.trim();
        let authority = candidate
            .strip_prefix("https://")
            .or_else(|| candidate.strip_prefix("http://"))
            .and_then(|remainder| remainder.split(['/', '?', '#']).next());
        if candidate.chars().count() <= 2_048
            && !candidate.chars().any(char::is_control)
            && authority.is_some_and(|value| {
                !value.is_empty() && !value.contains('@') && !value.chars().any(char::is_whitespace)
            })
            && !links.iter().any(|link| link == candidate)
        {
            links.push(candidate.to_owned());
            if links.len() == MAX_WEBHOOK_ACTION_ITEMS {
                break;
            }
        }
    }
    links
}

fn korean_deadline(value: OffsetDateTime) -> String {
    let offset = UtcOffset::from_hms(9, 0, 0).unwrap_or(UtcOffset::UTC);
    let value = value.to_offset(offset);
    format!(
        "{}년 {}월 {}일 {:02}:{:02}",
        value.year(),
        u8::from(value.month()),
        value.day(),
        value.hour(),
        value.minute()
    )
}

fn task_update_event_type(
    previous_status: Option<&str>,
    current_status: TaskStatus,
) -> &'static str {
    match (previous_status, current_status) {
        (Some("completed"), TaskStatus::Open) => "task.restored",
        (_, TaskStatus::Completed) => "task.completed",
        (_, TaskStatus::Cancelled) => "task.deleted",
        _ => "task.updated",
    }
}

async fn reconcile_google_chat_task_completion(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    previous_status: Option<&str>,
    task: &Task,
) -> Result<(), StorageError> {
    if previous_status != Some("completed") && task.status == TaskStatus::Completed {
        queue_google_chat_task_completion_in_transaction(
            transaction,
            user_id,
            task.id,
            task.version,
        )
        .await?;
    } else if previous_status == Some("completed") && task.status != TaskStatus::Completed {
        cancel_google_chat_task_completion_in_transaction(transaction, user_id, task.id).await?;
    }
    Ok(())
}

async fn queue_task_update_side_effects(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    previous_status: Option<&str>,
    task: &Task,
    first_assignment: bool,
) -> Result<(), StorageError> {
    let event_type = task_update_event_type(previous_status, task.status);
    queue_task_webhook_with_feedback(
        transaction,
        user_id,
        task,
        event_type,
        None,
        first_assignment,
    )
    .await?;
    reconcile_google_chat_task_completion(transaction, user_id, previous_status, task).await
}

fn task_status_name(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Open => "open",
        TaskStatus::Completed => "completed",
        TaskStatus::Cancelled => "cancelled",
    }
}

fn classify(_error: sqlx::Error) -> StorageError {
    StorageError::PersistenceUnavailable
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_work_kind_and_optional_completion_reply_validate_compatibility_contract() {
        for kind in ["general", "verification", "development"] {
            assert!(validate_work_kind(kind).is_ok());
        }
        for kind in ["", "unknown", " verification", "development\n"] {
            assert!(validate_work_kind(kind).is_err());
        }
        assert!(valid_text("확인 완료\n- 금액 일치", 2000, true));
        assert!(valid_text(&"가".repeat(2000), 2000, false));
        assert!(!valid_text(&"가".repeat(2001), 2000, false));
        assert!(!valid_text("   ", 2000, false));
        assert!(!valid_text("숨은\u{0}문자", 2000, false));
    }

    #[test]
    fn task_notes_allow_multiline_text_but_reject_unsafe_controls() {
        assert!(valid_text(
            "담당자: 김경주\n\n1. 처리 방향 확인\n2. 결과 공유",
            MAX_NOTES_CHARS,
            true,
        ));
        assert!(valid_text("표 형식\t내용도 저장", MAX_NOTES_CHARS, true,));
        assert!(!valid_text("숨은 제어문자\u{0}포함", MAX_NOTES_CHARS, true,));
        assert!(!valid_text("제목\n줄바꿈", MAX_TITLE_CHARS, false));
    }

    #[test]
    fn assigned_task_webhook_message_keeps_structured_work_context() {
        let due_at = OffsetDateTime::from_unix_timestamp(1_785_289_400)
            .expect("fixture timestamp should be valid");
        let task = Task {
            id: Uuid::now_v7(),
            project_id: Some(Uuid::now_v7()),
            parent_task_id: None,
            title: "가맹점 권한 이슈 확인".to_owned(),
            notes: Some(
                "\
업무 목적
가맹점에서 발생한 권한 오류의 원인을 확인합니다.

처리할 내용
- 재현 조건과 권한 설정을 확인합니다.
- 수정 결과를 요청자에게 공유합니다.

완료 기준
가맹점에서 오류 없이 거래내역을 조회할 수 있습니다."
                    .to_owned(),
            ),
            assignee_name: Some("조지민".to_owned()),
            status: TaskStatus::Open,
            priority: 2,
            due_at: Some(due_at),
            completed_at: None,
            work_kind: "general".to_owned(),
            completion_note: None,
            workflow_state: "not_started".to_owned(),
            waiting_reason: None,
            created_at: OffsetDateTime::UNIX_EPOCH,
            version: 1,
        };

        let details = task_assignment_details(
            Some("가맹점에서 발생한 권한 오류의 원인을 확인합니다."),
            &[
                "재현 조건과 권한 설정을 확인합니다.".to_owned(),
                "수정 결과를 요청자에게 공유합니다.".to_owned(),
            ],
            Some("가맹점에서 오류 없이 거래내역을 조회할 수 있습니다."),
            &[],
        );
        let message = task_event_message("task.created", "비스킷링크", &task, &details);

        assert!(message.starts_with("새 할 일이 배정됐어요."));
        assert!(message.contains("프로젝트: 비스킷링크"));
        assert!(message.contains("할 일: 가맹점 권한 이슈 확인"));
        assert!(message.contains("담당자: 조지민"));
        assert!(message.contains("마감: 2026년"));
        assert!(message.contains("우선순위: 우선 처리"));
        assert!(message.contains("업무 목적\n가맹점에서 발생한 권한 오류의 원인을 확인합니다."));
        assert!(message.contains("처리할 내용\n- 재현 조건과 권한 설정을 확인합니다."));
        assert!(message.contains("완료 기준\n가맹점에서 오류 없이 거래내역을 조회할 수 있습니다."));
        assert!(message.chars().count() <= MAX_WEBHOOK_MESSAGE_CHARS);
    }

    #[test]
    fn task_webhook_message_uses_detail_fallback_and_missing_field_copy() {
        let task = Task {
            id: Uuid::now_v7(),
            project_id: Some(Uuid::now_v7()),
            parent_task_id: None,
            title: "요청 확인".to_owned(),
            notes: Some(
                "보낸 사람 정보 없음: 정산 내역의 금액 표기 오류를 확인하고 결과를 공유해 주세요."
                    .to_owned(),
            ),
            assignee_name: None,
            status: TaskStatus::Open,
            priority: 1,
            due_at: None,
            completed_at: None,
            work_kind: "general".to_owned(),
            completion_note: None,
            workflow_state: "not_started".to_owned(),
            waiting_reason: None,
            created_at: OffsetDateTime::UNIX_EPOCH,
            version: 1,
        };

        let details = task_assignment_details(task.notes.as_deref(), &[], None, &[]);
        let message = task_event_message("task.created", "프로젝트", &task, &details);

        assert!(message.starts_with("새 할 일이 등록됐어요."));
        assert!(message.contains("담당자: 미정"));
        assert!(message.contains("마감: 정하지 않음"));
        assert!(message.contains("우선순위: 일반"));
        assert!(
            message
                .contains("업무 목적\n정산 내역의 금액 표기 오류를 확인하고 결과를 공유해 주세요.")
        );
        assert!(!message.contains("보낸 사람 정보 없음"));
    }

    #[test]
    fn task_webhook_only_exports_links_from_an_explicit_reference_section() {
        let task = Task {
            id: Uuid::now_v7(),
            project_id: Some(Uuid::now_v7()),
            parent_task_id: None,
            title: "거래내역 정산방식 표시 추가".to_owned(),
            notes: Some(
                "업무 목적\nhttps://itsm.example/issues/3876 @조지민 거래내역에 정산방식을 표시한다.\n\n처리할 내용\n- 화면을 수정한다.\n- https://docs.example/spec 정산 규칙을 확인한다.\n\n완료 기준\n표시 결과를 검증한다.\n\n관련 링크\n- https://itsm.example/issues/3876"
                    .to_owned(),
            ),
            assignee_name: Some("이의현".to_owned()),
            status: TaskStatus::Open,
            priority: 1,
            due_at: None,
            completed_at: None,
            work_kind: "general".to_owned(),
            completion_note: None,
            workflow_state: "not_started".to_owned(),
            waiting_reason: None,
            created_at: OffsetDateTime::UNIX_EPOCH,
            version: 1,
        };

        let details = task_assignment_details(
            Some("거래내역에 정산방식을 표시한다."),
            &["화면을 수정한다.".to_owned()],
            Some("표시 결과를 검증한다."),
            &["https://itsm.example/issues/3876".to_owned()],
        );
        let message = task_event_message("task.created", "비스킷링크", &task, &details);

        assert!(message.contains("업무 목적\n거래내역에 정산방식을 표시한다."));
        assert!(message.contains("처리할 내용\n- 화면을 수정한다."));
        assert!(message.contains("완료 기준\n표시 결과를 검증한다."));
        assert!(message.contains("마감: 정하지 않음"));
        assert!(message.contains("관련 자료\n- https://itsm.example/issues/3876"));
        assert!(!message.contains("https://docs.example/spec"));
        assert_eq!(
            message.matches("https://itsm.example/issues/3876").count(),
            1
        );
        assert!(!message.contains("@조지민"));
        assert!(message.chars().count() <= MAX_WEBHOOK_MESSAGE_CHARS);
    }

    #[test]
    fn task_webhook_message_bounds_every_section_without_dropping_its_heading() {
        let task = Task {
            id: Uuid::now_v7(),
            project_id: Some(Uuid::now_v7()),
            parent_task_id: None,
            title: "긴 요청 확인".to_owned(),
            notes: Some(format!(
                "업무 목적\n{}\n\n처리할 내용\n{}\n\n완료 기준\n{}\n\n관련 자료\nhttps://itsm.example/issues/9999",
                "목".repeat(2_000),
                "처".repeat(4_000),
                "완".repeat(2_000),
            )),
            assignee_name: Some("김경주".to_owned()),
            status: TaskStatus::Open,
            priority: 3,
            due_at: None,
            completed_at: None,
            work_kind: "general".to_owned(),
            completion_note: None,
            workflow_state: "not_started".to_owned(),
            waiting_reason: None,
            created_at: OffsetDateTime::UNIX_EPOCH,
            version: 1,
        };

        let details = task_assignment_details(
            Some(&"목".repeat(2_000)),
            &["처".repeat(4_000)],
            Some(&"완".repeat(2_000)),
            &["https://itsm.example/issues/9999".to_owned()],
        );
        let message = task_event_message("task.created", "비스킷링크", &task, &details);

        assert!(message.contains("업무 목적\n"));
        assert!(message.contains("처리할 내용\n"));
        assert!(message.contains("완료 기준\n"));
        assert!(message.contains("관련 자료\n- https://itsm.example/issues/9999"));
        assert!(message.contains('…'));
        assert!(message.chars().count() <= MAX_WEBHOOK_MESSAGE_CHARS);
    }

    #[test]
    fn explicit_task_assignment_details_and_payload_keep_structured_context() {
        let action_items = vec![
            "정산 방식 필드를 추가합니다.".to_owned(),
            "기존 거래내역을 회귀 검증합니다.".to_owned(),
        ];
        let reference_links = vec!["https://itsm.example/issues/3876".to_owned()];
        let details = task_assignment_details(
            Some("거래내역 정산 방식을 명확하게 표시합니다."),
            &action_items,
            Some("정산 방식이 거래내역에 표시됩니다."),
            &reference_links,
        );

        let outbound_notes = details
            .notes
            .as_deref()
            .expect("structured outbound notes should exist");
        assert_eq!(outbound_notes, "거래내역 정산 방식을 명확하게 표시합니다.");
        assert_eq!(
            details.action_items,
            [
                "정산 방식 필드를 추가합니다.",
                "기존 거래내역을 회귀 검증합니다."
            ]
        );
        assert_eq!(
            details.completion_criteria.as_deref(),
            Some("정산 방식이 거래내역에 표시됩니다.")
        );
        assert_eq!(
            details.reference_links,
            ["https://itsm.example/issues/3876"]
        );

        let mut payload = serde_json::Map::new();
        insert_task_assignment_payload_fields(&mut payload, &details);
        assert_eq!(
            payload.get("notes"),
            Some(&serde_json::json!(outbound_notes))
        );
        assert_eq!(
            payload.get("actionItems"),
            Some(&serde_json::json!([
                "정산 방식 필드를 추가합니다.",
                "기존 거래내역을 회귀 검증합니다."
            ]))
        );
        assert_eq!(
            payload.get("completionCriteria"),
            Some(&serde_json::json!("정산 방식이 거래내역에 표시됩니다."))
        );
        assert_eq!(
            payload.get("referenceLinks"),
            Some(&serde_json::json!(["https://itsm.example/issues/3876"]))
        );
    }

    #[test]
    fn editable_notes_are_not_parsed_as_structured_or_reference_fields() {
        let notes = "업무 목적\n권한 오류를 확인합니다.\n\n처리할 내용\n- 원인을 찾습니다.\n\n관련 링크\nhttps://itsm.example/issues/3876";
        let details = task_assignment_details(Some(notes), &[], None, &[]);

        assert!(
            details
                .notes
                .as_deref()
                .is_some_and(|value| value.contains("권한 오류를 확인합니다."))
        );
        assert!(details.action_items.is_empty());
        assert!(details.completion_criteria.is_none());
        assert!(details.reference_links.is_empty());
    }

    #[test]
    fn task_assignment_details_only_export_explicit_public_fields() {
        let raw_evidence = "ITSM 원문\n내부 저널 https://itsm.example/journals/secret-9";
        let action_items = vec!["거래내역 응답과 화면의 표기 기준을 맞춥니다.".to_owned()];
        let reference_links = vec!["https://itsm.example/issues/3876".to_owned()];
        let details = task_assignment_details(
            Some("정산방식 표기 요청을 구현합니다."),
            &action_items,
            Some("정산방식이 정상 표기되고 회귀 검증을 통과합니다."),
            &reference_links,
        );
        let outbound_notes = details
            .notes
            .as_deref()
            .expect("safe outbound notes should exist");

        assert_eq!(outbound_notes, "정산방식 표기 요청을 구현합니다.");
        assert!(!outbound_notes.contains("ITSM 원문"));
        assert!(!outbound_notes.contains("secret-9"));
        assert!(raw_evidence.contains("secret-9"));
        assert_eq!(
            details.reference_links,
            ["https://itsm.example/issues/3876"]
        );
        assert_eq!(
            details.completion_criteria.as_deref(),
            Some("정산방식이 정상 표기되고 회귀 검증을 통과합니다.")
        );

        let message = format_task_assignment_message(&TaskAssignmentMessageInput {
            work_kind: "general",
            project_title: "비스킷링크",
            task_title: "정산방식 표기 추가",
            public_summary: details.notes.as_deref(),
            action_items: &details.action_items,
            completion_criteria: details.completion_criteria.as_deref(),
            reference_links: &details.reference_links,
            assignee_name: Some("이의현"),
            priority: 2,
            due_at: None,
        });
        assert!(message.contains("관련 자료\n- https://itsm.example/issues/3876"));
        assert!(!message.contains("ITSM 원문"));
        assert!(!message.contains("secret-9"));

        let mut payload = serde_json::Map::new();
        insert_task_assignment_payload_fields(&mut payload, &details);
        let payload_text = serde_json::Value::Object(payload).to_string();
        assert!(!payload_text.contains("ITSM 원문"));
        assert!(!payload_text.contains("secret-9"));
    }

    #[test]
    fn task_assignment_details_only_keep_allowlisted_references() {
        let references = vec![
            "https://itsm.example/issues/3876".to_owned(),
            " https://itsm.example/issues/3876 ".to_owned(),
            "http://docs.example/guide".to_owned(),
            "https://user@internal.example/private".to_owned(),
            "ftp://docs.example/guide".to_owned(),
            "https://bad host.example/guide".to_owned(),
        ];
        let details = task_assignment_details(None, &[], None, &references);

        assert_eq!(
            details.reference_links,
            [
                "https://itsm.example/issues/3876",
                "http://docs.example/guide"
            ]
        );
    }

    #[test]
    fn public_task_assignment_formatter_keeps_details_and_message_bound() {
        let action_items = vec!["화면을 수정합니다.".to_owned()];
        let reference_links = vec!["https://itsm.example/issues/3876".to_owned()];
        let message = format_task_assignment_message(&TaskAssignmentMessageInput {
            work_kind: "general",
            project_title: "비스킷링크",
            task_title: "거래내역 정산방식 표시 추가",
            public_summary: Some("표시 기준을 명확히 합니다."),
            action_items: &action_items,
            completion_criteria: Some("회귀 검증을 통과합니다."),
            reference_links: &reference_links,
            assignee_name: Some("이의현"),
            priority: 2,
            due_at: None,
        });

        assert!(message.starts_with("새 할 일이 배정됐어요."));
        assert!(message.contains("프로젝트: 비스킷링크"));
        assert!(message.contains("담당자: 이의현"));
        assert!(message.contains("마감: 정하지 않음"));
        assert!(message.contains("우선순위: 우선 처리"));
        assert!(message.contains("처리할 내용\n- 화면을 수정합니다."));
        assert!(message.contains("관련 자료\n- https://itsm.example/issues/3876"));
        assert!(message.chars().count() <= MAX_WEBHOOK_MESSAGE_CHARS);
    }

    #[test]
    fn reviewed_assignment_matches_the_frontend_contract() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../../tests/fixtures/reviewed-assignment-messages.json"
        ))
        .expect("shared contract fixtures");
        for fixture in fixtures.as_array().expect("fixture array") {
            let links = fixture["referenceLinks"]
                .as_array()
                .unwrap()
                .iter()
                .map(|link| link.as_str().unwrap().to_owned())
                .collect::<Vec<_>>();
            let due = fixture["dueAt"]
                .as_str()
                .map(|value| OffsetDateTime::parse(value, &Rfc3339).unwrap());
            let input = TaskAssignmentMessageInput {
                work_kind: "general",
                project_title: fixture["projectTitle"].as_str().unwrap(),
                task_title: fixture["title"].as_str().unwrap(),
                public_summary: Some("수정 전 AI 요약"),
                action_items: &["수정 전 처리 내용".to_owned()],
                completion_criteria: Some("수정 전 완료 기준"),
                reference_links: &links,
                assignee_name: fixture["assigneeName"].as_str(),
                priority: i16::try_from(fixture["priority"].as_i64().unwrap()).unwrap(),
                due_at: due,
            };
            let message =
                format_reviewed_task_assignment_message(&input, fixture["content"].as_str());
            assert_eq!(message, fixture["message"].as_str().unwrap());
            assert!(!message.contains("수정 전"));
            let content = "가".repeat(500) + "\n수정한 마지막 요청";
            assert!(
                format_reviewed_task_assignment_message(&input, Some(&content))
                    .contains("수정한 마지막 요청")
            );
            let long = format_reviewed_task_assignment_message(&input, Some(&"📝".repeat(2000)));
            assert!(long.chars().count() <= MAX_WEBHOOK_MESSAGE_CHARS);
            assert!(long.contains("…\n\n관련 자료"));
            let empty = format_reviewed_task_assignment_message(&input, Some(""));
            assert!(!empty.contains("업무 내용"));
            assert!(!empty.contains("수정 전"));
            assert!(
                format_reviewed_task_assignment_message(&input, None).contains("수정 전 AI 요약")
            );
        }
    }

    #[test]
    fn reviewed_payload_does_not_include_stale_ai_fields() {
        let mut details = task_assignment_details(
            Some("수정 전 AI 요약"),
            &["수정 전 행동".to_owned()],
            Some("이전 기준"),
            &[],
        );
        details.reviewed_content = Some("수정한 업무 내용".to_owned());
        let mut payload = serde_json::Map::new();
        insert_task_assignment_payload_fields(&mut payload, &details);
        assert_eq!(payload["notes"], "수정한 업무 내용");
        assert_eq!(payload["actionItems"], serde_json::json!([]));
        assert!(payload["completionCriteria"].is_null());
        assert!(
            !serde_json::Value::Object(payload)
                .to_string()
                .contains("수정 전")
        );
    }
}
