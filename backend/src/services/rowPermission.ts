import { ROW_PERMISSIONS } from "@kando/types/validation";
import type { RowPermission } from "@kando/types";
import { ForbiddenError } from "../errors.js";
import type { ChangeTargetKind } from "../repositories/collaboratorsRepository.js";
import type { Queryable } from "../repositories/rowsRepository.js";

type TargetKind = Exclude<ChangeTargetKind, "memo">;

/** タスク ID を求める条件 (`$1`) から、ユーザー (`$2`) の権限を引く SQL を作る。 */
const taskPermissionSql = (taskCondition: string): string =>
  `SELECT ra.permission FROM tasks t
     JOIN columns c ON c.id = t.column_id
     JOIN row_access ra ON ra.row_id = c.row_id AND ra.user_id = $2
     WHERE t.id ${taskCondition}`;

/** 対象の種類ごとの、ID (`$1`) が属する行に対するユーザー (`$2`) の権限を引く SQL。 */
const PERMISSION_SQL: Record<TargetKind, string> = {
  row: "SELECT permission FROM row_access WHERE row_id = $1 AND user_id = $2",
  column: `SELECT ra.permission FROM columns c
     JOIN row_access ra ON ra.row_id = c.row_id AND ra.user_id = $2
     WHERE c.id = $1`,
  task: taskPermissionSql("= $1"),
  subtask: taskPermissionSql("= (SELECT task_id FROM subtasks WHERE id = $1)"),
  checklistItem: taskPermissionSql(`= (
       SELECT COALESCE(ci.task_id, s.task_id) FROM checklist_items ci
       LEFT JOIN subtasks s ON s.id = ci.subtask_id
       WHERE ci.id = $1)`),
  comment: taskPermissionSql(
    "= (SELECT task_id FROM task_comments WHERE id = $1)",
  ),
};

/**
 * 更新の対象が見つからなかったときに、権限不足が原因なら 403 にする。
 * 対象を見られない・存在しない場合は何もしないので、呼び出し元が 404 を返す。
 * @param client - クエリ実行クライアント
 * @param kind - 対象の種類
 * @param id - 対象の ID
 * @param userId - 操作ユーザー ID
 * @param required - 操作に必要な権限
 * @throws ForbiddenError 対象は見られるが権限が足りない場合
 */
export async function assertNotForbidden(
  client: Queryable,
  kind: TargetKind,
  id: number,
  userId: number,
  required: RowPermission = "edit",
): Promise<void> {
  const result = await client.query<{ permission: RowPermission }>(
    PERMISSION_SQL[kind],
    [id, userId],
  );
  const permission = result.rows[0]?.permission;
  if (
    permission &&
    ROW_PERMISSIONS.indexOf(permission) < ROW_PERMISSIONS.indexOf(required)
  ) {
    throw new ForbiddenError("この行でこの操作を行う権限がありません");
  }
}
