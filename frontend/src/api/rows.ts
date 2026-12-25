import type {
  PositionUpdate,
  Row,
  RowMembers,
  RowPermission,
  WithRebalanced,
} from "@kando/types";
import { API_URL, apiClient } from "./client.js";

/**
 * 行を作成する。
 * @param title - 行タイトル
 * @param position - 表示順
 * @returns 作成した行
 */
export const createRow = (title: string, position: number): Promise<Row> =>
  apiClient.request<Row>(
    `${API_URL}/rows`,
    apiClient.json("POST", { title, position }),
  );

/**
 * 行とデフォルト3カラムを一括作成する。
 * @param title - 行タイトル
 * @param position - 表示順
 * @returns デフォルト3カラム付きの行
 */
export const createRowWithDefaultColumns = (
  title: string,
  position: number,
): Promise<Row> =>
  apiClient.request<Row>(
    `${API_URL}/rows/with-default-columns`,
    apiClient.json("POST", { title, position }),
  );

/**
 * 行タイトルを更新する。
 * @param id - 行 ID
 * @param title - 新しいタイトル
 * @returns 更新後の行
 */
export const updateRow = (id: number, title: string): Promise<Row> =>
  apiClient.request<Row>(
    `${API_URL}/rows/${id}`,
    apiClient.json("PUT", { title }),
  );

/**
 * 行を削除する(配下のカラム・タスクも CASCADE で削除される)。
 * @param id - 行 ID
 */
export const deleteRow = (id: number): Promise<void> =>
  apiClient.request<void>(`${API_URL}/rows/${id}`, { method: "DELETE" });

/**
 * 行の所有者と共有メンバーを取得する。
 * @param id - 行 ID
 * @returns 所有者とメンバー
 */
export const fetchRowMembers = (id: number): Promise<RowMembers> =>
  apiClient.request<RowMembers>(`${API_URL}/rows/${id}/members`);

/**
 * ユーザー名を指定して行の共有メンバーを追加する (所有者のみ)。
 * @param id - 行 ID
 * @param username - 追加するユーザー名
 * @returns 追加後の所有者とメンバー
 */
export const addRowMember = (
  id: number,
  username: string,
): Promise<RowMembers> =>
  apiClient.request<RowMembers>(
    `${API_URL}/rows/${id}/members`,
    apiClient.json("POST", { username }),
  );

/**
 * 行の共有メンバーを外す。所有者は誰でも、メンバーは自分だけを外せる。
 * @param id - 行 ID
 * @param userId - 外すユーザーの ID
 */
export const removeRowMember = (id: number, userId: number): Promise<void> =>
  apiClient
    .request<unknown>(`${API_URL}/rows/${id}/members/${userId}`, {
      method: "DELETE",
    })
    .then(() => undefined);

/**
 * 共有メンバーの権限を変える (所有者のみ)。
 * @param id - 行 ID
 * @param userId - 対象のメンバーのユーザー ID
 * @param permission - 新しい権限
 * @returns 変更後の所有者とメンバー
 */
export const updateRowMember = (
  id: number,
  userId: number,
  permission: RowPermission,
): Promise<RowMembers> =>
  apiClient.request<RowMembers>(
    `${API_URL}/rows/${id}/members/${userId}`,
    apiClient.json("PUT", { permission }),
  );

/**
 * 自分から見た行の表示順を更新する。
 * @param id - 行 ID
 * @param position - 新しい表示順
 * @param afterRowId - 直前に来る行 ID。先頭は `null`
 * @returns 移動後の position。position の衝突で振り直しが起きた場合は `rebalanced` を含む
 */
export const moveRow = (
  id: number,
  position: number,
  afterRowId: number | null,
): Promise<WithRebalanced<PositionUpdate>> =>
  apiClient.request<WithRebalanced<PositionUpdate>>(
    `${API_URL}/rows/${id}/move`,
    apiClient.json("PUT", { position, after_row_id: afterRowId }),
  );
