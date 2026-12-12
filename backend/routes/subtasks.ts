import { Router } from "express";
import { parseId, validateBody } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  createSubtaskBodySchema,
  updateSubtaskBodySchema,
  type CreateSubtaskBody,
  type UpdateSubtaskBody,
} from "@kando/types/validation";
import type { SubtaskPatch } from "../repositories/subtasksRepository.js";
import {
  createSubtask,
  updateSubtask,
  deleteSubtask,
} from "../services/subtasksService.js";

const router = Router();

router.post(
  "/",
  validateBody(createSubtaskBodySchema),
  /**
   * POST /api/subtasks
   * サブタスクを作成する。
   */
  asyncHandler(async (req, res) => {
    const { task_id, content, due_date, completed } =
      req.body as CreateSubtaskBody;
    const subtask = await createSubtask(
      task_id,
      content,
      due_date ?? null,
      completed ?? false,
      req.userId!,
    );
    res.json(subtask);
  }),
);

router.put(
  "/:id",
  validateBody(updateSubtaskBodySchema),
  /**
   * PUT /api/subtasks/:id
   * サブタスクの内容・期限・完了状態を更新する。`due_date: null` で期限を解除する。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const body = req.body as UpdateSubtaskBody;
    const patch: SubtaskPatch = {};
    if (body.content !== undefined) patch.content = body.content;
    if (body.due_date !== undefined) patch.due_date = body.due_date;
    if (body.completed !== undefined) patch.completed = body.completed;
    const subtask = await updateSubtask(id, patch, req.userId!);
    res.json(subtask);
  }),
);

router.delete(
  "/:id",
  /**
   * DELETE /api/subtasks/:id
   * サブタスクを削除する(配下のチェックリストも CASCADE で削除される)。
   */
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    await deleteSubtask(id, req.userId!);
    res.json({ success: true });
  }),
);

/** サブタスク CRUD API の Express ルーター。 */
export default router;
