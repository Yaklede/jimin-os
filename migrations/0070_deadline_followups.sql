-- Follow-up approval uses the existing transactional outbox, unique per task/version/kind.
ALTER TABLE task_chat_deliveries DROP CONSTRAINT task_chat_deliveries_kind_check;
ALTER TABLE task_chat_deliveries ADD CONSTRAINT task_chat_deliveries_kind_check
  CHECK (kind IN ('assignment','completion','deadline_followup'));
CREATE INDEX scheduled_work_run_task_ids_idx ON scheduled_work_runs USING gin (task_ids);
ALTER TABLE webhook_deliveries DROP CONSTRAINT webhook_deliveries_status_check;
ALTER TABLE webhook_deliveries ADD CONSTRAINT webhook_deliveries_status_check CHECK (
  status IN ('queued','sending','retry_wait','delivered','failed') OR
  (status='skipped' AND event_type='task.deadline_followup')
);
UPDATE jimin_schema_metadata SET schema_version = 70 WHERE singleton = TRUE;
