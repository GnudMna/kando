import { RefreshCw, X } from "lucide-react";

interface BoardSearchErrorProps {
  onRetry: () => void;
  onClearSearch: () => void;
}

/**
 * 検索に失敗したときの表示を描画する。
 * @param onRetry - 再試行コールバック
 * @param onClearSearch - 検索クリアコールバック
 * @returns 検索失敗 UI の JSX 要素
 */
export function BoardSearchError({
  onRetry,
  onClearSearch,
}: BoardSearchErrorProps) {
  return (
    <div className="board-empty-state" role="alert">
      <p className="board-empty-title">検索に失敗しました</p>
      <p className="board-empty-description">
        時間をおいて、もう一度お試しください。
      </p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        <RefreshCw size={16} aria-hidden="true" />
        再試行
      </button>
      <button type="button" className="btn" onClick={onClearSearch}>
        <X size={16} aria-hidden="true" /> 検索をクリア
      </button>
    </div>
  );
}
