import { createContext } from "react";
import type { CurrentUser } from "../api";

/**
 * ログイン中のユーザー。取得前・Provider の外では `null`。
 * 所有者だけが使える操作 (行の名前変更・削除、メモの削除など) の表示を切り替えるために使う。
 */
export const CurrentUserContext = createContext<CurrentUser | null>(null);
