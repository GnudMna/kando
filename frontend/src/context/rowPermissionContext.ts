import { createContext, useContext } from "react";
import type { RowPermission } from "@kando/types";

/**
 * 描画中の行に対するログインユーザーの権限。行ブロックが提供し、配下の操作の出し分けに使う。
 * 提供がない場合は `edit` (実際の可否はサーバーが判定する)。
 */
export const RowPermissionContext = createContext<RowPermission>("edit");

/**
 * 描画中の行の中身を編集できるかを返す。
 * @returns 権限が `edit` なら `true`
 */
export function useCanEditRow(): boolean {
  return useContext(RowPermissionContext) === "edit";
}
