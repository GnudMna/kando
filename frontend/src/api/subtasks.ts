import type { DbSubtask, Subtask } from "@kando/types";
import { API_URL, apiClient } from "./client.js";

/**
 * サブタスクを作成する。
 * @param task_id - 親タスク ID
 * @param content - サブタスク内容
 * @returns 作成したサブタスク
 */
export const createSubtask = (
  task_id: number,
  content: string,
): Promise<Subtask> =>
  apiClient.request<Subtask>(
    `${API_URL}/subtasks`,
    apiClient.json("POST", { task_id, content }),
  );

/**
 * サブタスクの内容・開始日・期限・完了状態を更新する。指定したキーだけを変更する。
 * @param id - サブタスク ID
 * @param patch - 更新内容。`start_date: null` / `due_date: null` で解除する
 * @returns 更新後のサブタスク(チェックリストは含まない)
 */
export const updateSubtask = (
  id: number,
  patch: {
    content?: string;
    start_date?: string | null;
    due_date?: string | null;
    completed?: boolean;
  },
): Promise<DbSubtask> =>
  apiClient.request<DbSubtask>(
    `${API_URL}/subtasks/${id}`,
    apiClient.json("PUT", patch),
  );

/**
 * サブタスクを削除する(配下のチェックリストも CASCADE で削除される)。
 * @param id - サブタスク ID
 */
export const deleteSubtask = (id: number): Promise<void> =>
  apiClient.request<void>(`${API_URL}/subtasks/${id}`, { method: "DELETE" });
