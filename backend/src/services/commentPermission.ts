import type { RowPermission } from "@kando/types";
import { ForbiddenError } from "../errors.js";

/** コメントを操作するユーザー。 */
export interface CommentActor {
  /** 操作ユーザー ID */
  userId: number;
  /** コメントがある行に対する権限 */
  permission: RowPermission;
  /** コメントがある行の所有者かどうか */
  isRowOwner: boolean;
}

/**
 * コメント本文を書き換えられるかを返す。書き換えられるのは投稿者だけ。
 * 投稿者不明のコメントは、行を編集できるユーザーが書き換えられる。
 * @param authorId - 投稿者のユーザー ID。不明なら `null`
 * @param actor - 操作するユーザー
 * @returns 書き換えられる場合は `true`
 */
function canEditComment(authorId: number | null, actor: CommentActor): boolean {
  if (actor.permission === "view") return false;
  if (authorId === null) return actor.permission === "edit";
  return authorId === actor.userId;
}

/**
 * コメント本文を書き換える権限を確かめる。
 * @param authorId - 投稿者のユーザー ID。不明なら `null`
 * @param actor - 操作するユーザー
 * @throws ForbiddenError 書き換えられない場合
 */
export function assertCanEditComment(
  authorId: number | null,
  actor: CommentActor,
): void {
  if (!canEditComment(authorId, actor)) {
    throw new ForbiddenError("このコメントを編集する権限がありません");
  }
}

/**
 * コメントを削除する権限を確かめる。本文を書き換えられるユーザーに加えて、行の所有者が削除できる。
 * @param authorId - 投稿者のユーザー ID。不明なら `null`
 * @param actor - 操作するユーザー
 * @throws ForbiddenError 削除できない場合
 */
export function assertCanDeleteComment(
  authorId: number | null,
  actor: CommentActor,
): void {
  if (!actor.isRowOwner && !canEditComment(authorId, actor)) {
    throw new ForbiddenError("このコメントを削除する権限がありません");
  }
}
