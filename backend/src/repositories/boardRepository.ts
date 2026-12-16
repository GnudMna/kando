import type { DbRow, Row, RowSummary } from "../types.js";
import {
  rowPositionSql,
  rowSharingColumns,
  type Queryable,
} from "./rowsRepository.js";

/** ボード取得の詳細度。`summary` は子要素を件数のみ返し、表示時に遅延読み込みする。 */
export type BoardDetailLevel = "summary" | "full";

/** フル詳細の階層取得 SQL(オプションでタスク ID を絞り込み可能)。 */
const FULL_HIERARCHY_SQL = `WITH
  target_tasks AS (
    SELECT t.*
    FROM tasks t
    JOIN columns c ON c.id = t.column_id
    WHERE c.row_id = ANY($1::int[])
      AND ($2::int[] IS NULL OR t.id = ANY($2::int[]))
  ),
  sub_chk AS (
    SELECT
      ci.subtask_id,
      json_agg(
        json_build_object(
          'id', ci.id,
          'task_id', ci.task_id,
          'subtask_id', ci.subtask_id,
          'content', ci.content,
          'completed', ci.completed,
          'position', ci.position
        ) ORDER BY ci.position ASC, ci.id ASC
      ) AS checklists
    FROM checklist_items ci
    WHERE ci.subtask_id IS NOT NULL
      AND ci.subtask_id IN (
        SELECT s.id FROM subtasks s
        JOIN target_tasks t ON t.id = s.task_id
      )
    GROUP BY ci.subtask_id
  ),
  agg_subtasks AS (
    SELECT
      s.task_id,
      json_agg(
        json_build_object(
          'id', s.id,
          'task_id', s.task_id,
          'content', s.content,
          'start_date', s.start_date::text,
          'due_date', s.due_date::text,
          'completed', s.completed,
          'position', s.position,
          'checklists', COALESCE(sc.checklists, '[]'::json)
        ) ORDER BY s.position ASC, s.id ASC
      ) AS subtasks
    FROM subtasks s
    JOIN target_tasks t ON t.id = s.task_id
    LEFT JOIN sub_chk sc ON sc.subtask_id = s.id
    GROUP BY s.task_id
  ),
  task_chk AS (
    SELECT
      ci.task_id,
      json_agg(
        json_build_object(
          'id', ci.id,
          'task_id', ci.task_id,
          'subtask_id', ci.subtask_id,
          'content', ci.content,
          'completed', ci.completed,
          'position', ci.position
        ) ORDER BY ci.position ASC, ci.id ASC
      ) AS checklists
    FROM checklist_items ci
    JOIN target_tasks t ON t.id = ci.task_id
    WHERE ci.task_id IS NOT NULL AND ci.subtask_id IS NULL
    GROUP BY ci.task_id
  ),
  task_cmt AS (
    SELECT
      tc.task_id,
      json_agg(
        json_build_object(
          'id', tc.id,
          'task_id', tc.task_id,
          'content', tc.content,
          'user_id', tc.user_id,
          'author_name', (SELECT u.username FROM users u WHERE u.id = tc.user_id),
          'created_at', tc.created_at,
          'position', tc.position
        ) ORDER BY tc.position ASC, tc.created_at ASC, tc.id ASC
      ) AS comments
    FROM task_comments tc
    JOIN target_tasks t ON t.id = tc.task_id
    GROUP BY tc.task_id
  ),
  agg_tasks AS (
    SELECT
      t.column_id,
      json_agg(
        json_build_object(
          'id', t.id,
          'column_id', t.column_id,
          'content', t.content,
          'start_date', t.start_date::text,
          'due_date', t.due_date::text,
          'position', t.position,
          'completed', t.completed,
          'revision', t.revision,
          'subtasks', COALESCE(asts.subtasks, '[]'::json),
          'checklists', COALESCE(tc.checklists, '[]'::json),
          'comments', COALESCE(tca.comments, '[]'::json)
        ) ORDER BY t.position ASC, t.id ASC
      ) AS tasks
    FROM target_tasks t
    LEFT JOIN agg_subtasks asts ON asts.task_id = t.id
    LEFT JOIN task_chk tc ON tc.task_id = t.id
    LEFT JOIN task_cmt tca ON tca.task_id = t.id
    GROUP BY t.column_id
  ),
  agg_cols AS (
    SELECT
      c.row_id,
      json_agg(
        json_build_object(
          'id', c.id,
          'title', c.title,
          'position', c.position,
          'row_id', c.row_id,
          'tasks', COALESCE(at.tasks, '[]'::json)
        ) ORDER BY c.position ASC, c.id ASC
      ) AS columns
    FROM columns c
    LEFT JOIN agg_tasks at ON at.column_id = c.id
    WHERE c.row_id = ANY($1::int[])
    GROUP BY c.row_id
  )
SELECT
  r.id,
  r.title,
  ${rowPositionSql("$3")} AS position,
  ${rowSharingColumns("$3")},
  COALESCE(ac.columns, '[]'::json) AS columns
FROM rows r
LEFT JOIN agg_cols ac ON ac.row_id = r.id
WHERE r.id = ANY($1::int[])
ORDER BY position ASC, r.id ASC`;

/** サマリー取得用の軽量階層 SQL(子要素のネストを省略し件数のみ返す)。 */
const SUMMARY_HIERARCHY_SQL = `WITH
  target_tasks AS (
    SELECT t.*
    FROM tasks t
    JOIN columns c ON c.id = t.column_id
    WHERE c.row_id = ANY($1::int[])
  ),
  cmt_cnt AS (
    SELECT tc.task_id, COUNT(*)::int AS n
    FROM task_comments tc
    JOIN target_tasks t ON t.id = tc.task_id
    GROUP BY tc.task_id
  ),
  sub_cnt AS (
    SELECT
      s.task_id,
      COUNT(*)::int AS n,
      MIN(s.due_date) FILTER (WHERE NOT s.completed)::text AS due_date,
      json_agg(
        json_build_object(
          'id', s.id,
          'content', s.content,
          'start_date', s.start_date::text,
          'due_date', s.due_date::text,
          'completed', s.completed
        ) ORDER BY s.position ASC, s.id ASC
      ) AS schedule
    FROM subtasks s
    JOIN target_tasks t ON t.id = s.task_id
    GROUP BY s.task_id
  ),
  chk_cnt AS (
    SELECT task_id, SUM(n)::int AS n
    FROM (
      SELECT ci.task_id, COUNT(*) AS n
      FROM checklist_items ci
      JOIN target_tasks t ON t.id = ci.task_id
      WHERE ci.subtask_id IS NULL
      GROUP BY ci.task_id
      UNION ALL
      SELECT s.task_id, COUNT(*) AS n
      FROM checklist_items ci
      JOIN subtasks s ON s.id = ci.subtask_id
      JOIN target_tasks t ON t.id = s.task_id
      GROUP BY s.task_id
    ) u
    GROUP BY task_id
  ),
  agg_tasks AS (
    SELECT
      t.column_id,
      json_agg(
        json_build_object(
          'id', t.id,
          'column_id', t.column_id,
          'content', t.content,
          'start_date', t.start_date::text,
          'due_date', t.due_date::text,
          'position', t.position,
          'completed', t.completed,
          'revision', t.revision,
          'comment_count', COALESCE(cc.n, 0),
          'subtask_count', COALESCE(sc.n, 0),
          'subtask_due_date', sc.due_date,
          'subtask_schedule', COALESCE(sc.schedule, '[]'::json),
          'checklist_count', COALESCE(kc.n, 0),
          'subtasks', '[]'::json,
          'checklists', '[]'::json,
          'comments', '[]'::json
        ) ORDER BY t.position ASC, t.id ASC
      ) AS tasks
    FROM target_tasks t
    LEFT JOIN cmt_cnt cc ON cc.task_id = t.id
    LEFT JOIN sub_cnt sc ON sc.task_id = t.id
    LEFT JOIN chk_cnt kc ON kc.task_id = t.id
    GROUP BY t.column_id
  ),
  agg_cols AS (
    SELECT
      c.row_id,
      json_agg(
        json_build_object(
          'id', c.id,
          'title', c.title,
          'position', c.position,
          'row_id', c.row_id,
          'tasks', COALESCE(at.tasks, '[]'::json)
        ) ORDER BY c.position ASC, c.id ASC
      ) AS columns
    FROM columns c
    LEFT JOIN agg_tasks at ON at.column_id = c.id
    WHERE c.row_id = ANY($1::int[])
    GROUP BY c.row_id
  )
SELECT
  r.id,
  r.title,
  ${rowPositionSql("$2")} AS position,
  ${rowSharingColumns("$2")},
  COALESCE(ac.columns, '[]'::json) AS columns
FROM rows r
LEFT JOIN agg_cols ac ON ac.row_id = r.id
WHERE r.id = ANY($1::int[])
ORDER BY position ASC, r.id ASC`;

/** 検索で返すタスク件数の上限。短いキーワードで全タスクを詳細付きで返さないための制限。 */
export const MAX_SEARCH_RESULTS = 200;

/**
 * ユーザー配下で検索クエリに一致するタスク ID を取得する。
 * 一致が {@link MAX_SEARCH_RESULTS} 件を超える場合は ID の大きい順(新しいタスク優先)に打ち切り、`truncated` を立てる。
 * @param client - クエリ実行クライアント
 * @param userId - 操作ユーザー ID
 * @param searchPattern - ILIKE 用パターン(`%keyword%` 形式)
 * @returns 一致タスク ID の配列(最大 {@link MAX_SEARCH_RESULTS} 件)と、打ち切りの有無
 */
export async function findMatchingTaskIds(
  client: Queryable,
  userId: number,
  searchPattern: string,
): Promise<{ ids: number[]; truncated: boolean }> {
  const result = await client.query<{ id: number }>(
    `SELECT t.id
     FROM tasks t
     JOIN columns c ON c.id = t.column_id
     JOIN rows r ON r.id = c.row_id
     WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $1)
       AND (
         t.content ILIKE $2
         OR EXISTS (
           SELECT 1 FROM subtasks s
           WHERE s.task_id = t.id AND s.content ILIKE $2
         )
         OR EXISTS (
           SELECT 1 FROM checklist_items ci
           WHERE ci.task_id = t.id AND ci.content ILIKE $2
         )
         OR EXISTS (
           SELECT 1
           FROM subtasks s
           JOIN checklist_items ci ON ci.subtask_id = s.id
           WHERE s.task_id = t.id AND ci.content ILIKE $2
         )
         OR EXISTS (
           SELECT 1 FROM task_comments tc
           WHERE tc.task_id = t.id AND tc.content ILIKE $2
         )
       )
     ORDER BY t.id DESC
     LIMIT $3`,
    // 上限ちょうどの一致と超過を区別するため、1 件多く取得して判定する
    [userId, searchPattern, MAX_SEARCH_RESULTS + 1],
  );
  const truncated = result.rows.length > MAX_SEARCH_RESULTS;
  const ids = result.rows.slice(0, MAX_SEARCH_RESULTS).map((row) => row.id);
  return { ids, truncated };
}

/**
 * タスク ID 群が属する行 ID を position 順で取得する。
 * @param client - クエリ実行クライアント
 * @param userId - 操作ユーザー ID
 * @param taskIds - 対象タスク ID 配列
 * @returns 行レコード配列
 */
export async function fetchRowsForTaskIds(
  client: Queryable,
  userId: number,
  taskIds: number[],
): Promise<DbRow[]> {
  const result = await client.query<DbRow>(
    `SELECT DISTINCT r.*
     FROM rows r
     JOIN columns c ON c.row_id = r.id
     JOIN tasks t ON t.column_id = c.id
     WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $1) AND t.id = ANY($2::int[])
     ORDER BY r.position ASC, r.id ASC`,
    [userId, taskIds],
  );
  return result.rows;
}

/**
 * 行 ID 群に対するボード階層を DB から取得する。
 * @param client - クエリ実行クライアント
 * @param rowIds - 取得対象の行 ID 配列
 * @param userId - 見る人のユーザー ID (行の `permission` に使う)
 * @param detail - 詳細度
 * @param taskIdsFilter - タスク ID で絞り込む場合の配列(検索時)
 * @returns ネスト済み行配列
 */
export async function fetchBoardHierarchy(
  client: Queryable,
  rowIds: number[],
  userId: number,
  detail: BoardDetailLevel,
  taskIdsFilter: number[] | null = null,
): Promise<Row[]> {
  if (rowIds.length === 0) return [];

  if (detail === "summary") {
    const result = await client.query<Row>(SUMMARY_HIERARCHY_SQL, [
      rowIds,
      userId,
    ]);
    return result.rows;
  }

  const result = await client.query<Row>(FULL_HIERARCHY_SQL, [
    rowIds,
    taskIdsFilter,
    userId,
  ]);
  return result.rows;
}

export type FetchUserRowsOptions = {
  rowIdFilter?: number | null;
  /** 取得する行の ID。指定時はこの中の行だけを返す */
  rowIdsFilter?: number[] | null;
  limit?: number | null;
  offset?: number | null;
};

/**
 * ユーザーの行一覧を取得する。
 * @param client - クエリ実行クライアント
 * @param userId - 操作ユーザー ID
 * @param options - 絞り込み・ページング
 * @returns 行レコード配列
 */
export async function fetchUserRows(
  client: Queryable,
  userId: number,
  options: FetchUserRowsOptions = {},
): Promise<DbRow[]> {
  const {
    rowIdFilter = null,
    rowIdsFilter = null,
    limit = null,
    offset = null,
  } = options;
  const rowQueryParams: (number | number[])[] = [];
  const rowWhereClauses: string[] = [];

  rowQueryParams.push(userId);
  rowWhereClauses.push(
    `id IN (SELECT row_id FROM row_access WHERE user_id = $${rowQueryParams.length})`,
  );

  if (rowIdFilter !== null) {
    rowQueryParams.push(rowIdFilter);
    rowWhereClauses.push(`id = $${rowQueryParams.length}`);
  }
  if (rowIdsFilter !== null) {
    rowQueryParams.push(rowIdsFilter);
    rowWhereClauses.push(`id = ANY($${rowQueryParams.length}::int[])`);
  }

  let rowsQuery = "SELECT r.* FROM rows r";
  if (rowWhereClauses.length > 0) {
    rowsQuery += ` WHERE ${rowWhereClauses.join(" AND ")}`;
  }
  // position が重複してもページング結果が安定するよう id で順序を確定させる
  rowsQuery += ` ORDER BY ${rowPositionSql("$1")} ASC, r.id ASC`;

  if (limit !== null) {
    rowQueryParams.push(limit);
    rowsQuery += ` LIMIT $${rowQueryParams.length}`;
  }
  if (offset !== null) {
    rowQueryParams.push(offset);
    rowsQuery += ` OFFSET $${rowQueryParams.length}`;
  }

  const result = await client.query<DbRow>(rowsQuery, rowQueryParams);
  return result.rows;
}

/**
 * ユーザーの全行の目次 (ID・タイトル・並び順と、カラム数・タスク数) を並び順で取得する。
 * 行の中身 (カラム・タスク) は返さないため、行が多くても軽い。
 * @param client - クエリ実行クライアント
 * @param userId - 操作ユーザー ID
 * @returns 行の目次
 */
export async function fetchUserRowSummaries(
  client: Queryable,
  userId: number,
): Promise<RowSummary[]> {
  const result = await client.query<RowSummary>(
    `SELECT r.id, r.title, ${rowPositionSql("$1")} AS position, ${rowSharingColumns("$1")},
            COUNT(DISTINCT c.id)::int AS column_count,
            COUNT(t.id)::int AS task_count
     FROM rows r
     LEFT JOIN columns c ON c.row_id = r.id
     LEFT JOIN tasks t ON t.column_id = c.id
     WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $1)
     GROUP BY r.id
     ORDER BY position ASC, r.id ASC`,
    [userId],
  );
  return result.rows;
}
