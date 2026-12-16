import { assertNotForbidden } from "./rowPermission.js";
import type { MemoPermission } from "@kando/types";
import { pool } from "../db.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors.js";
import {
  deleteMemo as deleteMemoQuery,
  fetchMemoWithTasks,
  fetchMemosWithTasks,
  insertMemo,
  linkMemoTask,
  unlinkMemoTask,
  updateMemo as updateMemoQuery,
  updateMemoShared,
  type MemoSummaryWithTasks,
  type MemoWithTasks,
} from "../repositories/memosRepository.js";
import {
  verifyMemoAccessibleByUser,
  verifyMemoOwnedByUser,
  verifyTaskOwnedByUser,
} from "../repositories/ownershipRepository.js";
import { withTransaction } from "../transaction.js";
import type { Queryable } from "../repositories/rowsRepository.js";

/**
 * 管理権限が必要なメモの操作の前に、権限を確かめる。
 * @param client - クエリ実行クライアント
 * @param memoId - メモ ID
 * @param userId - 操作ユーザー ID
 * @param options.forUpdate - `true` のときメモを `FOR UPDATE` でロックする
 * @throws NotFoundError メモがない、またはアクセスできない場合
 * @throws ForbiddenError 共有されたメモだが管理権限がない場合
 */
async function assertMemoManager(
  client: Queryable,
  memoId: number,
  userId: number,
  options?: { forUpdate?: boolean },
): Promise<void> {
  if (
    await verifyMemoAccessibleByUser(client, memoId, userId, "manage", options)
  ) {
    return;
  }
  if (await verifyMemoAccessibleByUser(client, memoId, userId)) {
    throw new ForbiddenError(
      "この操作はメモの作成者と、管理権限を持つユーザーだけが行えます",
    );
  }
  throw new NotFoundError("Memo not found");
}

/**
 * タスクとの関連付けを変える前に、メモの作成者であることを確かめ、メモの行をロックする。
 * 関連付けはメモを見られる人を決めるため、管理権限を持つ共有先にも許可しない。
 * @param client - クエリ実行クライアント
 * @param memoId - メモ ID
 * @param userId - 操作ユーザー ID
 * @throws NotFoundError メモがない、またはアクセスできない場合
 * @throws ForbiddenError 共有されたメモだが作成者でない場合
 */
async function assertMemoOwnerForUpdate(
  client: Queryable,
  memoId: number,
  userId: number,
): Promise<void> {
  if (
    await verifyMemoOwnedByUser(client, memoId, userId, { forUpdate: true })
  ) {
    return;
  }
  if (await verifyMemoAccessibleByUser(client, memoId, userId)) {
    throw new ForbiddenError("関連タスクを変更できるのはメモの作成者だけです");
  }
  throw new NotFoundError("Memo not found");
}

/**
 * ユーザーが見られるメモ (自分のメモと共有されたメモ) の一覧を取得する(本文は含まない)。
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
  const created = await fetchMemoWithTasks(pool, memo.id, userId);
  if (!created) {
    throw new NotFoundError("Memo not found");
  }
  return created;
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
 * @throws ForbiddenError 閲覧のみの権限の場合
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
      // 更新 0 件は「対象なし」「権限なし」「別の更新が先に入った」のいずれか
      if (await verifyMemoAccessibleByUser(client, id, userId, "edit")) {
        throw new ConflictError(
          "他の変更が先に保存されています。開き直してから保存してください。",
        );
      }
      if (await verifyMemoAccessibleByUser(client, id, userId)) {
        throw new ForbiddenError("このメモは閲覧のみのため、編集できません");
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
 * メモを削除する。作成者と、管理権限を持つ共有先のユーザーが削除できる。
 * @param id - 削除対象メモ ID
 * @param userId - 操作ユーザー ID
 * @throws NotFoundError メモが見つからない場合
 * @throws ForbiddenError 管理権限がない場合
 */
export async function deleteMemo(id: number, userId: number): Promise<void> {
  const deleted = await deleteMemoQuery(pool, id, userId);
  if (deleted === 0) {
    await assertMemoManager(pool, id, userId);
    throw new NotFoundError("Memo not found");
  }
}

/**
 * メモの共有設定を変える。作成者と、管理権限を持つ共有先のユーザーが変えられる。
 * @param id - メモ ID
 * @param userId - 操作ユーザー ID
 * @param shared - 共有するか
 * @param permission - 共有相手の権限。未指定時は変更しない
 * @returns 更新後メモ。変更で操作ユーザーがアクセスできなくなる場合も返す
 * @throws NotFoundError メモが見つからない場合
 * @throws ForbiddenError 管理権限がない場合
 */
export async function setMemoShared(
  id: number,
  userId: number,
  shared: boolean,
  permission?: MemoPermission,
): Promise<MemoWithTasks> {
  return withTransaction(async (client) => {
    await assertMemoManager(client, id, userId, { forUpdate: true });
    // 共有を解除すると操作ユーザーが読めなくなることがあるため、変更前に取得する
    const memo = await fetchMemoWithTasks(client, id, userId);
    if (
      !memo ||
      (await updateMemoShared(client, id, userId, shared, permission)) === 0
    ) {
      throw new NotFoundError("Memo not found");
    }
    return {
      ...memo,
      shared,
      shared_permission: permission ?? memo.shared_permission,
    };
  });
}

/**
 * タスクとメモを関連付ける。メモの作成者だけが関連付けられる。
 * @param memoId - メモ ID
 * @param taskId - タスク ID
 * @param userId - 操作ユーザー ID
 * @returns 更新後メモ
 * @throws NotFoundError メモまたはタスクが見つからない場合
 * @throws ForbiddenError メモの作成者でない、またはタスクの編集権限がない場合
 */
export async function linkTaskToMemo(
  memoId: number,
  taskId: number,
  userId: number,
): Promise<MemoWithTasks> {
  // 確認から INSERT までの間にメモ・タスクが削除されて FK 違反(500)にならないよう、
  // 行ロックを取ったまま同一トランザクションで関連付ける。
  return withTransaction(async (client) => {
    await assertMemoOwnerForUpdate(client, memoId, userId);
    const taskOptions = { forUpdate: true, permission: "edit" as const };
    if (!(await verifyTaskOwnedByUser(client, taskId, userId, taskOptions))) {
      await assertNotForbidden(client, "task", taskId, userId);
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
 * タスクとメモの関連付けを解除する。メモの作成者だけが解除できる。
 * @param memoId - メモ ID
 * @param taskId - タスク ID
 * @param userId - 操作ユーザー ID
 * @returns 更新後メモ
 * @throws NotFoundError メモが見つからない場合
 * @throws ForbiddenError メモの作成者でない場合
 */
export async function unlinkTaskFromMemo(
  memoId: number,
  taskId: number,
  userId: number,
): Promise<MemoWithTasks> {
  // 確認から取得までの間にメモが削除されて、解除後の取得が 404 にならないよう、
  // メモの行ロックを取ったまま同一トランザクションで解除する。
  return withTransaction(async (client) => {
    await assertMemoOwnerForUpdate(client, memoId, userId);
    await unlinkMemoTask(client, taskId, memoId);
    const memo = await fetchMemoWithTasks(client, memoId, userId);
    if (!memo) {
      throw new NotFoundError("Memo not found");
    }
    return memo;
  });
}
