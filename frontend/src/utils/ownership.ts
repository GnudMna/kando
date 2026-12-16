import type { MemoSummary } from "@kando/types";
import type { CurrentUser } from "../api";

/**
 * ログイン中のユーザーが所有者かを返す。ユーザーを取得する前は所有者として扱う
 * (操作の可否はサーバーが判定するため、表示が一瞬多くても権限は漏れない)。
 * @param ownerId - 所有者のユーザー ID
 * @param me - ログイン中のユーザー
 * @returns 所有者なら `true`
 */
export function isOwnedBy(
  ownerId: number | null,
  me: CurrentUser | null,
): boolean {
  return me === null || ownerId === me.id;
}

/**
 * メモを管理 (削除・共有設定・関連タスクの変更) できるかを判定する。
 * @param memo - 対象メモ
 * @param me - ログイン中のユーザー
 * @returns 作成者か、管理権限を持つ共有先なら `true`
 */
export function canManageMemo(
  memo: Pick<MemoSummary, "user_id" | "shared" | "shared_permission">,
  me: Parameters<typeof isOwnedBy>[1],
): boolean {
  return (
    isOwnedBy(memo.user_id, me) ||
    (memo.shared && memo.shared_permission === "manage")
  );
}
