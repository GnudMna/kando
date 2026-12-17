-- Up Migration

-- 共有メモの共有相手の権限。view: 閲覧のみ、edit: タイトル・本文の編集、manage: 編集に加えて削除・共有設定・関連タスクの変更
ALTER TABLE memos
  ADD COLUMN shared_permission TEXT NOT NULL DEFAULT 'view'
    CONSTRAINT memos_shared_permission_check
    CHECK (shared_permission IN ('view', 'edit', 'manage'));

-- 既に共有中のメモは、これまでどおり共有相手が編集できるようにする
UPDATE memos SET shared_permission = 'edit' WHERE shared;

-- Down Migration

ALTER TABLE memos DROP COLUMN IF EXISTS shared_permission;
