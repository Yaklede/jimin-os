-- Existing tickets keep their dates until a new assignment is recorded.
ALTER TABLE itsm_issue_sync_jobs
    ADD COLUMN assignment_start_on DATE,
    ADD COLUMN start_date_reflected BOOLEAN NOT NULL DEFAULT FALSE,
    ADD CHECK (NOT start_date_reflected OR assignment_start_on IS NOT NULL);

UPDATE jimin_schema_metadata SET schema_version=67 WHERE singleton=TRUE;
