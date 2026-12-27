import { MAX_ROW_TITLE_LENGTH } from "@kando/types/validation";
import { Plus, X } from "lucide-react";
import { InlineNameForm } from "./InlineNameForm";

interface BoardEmptyStatesProps {
  variant: "no-rows" | "no-search-results";
  isAddingRow: boolean;
  newRowTitle: string;
  isSubmittingRow: boolean;
  onNewRowTitleChange: (value: string) => void;
  onSubmitAddRow: () => void;
  onCancelAddRow: () => void;
  onStartAddRow: () => void;
  onClearSearch: () => void;
}

/**
 * ボードの空状態(行なし / 検索結果なし)を描画する。
 * @param variant - 空状態の種類
 * @param isAddingRow - 行追加フォーム表示中か
 * @param newRowTitle - 新規行タイトル入力値
 * @param onNewRowTitleChange - 行タイトル入力変更コールバック
 * @param onSubmitAddRow - 行追加確定コールバック
 * @param onCancelAddRow - 行追加キャンセルコールバック
 * @param onStartAddRow - 行追加開始コールバック
 * @param onClearSearch - 検索クリアコールバック
 * @returns 空状態 UI の JSX 要素
 */
export function BoardEmptyState({
  variant,
  isAddingRow,
  newRowTitle,
  isSubmittingRow,
  onNewRowTitleChange,
  onSubmitAddRow,
  onCancelAddRow,
  onStartAddRow,
  onClearSearch,
}: BoardEmptyStatesProps) {
  if (variant === "no-rows") {
    return (
      <div className="board-empty-state">
        <p className="board-empty-title">まだ行がありません</p>
        <p className="board-empty-description">
          「行を追加」から最初のワークフローを作成しましょう。
        </p>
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
            className="inline-name-form-empty"
          />
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onStartAddRow}
          >
            <Plus size={16} /> 最初の行を追加
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="board-empty-state">
      <p className="board-empty-title">該当するタスクがありません</p>
      <p className="board-empty-description">
        キーワードを変えるか、検索をクリアしてください。
      </p>
      <button type="button" className="btn" onClick={onClearSearch}>
        <X size={16} /> 検索をクリア
      </button>
    </div>
  );
}
