-- Up Migration

ALTER TABLE memos
  ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

-- Down Migration

ALTER TABLE memos DROP COLUMN IF EXISTS revision;
