import { Loader2 } from "lucide-react";
import type { Row } from "../../types";

/** `RowPlaceholder` の props。 */
interface RowPlaceholderProps {
  /** 中身を取得していない行 (タイトルだけ表示する) */
  row: Row;
  /** 枠の高さ (px)。仮想スクロールの見積もりと合わせ、読み込み後の位置のずれを小さくする */
  minHeight: number;
}

/**
 * 中身を取得中の行の枠。かんばん・リスト・ガントチャートで共通に使う。
 * @param props - `RowPlaceholderProps`
 * @returns 読み込み中の行の JSX 要素
 */
export function RowPlaceholder({ row, minHeight }: RowPlaceholderProps) {
  return (
    <div
      className="board-row board-row-placeholder"
      role="group"
      aria-busy="true"
      aria-label={`行「${row.title}」を読み込み中`}
      style={{ minHeight }}
    >
      <div className="board-row-header">
        <span className="board-row-title">{row.title}</span>
      </div>
      <div className="board-row-loading">
        <Loader2 size={16} className="icon-spin" aria-hidden="true" />
        読み込み中…
      </div>
    </div>
  );
}
