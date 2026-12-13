import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import type { Row } from "../types";

/** 表示範囲の前後で、先に中身を取得しておく行数。スクロールしたときに読み込み中の枠を見せにくくする */
export const PREFETCH_ROWS = 5;

/** 行単位の仮想スクロールの設定。 */
interface Options {
  /** 表示する行 */
  rows: Row[];
  /** 行の高さの見積もり (px)。読み込み中の枠の高さにも使う */
  estimateSize: number;
  /** 表示範囲 (前後の先読み分を含む) の行 ID を受け取る。中身の取得に使う */
  onVisibleRowsChange?: (rowIds: number[]) => void;
  /** この値が変わったら、その ID の行までスクロールする。このタブで行を追加したときに使う */
  scrollToRowId?: number | null;
  /** 一覧の直前の要素の高さの変化を監視し、一覧の位置を測り直す */
  observePreviousSibling?: boolean;
}

/**
 * ウィンドウスクロールの行単位の仮想化。表示範囲の通知と、追加した行へのスクロールも行う。
 * @param options - 設定
 * @returns 一覧要素の ref・仮想化インスタンス・一覧の上端位置
 */
export function useVirtualRows({
  rows,
  estimateSize,
  onVisibleRowsChange,
  scrollToRowId = null,
  observePreviousSibling = false,
}: Options) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setScrollMargin(list.offsetTop);
    measure();
    if (!observePreviousSibling) return;
    const header = list.previousElementSibling;
    if (!header || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [rows.length, observePreviousSibling]);

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => estimateSize,
    overscan: 2,
    scrollMargin,
    // 行の追加・削除で位置がずれても、測った高さを行ごとに保つ
    getItemKey: (index) => rows[index]?.id ?? index,
    measureElement: (element) => element.getBoundingClientRect().height,
  });

  const items = virtualizer.getVirtualItems();
  const firstIndex = items.length > 0 ? items[0].index : -1;
  const lastIndex = items.length > 0 ? items[items.length - 1].index : -1;

  useEffect(() => {
    if (!onVisibleRowsChange || firstIndex < 0) return;
    onVisibleRowsChange(
      rows
        .slice(
          Math.max(0, firstIndex - PREFETCH_ROWS),
          lastIndex + 1 + PREFETCH_ROWS,
        )
        .map((row) => row.id),
    );
  }, [firstIndex, lastIndex, rows, onVisibleRowsChange]);

  // 表示を切り替えて作り直したときにはスクロールしないよう、最初の値は済んだものとする
  const scrolledToRowIdRef = useRef(scrollToRowId);
  useEffect(() => {
    if (scrollToRowId === null || scrollToRowId === scrolledToRowIdRef.current)
      return;
    const index = rows.findIndex((row) => row.id === scrollToRowId);
    if (index < 0) return;
    scrolledToRowIdRef.current = scrollToRowId;
    virtualizer.scrollToIndex(index, { align: "start" });
  }, [scrollToRowId, rows, virtualizer]);

  return { listRef, virtualizer, scrollMargin };
}

/**
 * 仮想化しない表示 (E2E) で、全行を表示範囲として通知する。
 * @param rows - 表示する行
 * @param onVisibleRowsChange - 表示範囲の行 ID を受け取る関数
 */
export function useReportAllRows(
  rows: Row[],
  onVisibleRowsChange: ((rowIds: number[]) => void) | undefined,
): void {
  useEffect(() => {
    onVisibleRowsChange?.(rows.map((row) => row.id));
  }, [rows, onVisibleRowsChange]);
}
