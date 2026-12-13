import { Router } from "express";
import type { BoardQuery } from "@kando/types/validation";
import { boardQuerySchema } from "@kando/types/validation";
import { validateQuery } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  buildBoardHierarchy,
  filterBoardToNonEmptyTasks,
  getBoard,
  getRowSummaries,
} from "../services/boardService.js";

/** 検索結果が件数上限で打ち切られたことを示す応答ヘッダー名。 */
export const SEARCH_TRUNCATED_HEADER = "X-Search-Truncated";

const router = Router();

export { buildBoardHierarchy, filterBoardToNonEmptyTasks };

/**
 * GET /api/board
 * ボード全体を取得し、行・カラム・タスクの階層構造で返す。
 * `detail=summary` 時は子要素を件数のみ返し、`q` 指定時はサーバー側検索を行う。
 * 検索結果が件数上限で打ち切られたときは、応答ヘッダー `X-Search-Truncated: true` を付ける。
 */
router.get(
  "/",
  validateQuery(boardQuerySchema),
  asyncHandler(async (req, res) => {
    const { rows, truncated } = await getBoard(
      req.userId!,
      res.locals.validatedQuery as BoardQuery,
    );
    if (truncated) {
      res.set(SEARCH_TRUNCATED_HEADER, "true");
    }
    res.json(rows);
  }),
);

/**
 * GET /api/board/rows
 * 全行の目次 (ID・タイトル・並び順・カラム数・タスク数) を並び順で返す。
 * フロントエンドは目次で全行の枠を作り、表示範囲の行だけ `GET /api/board?row_ids=` で中身を取る。
 */
router.get(
  "/rows",
  asyncHandler(async (req, res) => {
    res.json(await getRowSummaries(req.userId!));
  }),
);

/** ボード階層データ取得 API の Express ルーター。 */
export default router;
