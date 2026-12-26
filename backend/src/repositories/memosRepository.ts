import type { DbMemo, MemoPermission } from "@kando/types";
import type { Queryable } from "./rowsRepository.js";

export type MemoWithTasks = DbMemo & {
  owner_username: string;
  tasks: { id: number; content: string }[];
};

export type MemoSummaryWithTasks = Omit<MemoWithTasks, "content">;

/** 要求する権限ごとの、共有先のユーザーに必要な `shared_permission` の条件 */
const PERMISSION_SQL: Record<MemoPermission, string> = {
  view: "",
  edit: " AND m.shared_permission IN ('edit', 'manage')",
  manage: " AND m.shared_permission = 'manage'",
};

/**
 * メモ `m` にユーザーが指定の権限でアクセスできる条件。所有者か、共有メモで紐付いたタスクの行の
 * メンバーで、メモの共有権限が足りれば真。紐付けを数えるのは所有者もアクセスできる行だけ
 * (所有者が行から外れたら、その行のメンバーへの共有は止まる)。
 * @param userParam - ユーザー ID のプレースホルダー (`$1` など)
 * @param permission - 要求する権限
 * @returns SQL の条件式
 */
export function memoAccessCondition(
  userParam: string,
  permission: MemoPermission = "view",
): string {
  return `(m.user_id = ${userParam} OR (m.shared${PERMISSION_SQL[permission]} AND EXISTS (
    SELECT 1 FROM task_memo_links al
    JOIN tasks lt ON lt.id = al.task_id
    JOIN columns lc ON lc.id = lt.column_id
    WHERE al.memo_id = m.id
      AND lc.row_id IN (SELECT row_id FROM row_access WHERE user_id = ${userParam})
      AND lc.row_id IN (SELECT row_id FROM row_access WHERE user_id = m.user_id)
  )))`;
}

/**
 * 関連タスクの集約と FROM 句。見る人がアクセスできない行のタスクは含めない。
 * @param userParam - 見る人のユーザー ID のプレースホルダー
 * @returns SQL の断片
 */
function memoTasksAgg(userParam: string): string {
  return `ou.username AS owner_username,
  COALESCE(
    JSON_AGG(JSON_BUILD_OBJECT('id', t.id, 'content', t.content)
      ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL),
    '[]'
  ) AS tasks
FROM memos m
JOIN users ou ON ou.id = m.user_id
LEFT JOIN task_memo_links tml ON tml.memo_id = m.id
LEFT JOIN tasks t ON t.id = tml.task_id
  AND t.column_id IN (
    SELECT c.id FROM columns c
    WHERE c.row_id IN (SELECT row_id FROM row_access WHERE user_id = ${userParam})
  )`;
}

/**
 * ユーザーが見られるメモ (自分のメモと、共有されたメモ) の一覧を本文なし・関連タスク付きで取得する。
 * @param client - クエリ実行クライアント
 * @param userId - 操作ユーザー ID
 * @returns 更新日時降順のメモ概要配列
 */
export async function fetchMemosWithTasks(
  client: Queryable,
  userId: number,
): Promise<MemoSummaryWithTasks[]> {
  // 一覧では本文(content)を返さない。本文は個別取得 API で取得する
  const result = await client.query<MemoSummaryWithTasks>(
    `SELECT m.id, m.user_id, m.title, m.revision, m.shared, m.shared_permission, m.created_at, m.updated_at,
       ${memoTasksAgg("$1")}
     WHERE ${memoAccessCondition("$1")}
     GROUP BY m.id, ou.username
     ORDER BY m.updated_at DESC`,
    [userId],
  );
  return result.rows;
}

/**
 * メモ1件を関連タスク付きで取得する。
 * @param client - クエリ実行クライアント
 * @param memoId - 取得対象メモ ID
 * @param userId - 操作ユーザー ID
 * @returns メモ。該当なし・アクセスできない場合は `null`
 */
export async function fetchMemoWithTasks(
  client: Queryable,
  memoId: number,
  userId: number,
): Promise<MemoWithTasks | null> {
  const result = await client.query<MemoWithTasks>(
    `SELECT m.*, ${memoTasksAgg("$2")}
     WHERE m.id = $1 AND ${memoAccessCondition("$2")}
     GROUP BY m.id, ou.username`,
    [memoId, userId],
  );
  return result.rows[0] ?? null;
}

/**
 * メモを新規作成する。
 * @param client - クエリ実行クライアント
 * @param userId - 所有者ユーザー ID
 * @param title - タイトル
 * @param content - 本文
 * @returns 作成されたメモレコード
 */
export async function insertMemo(
  client: Queryable,
  userId: number,
  title: string,
  content: string,
): Promise<DbMemo> {
  const result = await client.query<DbMemo>(
    "INSERT INTO memos (user_id, title, content) VALUES ($1, $2, $3) RETURNING *",
    [userId, title, content],
  );
  return result.rows[0];
}

/**
 * メモを部分更新する。所有者と、編集以上の権限を持つ共有先のユーザーが更新できる。
 * @param client - クエリ実行クライアント
 * @param id - 更新対象メモ ID
 * @param userId - 操作ユーザー ID
 * @param title - 新しいタイトル。未指定時は変更しない
 * @param content - 新しい本文。未指定時は変更しない
 * @param revision - クライアントが読み込んだ改訂番号。現在値と一致するときだけ更新する
 * @returns 更新件数。改訂番号の不一致・対象なしは 0
 */
export async function updateMemo(
  client: Queryable,
  id: number,
  userId: number,
  title: string | undefined,
  content: string | undefined,
  revision: number,
): Promise<number> {
  const result = await client.query(
    `UPDATE memos m
     SET title = COALESCE($1, title),
         content = COALESCE($2, content),
         revision = revision + 1,
         updated_at = NOW()
     WHERE m.id = $3 AND m.revision = $5 AND ${memoAccessCondition("$4", "edit")}`,
    [title ?? null, content ?? null, id, userId, revision],
  );
  return result.rowCount ?? 0;
}

/**
 * メモの共有設定を変える。所有者と、管理権限を持つ共有先のユーザーが変えられる。
 * 改訂番号は進めない (本文の編集と競合させない)。
 * @param client - クエリ実行クライアント
 * @param id - メモ ID
 * @param userId - 操作ユーザー ID
 * @param shared - 共有するか
 * @param permission - 共有相手の権限。未指定時は変更しない
 * @returns 更新件数。対象なし・権限なしは 0
 */
export async function updateMemoShared(
  client: Queryable,
  id: number,
  userId: number,
  shared: boolean,
  permission: MemoPermission | undefined,
): Promise<number> {
  const result = await client.query(
    `UPDATE memos m
     SET shared = $1, shared_permission = COALESCE($2, shared_permission)
     WHERE m.id = $3 AND ${memoAccessCondition("$4", "manage")}`,
    [shared, permission ?? null, id, userId],
  );
  return result.rowCount ?? 0;
}

/**
 * メモを削除する。所有者と、管理権限を持つ共有先のユーザーが削除できる。
 * @param client - クエリ実行クライアント
 * @param id - 削除対象メモ ID
 * @param userId - 操作ユーザー ID
 * @returns 削除件数
 */
export async function deleteMemo(
  client: Queryable,
  id: number,
  userId: number,
): Promise<number> {
  const result = await client.query(
    `DELETE FROM memos m WHERE m.id = $1 AND ${memoAccessCondition("$2", "manage")}`,
    [id, userId],
  );
  return result.rowCount ?? 0;
}

/**
 * タスクとメモの関連付けを追加する(重複は無視)。
 * @param client - クエリ実行クライアント
 * @param taskId - タスク ID
 * @param memoId - メモ ID
 */
export async function linkMemoTask(
  client: Queryable,
  taskId: number,
  memoId: number,
): Promise<void> {
  await client.query(
    "INSERT INTO task_memo_links (task_id, memo_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [taskId, memoId],
  );
}

/**
 * タスクとメモの関連付けを解除する。
 * @param client - クエリ実行クライアント
 * @param taskId - タスク ID
 * @param memoId - メモ ID
 */
export async function unlinkMemoTask(
  client: Queryable,
  taskId: number,
  memoId: number,
): Promise<void> {
  await client.query(
    "DELETE FROM task_memo_links WHERE task_id = $1 AND memo_id = $2",
    [taskId, memoId],
  );
}
