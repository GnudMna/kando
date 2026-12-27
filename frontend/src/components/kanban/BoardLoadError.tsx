import { RefreshCw } from "lucide-react";

interface BoardLoadErrorProps {
  onRetry: () => void;
}

/**
 * ボードを一度も読み込めていないときの表示を描画する。
 * @param onRetry - 再試行コールバック
 * @returns 読み込み失敗 UI の JSX 要素
 */
export function BoardLoadError({ onRetry }: BoardLoadErrorProps) {
  return (
    <div className="board-empty-state" role="alert">
      <p className="board-empty-title">ボードの読み込みに失敗しました</p>
      <p className="board-empty-description">
        時間をおいて、もう一度お試しください。
      </p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        <RefreshCw size={16} aria-hidden="true" />
        再試行
      </button>
    </div>
  );
}
