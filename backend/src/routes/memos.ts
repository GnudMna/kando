import express, { Router } from "express";
import { parseId, validateBody } from "../middleware/validate.js";
import { MEMO_JSON_LIMIT } from "../middleware/jsonBody.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  createMemoBodySchema,
  linkMemoTaskBodySchema,
  updateMemoBodySchema,
  updateMemoSharedBodySchema,
  type UpdateMemoSharedBody,
} from "@kando/types/validation";
import {
  listMemos,
  getMemo,
  createMemo,
  updateMemo,
  deleteMemo,
  linkTaskToMemo,
  unlinkTaskFromMemo,
  setMemoShared,
} from "../services/memosService.js";

const router = Router();

// 認証後のルーターで大きい上限のボディを解析するので、未ログインの要求では解析しない。
// server.ts のグローバル解析は /api/memos を除外している。解析済みなら express.json はスキップされる
router.use(express.json({ limit: MEMO_JSON_LIMIT }));

router.get(
  "/",
  /**
   * GET /api/memos
   * 認証ユーザーのメモを更新日時降順で返す(紐付くタスク情報を含み、本文は含まない)。
   */
  asyncHandler(async (req, res) => {
    const memos = await listMemos(req.userId!);
    res.json(memos);
  }),
);

router.get(
  "/:id",
  /**
   * GET /api/memos/:id
   * 指定 ID のメモを本文付きで返す。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid memo id" });
      return;
    }
    res.json(await getMemo(id, req.userId!));
  }),
);

router.post(
  "/",
  validateBody(createMemoBodySchema),
  /**
   * POST /api/memos
   * 新しいメモを作成する。
   */
  asyncHandler(async (req, res) => {
    const { title = "", content = "" } = req.body as {
      title?: string;
      content?: string;
    };
    const memo = await createMemo(req.userId!, title, content);
    res.status(201).json(memo);
  }),
);

router.put(
  "/:id",
  validateBody(updateMemoBodySchema),
  /**
   * PUT /api/memos/:id
   * 指定 ID のメモを更新する。`revision` が現在値と違う場合は 409 を返す。
   * 共有されたメモは、編集以上の権限を持つ共有先のユーザーも更新できる(閲覧のみは 403)。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid memo id" });
      return;
    }
    const { title, content, revision } = req.body as {
      title?: string;
      content?: string;
      revision: number;
    };
    const updated = await updateMemo(id, req.userId!, title, content, revision);
    res.json(updated);
  }),
);

router.delete(
  "/:id",
  /**
   * DELETE /api/memos/:id
   * 指定 ID のメモを削除する。作成者と管理権限を持つ共有先のユーザーが削除できる(それ以外は 403)。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid memo id" });
      return;
    }
    await deleteMemo(id, req.userId!);
    res.status(204).send();
  }),
);

router.put(
  "/:id/shared",
  validateBody(updateMemoSharedBodySchema),
  /**
   * PUT /api/memos/:id/shared
   * メモの共有設定と共有相手の権限を変える。作成者と管理権限を持つ共有先のユーザーが変えられる。`revision` は進まない。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid memo id" });
      return;
    }
    const { shared, shared_permission } = req.body as UpdateMemoSharedBody;
    res.json(await setMemoShared(id, req.userId!, shared, shared_permission));
  }),
);

router.post(
  "/:id/tasks",
  validateBody(linkMemoTaskBodySchema),
  /**
   * POST /api/memos/:id/tasks
   * タスクとメモを関連付ける。
   */
  asyncHandler(async (req, res) => {
    const memoId = parseId(req.params.id);
    if (!memoId) {
      res.status(400).json({ error: "Invalid memo id" });
      return;
    }
    const { task_id } = req.body as { task_id: number };
    const updated = await linkTaskToMemo(memoId, task_id, req.userId!);
    res.json(updated);
  }),
);

router.delete(
  "/:id/tasks/:taskId",
  /**
   * DELETE /api/memos/:id/tasks/:taskId
   * タスクとメモの関連付けを解除する。
   */
  asyncHandler(async (req, res) => {
    const memoId = parseId(req.params.id);
    const taskId = parseId(req.params.taskId);
    if (!memoId || !taskId) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const updated = await unlinkTaskFromMemo(memoId, taskId, req.userId!);
    res.json(updated);
  }),
);

/** メモ CRUD・タスク関連付け API の Express ルーター。 */
export default router;
