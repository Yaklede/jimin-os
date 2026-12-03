-- Historical analyses have no verified evidence and remain readable as-is.
ALTER TABLE project_inflow_analyses
    ADD COLUMN assignment_evidence JSONB
    CHECK (jsonb_typeof(assignment_evidence) = 'object');

UPDATE jimin_schema_metadata SET schema_version=68 WHERE singleton=TRUE;
