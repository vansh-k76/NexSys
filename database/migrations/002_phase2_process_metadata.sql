-- NexSys Phase 2 Migration: Process Execution Metadata

ALTER TABLE processes ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'HOST_SUPERVISOR';
ALTER TABLE processes ADD COLUMN duration_ms INTEGER DEFAULT 0;
ALTER TABLE processes ADD COLUMN details_json TEXT NOT NULL DEFAULT '{}';

