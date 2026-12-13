import type { Queryable } from "./rowsRepository.js";

/**
 * ユーザーと行を共有しているほかのユーザー (所有者・メンバー) の ID を取得する。
 * 変更通知の宛先を決めるために使う。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @returns 共有相手のユーザー ID (自分は含まない)
 */
export async function fetchCollaboratorIds(
  client: Queryable,
  userId: number,
): Promise<number[]> {
  const result = await client.query<{ user_id: number }>(
    `SELECT DISTINCT ra.user_id FROM row_access ra
     WHERE ra.row_id IN (SELECT row_id FROM row_access WHERE user_id = $1)
       AND ra.user_id <> $1`,
    [userId],
  );
  return result.rows.map((row) => row.user_id);
}
