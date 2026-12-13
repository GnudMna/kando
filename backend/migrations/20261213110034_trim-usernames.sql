-- Up Migration

-- ログイン・登録でユーザー名の前後の空白を除くようにしたため、
-- 空白付きで登録済みのユーザーがログインできなくなるのを防ぐ。
-- 除く文字は JS の String.prototype.trim() に合わせる
-- (空白・タブ・改行・NBSP・全角スペース・BOM など。SQL の btrim は半角スペースしか除かない)。
-- 空白を除いた名前が別ユーザーと重複する場合は、一意制約違反で失敗させず、その行を変更しない。
-- 空白を除くと同じ名前になる未整形の行が複数あるときは、id が最小の行だけを更新する。
WITH trimmed AS (
  SELECT
    id,
    regexp_replace(
      username,
      '^[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$',
      '',
      'g'
    ) AS name
  FROM users
),
candidates AS (
  SELECT DISTINCT ON (t.name) t.id, t.name
  FROM trimmed t
  JOIN users u ON u.id = t.id
  WHERE u.username <> t.name
    AND t.name <> ''
    AND NOT EXISTS (
      SELECT 1 FROM users o
      WHERE o.id <> t.id AND o.username = t.name
    )
  ORDER BY t.name, t.id
)
UPDATE users u
SET username = c.name
FROM candidates c
WHERE u.id = c.id;

-- Down Migration

-- 元の空白は復元できないため、何もしない
SELECT 1;
