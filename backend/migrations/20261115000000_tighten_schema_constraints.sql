-- Up Migration

-- 親に紐付かない孤児レコードは参照不能なので、NOT NULL 化の前に削除する
DELETE FROM tasks WHERE column_id IS NULL;
DELETE FROM columns WHERE row_id IS NULL;
UPDATE checklist_items SET completed = false WHERE completed IS NULL;

ALTER TABLE columns ALTER COLUMN row_id SET NOT NULL;
ALTER TABLE tasks ALTER COLUMN column_id SET NOT NULL;
ALTER TABLE checklist_items ALTER COLUMN completed SET NOT NULL;

-- Down Migration

ALTER TABLE checklist_items ALTER COLUMN completed DROP NOT NULL;
ALTER TABLE tasks ALTER COLUMN column_id DROP NOT NULL;
ALTER TABLE columns ALTER COLUMN row_id DROP NOT NULL;
