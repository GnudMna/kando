import { useContext } from "react";
import { CurrentUserContext } from "./currentUserContext";

/**
 * ログイン中のユーザーを返す。
 * @returns ユーザー。取得前・Provider の外では `null`
 */
export function useCurrentUser() {
  return useContext(CurrentUserContext);
}
