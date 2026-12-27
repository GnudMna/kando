import {
  Fragment,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react";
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
import { useReportAllRows, useVirtualRows } from "../../hooks/useVirtualRows";
import { RowPlaceholder } from "../kanban/RowPlaceholder";
import {
  GANTT_DAY_WIDTH,
  GanttRowBlock,
  type GanttLayout,
} from "./GanttRowBlock";
import { GanttPeriodPicker } from "./GanttPeriodPicker";

/** 最初に表示するとき、今日より何日前を左端にするか。 */
const INITIAL_DAYS_BEFORE_TODAY = 3;

/** ガントチャートの行の高さの見積もり (px) */
const GANTT_ROW_ESTIMATE = 320;

const NO_UNLOADED_ROWS: ReadonlySet<number> = new Set();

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
  /** 中身を取得していない行の ID。読み込み中の枠で表示する */
  unloadedRowIds?: ReadonlySet<number>;
  /** 表示範囲の行 ID を受け取る。中身の取得に使う */
  onVisibleRowsChange?: (rowIds: number[]) => void;
  /** この値が変わったら、その行までスクロールする */
  scrollToRowId?: number | null;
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
  unloadedRowIds = NO_UNLOADED_ROWS,
  onVisibleRowsChange,
  scrollToRowId = null,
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
      truncated={range.truncated}
    />
  );

  const renderRow = (row: Row) =>
    unloadedRowIds.has(row.id) ? (
      <RowPlaceholder row={row} minHeight={GANTT_ROW_ESTIMATE} />
    ) : (
      <GanttRowBlock row={row} {...blockProps} />
    );

  if (isE2eTestMode) {
    return (
      <>
        {picker}
        <AllGanttRows
          rows={rows}
          renderRow={renderRow}
          onVisibleRowsChange={onVisibleRowsChange}
        />
      </>
    );
  }

  return (
    <>
      {picker}
      <VirtualizedGanttView
        rows={rows}
        renderRow={renderRow}
        onVisibleRowsChange={onVisibleRowsChange}
        scrollToRowId={scrollToRowId}
      />
    </>
  );
}

/** 仮想化しない描画 (E2E) と仮想化した描画で共通の props。 */
type RowListProps = {
  rows: Row[];
  renderRow: (row: Row) => ReactNode;
  onVisibleRowsChange?: (rowIds: number[]) => void;
};

/** 仮想化せずに全行を描画する (E2E 用)。 */
function AllGanttRows({ rows, renderRow, onVisibleRowsChange }: RowListProps) {
  useReportAllRows(rows, onVisibleRowsChange);
  return (
    <div className="kanban-rows gantt-view">
      {rows.map((row) => (
        <Fragment key={row.id}>{renderRow(row)}</Fragment>
      ))}
    </div>
  );
}

function VirtualizedGanttView({
  rows,
  renderRow,
  onVisibleRowsChange,
  scrollToRowId,
}: RowListProps & { scrollToRowId: number | null }) {
  // 直前にある表示期間の欄は「期間指定」の入力やエラー表示で高さが変わり、一覧の位置がずれるため測り直す
  const { listRef, virtualizer, scrollMargin } = useVirtualRows({
    rows,
    estimateSize: GANTT_ROW_ESTIMATE,
    onVisibleRowsChange,
    scrollToRowId,
    observePreviousSibling: true,
  });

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
            {renderRow(row)}
          </div>
        );
      })}
    </div>
  );
}
