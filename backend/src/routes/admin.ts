import { Router } from "express";
import {
  createUserBodySchema,
  resetPasswordBodySchema,
  updateUserAdminBodySchema,
} from "@kando/types/validation";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { parseId, validateBody } from "../middleware/validate.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import {
  createUser,
  deleteUser,
  listAdminUsers,
  resetPassword,
  setUserAdmin,
} from "../services/usersService.js";

const router = Router();

router.use(requireAdmin);

router.get(
  "/users",
  /**
   * GET /api/admin/users
   * 全ユーザーを作成順で返す。
   */
  asyncHandler(async (_req, res) => {
    res.json(await listAdminUsers());
  }),
);

router.post(
  "/users",
  validateBody(createUserBodySchema),
  /**
   * POST /api/admin/users
   * ユーザーを作成する。ユーザー名が使われていれば 409。
   */
  asyncHandler(async (req, res) => {
    const { username, password, is_admin } = req.body as {
      username: string;
      password: string;
      is_admin?: boolean;
    };
    const user = await createUser(username, password, is_admin ?? false);
    res.status(201).json(user);
  }),
);

router.put(
  "/users/:id/password",
  validateBody(resetPasswordBodySchema),
  /**
   * PUT /api/admin/users/:id/password
   * パスワードを再設定し、そのユーザーのログイン中の端末をすべてログアウトさせる。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { password } = req.body as { password: string };
    await resetPassword(id, password, req.userId!, req.sessionId!);
    res.json({ ok: true });
  }),
);

router.put(
  "/users/:id/admin",
  validateBody(updateUserAdminBodySchema),
  /**
   * PUT /api/admin/users/:id/admin
   * 管理者権限を付与・解除する。最後の管理者から外すと 409。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { is_admin } = req.body as { is_admin: boolean };
    res.json(await setUserAdmin(id, is_admin, req.userId!));
  }),
);

router.delete(
  "/users/:id",
  /**
   * DELETE /api/admin/users/:id
   * ユーザーを削除する。所有していた行は操作した管理者の所有に移り、メモは削除される。
   * 自分自身は削除できない (400)。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    await deleteUser(id, req.userId!);
    res.json({ success: true });
  }),
);

/** 管理者向けユーザー管理 API の Express ルーター。 */
export default router;
