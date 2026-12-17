-- Up Migration

-- コメントの投稿者。これより前のコメントと、削除されたユーザーのコメントは NULL (投稿者不明)
ALTER TABLE task_comments
  ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX idx_task_comments_user_id ON task_comments (user_id);

-- Down Migration

DROP INDEX IF EXISTS idx_task_comments_user_id;
ALTER TABLE task_comments DROP COLUMN IF EXISTS user_id;
