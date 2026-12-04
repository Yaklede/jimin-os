-- Evidence is independent of the task priority and optional for earlier analyses.
ALTER TABLE project_inflow_analyses
    ADD COLUMN urgent_bug_evidence JSONB
    CHECK (jsonb_typeof(urgent_bug_evidence) = 'object');
