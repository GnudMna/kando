-- Up Migration

ALTER TABLE subtasks ADD COLUMN position FLOAT NOT NULL DEFAULT 0;

-- 既存のサブタスクは、これまでの表示順(ID 昇順)を保ったまま 1000 刻みで採番する
UPDATE subtasks s
SET position = ranked.rn * 1000
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY id) AS rn
  FROM subtasks
) ranked
WHERE s.id = ranked.id;

DROP INDEX idx_subtasks_task_id_id;
CREATE INDEX idx_subtasks_task_id_position ON subtasks (task_id, position, id);

-- Down Migration

DROP INDEX idx_subtasks_task_id_position;
CREATE INDEX idx_subtasks_task_id_id ON subtasks (task_id, id);
ALTER TABLE subtasks DROP COLUMN position;
