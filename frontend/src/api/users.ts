import type { AdminUser, CurrentUser, UserRef } from "@kando/types";
import { API_URL, apiClient } from "./client.js";

export type { AdminUser, CurrentUser, UserRef } from "@kando/types";

/**
 * ログイン中のユーザーを取得する。
 * @returns ID・ユーザー名・管理者か
 */
export const fetchMe = (): Promise<CurrentUser> =>
  apiClient.request<CurrentUser>(`${API_URL}/auth/me`);

/**
 * 自分のパスワードを変える。ほかの端末はログアウトされる。
 * @param currentPassword - 現在のパスワード
 * @param newPassword - 新しいパスワード
 */
export const changePassword = (
  currentPassword: string,
  newPassword: string,
): Promise<void> =>
  apiClient
    .request<unknown>(
      `${API_URL}/auth/password`,
      apiClient.json("PUT", {
        current_password: currentPassword,
        new_password: newPassword,
      }),
    )
    .then(() => undefined);

/**
 * 全ユーザーの ID とユーザー名を取得する。共有相手の選択に使う。
 * @returns ユーザー一覧 (ユーザー名順)
 */
export const fetchUsers = (): Promise<UserRef[]> =>
  apiClient.request<UserRef[]>(`${API_URL}/users`);

/**
 * 管理者向けに全ユーザーを取得する。
 * @returns ユーザー一覧 (作成順)
 */
export const fetchAdminUsers = (): Promise<AdminUser[]> =>
  apiClient.request<AdminUser[]>(`${API_URL}/admin/users`);

/**
 * ユーザーを作成する (管理者のみ)。
 * @param username - ユーザー名
 * @param password - 初期パスワード
 * @param isAdmin - 管理者にするか
 * @returns 作成したユーザー
 */
export const createUser = (
  username: string,
  password: string,
  isAdmin: boolean,
): Promise<AdminUser> =>
  apiClient.request<AdminUser>(
    `${API_URL}/admin/users`,
    apiClient.json("POST", { username, password, is_admin: isAdmin }),
  );

/**
 * ユーザーのパスワードを再設定する (管理者のみ)。対象ユーザーはログアウトされる。
 * @param id - ユーザー ID
 * @param password - 新しいパスワード
 */
export const resetUserPassword = (
  id: number,
  password: string,
): Promise<void> =>
  apiClient
    .request<unknown>(
      `${API_URL}/admin/users/${id}/password`,
      apiClient.json("PUT", { password }),
    )
    .then(() => undefined);

/**
 * 管理者権限を付与・解除する (管理者のみ)。
 * @param id - ユーザー ID
 * @param isAdmin - 管理者にするか
 * @returns 更新後のユーザー
 */
export const setUserAdmin = (
  id: number,
  isAdmin: boolean,
): Promise<AdminUser> =>
  apiClient.request<AdminUser>(
    `${API_URL}/admin/users/${id}/admin`,
    apiClient.json("PUT", { is_admin: isAdmin }),
  );

/**
 * ユーザーを削除する (管理者のみ)。所有していた行は操作した管理者に移る。
 * @param id - ユーザー ID
 */
export const deleteUser = (id: number): Promise<void> =>
  apiClient
    .request<unknown>(`${API_URL}/admin/users/${id}`, { method: "DELETE" })
    .then(() => undefined);
