-- Up Migration

-- 端末(ログイン)ごとにセッションを持ち、ログアウトでは該当の 1 件だけを失効させる。
-- JWT の jti がこの id に対応する
CREATE TABLE user_sessions (
  id         UUID PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id);
CREATE INDEX idx_user_sessions_expires_at ON user_sessions (expires_at);

-- ユーザー単位の世代管理はセッション単位に置き換わる。
-- 導入前に発行した JWT は jti を持たないため、デプロイ後は再ログインが必要になる
ALTER TABLE users DROP COLUMN token_version;

-- Down Migration

ALTER TABLE users
  ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;

DROP TABLE IF EXISTS user_sessions;
