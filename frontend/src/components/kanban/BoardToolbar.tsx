import { MAX_ROW_TITLE_LENGTH } from "@kando/types/validation";
import { useId } from "react";
import {
  ChartGantt,
  Plus,
  LayoutTemplate,
  List,
  Search,
  X,
} from "lucide-react";
import type { ViewMode } from "../../types";
import { InlineNameForm } from "./InlineNameForm";
import { MAX_DUE_SOON_DAYS, normalizeDueSoonDays } from "../../utils/dueDate";

interface BoardToolbarProps {
  isAddingRow: boolean;
  newRowTitle: string;
  isSubmittingRow: boolean;
  onNewRowTitleChange: (value: string) => void;
  onSubmitAddRow: () => void;
  onCancelAddRow: () => void;
  onStartAddRow: () => void;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  isSearchActive: boolean;
  dueSoonDays: number;
  onDueSoonDaysChange: (value: number) => void;
  boardStats: { rows: number; columns: number; tasks: number };
  /** 検索に失敗して件数が分からないときは `null` */
  matchedTaskCount: number | null;
  /** 一致が多く、サーバーが件数上限で打ち切ったとき `true` */
  isSearchTruncated: boolean;
  isDeferredSearchActive: boolean;
  activeViewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

/**
 * ボード上部のツールバー(表示切替・検索・期限設定・行追加・統計)を描画する。
 * @param props - `BoardToolbarProps`(同ファイル interface を参照)
 * @returns ツールバーの JSX 要素
 */
export function BoardToolbar({
  isAddingRow,
  newRowTitle,
  isSubmittingRow,
  onNewRowTitleChange,
  onSubmitAddRow,
  onCancelAddRow,
  onStartAddRow,
  searchQuery,
  onSearchQueryChange,
  isSearchActive,
  dueSoonDays,
  onDueSoonDaysChange,
  boardStats,
  matchedTaskCount,
  isSearchTruncated,
  isDeferredSearchActive,
  activeViewMode,
  onViewModeChange,
}: BoardToolbarProps) {
  const taskSearchInputId = useId();
  const dueSoonDaysInputId = useId();

  return (
    <div className="board-toolbar">
      <div className="board-toolbar-main">
        <div className="view-switch" role="tablist" aria-label="表示モード">
          <button
            type="button"
            className={`view-switch-btn${activeViewMode === "kanban" ? " is-active" : ""}`}
            onClick={() => onViewModeChange("kanban")}
            aria-pressed={activeViewMode === "kanban"}
            disabled={isSearchActive}
            title={
              isSearchActive ? "検索中はリスト表示のみ利用できます" : undefined
            }
          >
            <LayoutTemplate size={15} /> かんばん
          </button>
          <button
            type="button"
            className={`view-switch-btn${activeViewMode === "list" ? " is-active" : ""}`}
            onClick={() => onViewModeChange("list")}
            aria-pressed={activeViewMode === "list"}
          >
            <List size={15} /> リスト
          </button>
          <button
            type="button"
            className={`view-switch-btn${activeViewMode === "gantt" ? " is-active" : ""}`}
            onClick={() => onViewModeChange("gantt")}
            aria-pressed={activeViewMode === "gantt"}
            disabled={isSearchActive}
            title={
              isSearchActive ? "検索中はリスト表示のみ利用できます" : undefined
            }
          >
            <ChartGantt size={15} /> ガント
          </button>
        </div>

        <div className="task-search" role="search">
          <label htmlFor={taskSearchInputId} className="visually-hidden">
            タスク検索
          </label>
          <Search size={15} className="task-search-icon" aria-hidden="true" />
          <input
            id={taskSearchInputId}
            type="search"
            className="task-search-input"
            placeholder="タスク名・サブタスク・コメントで検索"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.currentTarget.value)}
          />
          {isSearchActive && (
            <button
              type="button"
              className="task-search-clear"
              onClick={() => onSearchQueryChange("")}
              aria-label="検索キーワードをクリア"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="board-toolbar-right">
          <div className="due-soon-setting">
            <label htmlFor={dueSoonDaysInputId} className="due-soon-label">
              期限間近の強調
            </label>
            <input
              id={dueSoonDaysInputId}
              type="number"
              min={0}
              max={MAX_DUE_SOON_DAYS}
              step={1}
              className="due-soon-input"
              value={dueSoonDays}
              onChange={(e) => {
                const next = e.currentTarget.valueAsNumber;
                if (Number.isNaN(next)) return;
                onDueSoonDaysChange(normalizeDueSoonDays(next));
              }}
            />
            <span className="due-soon-unit">日以内</span>
          </div>

          {isAddingRow ? (
            <InlineNameForm
              label="行のタイトル"
              maxLength={MAX_ROW_TITLE_LENGTH}
              placeholder="行のタイトルを入力"
              value={newRowTitle}
              isSubmitting={isSubmittingRow}
              onChange={onNewRowTitleChange}
              onSubmit={onSubmitAddRow}
              onCancel={onCancelAddRow}
              className="inline-name-form-toolbar"
            />
          ) : (
            <button
              type="button"
              className="btn btn-primary board-add-row-btn"
              onClick={onStartAddRow}
            >
              <Plus size={16} /> 行を追加
            </button>
          )}
        </div>
      </div>

      <div className="board-toolbar-meta">
        <div className="board-stats" aria-label="ボード統計">
          <span className="stat-item">
            <strong>{boardStats.rows}</strong> 行
          </span>
          <span className="stat-item">
            <strong>{boardStats.columns}</strong> 列
          </span>
          <span className="stat-item">
            <strong>{boardStats.tasks}</strong> タスク
          </span>
          {isDeferredSearchActive && matchedTaskCount !== null && (
            <span className="stat-item stat-item-accent">
              <strong>{matchedTaskCount}</strong> 件ヒット
            </span>
          )}
        </div>

        {isDeferredSearchActive && isSearchTruncated && (
          <p className="task-search-hint" role="status">
            一致するタスクが多いため、一部のみ表示しています。キーワードを絞り込んでください。
          </p>
        )}

        {isSearchActive && (
          <p className="task-search-hint">
            検索中は並び順の整合性のためリスト表示に切り替わります。
          </p>
        )}
      </div>
    </div>
  );
}
