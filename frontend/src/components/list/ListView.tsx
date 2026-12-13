import { useLayoutEffect, useRef, useState, useEffect } from "react";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { Plus } from "lucide-react";
import type { Column, Row, Task } from "../../types";
import type { DueHighlightResult } from "../../utils/dueDate";
import { isE2eTestMode } from "../../utils/e2e";
import { ListTaskRow } from "./ListTaskRow";

/** `ListView` コンポーネントの props。 */
interface Props {
  rows: Row[];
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

/** 行ブロックへ渡す props(`rows` を除く共通部分)。 */
type RowBlockProps = Omit<Props, "rows"> & { row: Row };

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
        <button
          type="button"
          className="list-icon-btn list-section-add"
          onClick={() => onAddTask(column.id, row.id)}
          aria-label={`「${column.title}」にタスクを追加`}
          title="タスクを追加"
        >
          <Plus size={15} />
        </button>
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
export function ListView({ rows, ...rest }: Props) {
  if (isE2eTestMode) {
    return (
      <div className="kanban-rows">
        {rows.map((row) => (
          <ListRowBlock key={row.id} row={row} {...rest} />
        ))}
      </div>
    );
  }

  return <VirtualizedListView rows={rows} {...rest} />;
}

function VirtualizedListView({ rows, ...rest }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    if (listRef.current) {
      setScrollMargin(listRef.current.offsetTop);
    }
  }, [rows.length]);

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 280,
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
            <ListRowBlock row={row} {...rest} />
          </div>
        );
      })}
    </div>
  );
}
