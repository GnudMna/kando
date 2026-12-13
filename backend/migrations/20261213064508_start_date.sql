-- Up Migration

ALTER TABLE tasks ADD COLUMN start_date DATE;
ALTER TABLE subtasks ADD COLUMN start_date DATE;

-- ガントチャートの期間が逆転しないよう、開始日と期限日が両方ある場合は開始日 <= 期限日を保証する
ALTER TABLE tasks ADD CONSTRAINT tasks_start_date_before_due_date
  CHECK (start_date IS NULL OR due_date IS NULL OR start_date <= due_date);
ALTER TABLE subtasks ADD CONSTRAINT subtasks_start_date_before_due_date
  CHECK (start_date IS NULL OR due_date IS NULL OR start_date <= due_date);

-- Down Migration

ALTER TABLE subtasks DROP CONSTRAINT subtasks_start_date_before_due_date;
ALTER TABLE tasks DROP CONSTRAINT tasks_start_date_before_due_date;
ALTER TABLE subtasks DROP COLUMN start_date;
ALTER TABLE tasks DROP COLUMN start_date;
