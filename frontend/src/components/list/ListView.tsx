import { RowPermissionContext } from "../../context/rowPermissionContext";
import { Fragment, useCallback, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import type { Column, Row, Task } from "../../types";
import type { DueHighlightResult } from "../../utils/dueDate";
import { isE2eTestMode } from "../../utils/e2e";
import {
  buildListEntries,
  DEFAULT_LIST_SORT,
  parseListSort,
  toggleListSort,
  type ListSort,
  type ListSortKey,
} from "../../utils/listSort";
import { useReportAllRows, useVirtualRows } from "../../hooks/useVirtualRows";
import { RowPlaceholder } from "../kanban/RowPlaceholder";
import { ListTaskRow } from "./ListTaskRow";

/** リストの行の高さの見積もり (px) */
const LIST_ROW_ESTIMATE = 280;

const NO_UNLOADED_ROWS: ReadonlySet<number> = new Set();

/** 並び順を保存する localStorage のキー。 */
export const LIST_SORT_STORAGE_KEY = "kando-list-sort";

/** 並べ替えられる列の見出し。 */
const SORTABLE_COLUMNS: { key: ListSortKey; label: string }[] = [
  { key: "title", label: "タスク" },
  { key: "status", label: "ステータス" },
  { key: "due", label: "期限" },
];

/**
 * 保存済みの並び順を読み込む。localStorage が使えない環境では既定の並び順にする。
 * @returns 並び順
 */
function loadListSort(): ListSort {
  try {
    return parseListSort(window.localStorage.getItem(LIST_SORT_STORAGE_KEY));
  } catch {
    return DEFAULT_LIST_SORT;
  }
}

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
  /** 行ヘッダーを描画する。`extraActions` は操作ボタンの先頭に加える */
  onRowHeaderRender: (
    row: Row,
    extraActions?: React.ReactNode,
  ) => React.ReactNode;
  onTaskClick: (task: Task, colId: number) => void;
  onDeleteTask: (colId: number, taskId: number) => void;
  onCopyTask: (colId: number, taskId: number) => void;
  onAddTask: (colId: number, rowId: number) => void;
  /** 検索中は一致のないステータスが `rows` に含まれず、先頭のステータスを決められないため `false` にする */
  canAddTask?: boolean;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
}

/** 行ブロックへ渡す props(`rows` と読み込み関連を除く共通部分)。 */
type RowBlockProps = Omit<
  Props,
  "rows" | "unloadedRowIds" | "onVisibleRowsChange" | "scrollToRowId"
> & {
  row: Row;
  sort: ListSort;
  onSortChange: (key: ListSortKey) => void;
};

/**
 * 列の見出し。列名を押すと、その列で並べ替える。
 * @param sort - 現在の並び順
 * @param onSortChange - 並べ替える列の変更コールバック
 * @returns 見出し行の JSX 要素
 */
function ListHead({
  sort,
  onSortChange,
}: Pick<RowBlockProps, "sort" | "onSortChange">) {
  return (
    <div className="list-head">
      {SORTABLE_COLUMNS.map(({ key, label }) => {
        const active = sort.key === key;
        const order = sort.direction === "asc" ? "昇順" : "降順";
        const Arrow = sort.direction === "asc" ? ArrowUp : ArrowDown;
        return (
          <button
            key={key}
            type="button"
            className={`list-head-btn list-head-${key}${active ? " is-active" : ""}`}
            onClick={() => onSortChange(key)}
            aria-label={`${label}で並べ替え${active ? ` (現在: ${order})` : ""}`}
          >
            {label}
            {active && <Arrow size={12} />}
          </button>
        );
      })}
      <span className="list-head-label">進捗・コメント</span>
    </div>
  );
}

/**
 * 1行分のリストビューブロックを描画する。全ステータスのタスクを 1 つの表にまとめる。
 * @param props - `RowBlockProps`
 * @returns 行ブロックの JSX 要素
 */
function ListRowBlock({
  row,
  sort,
  onSortChange,
  onRowHeaderRender,
  onAddTask,
  canAddTask = true,
  taskDueHighlights,
  ...rest
}: RowBlockProps) {
  const entries = useMemo(
    () => buildListEntries(row.columns, sort),
    [row.columns, sort],
  );
  const firstColumn: Column | undefined = row.columns[0];

  return (
    <RowPermissionContext.Provider value={row.permission}>
      <div className="board-row">
        {onRowHeaderRender(
          row,
          canAddTask && firstColumn && row.permission === "edit" && (
            <button
              type="button"
              className="btn btn-ghost btn-compact"
              onClick={() => onAddTask(firstColumn.id, row.id)}
              aria-label={`「${firstColumn.title}」にタスクを追加`}
              title={`「${firstColumn.title}」に追加します`}
            >
              <Plus size={14} /> タスクを追加
            </button>
          ),
        )}
        <div className="list-view-body">
          {entries.length === 0 ? (
            <div className="list-view-empty">
              {firstColumn ? "タスクがありません" : "カラムがありません"}
            </div>
          ) : (
            <>
              <ListHead sort={sort} onSortChange={onSortChange} />
              {entries.map(({ task, columnId, status }) => (
                <ListTaskRow
                  key={task.id}
                  task={task}
                  columnId={columnId}
                  status={status}
                  dueHighlight={taskDueHighlights.get(task.id)}
                  {...rest}
                />
              ))}
            </>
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
 * @param onAddTask - タスク追加コールバック。先頭のステータスに追加する
 * @param canAddTask - タスクの追加ボタンを出すか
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
  const [sort, setSort] = useState<ListSort>(loadListSort);
  const changeSort = useCallback(
    (key: ListSortKey) => {
      const next = toggleListSort(sort, key);
      setSort(next);
      try {
        window.localStorage.setItem(
          LIST_SORT_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // 保存できなくても並べ替えはできるため無視する
      }
    },
    [sort],
  );

  const renderRow = (row: Row) =>
    unloadedRowIds.has(row.id) ? (
      <RowPlaceholder row={row} minHeight={LIST_ROW_ESTIMATE} />
    ) : (
      <ListRowBlock row={row} sort={sort} onSortChange={changeSort} {...rest} />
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
