import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * ガントチャートの行ブロックごとの横スクロール位置をそろえる。
 *
 * 行ブロックは仮想スクロールで出入りするため、位置は ref に持ち、
 * 新しく表示されたブロックにはその位置を設定する。スクロール中に React の再描画は起こさない。
 *
 * @param initialScrollLeft - 最初に表示する横位置 (px)
 * @param rangeStartMs - 表示期間の開始日時。変わったら同じ日付が見えるよう位置をずらす
 * @param dayWidth - 1 日分の幅 (px)
 * @returns `register`: 横スクロール要素に渡す ref コールバック、`onScroll`: その要素のスクロールハンドラー
 */
export function useGanttScrollSync(
  initialScrollLeft: number,
  rangeStartMs: number,
  dayWidth: number,
) {
  const scrollLeftRef = useRef(initialScrollLeft);
  const elementsRef = useRef(new Set<HTMLDivElement>());
  const prevRangeStartRef = useRef(rangeStartMs);

  const applyToAll = useCallback((left: number, except?: HTMLDivElement) => {
    for (const el of elementsRef.current) {
      if (el !== except && el.scrollLeft !== left) el.scrollLeft = left;
    }
  }, []);

  // 行の追加読み込みで表示期間の開始日が早まったとき、見ていた日付がずれないよう位置を補正する
  useLayoutEffect(() => {
    const prev = prevRangeStartRef.current;
    prevRangeStartRef.current = rangeStartMs;
    if (prev === rangeStartMs) return;
    const shiftedDays = Math.round(
      (prev - rangeStartMs) / (24 * 60 * 60 * 1000),
    );
    scrollLeftRef.current = Math.max(
      0,
      scrollLeftRef.current + shiftedDays * dayWidth,
    );
    applyToAll(scrollLeftRef.current);
  }, [rangeStartMs, dayWidth, applyToAll]);

  const register = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    elementsRef.current.add(el);
    el.scrollLeft = scrollLeftRef.current;
    return () => {
      elementsRef.current.delete(el);
    };
  }, []);

  const onScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const left = e.currentTarget.scrollLeft;
      if (left === scrollLeftRef.current) return;
      scrollLeftRef.current = left;
      applyToAll(left, e.currentTarget);
    },
    [applyToAll],
  );

  return { register, onScroll };
}
