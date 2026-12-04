# Database migrations

Migration `0058_task_work_kind.sql` adds an explicit task work type and a bounded
completion result. Existing tasks retain `general`; new assignments can select
`verification` or `development`. Completed Chat delivery rows keep immutable
type/result snapshots so later edits cannot change an in-flight reply. Apply to
an empty database and a version-57 database in an isolated test transaction.
Verify create/update/promotion, owner and version guards, retry uniqueness, and
that reopening clears the result and cancels an unsent completion reply.
The schema version becomes 58. Rollback after new fields are written requires
a verified version-57 backup plus the previous images to avoid losing results.

Migrations are forward-only and are embedded in `jimin-storage` at build time.

Before applying a migration to production:

1. apply it to an empty PostgreSQL database;
2. apply it to a restored staging backup;
3. verify `jimin_schema_metadata` and SQLx migration versions;
4. create a production backup;
5. keep the previous image digest available.

M1 identity tables use a forward-only `0002_m1_identity.sql` migration. The
session, refresh token, device, sync, and audit tables are intentionally
created before Google Calendar data. Calendar migrations must not alter the
semantics of existing session rows or refresh token verifier values.

Migration `0008_google_calendar_foundation.sql` adds the provider-owned
Calendar account, OAuth transaction, normalized event, sync, staging, and
mutation records. It does not add a Google credential to the repository or
make any outbound provider call by itself.

Migration `0020_schedule_calendar_outbox.sql` links Jimin OS schedules to the
writable primary Google Calendar and extends the durable mutation journal. Run
it first against an empty database and then a restored staging backup. Verify
that the link ownership joins are valid, the journal's single-source check is
valid, and `jimin_schema_metadata.schema_version = 20` before release. It is
forward-only: before any version-20 rows are accepted, rollback may use the
previous image after dropping the new trigger, table, indexes, constraint, and
column on a disposable copy. After writes begin, drain or archive pending
mutations and restore a verified pre-migration backup instead of downgrading in
place.

Migration `0021_work_intelligence.sql` adds the P1 decision loop without
changing existing planning rows. Goals, signals, recommendations, decisions,
verified action results, and brief runs are separate records so recommendation
approval cannot be confused with task completion. Apply it to an empty database
and a restored staging backup before release. A pre-version-21 image can be used
only before these tables receive writes; after that point rollback requires the
verified pre-migration backup rather than dropping decision history.

Migration `0022_work_brief_refresh.sql` makes one active signal map to at most
one recommendation. This prevents repeated home refreshes from recreating an
already handled suggestion. The index is additive; rollback before writes may
use the previous image, while rollback after recommendation writes uses the
verified pre-migration backup.

Migration `0023_typed_webhook_destinations.sql` limits newly managed webhook
connections to Google Chat and Discord while preserving existing generic rows
as read-only legacy data. New destination URLs are stored as encrypted secret
material and delivery rows retain an encrypted snapshot for retry safety. Apply
it to an empty database and a restored staging backup, then verify that existing
legacy deliveries can still drain and `jimin_schema_metadata.schema_version =
23`. Rollback after typed webhook writes requires the verified pre-migration
backup because ciphertext cannot be reconstructed by the previous image.

Migration `0024_retire_generic_webhooks.sql` permanently deletes the unused
generic webhook configurations and their delivery history. It then removes the
plaintext destination and authorization-header columns and constrains every
remaining webhook to Google Chat or Discord with an encrypted destination.
Apply it to an empty database and a restored staging backup, confirm that no
generic rows remain, and verify `jimin_schema_metadata.schema_version = 24`.
Rollback requires the verified pre-migration backup because deleted generic
webhook data cannot be reconstructed.

Migration `0025_agent_webhook_action_audit.sql` extends the existing Agent
action audit allowlists with `send_webhook_message`. It does not rewrite jobs,
messages, webhook configuration, or delivery history. Apply it to an empty
database and a restored version-24 backup, then execute one Agent-requested
webhook message and verify that the job, ordered action audit, and queued
delivery commit together with `jimin_schema_metadata.schema_version = 25`.
Before version-25 writes begin, rollback may use the previous image after
restoring the two version-24 check constraints on a disposable copy. After a
version-25 audit row is written, use the verified pre-migration backup rather
than downgrading in place.

Migration `0028_google_chat_mention_directory.sql` adds an editable Google Chat
name-to-user directory to typed webhook configurations and copies that directory
to every queued delivery. This keeps a retry's mention rendering immutable even
if the webhook settings change later. Apply it to an empty database and a
restored version-27 backup, then verify existing webhooks and deliveries receive
an empty `users` object and `jimin_schema_metadata.schema_version = 28`. The new
columns are additive, but after mention-aware deliveries are written rollback
must use the verified pre-migration backup so the original delivery rendering is
not lost.

Migration `0029_project_google_chat_inflow.sql` keeps the owner's personal
Calendar credential separate from multiple company Google Chat identities. It
adds project-owned Chat sources, a deduplicated inflow inbox, owner-scoped
promote/dismiss decisions, and encrypted refresh-token storage. Apply it to an
empty database and a restored version-28 backup, then verify that a repeated
provider message creates one inflow item and that
`jimin_schema_metadata.schema_version = 29`. Rollback after a company account,
source, or inflow item is written requires the verified pre-migration backup;
dropping the tables would also discard encrypted credentials and decision
history.

Migration `0031_google_chat_inflow_completion.sql` adds durable completion
delivery state to the selected Google Chat inflow item when a conversation is
promoted. The source message reaction and one idempotent thread reply can be
retried independently without rolling back the task or its webhook delivery.
Apply it to an empty database and a restored version-30 backup, then verify
that legacy promoted rows remain untouched, a new promotion queues exactly one
completion delivery, and `jimin_schema_metadata.schema_version = 31`.
Rollback after a completion delivery is requested requires the verified
pre-migration backup so provider delivery history is not discarded.

Migration `0032_task_hierarchy.sql` adds an optional parent relationship for
one-level task decomposition. Apply it to an empty database and a restored
version-31 backup, then verify existing tasks remain root tasks and
`jimin_schema_metadata.schema_version = 32`. The service only accepts a parent
owned by the same user and project, rejects deeper nesting, and prevents a child
deadline from extending beyond its parent deadline. Rollback after child tasks
are created requires the verified pre-migration backup so their hierarchy is
not silently flattened.

Migration `0034_priority_brief_notifications.sql` allows only high-priority
assistant briefs to join the existing durable push queue. Apply it to an empty
database and a restored version-33 backup, then verify existing task and
schedule deliveries remain valid, one pending urgency-2 brief queues only once
per active device and `jimin_schema_metadata.schema_version = 34`. Rollback
before a brief delivery is written may restore the previous item-type
constraint; after that point use the verified pre-migration backup so the
delivery audit is not discarded.

Migration `0035_project_operating_modes.sql` separates projects with a defined
finish line from continuously operated projects. Existing projects default to
completion mode so their current progress remains unchanged until the owner
chooses operation mode. Apply it to an empty database and a restored version-34
backup, then verify the new constraints and
`jimin_schema_metadata.schema_version = 35`. Rollback after a project mode is
changed requires the verified pre-migration backup so the owner's management
choice is not lost.

Migration `0039_conversation_surfaces.sql` marks one active conversation per
owner as the cross-device home assistant context. Existing installations choose
the most recently used active conversation during migration. Apply it to an
empty database and a restored version-38 backup, then verify that creating a new
home conversation archives the previous home context and
`jimin_schema_metadata.schema_version = 39`. Rollback requires the verified
pre-migration backup after clients begin relying on the durable home marker.

Migration `0040_google_chat_task_completion.sql` records an idempotent Google
Chat thread reply for every completion cycle of a task promoted from Chat.
Apply it to an empty database and a restored version-39 backup, then verify a
task completion queues one reply, retrying does not duplicate it, restoring the
task cancels an unsent reply, and
`jimin_schema_metadata.schema_version = 40`. Rollback requires the verified
pre-migration backup after a completion reply has been requested.

Migration `0042_android_device_signals.sql` adds owner- and device-scoped
Android signal health plus a 90-day private store for missed-call metadata.
Apply it to an empty database and a restored version-41 backup, then verify
that only an active Android device can upload, replaying the same provider call
ID is idempotent, another owner cannot read the rows, and
`jimin_schema_metadata.schema_version = 42`. The API and agent must not log
caller names or phone numbers. Rollback after call data is uploaded requires
the verified pre-migration backup so private device history is not silently
discarded.

Migration `0044_gmail_multi_account_workspaces.sql` separates Gmail credentials
from the single Calendar connection and assigns every Gmail account, sync
cursor, and message metadata row to an owner-scoped personal or company
workspace. Apply it to an empty database and a restored version-43 backup.
Before release, compare Gmail account, sync-state, and message counts before and
after the migration; confirm legacy Calendar-backed Gmail metadata is retained
under the personal workspace with reauthorization required; and verify Calendar
and Google Chat credentials are unchanged. Then connect one personal and one
company Gmail account, confirm cross-workspace reads are rejected, and verify
`jimin_schema_metadata.schema_version = 44`. The migration is forward-only.
After a Gmail account is authorized or synchronized, rollback requires the
verified pre-migration backup because the previous image cannot interpret the
workspace-scoped encrypted credentials or cache rows.

Migration `0046_gmail_history_cursor.sql` adds one server-only Gmail History
cursor to each account/workspace sync state. Existing accounts intentionally
start with a null cursor and establish a fresh provider baseline before using
incremental History synchronization. Apply it to an empty database and a
restored version-45 backup, then verify personal and company accounts advance
independently, a stale expected cursor cannot commit messages, reconnecting
preserves the cursor, and `jimin_schema_metadata.schema_version = 46`. The
migration is additive, but after a History cursor advances, rollback requires
the verified pre-migration backup so an older image cannot silently resume from
an unrelated inbox watermark.

Migration `0047_gmail_inflow_attention.sql` orders Gmail assistant candidates
by the latest source activity instead of their first-seen time. Existing rows
start at their latest stored update time; a later message on a dismissed,
deferred, or promoted thread returns that thread to review without removing its
linked task. Apply it to an empty database and a restored version-46 backup,
then verify that an older thread with a new reply moves to the first page and
keyset pagination remains duplicate-free. Confirm
`jimin_schema_metadata.schema_version = 47`. The migration is additive, but
rollback after new replies are ingested requires the verified pre-migration
backup so the previous image does not silently hide recent thread activity.

Rollback uses the previous image together with a verified database restore. Do not edit an applied migration; add a new compatible migration instead.

Migration `0048_google_chat_follow_up_attention.sql` lets a reply on an
already-promoted Google Chat thread return to pending attention while retaining
the existing task link. Apply it to an empty database and a restored version-47
backup, then verify that promoted threads accept a new pending reply with the
same `promoted_task_id` and that fresh pending candidates still have no task
link. Confirm `jimin_schema_metadata.schema_version = 48`.

Rollback uses the previous image together with a verified database restore.
Rows containing pending or dismissed follow-up attention must be handled before
restoring the older promotion-state constraint, so rollback should restore the
verified pre-migration backup rather than mutate those links in place.

Migration `0049_inflow_reference_documents.sql` stores up to four bounded,
read-only source snapshots alongside each Google Chat inflow analysis. Apply it
to an empty database and a restored version-48 backup, then verify existing
analyses receive an empty JSON array, an ITSM-enriched analysis persists only
validated HTTPS references, and `jimin_schema_metadata.schema_version = 49`.
The migration is additive. After enriched analyses are written, rollback must
use the verified pre-migration backup because the older worker cannot preserve
the evidence used to produce its task summary.

Migration `0050_task_assignment_public_details.sql` stores the reviewed public
assignment projection separately from editable task notes and immutable inflow
evidence. Apply it to an empty database and a restored version-49 backup, then
verify promoted tasks persist only bounded summary, action item, completion
criterion, and reference-link arrays and that
`jimin_schema_metadata.schema_version = 50`. Existing tasks remain valid
without a projection and use their explicitly public notes as the notification
summary. Rollback uses the previous image together with a verified version-49
backup after new task assignment projections have been written.

Migration `0051_project_itsm_connections.sql` replaces deployment-maintained
Google Chat source UUID allowlists with an owner- and project-scoped ITSM
connection. The table stores only connection metadata; the trusted origin and
read-only token remain deployment secrets mounted only into the agent. Each
connection records a non-secret positive decimal ITSM project identifier, and
the agent rejects issue content whose `issue.project.id` does not match it.
Apply it to an empty database and a restored version-50 backup, verify existing
projects and inflow analyses are unchanged, and confirm
`jimin_schema_metadata.schema_version = 51`. After project connection rows are
written, rollback uses the verified version-50 backup so an older worker cannot
silently ignore the owner's enrichment boundary.

Migration `0052_automatic_project_itsm_binding.sql` makes the non-secret
upstream project identifier optional at connection time and adds a bounded
candidate identifier/name pair. A newly connected local project starts
unbound. The agent may store one candidate after an exact trusted-origin issue
lookup, but redacts the issue title and original content from AI analysis until
the owner confirms that candidate with the current connection version. The
public API exposes only the confirmation status and bounded candidate name,
never either upstream identifier. Existing version-51 identifiers remain
confirmed and continue to reject mismatched issue content. Apply it to an empty
database and a restored version-51 backup, verify existing identifiers are
preserved, new connections start without a candidate, and candidate
confirmation clears the candidate columns while preserving the confirmed
boundary. Confirm `jimin_schema_metadata.schema_version = 52`. After candidate
or confirmed state is written, rollback uses the verified version-51 backup so
an older worker cannot silently ignore the owner-confirmation boundary.

Migration `0053_schedule_context_and_attention_sources.sql` attaches optional
owner-scoped project and task context to manual schedules, persists actionable
Google Chat and Gmail inflow counts in weekly report snapshots, and extends the
durable push queue with analyzed inflow sources. Apply it to an empty database
and a restored version-52 backup. Verify a task-only schedule inherits the
task's project, mismatched or cross-owner links are rejected, legacy schedule
updates preserve links, explicit null links clear them, existing weekly
snapshots read zero source counts, and unchanged inflow revisions enqueue no
duplicate device delivery. Confirm
`jimin_schema_metadata.schema_version = 53`. After linked schedules or inflow
deliveries are written, rollback uses the verified version-52 backup because an
older image cannot preserve that context or delivery idempotency boundary.

Migration `0054_agent_recommendation_actions.sql` lets the authenticated
assistant record recommendation approval, rejection, and defer actions in the
same audited transaction as its final response. Apply it to an empty database
and a restored version-53 backup. Verify direct and assistant decisions both
honor owner scope, optimistic versions, and idempotent mutation IDs; a safe
review approval reaches `executed`, while actions that need a separate domain
executor remain `approved` or `executing` in the active decision inbox. Confirm
`jimin_schema_metadata.schema_version = 54`. After recommendation action audits
are written, rollback uses the verified version-53 backup because the previous
schema rejects the new action types and cannot preserve their execution audit.
Migration `0055_report_documents.sql` stores first-class, owner-scoped project
weekly reports separately from conversations. Each report keeps an immutable
version history, a draft/finalized status, and bounded structured evidence so a
user can review or correct a report without changing the underlying work data.
Apply it to an empty database and a restored version-54 backup, then verify a
project report can be created, revised with an optimistic version, finalized,
and read only by its owner and project scope. Confirm
`jimin_schema_metadata.schema_version = 55`. The migration is additive; after
reports are written, rollback uses the schema-54 compatibility image because
older binaries do not understand report documents.

Migration `0059_holiday_calendar.sql` adds shared, month-covered Korean holiday
dates. It does not modify tasks or existing schedule definitions; omitted
`skipHolidays` remains false. Apply to an empty database and a restored schema-58
backup, and verify version 59, empty-month coverage, atomic refresh, primary and
follow-up exclusions, no delivery on unavailable/stale data, and explicit manual
override idempotency. Dry-run by restoring a backup into an isolated database and
running the migrator; never use the production database as a test fixture.
Before rollback, pause holiday-aware rules and stop workers. Disabling rules alone
does not make the old API compatible: its definition parser rejects the added
field even on disabled rules, and its schema guard expects version 58. Use a
schema-59-compatible image, or restore a verified schema-58 backup into a separate
database and account for writes since that backup before switching traffic. Never
downgrade schema metadata in place or drop cache tables to bypass compatibility
checks. These additive tables remain when using the compatibility image.

The API reads `JIMIN_HOLIDAY_SERVICE_KEY_FILE` (absolute mounted secret path) or
`JIMIN_HOLIDAY_SERVICE_KEY`, never both. Use the decoded service key issued for
the Korea Astronomy and Space Science Institute special-day API. No key is sent
to clients. The worker checks every five minutes and refreshes each month at
most daily, retaining the last valid result for seven days during provider
outages. A missing key or missing/stale month prevents holiday-aware activation
and automatic delivery; saving a disabled draft is still allowed. Holidays are
judged by the scheduled date in Asia/Seoul, including substitute holidays in the
official dataset. Company-specific days off are not included in this version.

Migration `0060_task_workflow.sql` adds `not_started`, `in_progress`, and
`waiting` metadata without changing the existing open/completed/cancelled
lifecycle. Waiting requires a nonempty reason of at most 1,000 characters;
other states clear that reason. Existing tasks default to `not_started`.
Migration `0061_inflow_change_reviews.sql` records owner-scoped approvals of an
existing task's notes/deadline, its prior values, and the source analysis
revision. The unique analysis/revision receipt prevents duplicate approval;
the task mutation, approval receipt, source review, and delivery outbox commit
together. Expected schema version is 61.

Before deployment, restore the schema-58 production backup into a separate
database and run 0059–0061 there. A transaction-only rehearsal must roll back
to version 58 with no new columns/tables; an applied rehearsal must retain old
tasks, schedules, owners, and delivery history. Development evidence includes
fresh-schema tests, a schema-55-to-61 upgrade with legacy scheduled data, and a
schema-58 transaction rollback. It is not a substitute for a restored
production-backup rehearsal. After new workflow/approval writes, stop workers
and use a schema-61-compatible image or a verified backup restore with an
explicit post-backup-write reconciliation plan. Never drop approval records or
downgrade the schema metadata in place.

Migration `0062_reviewed_assignment_content.sql` adds a nullable, bounded
`reviewed_content` snapshot to the task's public assignment details. The
promotion API accepts optional `assignmentContent`: a provided value is the
explicitly approved external description, including an intentionally empty
string. Omission retains the legacy structured AI projection; existing rows
remain NULL and are not backfilled from potentially private task notes.
Assignment webhooks and source-thread replies render the same snapshot, while
ordinary task note edits do not modify it. Explicit source-change approval may
update an already-reviewed snapshot. The existing webhook payload keys remain
unchanged; `notes` holds the reviewed public description and stale AI action or
completion fields are omitted from that projection.

Expected schema version is now 62. Deploy the API/migrator before clients that
send `assignmentContent`; older APIs reject unknown request fields. Rehearse
61→62 using a restored backup in an isolated database. The development rehearsal
applied 62 inside a transaction and verified rollback to version 61 with the
new column absent, then applied 62 and checked its nullable/10,000-character
constraint. Fresh-schema PostgreSQL regressions also passed. This does not
replace a production-backup restore. After reviewed snapshots are written, use
a schema-62-compatible rollback image or a verified schema-61 backup with
post-backup-write reconciliation. Never drop reviewed descriptions or downgrade
metadata in production to bypass the schema guard. Already sent messages and
existing immutable outbox payloads are not silently rewritten.

## 0063 — ITSM task date and completion synchronization

Current expected schema version is 63. `0063_itsm_task_sync.sql` adds explicit
task-to-ticket links (including an opt-out) and one durable, leased lane per
canonical upstream issue URL. It does not backfill or modify historical tickets.
Promotion accepts optional `itsmIssueUrl` and `skipItsmSync` (default false);
selection is restricted to successfully fetched ITSM evidence. Multiple verified
tickets require an explicit selection or opt-out in the updated UI. Older
clients still register the task/Chat result but do not guess an ambiguous ticket
for synchronization. Historical tasks can acquire
a link on their next mutation only when verified evidence identifies one ticket.
Arbitrary task titles/notes and failed lookups are not write destinations.

The agent reuses the existing mounted secret; only `due_date` and `status_id`
can be written. Task mutations, links and queue revisions commit atomically.
The worker rechecks the lease/version immediately before writes, reads back
remote values, retries transient failures at most five times, and publishes
owner-scoped `itsm_issue_sync` change-feed receipts for home refresh. A new
mutation invalidates the old snapshot without losing the newer queue request.
Expired lease acknowledgements are fenced by revision, worker and attempt.

Rehearsal: in an isolated schema-62 database, apply 63 inside a transaction,
verify metadata 63, roll back and verify 62 plus absence of both new tables;
then apply 63 and verify an empty queue. This rehearsal passed in development,
as did fresh-schema/behavior regressions. A restored production-backup rehearsal
is still a deployment gate, not replaced by fresh test databases.

Deployment order: stop old workers, back up and rehearse the production restore,
apply 63, switch to schema-63-compatible API and agent images, then release the
updated clients. Verify actual company completion status selection before a
controlled ticket test; ambiguous cases need `JIMIN_ITSM_COMPLETION_STATUS_ID`.
On rollback, stop writes and use a schema-63-compatible image or a verified
schema-62 restore with post-backup-write reconciliation. Never drop links/jobs
or change metadata to bypass guards. A database restore does not undo Redmine
updates: reconcile those separately against the upstream issue history. Do not
blindly replay succeeded jobs or reinterpret completion as ticket reopening.

## 0067 — Redmine start date on first assignment

`0067_itsm_assignment_start_date.sql` adds a nullable assignment date and a
verified-write flag to the existing ITSM sync lane. Existing lanes are not
requeued or backfilled. Creating a linked task with an assignee, or assigning an
open unassigned linked task, records the first assignment date in `Asia/Seoul`
in the same transaction. Multiple tasks for the same ticket reuse the recorded
date. Edits and reassignment do not move it. Once Redmine confirms the date, later
syncs do not write it again, including retries for an unrelated assignee error.

The worker sends `start_date` when it can coexist with the effective due date.
When the due date is earlier it remains unchanged and the start date can be
retried on a later eligible task update. If Redmine rejects the new field, the
worker tries the existing deadline/status changes without it and keeps the
unreflected start date available for recovery. No client or public API schema
change is required.

For release, rehearse 66→67 against an isolated restored backup, then deploy the
API/migrator and agent built for schema 67. Restore a verified backup or use a
schema-67-compatible rollback build; do not downgrade metadata to bypass
readiness. Database rollback does not undo dates already changed in Redmine.

## 0068 — Source quotes for incoming assignment drafts

Adds a nullable `assignment_evidence` JSON object to the existing analysis
snapshot. Existing rows are not rewritten or requeued. Quotes are persisted with
the same source revision as the analysis. The migration creates no tasks and
does not call Chat or ITSM. Rehearse 67→68 on an isolated restored backup before
releasing schema-68 API and agent images. Roll back with a compatible build or
an approved backup and write reconciliation, not by lowering schema metadata.

## 0069 — Urgent production bug evidence

Adds nullable `urgent_bug_evidence` to the same revisioned analysis. The UI
receives it only for a current new request with both source excerpts. Previously
analyzed rows remain unchanged until the normal analysis flow runs again. No
tasks, notifications, or source-system mutations are generated by this migration.
Rehearse 68→69 on an isolated copy. Roll back with a schema-compatible build or
an approved backup and write reconciliation; do not edit applied migration metadata.

## 0070 — Owner-approved deadline follow-up

Allows a new assignment-thread outbox kind and a terminal skipped state only for
obsolete follow-ups. Adds a GIN index on scheduled-run task IDs for suppression.
No backfill, change of task status, or automatic messages. Rehearse on an isolated
database before release; for large run histories assess index-build lock time.
Roll back with a schema-compatible binary or a verified backup and reconcile
messages already delivered externally. Do not reset schema metadata.
