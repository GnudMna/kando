import { RowPermissionContext } from "../../context/rowPermissionContext";
import { Fragment } from "react";
import { Plus } from "lucide-react";
import type { Column, Row, Task } from "../../types";
import type { DueHighlightResult } from "../../utils/dueDate";
import { isE2eTestMode } from "../../utils/e2e";
import { useReportAllRows, useVirtualRows } from "../../hooks/useVirtualRows";
import { RowPlaceholder } from "../kanban/RowPlaceholder";
import { ListTaskRow } from "./ListTaskRow";

/** リストの行の高さの見積もり (px) */
const LIST_ROW_ESTIMATE = 280;

const NO_UNLOADED_ROWS: ReadonlySet<number> = new Set();

/** `ListView` コンポーネントの props。 */
interface Props {
  rows: Row[];
  /** 中身を取得していない行の ID。読み込み中の枠で表示する */
  unloadedRowIds?: ReadonlySet<number>;
  /** 表示範囲の行 ID を受け取る。中身の取得に使う */
  onVisibleRowsChange?: (rowIds: number[]) => void;
  /** この値が変わったら、その行までスクロールする */
  scrollToRowId?: number | null;
  taskDueHighlights: Map<number, DueHighlightResult>;
  /** サブタスク期限の「期限が近い」判定日数 */
  dueSoonDays: number;
  onRowHeaderRender: (row: Row) => React.ReactNode;
  onTaskClick: (task: Task, colId: number) => void;
  onDeleteTask: (colId: number, taskId: number) => void;
  onCopyTask: (colId: number, taskId: number) => void;
  onAddTask: (colId: number, rowId: number) => void;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
}

/** 行ブロックへ渡す props(`rows` と読み込み関連を除く共通部分)。 */
type RowBlockProps = Omit<
  Props,
  "rows" | "unloadedRowIds" | "onVisibleRowsChange" | "scrollToRowId"
> & { row: Row };

/**
 * カラム(ステータス)1 つ分のセクション。見出しに件数とタスク追加ボタンを置く。
 * @param props - カラムと行ブロック共通の props
 * @returns セクションの JSX 要素
 */
function ListColumnSection({
  column,
  row,
  taskDueHighlights,
  dueSoonDays,
  onTaskClick,
  onDeleteTask,
  onCopyTask,
  onAddTask,
  onTaskUpdated,
  onTaskPatched,
}: Omit<RowBlockProps, "onRowHeaderRender"> & { column: Column }) {
  const doneCount = column.tasks.filter((t) => t.completed).length;

  return (
    <section className="list-section" aria-label={column.title}>
      <div className="list-section-header">
        <h3 className="list-section-title">{column.title}</h3>
        <span
          className="list-section-count"
          title={`${column.tasks.length} 件中 ${doneCount} 件完了`}
        >
          {column.tasks.length}
        </span>
        {row.permission === "edit" && (
          <button
            type="button"
            className="list-icon-btn list-section-add"
            onClick={() => onAddTask(column.id, row.id)}
            aria-label={`「${column.title}」にタスクを追加`}
            title="タスクを追加"
          >
            <Plus size={15} />
          </button>
        )}
      </div>

      {column.tasks.length > 0 && (
        <div className="list-section-body">
          {column.tasks.map((task) => (
            <ListTaskRow
              key={task.id}
              task={task}
              columnId={column.id}
              dueHighlight={taskDueHighlights.get(task.id)}
              dueSoonDays={dueSoonDays}
              onTaskClick={onTaskClick}
              onDeleteTask={onDeleteTask}
              onCopyTask={onCopyTask}
              onTaskUpdated={onTaskUpdated}
              onTaskPatched={onTaskPatched}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * 1行分のリストビューブロックを描画する。タスクはカラム(ステータス)ごとにまとめる。
 * @param props - `RowBlockProps`
 * @returns 行ブロックの JSX 要素
 */
function ListRowBlock({ row, onRowHeaderRender, ...rest }: RowBlockProps) {
  return (
    <RowPermissionContext.Provider value={row.permission}>
      <div className="board-row">
        {onRowHeaderRender(row)}
        <div className="list-view-body">
          {row.columns.length === 0 ? (
            <div className="list-view-empty">カラムがありません</div>
          ) : (
            row.columns.map((column) => (
              <ListColumnSection
                key={column.id}
                column={column}
                row={row}
                {...rest}
              />
            ))
          )}
        </div>
      </div>
    </RowPermissionContext.Provider>
  );
}

/**
 * リストビューコンポーネント(行単位の仮想スクロール)。
 * @param rows - 表示する行配列
 * @param taskDueHighlights - タスク ID → 期限強調状態のマップ
 * @param dueSoonDays - サブタスク期限の「期限が近い」判定日数
 * @param onRowHeaderRender - 行ヘッダー描画コールバック
 * @param onTaskClick - タスククリックコールバック
 * @param onDeleteTask - タスク削除コールバック(確認後に呼ばれる)
 * @param onCopyTask - タスクコピーコールバック
 * @param onAddTask - タスク追加コールバック
 * @param onTaskUpdated - タスク全体の置き換えコールバック
 * @param onTaskPatched - 最新のタスクへ差分更新を適用するコールバック
 * @returns リストビューの JSX 要素
 */
export function ListView({
  rows,
  unloadedRowIds = NO_UNLOADED_ROWS,
  onVisibleRowsChange,
  scrollToRowId = null,
  ...rest
}: Props) {
  const renderRow = (row: Row) =>
    unloadedRowIds.has(row.id) ? (
      <RowPlaceholder row={row} minHeight={LIST_ROW_ESTIMATE} />
    ) : (
      <ListRowBlock row={row} {...rest} />
    );

  if (isE2eTestMode) {
    return (
      <AllListRows
        rows={rows}
        renderRow={renderRow}
        onVisibleRowsChange={onVisibleRowsChange}
      />
    );
  }

  return (
    <VirtualizedListView
      rows={rows}
      renderRow={renderRow}
      onVisibleRowsChange={onVisibleRowsChange}
      scrollToRowId={scrollToRowId}
    />
  );
}

/** 仮想化しない描画 (E2E) と仮想化した描画で共通の props。 */
type RowListProps = {
  rows: Row[];
  renderRow: (row: Row) => React.ReactNode;
  onVisibleRowsChange?: (rowIds: number[]) => void;
};

/** 仮想化せずに全行を描画する (E2E 用)。 */
function AllListRows({ rows, renderRow, onVisibleRowsChange }: RowListProps) {
  useReportAllRows(rows, onVisibleRowsChange);
  return (
    <div className="kanban-rows">
      {rows.map((row) => (
        <Fragment key={row.id}>{renderRow(row)}</Fragment>
      ))}
    </div>
  );
}

function VirtualizedListView({
  rows,
  renderRow,
  onVisibleRowsChange,
  scrollToRowId,
}: RowListProps & { scrollToRowId: number | null }) {
  const { listRef, virtualizer, scrollMargin } = useVirtualRows({
    rows,
    estimateSize: LIST_ROW_ESTIMATE,
    onVisibleRowsChange,
    scrollToRowId,
  });

  return (
    <div
      ref={listRef}
      className="kanban-rows list-view-virtual"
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
