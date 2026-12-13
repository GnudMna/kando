import type { Row, RowSummary } from "@kando/types";
import { API_URL, apiClient } from "./client.js";

/** `fetchBoard` のクエリパラメータオプション。 */
export interface FetchBoardOptions {
  row_id?: number;
  /** 取得する行の ID(最大 100 件) */
  row_ids?: number[];
  limit?: number;
  offset?: number;
  /** 既定 `summary`(軽量)。`full` で子要素をすべて含める。 */
  detail?: "summary" | "full";
  /** サーバー側横断検索(指定時は `detail` を無視して一致タスクのみ返す) */
  q?: string;
}

/**
 * ボード全体のデータ(行 → カラム → タスクの階層構造)を取得する。
 * @param options - ページング・詳細度・検索オプション
 * @returns 行階層の配列
 */
export const fetchBoard = async (options?: FetchBoardOptions): Promise<Row[]> =>
  (await requestBoard(options)).rows;

/**
 * 全行の目次(ID・タイトル・並び順・カラム数・タスク数)を取得する。
 * @returns 並び順の行の目次
 */
export const fetchRowSummaries = (): Promise<RowSummary[]> =>
  apiClient.request<RowSummary[]>(`${API_URL}/board/rows`);

/** 検索結果と、件数上限による打ち切りの有無。 */
export interface BoardSearchResult {
  rows: Row[];
  /** 一致が多く、サーバーが件数上限で打ち切ったとき `true`。 */
  truncated: boolean;
}

/**
 * サーバー側横断検索を実行する。件数上限で打ち切られたかどうかも返す。
 * @param q - 検索文字列
 * @returns 一致タスクを含む行階層と打ち切りの有無
 */
export const fetchBoardSearch = (q: string): Promise<BoardSearchResult> =>
  requestBoard({ q });

/**
 * `/board` を呼び出し、行階層と打ち切りヘッダーを返す。
 * @param options - ページング・詳細度・検索オプション
 * @returns 行階層と打ち切りの有無
 */
const requestBoard = async (
  options?: FetchBoardOptions,
): Promise<BoardSearchResult> => {
  const params = new URLSearchParams();

  if (options?.row_id !== undefined) {
    params.set("row_id", String(options.row_id));
  }
  if (options?.row_ids !== undefined) {
    params.set("row_ids", options.row_ids.join(","));
  }
  if (options?.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  if (options?.offset !== undefined) {
    params.set("offset", String(options.offset));
  }
  if (options?.detail !== undefined) {
    params.set("detail", options.detail);
  }
  if (options?.q !== undefined && options.q.trim()) {
    params.set("q", options.q.trim());
  }

  const query = params.toString();
  const url = query ? `${API_URL}/board?${query}` : `${API_URL}/board`;
  const { data, headers } = await apiClient.requestWithHeaders<Row[]>(url);
  return {
    rows: data,
    truncated: headers.get("X-Search-Truncated") === "true",
  };
};
