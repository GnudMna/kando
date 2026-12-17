import type { RowPermission } from "@kando/types";

/** 要求する権限ごとの、`row_access.permission` の条件 */
const PERMISSION_SQL: Record<RowPermission, string> = {
  view: "",
  comment: " AND permission IN ('comment', 'edit')",
  edit: " AND permission = 'edit'",
};

/**
 * ユーザーが指定の権限を持つ行の ID を返す副問い合わせ。
 * @param userParam - ユーザー ID のプレースホルダー (`$1` など)
 * @param permission - 要求する権限
 * @returns `IN (...)` の中に書く SQL
 */
export function accessibleRowIds(
  userParam: string,
  permission: RowPermission = "view",
): string {
  return `SELECT row_id FROM row_access WHERE user_id = ${userParam}${PERMISSION_SQL[permission]}`;
}
