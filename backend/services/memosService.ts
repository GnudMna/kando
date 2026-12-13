import { pool } from "../db.js";
import { ConflictError, NotFoundError } from "../errors.js";
import {
  deleteMemo as deleteMemoQuery,
  fetchMemoWithTasks,
  fetchMemosWithTasks,
  insertMemo,
  linkMemoTask,
  unlinkMemoTask,
  updateMemo as updateMemoQuery,
  type MemoSummaryWithTasks,
  type MemoWithTasks,
} from "../repositories/memosRepository.js";
import {
  verifyMemoOwnedByUser,
  verifyTaskOwnedByUser,
} from "../repositories/ownershipRepository.js";
import { withTransaction } from "../transaction.js";

/**
 * ユーザーのメモ一覧を取得する(本文は含まない)。
 * @param userId - 操作ユーザー ID
 * @returns 関連タスク付きメモ概要配列
 */
export async function listMemos(
  userId: number,
): Promise<MemoSummaryWithTasks[]> {
  return fetchMemosWithTasks(pool, userId);
}

/**
 * メモ1件を本文付きで取得する。
 * @param id - メモ ID
 * @param userId - 操作ユーザー ID
 * @returns 関連タスク付きメモ
 * @throws NotFoundError メモが見つからない場合
 */
export async function getMemo(
  id: number,
  userId: number,
): Promise<MemoWithTasks> {
  const memo = await fetchMemoWithTasks(pool, id, userId);
  if (!memo) {
    throw new NotFoundError("Memo not found");
  }
  return memo;
}

/**
 * メモを新規作成する。
 * @param userId - 所有者ユーザー ID
 * @param title - タイトル
 * @param content - 本文
 * @returns 作成されたメモ(関連タスクは空)
 */
export async function createMemo(
  userId: number,
  title: string,
  content: string,
): Promise<MemoWithTasks> {
  const memo = await insertMemo(pool, userId, title, content);
  return { ...memo, tasks: [] };
}

/**
 * メモを更新する。
 * @param id - 更新対象メモ ID
 * @param userId - 操作ユーザー ID
 * @param title - 新しいタイトル
 * @param content - 新しい本文
 * @param revision - クライアントが読み込んだ改訂番号
 * @returns 更新後メモ
 * @throws NotFoundError メモが見つからない場合
 * @throws ConflictError 改訂番号が現在値と一致しない場合
 */
export async function updateMemo(
  id: number,
  userId: number,
  title: string | undefined,
  content: string | undefined,
  revision: number,
): Promise<MemoWithTasks> {
  // 更新と取得を同一トランザクションにし、返す revision を自分の更新直後の値に確定させる
  return withTransaction(async (client) => {
    const updated = await updateMemoQuery(
      client,
      id,
      userId,
      title,
      content,
      revision,
    );
    if (updated === 0) {
      // 更新 0 件は「対象なし」と「別の更新が先に入った」のどちらか
      if (await verifyMemoOwnedByUser(client, id, userId)) {
        throw new ConflictError(
          "他の変更が先に保存されています。開き直してから保存してください。",
        );
      }
      throw new NotFoundError("Memo not found");
    }
    const memo = await fetchMemoWithTasks(client, id, userId);
    if (!memo) {
      throw new NotFoundError("Memo not found");
    }
    return memo;
  });
}

/**
 * メモを削除する。
 * @param id - 削除対象メモ ID
 * @param userId - 操作ユーザー ID
 * @throws NotFoundError メモが見つからない場合
 */
export async function deleteMemo(id: number, userId: number): Promise<void> {
  const deleted = await deleteMemoQuery(pool, id, userId);
  if (deleted === 0) {
    throw new NotFoundError("Memo not found");
  }
}

/**
 * タスクとメモを関連付ける。
 * @param memoId - メモ ID
 * @param taskId - タスク ID
 * @param userId - 操作ユーザー ID
 * @returns 更新後メモ
 * @throws NotFoundError メモまたはタスクが見つからない場合
 */
export async function linkTaskToMemo(
  memoId: number,
  taskId: number,
  userId: number,
): Promise<MemoWithTasks> {
  // 確認から INSERT までの間にメモ・タスクが削除されて FK 違反(500)にならないよう、
  // 行ロックを取ったまま同一トランザクションで関連付ける。
  return withTransaction(async (client) => {
    const lockOptions = { forUpdate: true };
    if (!(await verifyMemoOwnedByUser(client, memoId, userId, lockOptions))) {
      throw new NotFoundError("Memo not found");
    }
    if (!(await verifyTaskOwnedByUser(client, taskId, userId, lockOptions))) {
      throw new NotFoundError("Task not found");
    }
    await linkMemoTask(client, taskId, memoId);
    const memo = await fetchMemoWithTasks(client, memoId, userId);
    if (!memo) {
      throw new NotFoundError("Memo not found");
    }
    return memo;
  });
}

/**
 * タスクとメモの関連付けを解除する。
 * @param memoId - メモ ID
 * @param taskId - タスク ID
 * @param userId - 操作ユーザー ID
 * @returns 更新後メモ
 * @throws NotFoundError メモが見つからない場合
 */
export async function unlinkTaskFromMemo(
  memoId: number,
  taskId: number,
  userId: number,
): Promise<MemoWithTasks> {
  if (!(await verifyMemoOwnedByUser(pool, memoId, userId))) {
    throw new NotFoundError("Memo not found");
  }
  await unlinkMemoTask(pool, taskId, memoId);
  const memo = await fetchMemoWithTasks(pool, memoId, userId);
  if (!memo) {
    throw new NotFoundError("Memo not found");
  }
  return memo;
}
