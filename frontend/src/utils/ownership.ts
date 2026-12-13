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
