import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { listUserRefs } from "../services/usersService.js";

const router = Router();

router.get(
  "/",
  /**
   * GET /api/users
   * 全ユーザーの ID とユーザー名を返す。行を共有する相手の選択に使う。
   */
  asyncHandler(async (_req, res) => {
    res.json(await listUserRefs());
  }),
);

/** ユーザー一覧 API の Express ルーター。 */
export default router;
