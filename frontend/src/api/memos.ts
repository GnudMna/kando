import type { Memo, MemoPermission, MemoSummary } from "@kando/types";
import { API_URL, apiClient } from "./client.js";

export type { Memo, MemoPermission, MemoSummary } from "@kando/types";

/**
 * メモ一覧を取得する(本文は含まない)。
 * @returns 認証ユーザーのメモ概要配列
 */
export const fetchMemos = (): Promise<MemoSummary[]> =>
  apiClient.request<MemoSummary[]>(`${API_URL}/memos`);

/**
 * メモ1件を本文付きで取得する。
 * @param id - メモ ID
 * @returns メモ
 */
export const fetchMemo = (id: number): Promise<Memo> =>
  apiClient.request<Memo>(`${API_URL}/memos/${id}`);

/**
 * メモを作成する。
 * @param title - メモタイトル
 * @param content - メモ内容
 * @returns 作成したメモ
 */
export const createMemo = (title: string, content: string): Promise<Memo> =>
  apiClient.request<Memo>(
    `${API_URL}/memos`,
    apiClient.json("POST", { title, content }),
  );

/**
 * メモのタイトル・内容を部分更新する。
 * @param id - メモ ID
 * @param patch - 更新フィールドと、読み込み時点の `revision`(現在値と違うと 409)
 * @param options - `keepalive: true` でページ離脱後もリクエストを継続させる(ボディ 64KB まで)
 * @returns 更新後のメモ
 */
export const updateMemo = (
  id: number,
  patch: { title?: string; content?: string; revision: number },
  options?: { keepalive?: boolean },
): Promise<Memo> =>
  apiClient.request<Memo>(`${API_URL}/memos/${id}`, {
    ...apiClient.json("PUT", patch),
    keepalive: options?.keepalive,
  });

/**
 * メモを削除する。
 * @param id - メモ ID
 */
export const deleteMemo = (id: number): Promise<void> =>
  apiClient.request<void>(`${API_URL}/memos/${id}`, { method: "DELETE" });

/**
 * メモにタスクを関連付ける。
 * @param memoId - メモ ID
 * @param taskId - 関連付けるタスク ID
 * @returns 関連付け後のメモ
 */
export const linkMemoTask = (memoId: number, taskId: number): Promise<Memo> =>
  apiClient.request<Memo>(
    `${API_URL}/memos/${memoId}/tasks`,
    apiClient.json("POST", { task_id: taskId }),
  );

/**
 * メモとタスクの関連付けを解除する。
 * @param memoId - メモ ID
 * @param taskId - 解除するタスク ID
 * @returns 解除後のメモ
 */
export const unlinkMemoTask = (memoId: number, taskId: number): Promise<Memo> =>
  apiClient.request<Memo>(`${API_URL}/memos/${memoId}/tasks/${taskId}`, {
    method: "DELETE",
  });

/**
 * メモの共有設定を変える (作成者と管理権限を持つユーザー)。`revision` は進まない。
 * @param id - メモ ID
 * @param shared - 共有するか
 * @param permission - 共有相手の権限。未指定時は変更しない
 * @returns 更新後のメモ
 */
export const setMemoShared = (
  id: number,
  shared: boolean,
  permission?: MemoPermission,
): Promise<Memo> =>
  apiClient.request<Memo>(
    `${API_URL}/memos/${id}/shared`,
    apiClient.json("PUT", { shared, shared_permission: permission }),
  );
