import type { DateRange, DbSubtask } from "../types.js";
import type { Queryable } from "./rowsRepository.js";

/** サブタスクの返却列。`start_date` / `due_date` は Date 変換を避けて `YYYY-MM-DD` 文字列で返す。 */
const SUBTASK_RETURNING_COLUMNS =
  "id, task_id, content, start_date::text AS start_date, due_date::text AS due_date, completed, position";

/** サブタスク更新で変更できる項目。指定したキーだけを更新する。 */
export interface SubtaskPatch {
  content?: string;
  start_date?: string | null;
  due_date?: string | null;
  completed?: boolean;
  position?: number;
}

export const SUBTASK_POSITION_INCREMENT = 1000;

/**
 * サブタスクを新規作成する。表示順は親タスク配下の末尾に採番する(呼び出し元が親タスクをロック済みであること)。
 * @param client - クエリ実行クライアント
 * @param taskId - 親タスク ID
 * @param content - サブタスク本文
 * @param dates - 開始日と期限日
 * @param completed - 完了済みフラグ
 * @returns 作成されたサブタスクレコード
 */
export async function insertSubtask(
  client: Queryable,
  taskId: number,
  content: string,
  dates: DateRange,
  completed: boolean,
): Promise<DbSubtask> {
  const result = await client.query<DbSubtask>(
    `INSERT INTO subtasks (task_id, content, start_date, due_date, completed, position)
     SELECT $1, $2, $3, $4, $5, COALESCE(MAX(position), 0) + ${SUBTASK_POSITION_INCREMENT}
     FROM subtasks WHERE task_id = $1
     RETURNING ${SUBTASK_RETURNING_COLUMNS}`,
    [taskId, content, dates.start_date, dates.due_date, completed],
  );
  return result.rows[0];
}

/**
 * サブタスクの本文・開始日・期限・完了状態・表示順を更新する。`patch` に含まれるキーだけを変更する。
 * @param client - クエリ実行クライアント
 * @param id - 更新対象サブタスク ID
 * @param patch - 更新内容。1 つ以上のキーを含むこと
 * @param userId - 操作ユーザー ID
 * @returns 更新後サブタスク。対象なしは `null`
 */
export async function updateSubtaskFields(
  client: Queryable,
  id: number,
  patch: SubtaskPatch,
  userId: number,
): Promise<DbSubtask | null> {
  const updates: string[] = [];
  const values: unknown[] = [];
  if (patch.content !== undefined) {
    values.push(patch.content);
    updates.push(`content = $${values.length}`);
  }
  // start_date / due_date: null(解除)と未指定を区別するため、キーの有無で判定する
  if (Object.prototype.hasOwnProperty.call(patch, "start_date")) {
    values.push(patch.start_date ?? null);
    updates.push(`start_date = $${values.length}`);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "due_date")) {
    values.push(patch.due_date ?? null);
    updates.push(`due_date = $${values.length}`);
  }
  if (patch.completed !== undefined) {
    values.push(patch.completed);
    updates.push(`completed = $${values.length}`);
  }
  if (patch.position !== undefined) {
    values.push(patch.position);
    updates.push(`position = $${values.length}`);
  }
  if (updates.length === 0) {
    throw new Error("updateSubtaskFields requires at least one field");
  }
  values.push(id, userId);
  const result = await client.query<DbSubtask>(
    `UPDATE subtasks SET ${updates.join(", ")}
     WHERE id = $${values.length - 1} AND task_id IN (
       SELECT t.id FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $${values.length})
     ) RETURNING ${SUBTASK_RETURNING_COLUMNS}`,
    values,
  );
  return result.rows[0] ?? null;
}

/**
 * サブタスクを削除する。
 * @param client - クエリ実行クライアント
 * @param id - 削除対象サブタスク ID
 * @param userId - 操作ユーザー ID
 * @returns 削除件数
 */
export async function deleteSubtask(
  client: Queryable,
  id: number,
  userId: number,
): Promise<number> {
  const result = await client.query(
    `DELETE FROM subtasks WHERE id = $1 AND task_id IN (
       SELECT t.id FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $2)
     )`,
    [id, userId],
  );
  return result.rowCount ?? 0;
}
