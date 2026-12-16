import { assertNotForbidden } from "./rowPermission.js";
import type { DateRange, DbSubtask } from "../types.js";
import { NotFoundError } from "../errors.js";
import {
  lockTaskOfSubtask,
  verifyTaskOwnedByUser,
} from "../repositories/ownershipRepository.js";
import { bumpTaskRevision } from "../repositories/tasksRepository.js";
import { withTransaction } from "../transaction.js";
import {
  deleteSubtask as deleteSubtaskQuery,
  insertSubtask,
  updateSubtaskFields,
  type SubtaskPatch,
} from "../repositories/subtasksRepository.js";

/**
 * サブタスクを新規作成する。親タスクの `revision` も進める。
 * @param taskId - 親タスク ID
 * @param content - サブタスク本文
 * @param dates - 開始日と期限日
 * @param completed - 完了済みフラグ
 * @param userId - 操作ユーザー ID
 * @returns 作成されたサブタスク(チェックリストは空)
 * @throws NotFoundError 親タスクが見つからない場合
 */
export async function createSubtask(
  taskId: number,
  content: string,
  dates: DateRange,
  completed: boolean,
  userId: number,
): Promise<DbSubtask & { checklists: [] }> {
  return withTransaction(async (client) => {
    if (
      !(await verifyTaskOwnedByUser(client, taskId, userId, {
        forUpdate: true,
        permission: "edit",
      }))
    ) {
      await assertNotForbidden(client, "task", taskId, userId);
      throw new NotFoundError("Task not found");
    }
    const subtask = await insertSubtask(
      client,
      taskId,
      content.trim(),
      dates,
      completed,
    );
    await bumpTaskRevision(client, taskId);
    return { ...subtask, checklists: [] as [] };
  });
}

/**
 * サブタスクの本文・開始日・期限・完了状態を更新する。親タスクの `revision` も進める。
 * @param id - 更新対象サブタスク ID
 * @param patch - 更新内容(`content` / `start_date` / `due_date` / `completed` / `position`)。含まれるキーだけを変更する
 * @param userId - 操作ユーザー ID
 * @returns 更新後サブタスク
 * @throws NotFoundError サブタスクが見つからない場合
 */
export async function updateSubtask(
  id: number,
  patch: SubtaskPatch,
  userId: number,
): Promise<DbSubtask> {
  return withTransaction(async (client) => {
    const parentTaskId = await lockTaskOfSubtask(client, id, userId);
    if (parentTaskId === null) {
      await assertNotForbidden(client, "subtask", id, userId);
      throw new NotFoundError("Subtask not found");
    }
    const normalizedPatch =
      patch.content === undefined
        ? patch
        : { ...patch, content: patch.content.trim() };
    const subtask = await updateSubtaskFields(
      client,
      id,
      normalizedPatch,
      userId,
    );
    if (!subtask) {
      throw new NotFoundError("Subtask not found");
    }
    await bumpTaskRevision(client, parentTaskId);
    return subtask;
  });
}

/**
 * サブタスクを削除する。親タスクの `revision` も進める。
 * @param id - 削除対象サブタスク ID
 * @param userId - 操作ユーザー ID
 * @returns `true`: 削除成功
 * @throws NotFoundError サブタスクが見つからない場合
 */
export async function deleteSubtask(
  id: number,
  userId: number,
): Promise<boolean> {
  return withTransaction(async (client) => {
    const parentTaskId = await lockTaskOfSubtask(client, id, userId);
    if (parentTaskId === null) {
      await assertNotForbidden(client, "subtask", id, userId);
      throw new NotFoundError("Subtask not found");
    }
    const deleted = await deleteSubtaskQuery(client, id, userId);
    if (deleted === 0) {
      throw new NotFoundError("Subtask not found");
    }
    await bumpTaskRevision(client, parentTaskId);
    return true;
  });
}
