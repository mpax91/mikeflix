-- Link each request / problem report to the MikeOS task created for it, so
-- the task can be closed automatically when the request is handled.
ALTER TABLE fam_requests ADD COLUMN mikeos_task_id TEXT;
ALTER TABLE fam_reports ADD COLUMN mikeos_task_id TEXT;
