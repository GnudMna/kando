-- Up Migration

-- 行の共有メンバーの権限。view: 閲覧のみ、comment: 閲覧とコメントの投稿、edit: 行の中身の編集
ALTER TABLE row_members
  ADD COLUMN permission TEXT NOT NULL DEFAULT 'view'
    CONSTRAINT row_members_permission_check
    CHECK (permission IN ('view', 'comment', 'edit'));

-- 既存のメンバーは、これまでどおり編集できるようにする
UPDATE row_members SET permission = 'edit';

-- 権限の判定もこのビューで行う。所有者は常に edit
CREATE OR REPLACE VIEW row_access AS
  SELECT id AS row_id, user_id, 'edit'::text AS permission FROM rows WHERE user_id IS NOT NULL
  UNION ALL
  SELECT row_id, user_id, permission FROM row_members;

-- Down Migration

DROP VIEW IF EXISTS row_access;
CREATE VIEW row_access AS
  SELECT id AS row_id, user_id FROM rows WHERE user_id IS NOT NULL
  UNION ALL
  SELECT row_id, user_id FROM row_members;
ALTER TABLE row_members DROP COLUMN IF EXISTS permission;
