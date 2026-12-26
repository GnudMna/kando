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

/** 変更の対象となったデータの種類。通知先をその所属する行のメンバーに絞るために使う。 */
export type ChangeTargetKind =
  "row" | "column" | "task" | "subtask" | "checklistItem" | "comment" | "memo";

/** 変更の対象 (種類と ID)。 */
export interface ChangeTarget {
  kind: ChangeTargetKind;
  id: number;
}

/** `task_id` の配列 (`$1`) からタスクの行のメンバーを求める SQL の共通部分。 */
const TASK_MEMBERS_SQL = `SELECT ra.user_id FROM tasks t
     JOIN columns c ON c.id = t.column_id
     JOIN row_access ra ON ra.row_id = c.row_id`;

/** 種類ごとの、ID の配列 (`$1`) からその所属する行のメンバー (メモは所有者も) を求める SQL。 */
const MEMBERS_SQL: Record<ChangeTargetKind, string> = {
  row: "SELECT user_id FROM row_access WHERE row_id = ANY($1::int[])",
  column: `SELECT ra.user_id FROM columns c
     JOIN row_access ra ON ra.row_id = c.row_id
     WHERE c.id = ANY($1::int[])`,
  task: `${TASK_MEMBERS_SQL} WHERE t.id = ANY($1::int[])`,
  subtask: `${TASK_MEMBERS_SQL}
     WHERE t.id IN (SELECT task_id FROM subtasks WHERE id = ANY($1::int[]))`,
  checklistItem: `${TASK_MEMBERS_SQL}
     WHERE t.id IN (
       SELECT COALESCE(ci.task_id, s.task_id) FROM checklist_items ci
       LEFT JOIN subtasks s ON s.id = ci.subtask_id
       WHERE ci.id = ANY($1::int[]))`,
  comment: `${TASK_MEMBERS_SQL}
     WHERE t.id IN (SELECT task_id FROM task_comments WHERE id = ANY($1::int[]))`,
  memo: `SELECT m.user_id FROM memos m WHERE m.id = ANY($1::int[])
     UNION
     SELECT ra.user_id FROM memos m
     JOIN task_memo_links l ON l.memo_id = m.id
     JOIN tasks t ON t.id = l.task_id
     JOIN columns c ON c.id = t.column_id
     JOIN row_access ra ON ra.row_id = c.row_id
     WHERE m.id = ANY($1::int[]) AND m.shared
       AND c.row_id IN (SELECT row_id FROM row_access WHERE user_id = m.user_id)`,
};

/**
 * 変更の対象が属する行のメンバー (所有者・共有メンバー。メモは所有者も) のユーザー ID を取得する。
 * 変更通知の宛先を、変更された行を共有している相手に絞るために使う。
 * @param client - クエリ実行クライアント
 * @param targets - 変更の対象
 * @returns ユーザー ID (重複なし。操作したユーザーも含みうる)
 */
export async function fetchTargetMemberIds(
  client: Queryable,
  targets: ChangeTarget[],
): Promise<number[]> {
  const idsByKind = new Map<ChangeTargetKind, number[]>();
  for (const { kind, id } of targets) {
    idsByKind.set(kind, [...(idsByKind.get(kind) ?? []), id]);
  }
  const userIds = new Set<number>();
  for (const [kind, ids] of idsByKind) {
    const result = await client.query<{ user_id: number }>(MEMBERS_SQL[kind], [
      ids,
    ]);
    for (const row of result.rows) userIds.add(row.user_id);
  }
  return [...userIds];
}
