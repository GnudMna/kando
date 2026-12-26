import type { Column, Task } from "../types";
import { normalizeDueDateValue } from "./dueDate";

/** リスト表示で並べ替えに使える列。 */
export type ListSortKey = "title" | "status" | "due";

/** リスト表示の並び順。 */
export interface ListSort {
  key: ListSortKey;
  direction: "asc" | "desc";
}

/** ステータス名を添えたタスク。リスト表示の 1 行分。 */
export interface ListEntry {
  task: Task;
  columnId: number;
  /** ステータス名 */
  status: string;
}

/** 既定の並び順。かんばんのステータスの順・カードの順と同じになる。 */
export const DEFAULT_LIST_SORT: ListSort = { key: "status", direction: "asc" };

const SORT_KEYS: readonly unknown[] = ["title", "status", "due"];

const titleCollator = new Intl.Collator("ja", { numeric: true });

/**
 * localStorage に保存した並び順を読み込む。壊れた値は既定の並び順に戻す。
 * @param stored - 保存されている文字列
 * @returns 並び順
 */
export function parseListSort(stored: string | null): ListSort {
  if (stored === null) return DEFAULT_LIST_SORT;
  try {
    const { key, direction } = JSON.parse(stored) as Partial<ListSort>;
    if (
      SORT_KEYS.includes(key) &&
      (direction === "asc" || direction === "desc")
    ) {
      return { key: key as ListSortKey, direction };
    }
  } catch {
    // 壊れた値は既定に戻す
  }
  return DEFAULT_LIST_SORT;
}

/**
 * 列名を押したあとの並び順を返す。同じ列なら昇順と降順を入れ替え、別の列なら昇順から始める。
 * @param current - 現在の並び順
 * @param key - 押した列
 * @returns 新しい並び順
 */
export function toggleListSort(current: ListSort, key: ListSortKey): ListSort {
  return {
    key,
    direction:
      current.key === key && current.direction === "asc" ? "desc" : "asc",
  };
}

/**
 * 期限順の比較。昇順・降順のどちらでも、未完了を完了より前に、期限なしを期限ありより後に置く。
 * @param a - 比較対象
 * @param b - 比較対象
 * @param sign - 昇順なら 1、降順なら -1
 * @returns `Array.prototype.sort` 用の比較結果
 */
function compareByDue(a: Task, b: Task, sign: number): number {
  if (a.completed !== b.completed) return a.completed ? 1 : -1;
  const dueA = normalizeDueDateValue(a.due_date);
  const dueB = normalizeDueDateValue(b.due_date);
  if (dueA === dueB) return 0;
  if (dueA === null) return 1;
  if (dueB === null) return -1;
  return dueA < dueB ? -sign : sign;
}

/**
 * 全ステータスのタスクを 1 つの一覧にまとめて並べ替える。
 * 比較で差がつかないタスクは、ステータスの順・カードの順を保つ。
 * @param columns - 行のステータス
 * @param sort - 並び順
 * @returns 並べ替えた一覧
 */
export function buildListEntries(
  columns: Column[],
  sort: ListSort,
): ListEntry[] {
  const sign = sort.direction === "asc" ? 1 : -1;
  // 降順でも、ステータスの中のカードの順は変えない
  const ordered =
    sort.key === "status" && sign === -1 ? [...columns].reverse() : columns;
  const entries = ordered.flatMap((column) =>
    column.tasks.map((task) => ({
      task,
      columnId: column.id,
      status: column.title,
    })),
  );
  if (sort.key === "title") {
    entries.sort(
      (a, b) => sign * titleCollator.compare(a.task.content, b.task.content),
    );
  } else if (sort.key === "due") {
    entries.sort((a, b) => compareByDue(a.task, b.task, sign));
  }
  return entries;
}
