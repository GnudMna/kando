import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import type { Row, Task } from "../../types";
import { isE2eTestMode } from "../../utils/e2e";
import {
  buildGanttScale,
  dayIndex,
  parseGanttPeriod,
  rangeToDates,
  resolveGanttRange,
  todayUtcMs,
  type GanttPeriod,
} from "../../utils/gantt";
import { useGanttScrollSync } from "../../hooks/useGanttScrollSync";
import { useGanttDateChange } from "../../hooks/useGanttDateChange";
import {
  GANTT_DAY_WIDTH,
  GanttRowBlock,
  type GanttLayout,
} from "./GanttRowBlock";
import { GanttPeriodPicker } from "./GanttPeriodPicker";

/** 最初に表示するとき、今日より何日前を左端にするか。 */
const INITIAL_DAYS_BEFORE_TODAY = 3;

/** 選んだ表示期間を保存する localStorage のキー。 */
export const GANTT_PERIOD_STORAGE_KEY = "kando-gantt-period";

/**
 * 保存済みの表示期間を読み込む。localStorage が使えない環境では「すべて」にする。
 * @returns 表示期間
 */
function loadGanttPeriod(): GanttPeriod {
  try {
    return parseGanttPeriod(
      window.localStorage.getItem(GANTT_PERIOD_STORAGE_KEY),
    );
  } catch {
    return { mode: "all" };
  }
}

/** `GanttView` コンポーネントの props。 */
interface Props {
  rows: Row[];
  onRowHeaderRender: (row: Row) => ReactNode;
  onTaskClick: (task: Task, colId: number) => void;
  /** 最新のタスクへ差分更新を適用するコールバック。バーのドラッグで変えた日付の反映に使う */
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
}

/** 行ブロックへ渡す props(`row` 以外)。 */
type BlockProps = Omit<React.ComponentProps<typeof GanttRowBlock>, "row">;

/**
 * ガントチャート表示(行単位の仮想スクロール)。
 * 読み込み済みの全行で同じ期間・同じ横位置を使い、行をまたいで日付がそろうようにする。
 * @param rows - 表示する行
 * @param onRowHeaderRender - 行ヘッダー描画コールバック
 * @param onTaskClick - タスク(またはそのサブタスク)クリック時のコールバック
 * @param onTaskPatched - バーのドラッグで変えた日付をボードへ反映するコールバック
 * @returns ガントチャートの JSX 要素
 */
export function GanttView({
  rows,
  onRowHeaderRender,
  onTaskClick,
  onTaskPatched,
}: Props) {
  const { changeTaskDates, changeSubtaskDates } =
    useGanttDateChange(onTaskPatched);
  const today = todayUtcMs();
  const [period, setPeriod] = useState<GanttPeriod>(loadGanttPeriod);
  const changePeriod = useCallback((next: GanttPeriod) => {
    setPeriod(next);
    try {
      window.localStorage.setItem(
        GANTT_PERIOD_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      // 保存できなくても表示の切り替えはできるため無視する
    }
  }, []);
  const range = useMemo(
    () => resolveGanttRange(period, rows, today),
    [period, rows, today],
  );
  const layout = useMemo<GanttLayout>(() => {
    const { months, days } = buildGanttScale(range);
    return { range, months, days, today, todayIndex: dayIndex(range, today) };
  }, [range, today]);

  const [collapsedTaskIds, setCollapsedTaskIds] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const onToggleCollapsed = useCallback((taskId: number) => {
    setCollapsedTaskIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(taskId)) next.add(taskId);
      return next;
    });
  }, []);

  // 今日が表示期間内なら少し手前から、期間外なら期間の先頭から表示する
  const todayInRange = layout.todayIndex >= 0 && layout.todayIndex < range.days;
  const { register, onScroll } = useGanttScrollSync(
    todayInRange
      ? Math.max(
          0,
          (layout.todayIndex - INITIAL_DAYS_BEFORE_TODAY) * GANTT_DAY_WIDTH,
        )
      : 0,
    range.startMs,
    GANTT_DAY_WIDTH,
  );

  const blockProps: BlockProps = {
    layout,
    onRowHeaderRender,
    onTaskClick,
    onTaskDatesChange: (task, dates) => void changeTaskDates(task, dates),
    onSubtaskDatesChange: (task, subtask, dates) =>
      void changeSubtaskDates(task, subtask, dates),
    collapsedTaskIds,
    onToggleCollapsed,
    scrollRef: register,
    onScroll,
  };

  const picker = (
    <GanttPeriodPicker
      period={period}
      onPeriodChange={changePeriod}
      currentDates={rangeToDates(range)}
    />
  );

  if (isE2eTestMode) {
    return (
      <>
        {picker}
        <div className="kanban-rows gantt-view">
          {rows.map((row) => (
            <GanttRowBlock key={row.id} row={row} {...blockProps} />
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      {picker}
      <VirtualizedGanttView rows={rows} blockProps={blockProps} />
    </>
  );
}

function VirtualizedGanttView({
  rows,
  blockProps,
}: {
  rows: Row[];
  blockProps: BlockProps;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setScrollMargin(list.offsetTop);
    measure();
    // 直前にある表示期間の欄は「期間指定」の入力やエラー表示で高さが変わり、一覧の位置がずれるため測り直す
    const header = list.previousElementSibling;
    if (!header || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [rows.length]);

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 320,
    overscan: 2,
    scrollMargin,
    measureElement: (element) => element.getBoundingClientRect().height,
  });

  const prevRowCountRef = useRef(rows.length);
  useEffect(() => {
    if (rows.length > prevRowCountRef.current) {
      virtualizer.scrollToIndex(rows.length - 1, { align: "start" });
    }
    prevRowCountRef.current = rows.length;
  }, [rows.length, virtualizer]);

  return (
    <div
      ref={listRef}
      className="kanban-rows list-view-virtual gantt-view"
      style={{ height: virtualizer.getTotalSize(), position: "relative" }}
    >
      {virtualizer.getVirtualItems().map((virtualRow) => {
        const row = rows[virtualRow.index];
        return (
          <div
            key={row.id}
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${virtualRow.start - scrollMargin}px)`,
            }}
          >
            <GanttRowBlock row={row} {...blockProps} />
          </div>
        );
      })}
    </div>
  );
}
