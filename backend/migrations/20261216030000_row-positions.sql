-- Up Migration

-- 利用者ごとの行の並び順。行がない利用者には rows.position を使う
CREATE TABLE row_positions (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  row_id   INTEGER NOT NULL REFERENCES rows(id) ON DELETE CASCADE,
  position DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, row_id)
);

-- 行の削除時の CASCADE 用
CREATE INDEX idx_row_positions_row_id ON row_positions (row_id);

-- Down Migration

DROP TABLE IF EXISTS row_positions;
