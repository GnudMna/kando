-- Up Migration

-- 管理者フラグ。管理者だけがユーザーの作成・削除・パスワード再設定・管理者権限の変更をできる。
-- これまでは初回セットアップで作った 1 人だけが使っていたため、既存の最初のユーザーを管理者にする
ALTER TABLE users
  ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT false;

UPDATE users SET is_admin = true
WHERE id = (SELECT MIN(id) FROM users);

-- 行 (プロジェクト) を共有するメンバー。所有者は rows.user_id で表し、ここには入れない
CREATE TABLE row_members (
  row_id     INTEGER NOT NULL REFERENCES rows(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (row_id, user_id)
);

CREATE INDEX idx_row_members_user_id ON row_members (user_id, row_id);

-- 行にアクセスできるユーザー (所有者とメンバー)。
-- 所有権チェックは `r.id IN (SELECT row_id FROM row_access WHERE user_id = $n)` で書く
CREATE VIEW row_access AS
  SELECT id AS row_id, user_id FROM rows WHERE user_id IS NOT NULL
  UNION ALL
  SELECT row_id, user_id FROM row_members;

-- メモの共有フラグ。true のメモは、紐付いたタスクの行のメンバーも閲覧・編集できる
ALTER TABLE memos
  ADD COLUMN shared BOOLEAN NOT NULL DEFAULT false;

-- Down Migration

ALTER TABLE memos DROP COLUMN IF EXISTS shared;
DROP VIEW IF EXISTS row_access;
DROP TABLE IF EXISTS row_members;
ALTER TABLE users DROP COLUMN IF EXISTS is_admin;
