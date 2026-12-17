import {
  RowPermissionContext,
  useCanEditRow,
} from "../../context/rowPermissionContext";
import {
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type UIEvent,
} from "react";
import type { DateRange, SubtaskSchedule } from "@kando/types";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { Column, Row, Task } from "../../types";
import {
  formatGanttPeriod,
  getGanttBar,
  getSubtaskSchedule,
  isGanttOverdue,
  shiftGanttDates,
  weekdayOffset,
  type GanttDay,
  type GanttDragMode,
  type GanttMonth,
  type GanttRange,
} from "../../utils/gantt";

/** 1 日分の幅 (px)。 */
export const GANTT_DAY_WIDTH = 28;

/** 行ブロックが共有する表示設定。 */
export interface GanttLayout {
  range: GanttRange;
  months: GanttMonth[];
  days: GanttDay[];
  /** 今日の、表示開始日からの日数 */
  todayIndex: number;
  /** 今日の UTC 0 時の時刻 */
  today: number;
}

interface GanttRowBlockProps {
  row: Row;
  layout: GanttLayout;
  onRowHeaderRender: (row: Row) => ReactNode;
  onTaskClick: (task: Task, colId: number) => void;
  /** バーのドラッグで変えたタスクの日付を保存する */
  onTaskDatesChange: (task: Task, dates: DateRange) => void;
  /** バーのドラッグで変えたサブタスクの日付を保存する */
  onSubtaskDatesChange: (
    task: Task,
    subtask: SubtaskSchedule,
    dates: DateRange,
  ) => void;
  /** サブタスクを畳んでいるタスクの ID */
  collapsedTaskIds: ReadonlySet<number>;
  onToggleCollapsed: (taskId: number) => void;
  /** 横スクロール要素に渡す ref コールバック (行ブロック間で位置をそろえる) */
  scrollRef: (el: HTMLDivElement | null) => void;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
}

/** ドラッグ中の状態。 */
interface BarDragState {
  mode: GanttDragMode;
  pointerId: number;
  originX: number;
  /** ずらした日数 */
  days: number;
  /** 押してから動いたか。動いていなければ離したときにクリックとして扱う */
  moved: boolean;
}

/** ドラッグとみなす移動量 (px)。これ未満ならクリックとして扱う。 */
const DRAG_THRESHOLD_PX = 4;

/**
 * 開始日・期限日からバーを描画する。どちらも未設定なら何も描画しない。
 *
 * バーはドラッグで日付を変えられる。全体をつかむと期間を保ったまま移動し、
 * 期間のバーは左右の端をつかむと開始日・期限日だけを変える。
 * ドラッグ中は再描画をこのバーだけに留め、離したときに 1 回だけ `onDatesChange` を呼ぶ。
 * 動かさずに離した場合は `onOpen` (編集画面を開く) を呼ぶ。
 *
 * @param props - 日付・完了状態・表示設定・操作コールバック
 * @returns バーの JSX 要素
 */
function GanttBarView({
  startDate,
  dueDate,
  completed,
  layout,
  variant,
  label,
  onDatesChange,
  onOpen,
}: {
  startDate: string | null | undefined;
  dueDate: string | null | undefined;
  completed: boolean;
  layout: GanttLayout;
  variant: "task" | "subtask";
  label: string;
  onDatesChange: (dates: DateRange) => void;
  onOpen: () => void;
}) {
  const canEdit = useCanEditRow();
  const [drag, setDrag] = useState<BarDragState | null>(null);
  const original: DateRange = {
    start_date: startDate ?? null,
    due_date: dueDate ?? null,
  };
  const shown = drag
    ? shiftGanttDates(original, drag.mode, drag.days)
    : original;
  const bar = getGanttBar(layout.range, shown.start_date, shown.due_date);
  if (!bar) return null;

  const handlePointerDown = (e: PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    // 編集できない行ではドラッグを始めず、クリックで詳細を開くだけにする
    if (!canEdit) {
      onOpen();
      return;
    }
    // テキスト選択や横スクロールの開始を防ぐ
    e.preventDefault();
    const mode =
      ((e.target as HTMLElement).dataset.dragMode as
        GanttDragMode | undefined) ?? "move";
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      mode,
      pointerId: e.pointerId,
      originX: e.clientX,
      days: 0,
      moved: false,
    });
  };

  const handlePointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.originX;
    const days = Math.round(dx / GANTT_DAY_WIDTH);
    const moved = drag.moved || Math.abs(dx) >= DRAG_THRESHOLD_PX;
    if (days !== drag.days || moved !== drag.moved) {
      setDrag({ ...drag, days, moved });
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLSpanElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    setDrag(null);
    if (!drag.moved) {
      onOpen();
      return;
    }
    if (drag.days === 0) return;
    const next = shiftGanttDates(original, drag.mode, drag.days);
    if (
      next.start_date !== original.start_date ||
      next.due_date !== original.due_date
    ) {
      onDatesChange(next);
    }
  };

  const classes = [
    "gantt-bar",
    `gantt-bar-${variant}`,
    `gantt-bar-${bar.kind}`,
    completed ? "gantt-bar-done" : "",
    isGanttOverdue(shown.due_date, completed, layout.today)
      ? "gantt-bar-overdue"
      : "",
    drag?.moved ? "is-dragging" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const title = `${label}: ${formatGanttPeriod(shown.start_date, shown.due_date)}（${canEdit ? "ドラッグで日付を変更、クリックで編集" : "クリックで詳細を表示"}）`;
  const pointerHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: () => setDrag(null),
  };

  if (bar.kind === "milestone") {
    return (
      <span
        className={classes}
        style={{ left: (bar.at + 0.5) * GANTT_DAY_WIDTH }}
        title={title}
        aria-hidden="true"
        {...pointerHandlers}
      />
    );
  }
  const start = bar.start;
  const end = bar.kind === "range" ? bar.end : bar.start;
  return (
    <span
      className={classes}
      style={{
        left: start * GANTT_DAY_WIDTH,
        width: (end - start + 1) * GANTT_DAY_WIDTH,
      }}
      title={title}
      aria-hidden="true"
      {...pointerHandlers}
    >
      {bar.kind === "range" && canEdit && (
        <>
          <span
            className="gantt-bar-handle gantt-bar-handle-start"
            data-drag-mode="start"
          />
          <span
            className="gantt-bar-handle gantt-bar-handle-end"
            data-drag-mode="end"
          />
        </>
      )}
    </span>
  );
}

/**
 * タイムライン 1 行分の背景に今日の位置の縦線を描画する。
 * 行ブロック全体に 1 本引くと、横スクロール時に名前欄の下へ潜った線が行の境界線から透けるため、行ごとに描く。
 * @param props - 表示設定
 * @returns 縦線の JSX 要素
 */
function GanttTodayMarker({ layout }: { layout: GanttLayout }) {
  return (
    <span
      className="gantt-today"
      style={{ left: (layout.todayIndex + 0.5) * GANTT_DAY_WIDTH }}
      aria-hidden="true"
    />
  );
}

/**
 * 月と日の目盛りを描画する。
 * @param props - 表示設定
 * @returns 目盛りの JSX 要素
 */
function GanttScaleHeader({ layout }: { layout: GanttLayout }) {
  return (
    <div className="gantt-header" aria-hidden="true">
      <div className="gantt-name-cell gantt-header-name">タスク</div>
      <div className="gantt-scale">
        <div className="gantt-scale-months">
          {layout.months.map((month) => (
            <div
              key={month.key}
              className="gantt-scale-month"
              style={{ width: month.days * GANTT_DAY_WIDTH }}
            >
              <span className="gantt-scale-month-label">{month.label}</span>
            </div>
          ))}
        </div>
        <div className="gantt-scale-days">
          {layout.days.map((day) => (
            <div
              key={day.index}
              className={`gantt-scale-day${day.weekend ? " is-weekend" : ""}${day.index === layout.todayIndex ? " is-today" : ""}`}
            >
              {day.date}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * タスク 1 件と、その配下のサブタスクの行を描画する。
 * @param props - タスク・所属カラム・表示設定・操作コールバック
 * @returns タスク行の JSX 要素
 */
function GanttTaskLines({
  task,
  column,
  layout,
  collapsed,
  onToggleCollapsed,
  onTaskClick,
  onTaskDatesChange,
  onSubtaskDatesChange,
}: {
  task: Task;
  column: Column;
  layout: GanttLayout;
  collapsed: boolean;
  onToggleCollapsed: (taskId: number) => void;
  onTaskClick: (task: Task, colId: number) => void;
  onTaskDatesChange: GanttRowBlockProps["onTaskDatesChange"];
  onSubtaskDatesChange: GanttRowBlockProps["onSubtaskDatesChange"];
}) {
  const subtasks = getSubtaskSchedule(task);
  const openTask = () => onTaskClick(task, column.id);

  return (
    <div className="gantt-task-group" role="listitem">
      <div
        className={`gantt-line gantt-line-task${task.completed ? " is-done" : ""}`}
      >
        <div className="gantt-name-cell">
          {subtasks.length > 0 ? (
            <button
              type="button"
              className="gantt-toggle"
              onClick={() => onToggleCollapsed(task.id)}
              aria-expanded={!collapsed}
              aria-label={`「${task.content}」のサブタスクを${collapsed ? "表示" : "隠す"}`}
            >
              {collapsed ? (
                <ChevronRight size={14} />
              ) : (
                <ChevronDown size={14} />
              )}
            </button>
          ) : (
            <span className="gantt-toggle-spacer" />
          )}
          <button type="button" className="gantt-name" onClick={openTask}>
            <span className="gantt-name-text">{task.content}</span>
            <span className="gantt-name-meta">
              {column.title} ·{" "}
              {formatGanttPeriod(task.start_date, task.due_date)}
            </span>
          </button>
        </div>
        <div className="gantt-track">
          <GanttTodayMarker layout={layout} />
          <GanttBarView
            startDate={task.start_date}
            dueDate={task.due_date}
            completed={task.completed}
            layout={layout}
            variant="task"
            label={task.content}
            onDatesChange={(dates) => onTaskDatesChange(task, dates)}
            onOpen={openTask}
          />
        </div>
      </div>

      {!collapsed &&
        subtasks.map((subtask) => {
          const done = task.completed || subtask.completed;
          return (
            <div
              key={subtask.id}
              className={`gantt-line gantt-line-subtask${done ? " is-done" : ""}`}
            >
              <div className="gantt-name-cell">
                <span className="gantt-toggle-spacer" />
                <button
                  type="button"
                  className="gantt-name gantt-name-subtask"
                  onClick={openTask}
                >
                  <span className="gantt-name-text">{subtask.content}</span>
                  <span className="gantt-name-meta">
                    {formatGanttPeriod(subtask.start_date, subtask.due_date)}
                  </span>
                </button>
              </div>
              <div className="gantt-track">
                <GanttTodayMarker layout={layout} />
                <GanttBarView
                  startDate={subtask.start_date}
                  dueDate={subtask.due_date}
                  completed={done}
                  layout={layout}
                  variant="subtask"
                  label={subtask.content}
                  onDatesChange={(dates) =>
                    onSubtaskDatesChange(task, subtask, dates)
                  }
                  onOpen={openTask}
                />
              </div>
            </div>
          );
        })}
    </div>
  );
}

/**
 * ボードの 1 行分のガントチャートを描画する。タスクはカラム順・カラム内の表示順に並べる。
 * @param props - `GanttRowBlockProps`
 * @returns 行ブロックの JSX 要素
 */
export function GanttRowBlock({
  row,
  layout,
  onRowHeaderRender,
  onTaskClick,
  onTaskDatesChange,
  onSubtaskDatesChange,
  collapsedTaskIds,
  onToggleCollapsed,
  scrollRef,
  onScroll,
}: GanttRowBlockProps) {
  const timelineWidth = layout.range.days * GANTT_DAY_WIDTH;
  const hasTasks = row.columns.some((column) => column.tasks.length > 0);
  const gridStyle = {
    "--gantt-day-width": `${GANTT_DAY_WIDTH}px`,
    "--gantt-timeline-width": `${timelineWidth}px`,
    // 土日の網掛けは月曜始まりの 7 日周期なので、表示開始日の曜日だけ左へずらす
    "--gantt-week-offset": `${-weekdayOffset(layout.range) * GANTT_DAY_WIDTH}px`,
  } as CSSProperties;

  return (
    <RowPermissionContext.Provider value={row.permission}>
      <div className="board-row">
        {onRowHeaderRender(row)}
        {hasTasks ? (
          <div className="gantt-scroll" ref={scrollRef} onScroll={onScroll}>
            <div className="gantt-grid" style={gridStyle}>
              <GanttScaleHeader layout={layout} />
              <div role="list" aria-label={`${row.title} のタスク`}>
                {row.columns.flatMap((column) =>
                  column.tasks.map((task) => (
                    <GanttTaskLines
                      key={task.id}
                      task={task}
                      column={column}
                      layout={layout}
                      collapsed={collapsedTaskIds.has(task.id)}
                      onToggleCollapsed={onToggleCollapsed}
                      onTaskClick={onTaskClick}
                      onTaskDatesChange={onTaskDatesChange}
                      onSubtaskDatesChange={onSubtaskDatesChange}
                    />
                  )),
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="list-view-empty">タスクがありません</div>
        )}
      </div>
    </RowPermissionContext.Provider>
  );
}
