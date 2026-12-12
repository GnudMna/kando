-- Up Migration

ALTER TABLE subtasks ADD COLUMN due_date DATE;
ALTER TABLE subtasks ADD COLUMN completed BOOLEAN NOT NULL DEFAULT false;

-- Down Migration

ALTER TABLE subtasks DROP COLUMN completed;
ALTER TABLE subtasks DROP COLUMN due_date;
