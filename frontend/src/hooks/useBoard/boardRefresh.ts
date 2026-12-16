import type { RowSummary } from "@kando/types";
import type { Row, Task } from "../../types";
import {
  withoutPending,
  type BoardCache,
  type RowCounts,
  type RowLoadState,
} from "./boardCache";

/** `GET /api/board?row_ids=` で一度に取得できる行数 */
export const MAX_ROWS_PER_FETCH = 100;

/**
 * 目次から、中身の無い行 (表示は読み込み中の枠) を作る。
 * @param summary - 行の目次
 * @returns カラムが空の行
 */
function emptyRow(summary: RowSummary): Row {
  return {
    ...rowHeaderOf(summary),
    columns: [],
  };
}

/**
 * 目次から、行の見出しに使う項目 (タイトル・並び順・所有者・共有の状態) を取り出す。
 * @param summary - 行の目次
 * @returns 行の見出しの項目
 */
function rowHeaderOf(summary: RowSummary): Omit<Row, "columns"> {
  return {
    id: summary.id,
    title: summary.title,
    position: summary.position,
    user_id: summary.user_id,
    owner_username: summary.owner_username,
    member_count: summary.member_count,
    permission: summary.permission,
  };
}

/**
 * 取得済みの行の見出しが目次と同じかを返す。
 * @param row - 取得済みの行
 * @param summary - 最新の目次
 * @returns 同じなら `true`
 */
function sameRowHeader(row: Row, summary: RowSummary): boolean {
  return (
    row.title === summary.title &&
    row.position === summary.position &&
    row.user_id === summary.user_id &&
    row.owner_username === summary.owner_username &&
    row.member_count === summary.member_count &&
    row.permission === summary.permission
  );
}

/**
 * 目次から件数の対応表を作る。
 * @param summaries - 行の目次
 * @returns 行 ID → 件数
 */
function countsOf(summaries: RowSummary[]): Record<number, RowCounts> {
  const counts: Record<number, RowCounts> = {};
  for (const s of summaries) {
    counts[s.id] = { column_count: s.column_count, task_count: s.task_count };
  }
  return counts;
}

/**
 * 目次と、先に取得した行の中身から、ボードキャッシュを作る。
 * 目次にあって中身の無い行は `unloaded` にする。目次に無い行 (取得の間に消えた行) は捨てる。
 * @param summaries - 全行の目次
 * @param loadedRows - 取得済みの行の中身
 * @returns ボードキャッシュ
 */
export function buildBoardCache(
  summaries: RowSummary[],
  loadedRows: Row[],
): BoardCache {
  const loadedById = new Map(loadedRows.map((row) => [row.id, row]));
  const pending: Record<number, RowLoadState> = {};
  const rows = summaries.map((summary) => {
    const loaded = loadedById.get(summary.id);
    if (loaded) return loaded;
    pending[summary.id] = "unloaded";
    return emptyRow(summary);
  });
  return { rows, pending, counts: countsOf(summaries) };
}

/**
 * ほかのブラウザで変更があったときに、最新の目次をキャッシュへ反映する。
 * - 行の並び・追加・削除・タイトル・所有者・共有の状態は目次に合わせる
 * - 取得済みの行は中身が古い可能性があるため `stale` にする (表示中の行から取り直す)
 * @param cache - 現在のボードキャッシュ
 * @param summaries - 最新の目次
 * @returns 新しいボードキャッシュ
 */
export function applyRowSummaries(
  cache: BoardCache,
  summaries: RowSummary[],
): BoardCache {
  const currentById = new Map(cache.rows.map((row) => [row.id, row]));
  const pending: Record<number, RowLoadState> = {};
  const rows = summaries.map((summary) => {
    const current = currentById.get(summary.id);
    if (!current || cache.pending[summary.id] === "unloaded") {
      pending[summary.id] = "unloaded";
      return emptyRow(summary);
    }
    pending[summary.id] = "stale";
    return sameRowHeader(current, summary)
      ? current
      : { ...current, ...rowHeaderOf(summary) };
  });
  return { rows, pending, counts: countsOf(summaries) };
}

/**
 * 取得した行の中身をキャッシュへ反映する。
 * 要求したのに返らなかった行は削除済みとみなして取り除く。
 * @param cache - 現在のボードキャッシュ
 * @param requestedIds - 要求した行 ID
 * @param fetchedRows - 取得した行
 * @returns 新しいボードキャッシュ
 */
export function applyFetchedRows(
  cache: BoardCache,
  requestedIds: number[],
  fetchedRows: Row[],
): BoardCache {
  const fetchedById = new Map(fetchedRows.map((row) => [row.id, row]));
  const requested = new Set(requestedIds);
  const rows: Row[] = [];
  for (const row of cache.rows) {
    if (!requested.has(row.id)) {
      rows.push(row);
      continue;
    }
    const fetched = fetchedById.get(row.id);
    if (!fetched) continue;
    rows.push(
      cache.pending[row.id] === "stale"
        ? keepLoadedTaskDetails([row], [fetched])[0]
        : fetched,
    );
  }
  return {
    ...cache,
    rows,
    pending: withoutPending(cache.pending, requestedIds),
  };
}

/**
 * 取り直した行のうち、revision が変わっていないタスクには読み込み済みの子要素を引き継ぐ。
 * サマリー取得では子要素が空になるため、引き継がないと表示中のカードが詳細を読み直す。
 * 子要素 (サブタスク・チェックリスト・コメント) の変更では必ず revision が進む。
 * @param previous - 取り直す前の行
 * @param next - 取り直した行 (サマリー)
 * @returns 子要素を引き継いだ行
 */
export function keepLoadedTaskDetails(previous: Row[], next: Row[]): Row[] {
  const previousTasks = new Map<number, Task>();
  for (const row of previous) {
    for (const column of row.columns) {
      for (const task of column.tasks) previousTasks.set(task.id, task);
    }
  }
  return next.map((row) => ({
    ...row,
    columns: row.columns.map((column) => ({
      ...column,
      tasks: column.tasks.map((task) => {
        const old = previousTasks.get(task.id);
        if (!old || old.revision !== task.revision) return task;
        if (
          old.subtasks.length === 0 &&
          old.checklists.length === 0 &&
          old.comments.length === 0
        ) {
          return task;
        }
        return {
          ...task,
          subtasks: old.subtasks,
          checklists: old.checklists,
          comments: old.comments,
        };
      }),
    })),
  }));
}
