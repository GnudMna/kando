import type { RowPermission } from "@kando/types";
import type { TaskComment } from "../types.js";
import type { Queryable } from "./rowsRepository.js";

export const COMMENT_POSITION_INCREMENT = 1000;

/** 更新系の `RETURNING` で返す列。投稿者名を含める。 */
const COMMENT_RETURNING_COLUMNS = `*,
  (SELECT u.username FROM users u WHERE u.id = task_comments.user_id) AS author_name`;

/** コメントの操作可否の判定に使う情報。 */
export interface CommentAccess {
  /** 投稿者のユーザー ID。不明なら `null` */
  author_id: number | null;
  /** 操作ユーザーの行に対する権限 */
  permission: RowPermission;
  /** 操作ユーザーが行の所有者かどうか */
  is_row_owner: boolean;
}

/**
 * コメントの投稿者と、操作ユーザーの行に対する権限を取得する。
 * @param client - クエリ実行クライアント
 * @param id - コメント ID
 * @param userId - 操作ユーザー ID
 * @returns 判定に使う情報。行にアクセスできないか対象がない場合は `null`
 */
export async function findCommentAccess(
  client: Queryable,
  id: number,
  userId: number,
): Promise<CommentAccess | null> {
  const result = await client.query<CommentAccess>(
    `SELECT tc.user_id AS author_id, ra.permission,
       COALESCE(r.user_id = $2, false) AS is_row_owner
     FROM task_comments tc
     JOIN tasks t ON t.id = tc.task_id
     JOIN columns c ON c.id = t.column_id
     JOIN rows r ON r.id = c.row_id
     JOIN row_access ra ON ra.row_id = r.id AND ra.user_id = $2
     WHERE tc.id = $1`,
    [id, userId],
  );
  return result.rows[0] ?? null;
}

/** タスク内の既存コメント。 */
export interface ExistingComment {
  id: number;
  user_id: number | null;
  content: string;
}

/**
 * タスク配下の既存コメントをロックして取得する。
 * @param client - トランザクション中のクライアント
 * @param taskId - 親タスク ID
 * @returns 既存コメント
 */
export async function lockTaskComments(
  client: Queryable,
  taskId: number,
): Promise<ExistingComment[]> {
  const result = await client.query<ExistingComment>(
    "SELECT id, user_id, content FROM task_comments WHERE task_id = $1 FOR UPDATE",
    [taskId],
  );
  return result.rows;
}

/**
 * ユーザーがタスクのある行の所有者かを返す。
 * @param client - クエリ実行クライアント
 * @param taskId - タスク ID
 * @param userId - ユーザー ID
 * @returns 所有者なら `true`
 */
export async function isTaskRowOwner(
  client: Queryable,
  taskId: number,
  userId: number,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM tasks t
     JOIN columns c ON c.id = t.column_id
     JOIN rows r ON r.id = c.row_id
     WHERE t.id = $1 AND r.user_id = $2`,
    [taskId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * タスク配下の次のコメント position を取得する。
 * @param client - クエリ実行クライアント
 * @param taskId - 親タスク ID
 * @returns 次に採番する position 値
 */
export async function nextCommentPosition(
  client: Queryable,
  taskId: number,
): Promise<number> {
  const result = await client.query<{ next_position: number }>(
    `SELECT COALESCE(MAX(position), 0) + ${COMMENT_POSITION_INCREMENT} AS next_position FROM task_comments WHERE task_id = $1`,
    [taskId],
  );
  return result.rows[0]?.next_position ?? COMMENT_POSITION_INCREMENT;
}

/**
 * タスクコメントを新規作成する。
 * @param client - クエリ実行クライアント
 * @param taskId - 親タスク ID
 * @param content - コメント本文
 * @param position - 表示順
 * @param userId - 投稿者のユーザー ID
 * @returns 作成されたコメント
 */
export async function insertTaskComment(
  client: Queryable,
  taskId: number,
  content: string,
  position: number,
  userId: number,
): Promise<TaskComment> {
  const result = await client.query<TaskComment>(
    `INSERT INTO task_comments (task_id, content, position, user_id) VALUES ($1, $2, $3, $4) RETURNING ${COMMENT_RETURNING_COLUMNS}`,
    [taskId, content, position, userId],
  );
  return result.rows[0];
}

/** タスクコメントの部分更新フィールド。 */
export type TaskCommentPatch = {
  content?: string;
  position?: number;
};

/**
 * タスクコメントを部分更新する。
 * @param client - クエリ実行クライアント
 * @param id - 更新対象 ID
 * @param patch - 更新フィールド
 * @param userId - 操作ユーザー ID
 * @returns 更新後コメント。対象なしは `null`
 */
export async function updateTaskComment(
  client: Queryable,
  id: number,
  patch: TaskCommentPatch,
  userId: number,
): Promise<TaskComment | null> {
  const fields: string[] = [];
  const vals: unknown[] = [];
  let idx = 1;

  if (patch.content !== undefined) {
    fields.push(`content = $${idx++}`);
    vals.push(patch.content);
  }
  if (patch.position !== undefined) {
    fields.push(`position = $${idx++}`);
    vals.push(patch.position);
  }

  vals.push(id);
  vals.push(userId);

  const result = await client.query<TaskComment>(
    `UPDATE task_comments SET ${fields.join(", ")} WHERE id = $${idx}
     AND task_id IN (
       SELECT t.id FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $${idx + 1})
     ) RETURNING ${COMMENT_RETURNING_COLUMNS}`,
    vals,
  );
  return result.rows[0] ?? null;
}

/**
 * タスクコメントを削除する。
 * @param client - クエリ実行クライアント
 * @param id - 削除対象 ID
 * @param userId - 操作ユーザー ID
 * @returns 削除件数
 */
export async function deleteTaskComment(
  client: Queryable,
  id: number,
  userId: number,
): Promise<number> {
  const result = await client.query(
    `DELETE FROM task_comments WHERE id = $1
     AND task_id IN (
       SELECT t.id FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $2)
     )`,
    [id, userId],
  );
  return result.rowCount ?? 0;
}
