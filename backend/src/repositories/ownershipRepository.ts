import type { MemoPermission, RowPermission } from "@kando/types";
import { accessibleRowIds } from "./rowAccess.js";
import { memoAccessCondition } from "./memosRepository.js";
import type { Queryable } from "./rowsRepository.js";

/**
 * タスクが指定ユーザーに属するか確認する。
 * @param client - クエリ実行クライアント
 * @param taskId - 確認対象タスク ID
 * @param userId - 操作ユーザー ID
 * @param options.permission - 要求する行の権限 (既定は `view`)
 * @param options.forUpdate - `true` のとき、タスク行だけを `FOR UPDATE OF t` でロックする(カラム・ロウの行はロックしない)
 * @returns 所有している場合は `true`
 */
export async function verifyTaskOwnedByUser(
  client: Queryable,
  taskId: number,
  userId: number,
  options?: { forUpdate?: boolean; permission?: RowPermission },
): Promise<boolean> {
  const lock = options?.forUpdate ? " FOR UPDATE OF t" : "";
  const result = await client.query<{ id: number }>(
    `SELECT t.id FROM tasks t
     JOIN columns c ON c.id = t.column_id
     JOIN rows r ON r.id = c.row_id
     WHERE t.id = $1 AND r.id IN (${accessibleRowIds("$2", options?.permission)})${lock}`,
    [taskId, userId],
  );
  return !!result.rows[0];
}

/**
 * 子要素の親タスクを所有確認のうえ `FOR UPDATE` でロックし、その ID を返す。
 * @param client - クエリ実行クライアント
 * @param parentTaskIdSql - 親タスク ID を返す、`$1` を子要素 ID とする副問い合わせ
 * @param childId - 子要素 ID
 * @param userId - 操作ユーザー ID
 * @param permission - 要求する行の権限
 * @returns 親タスク ID。子要素が存在しない、または権限がない場合は `null`
 */
async function lockOwnedParentTask(
  client: Queryable,
  parentTaskIdSql: string,
  childId: number,
  userId: number,
  permission: RowPermission,
): Promise<number | null> {
  const result = await client.query<{ id: number }>(
    `SELECT t.id FROM tasks t
     JOIN columns c ON c.id = t.column_id
     JOIN rows r ON r.id = c.row_id
     WHERE t.id = (${parentTaskIdSql}) AND r.id IN (${accessibleRowIds("$2", permission)})
     FOR UPDATE OF t`,
    [childId, userId],
  );
  return result.rows[0]?.id ?? null;
}

/**
 * サブタスクの親タスクをロックして ID を返す。
 * @param client - クエリ実行クライアント
 * @param subtaskId - サブタスク ID
 * @param userId - 操作ユーザー ID
 * @returns 親タスク ID。対象なしは `null`
 */
export function lockTaskOfSubtask(
  client: Queryable,
  subtaskId: number,
  userId: number,
): Promise<number | null> {
  return lockOwnedParentTask(
    client,
    "SELECT s.task_id FROM subtasks s WHERE s.id = $1",
    subtaskId,
    userId,
    "edit",
  );
}

/**
 * チェックリスト項目の親タスク(サブタスク配下ならその親タスク)をロックして ID を返す。
 * @param client - クエリ実行クライアント
 * @param itemId - チェックリスト項目 ID
 * @param userId - 操作ユーザー ID
 * @returns 親タスク ID。対象なしは `null`
 */
export function lockTaskOfChecklistItem(
  client: Queryable,
  itemId: number,
  userId: number,
): Promise<number | null> {
  return lockOwnedParentTask(
    client,
    `SELECT COALESCE(ci.task_id, s.task_id)
     FROM checklist_items ci
     LEFT JOIN subtasks s ON s.id = ci.subtask_id
     WHERE ci.id = $1`,
    itemId,
    userId,
    "edit",
  );
}

/**
 * タスクコメントの親タスクをロックして ID を返す。
 * @param client - クエリ実行クライアント
 * @param commentId - コメント ID
 * @param userId - 操作ユーザー ID
 * @returns 親タスク ID。対象なしは `null`
 */
export function lockTaskOfComment(
  client: Queryable,
  commentId: number,
  userId: number,
): Promise<number | null> {
  return lockOwnedParentTask(
    client,
    "SELECT tc.task_id FROM task_comments tc WHERE tc.id = $1",
    commentId,
    userId,
    "comment",
  );
}

/**
 * メモにユーザーが指定の権限でアクセスできるか (所有者か、共有メモで紐付いたタスクの行のメンバーで
 * 共有権限が足りるか) を確認する。
 * @param client - クエリ実行クライアント
 * @param memoId - 確認対象メモ ID
 * @param userId - 操作ユーザー ID
 * @param permission - 要求する権限
 * @param options.forUpdate - `true` のとき `FOR UPDATE` でメモの行をロックする
 * @returns アクセスできる場合は `true`
 */
export async function verifyMemoAccessibleByUser(
  client: Queryable,
  memoId: number,
  userId: number,
  permission: MemoPermission = "view",
  options?: { forUpdate?: boolean },
): Promise<boolean> {
  const lock = options?.forUpdate ? " FOR UPDATE" : "";
  const result = await client.query(
    `SELECT m.id FROM memos m WHERE m.id = $1 AND ${memoAccessCondition("$2", permission)}${lock}`,
    [memoId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * ユーザーがメモの作成者かを確認する。
 * @param client - クエリ実行クライアント
 * @param memoId - 確認対象メモ ID
 * @param userId - 操作ユーザー ID
 * @param options.forUpdate - `true` のとき `FOR UPDATE` でメモの行をロックする
 * @returns 作成者の場合は `true`
 */
export async function verifyMemoOwnedByUser(
  client: Queryable,
  memoId: number,
  userId: number,
  options?: { forUpdate?: boolean },
): Promise<boolean> {
  const lock = options?.forUpdate ? " FOR UPDATE" : "";
  const result = await client.query(
    `SELECT m.id FROM memos m WHERE m.id = $1 AND m.user_id = $2${lock}`,
    [memoId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}
