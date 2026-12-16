import { createContext } from "react";
import type { RowMoveDirection } from "../hooks/useBoard/boardOptimisticUpdates";

/** 行の見出しから行を並べ替えるための値。 */
export type RowOrder = {
  /** 先頭の行 ID */
  firstRowId: number | undefined;
  /** 末尾の行 ID */
  lastRowId: number | undefined;
  /** 移動の通信中かどうか */
  isMoving: boolean;
  /** 行を 1 つ上か下へ動かす */
  moveRow: (rowId: number, direction: RowMoveDirection) => Promise<void>;
};

/** 並べ替えできない表示 (検索結果など) では `null`。 */
export const RowOrderContext = createContext<RowOrder | null>(null);
