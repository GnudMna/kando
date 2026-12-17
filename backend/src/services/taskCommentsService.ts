import { assertNotForbidden } from "./rowPermission.js";
import type { TaskComment } from "../types.js";
import {
  assertCanDeleteComment,
  assertCanEditComment,
  type CommentActor,
} from "./commentPermission.js";
import { ForbiddenError, NotFoundError } from "../errors.js";
import {
  lockTaskOfComment,
  verifyTaskOwnedByUser,
} from "../repositories/ownershipRepository.js";
import { bumpTaskRevision } from "../repositories/tasksRepository.js";
import { withTransaction } from "../transaction.js";
import {
  type TaskCommentPatch,
  deleteTaskComment as deleteTaskCommentQuery,
  findCommentAccess,
  insertTaskComment,
  nextCommentPosition,
  updateTaskComment as updateTaskCommentQuery,
} from "../repositories/taskCommentsRepository.js";
import type { Queryable } from "../repositories/rowsRepository.js";

/**
 * コメントの親タスクをロックし、投稿者と操作ユーザーの情報を返す。
 * @param client - トランザクション中のクライアント
 * @param id - コメント ID
 * @param userId - 操作ユーザー ID
 * @returns 親タスク ID・投稿者・操作ユーザー
 * @throws ForbiddenError コメントは見られるが投稿の権限がない場合
 * @throws NotFoundError コメントが見つからない場合
 */
async function lockComment(
  client: Queryable,
  id: number,
  userId: number,
): Promise<{
  taskId: number;
  authorId: number | null;
  actor: CommentActor;
}> {
  const taskId = await lockTaskOfComment(client, id, userId);
  const access =
    taskId === null ? null : await findCommentAccess(client, id, userId);
  if (taskId === null || access === null) {
    await assertNotForbidden(client, "comment", id, userId, "comment");
    throw new NotFoundError("Comment not found");
  }
  return {
    taskId,
    authorId: access.author_id,
    actor: {
      userId,
      permission: access.permission,
      isRowOwner: access.is_row_owner,
    },
  };
}

/**
 * タスクコメントを新規作成する。親タスクの `revision` も進める。
 * @param taskId - 親タスク ID
 * @param content - コメント本文
 * @param userId - 操作ユーザー ID
 * @returns 作成されたコメント
 * @throws NotFoundError 親タスクが見つからない場合
 */
export async function createTaskComment(
  taskId: number,
  content: string,
  userId: number,
): Promise<TaskComment> {
  return withTransaction(async (client) => {
    if (
      !(await verifyTaskOwnedByUser(client, taskId, userId, {
        forUpdate: true,
        permission: "comment",
      }))
    ) {
      await assertNotForbidden(client, "task", taskId, userId, "comment");
      throw new NotFoundError("Task not found");
    }
    const position = await nextCommentPosition(client, taskId);
    const comment = await insertTaskComment(
      client,
      taskId,
      content.trim(),
      position,
      userId,
    );
    await bumpTaskRevision(client, taskId);
    return comment;
  });
}

/**
 * タスクコメントを部分更新する。親タスクの `revision` も進める。
 * @param id - 更新対象 ID
 * @param patch - 更新フィールド
 * @param userId - 操作ユーザー ID
 * @returns 更新後コメント
 * @throws NotFoundError コメントが見つからない場合
 * @throws ForbiddenError 他人のコメントの本文、または権限なしで並び順を変えようとした場合
 */
export async function updateTaskComment(
  id: number,
  patch: TaskCommentPatch,
  userId: number,
): Promise<TaskComment> {
  return withTransaction(async (client) => {
    const { taskId, authorId, actor } = await lockComment(client, id, userId);
    if (patch.content !== undefined) assertCanEditComment(authorId, actor);
    // 並び順はタスクの中身なので、行を編集できるユーザーだけが変えられる
    if (patch.position !== undefined && actor.permission !== "edit") {
      throw new ForbiddenError("この行でこの操作を行う権限がありません");
    }
    const normalizedPatch =
      patch.content === undefined
        ? patch
        : { ...patch, content: patch.content.trim() };
    const comment = await updateTaskCommentQuery(
      client,
      id,
      normalizedPatch,
      userId,
    );
    if (!comment) {
      throw new NotFoundError("Comment not found");
    }
    await bumpTaskRevision(client, taskId);
    return comment;
  });
}

/**
 * タスクコメントを削除する。親タスクの `revision` も進める。
 * @param id - 削除対象 ID
 * @param userId - 操作ユーザー ID
 * @returns `true`: 削除成功
 * @throws NotFoundError コメントが見つからない場合
 * @throws ForbiddenError 削除する権限がない場合
 */
export async function deleteTaskComment(
  id: number,
  userId: number,
): Promise<boolean> {
  return withTransaction(async (client) => {
    const { taskId, authorId, actor } = await lockComment(client, id, userId);
    assertCanDeleteComment(authorId, actor);
    const deleted = await deleteTaskCommentQuery(client, id, userId);
    if (deleted === 0) {
      throw new NotFoundError("Comment not found");
    }
    await bumpTaskRevision(client, taskId);
    return true;
  });
}
