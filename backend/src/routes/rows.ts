import { Router } from "express";
import {
  addRowMember,
  createRow,
  createRowWithDefaultColumns,
  deleteRow,
  getRowMembers,
  moveRow,
  removeRowMember,
  setRowMemberPermission,
  updateRowTitle,
} from "../services/rowsService.js";
import { parseId, validateBody } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  addRowMemberBodySchema,
  createRowBodySchema,
  moveRowBodySchema,
  updateRowMemberBodySchema,
  updateRowTitleBodySchema,
  type MoveRowBody,
  type UpdateRowMemberBody,
} from "@kando/types/validation";
import { addChangeRecipients } from "../middleware/publishChanges.js";
import { withRebalanced } from "../utils/positionSlot.js";

const router = Router();

router.post(
  "/",
  validateBody(createRowBodySchema),
  /**
   * POST /api/rows
   * 行を作成する。
   */
  asyncHandler(async (req, res) => {
    const { title, position } = req.body as { title: string; position: number };
    const row = await createRow(title, position, req.userId!);
    res.json(row);
  }),
);

router.post(
  "/with-default-columns",
  validateBody(createRowBodySchema),
  /**
   * POST /api/rows/with-default-columns
   * 行とデフォルト3カラムを単一トランザクションで作成する。
   */
  asyncHandler(async (req, res) => {
    const { title, position } = req.body as { title: string; position: number };
    const rowWithDefaultColumns = await createRowWithDefaultColumns(
      title,
      position,
      req.userId!,
    );
    res.json(rowWithDefaultColumns);
  }),
);

router.put(
  "/:id",
  validateBody(updateRowTitleBodySchema),
  /**
   * PUT /api/rows/:id
   * 行タイトルを更新する。所有者だけが更新できる(メンバーは 403)。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { title } = req.body as { title: string };
    res.json(await updateRowTitle(id, title, req.userId!));
  }),
);

router.put(
  "/:id/move",
  validateBody(moveRowBodySchema),
  /**
   * PUT /api/rows/:id/move
   * リクエストしたユーザーから見た行の表示順を更新する。閲覧できる行なら並べ替えられる。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { position, after_row_id } = req.body as MoveRowBody;
    const moved = await moveRow(id, position, req.userId!, after_row_id);
    res.json(withRebalanced(moved.row, moved.rebalanced));
  }),
);

router.delete(
  "/:id",
  /**
   * DELETE /api/rows/:id
   * 行を削除する(配下のカラム・タスクも CASCADE で削除される)。
   * 所有者だけが削除できる(メンバーは 403)。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    // 削除後はメンバーとの共有が消え、共同メンバーとして通知先に入らないため、先に控える
    const { owner, members } = await getRowMembers(id, req.userId!);
    await deleteRow(id, req.userId!);
    addChangeRecipients(res, [
      ...(owner ? [owner.id] : []),
      ...members.map((member) => member.id),
    ]);
    res.json({ success: true });
  }),
);

router.get(
  "/:id/members",
  /**
   * GET /api/rows/:id/members
   * 行の所有者と共有メンバーを返す。所有者・メンバーのどちらでも取得できる。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    res.json(await getRowMembers(id, req.userId!));
  }),
);

router.post(
  "/:id/members",
  validateBody(addRowMemberBodySchema),
  /**
   * POST /api/rows/:id/members
   * ユーザー名を指定して共有メンバーを追加する。所有者だけが追加できる。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { username } = req.body as { username: string };
    res.json(await addRowMember(id, username, req.userId!));
  }),
);

router.put(
  "/:id/members/:userId",
  validateBody(updateRowMemberBodySchema),
  /**
   * PUT /api/rows/:id/members/:userId
   * 共有メンバーの権限を変える。所有者だけが変えられる。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const memberId = parseId(req.params.userId);
    if (!id || !memberId) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { permission } = req.body as UpdateRowMemberBody;
    res.json(
      await setRowMemberPermission(id, memberId, permission, req.userId!),
    );
  }),
);

router.delete(
  "/:id/members/:userId",
  /**
   * DELETE /api/rows/:id/members/:userId
   * 共有メンバーを外す。所有者は誰でも外せ、メンバーは自分を外して共有から抜けられる。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const memberId = parseId(req.params.userId);
    if (!id || !memberId) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    await removeRowMember(id, memberId, req.userId!);
    // 外されたユーザーは共同メンバーでなくなるため、明示して通知する
    addChangeRecipients(res, [memberId]);
    res.json({ success: true });
  }),
);

/** 行(プロジェクト)CRUD API の Express ルーター。 */
export default router;
