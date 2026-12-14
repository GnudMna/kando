-- Up Migration

-- ユーザー名の大文字小文字を区別しないようにする。
-- Admin と admin が別ユーザーとして共存できると、共有相手を取り違えやすいため。
-- 既存のユーザー名は書き換えない。小文字にすると同じになる組があるときは、
-- どのユーザーを残すか自動では決められないので、該当のユーザー名を示して失敗させる。
-- その場合は、該当ユーザーのどちらかを管理画面で削除する (または名前を変える) か、
-- users.username を直接更新してから、もう一度マイグレーションを実行する。
DO $$
DECLARE
  collisions text;
BEGIN
  SELECT string_agg(names, E'\n')
  INTO collisions
  FROM (
    SELECT format(
      '  %s',
      string_agg(format('%L (id=%s)', username, id), ', ' ORDER BY id)
    ) AS names
    FROM users
    GROUP BY lower(username)
    HAVING COUNT(*) > 1
  ) c;

  IF collisions IS NOT NULL THEN
    RAISE EXCEPTION E'大文字小文字だけが異なるユーザー名があります。どちらかを削除するか名前を変えてから再実行してください:\n%', collisions;
  END IF;
END
$$;

CREATE UNIQUE INDEX idx_users_username_lower ON users (lower(username));

-- Down Migration

DROP INDEX idx_users_username_lower;
