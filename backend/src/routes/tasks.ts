import { Router } from "express";
import type { TaskSnapshotPayload } from "@kando/types";
import { parseId, validateBody } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { taskJsonBody } from "../middleware/jsonBody.js";
import {
  createTaskBodySchema,
  moveTaskBodySchema,
  taskSnapshotBodySchema,
  updateTaskBodySchema,
} from "@kando/types/validation";
import { NotFoundError } from "../errors.js";
import { withRebalanced } from "../utils/positionSlot.js";
import {
  createTask,
  updateTask,
  saveTaskSnapshot,
  moveTask,
  copyTask,
  deleteTask,
  getTask,
} from "../services/tasksService.js";

const router = Router();

/**
 * GET /api/tasks/:id
 * タスク詳細(サブタスク・チェックリスト・コメント含む)を取得する。
 */
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }

    const task = await getTask(id, req.userId!);
    res.json(task);
  }),
);

/**
 * POST /api/tasks
 * 新しいタスクを作成する。サブタスク・チェックリスト・コメント・完了状態を指定した場合は
 * 単一トランザクションで併せて保存する。
 */
router.post(
  "/",
  taskJsonBody,
  validateBody(createTaskBodySchema),
  asyncHandler(async (req, res) => {
    const {
      column_id,
      content,
      start_date,
      due_date,
      position,
      completed,
      checklists,
      subtasks,
      comments,
    } = req.body as {
      column_id: number;
      content: string;
      start_date?: string | null;
      due_date?: string | null;
      position: number;
      completed?: boolean;
      checklists?: TaskSnapshotPayload["checklists"];
      subtasks?: TaskSnapshotPayload["subtasks"];
      comments?: TaskSnapshotPayload["comments"];
    };

    const hasSnapshot =
      completed !== undefined ||
      checklists !== undefined ||
      subtasks !== undefined ||
      comments !== undefined;

    const { task, rebalanced } = await createTask(
      column_id,
      content,
      { start_date: start_date ?? null, due_date: due_date ?? null },
      position,
      req.userId!,
      hasSnapshot
        ? {
            completed: completed ?? false,
            checklists: checklists ?? [],
            subtasks: subtasks ?? [],
            comments: comments ?? [],
          }
        : undefined,
    );
    res.json(withRebalanced(task, rebalanced));
  }),
);

/**
 * PUT /api/tasks/:id
 * タスクの内容・開始日・期限・完了状態を部分更新する。
 * `revision` を指定すると現在値と照合し、違えば 409 を返す。省略すると後勝ちで更新する。
 */
router.put(
  "/:id",
  validateBody(updateTaskBodySchema),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }

    const body = req.body as {
      content?: string | null;
      start_date?: string | null;
      due_date?: string | null;
      completed?: boolean;
      revision?: number;
    };
    const contentProvided = Object.prototype.hasOwnProperty.call(
      body,
      "content",
    );
    const startDateProvided = Object.prototype.hasOwnProperty.call(
      body,
      "start_date",
    );
    const dueDateProvided = Object.prototype.hasOwnProperty.call(
      body,
      "due_date",
    );
    const completedProvided = Object.prototype.hasOwnProperty.call(
      body,
      "completed",
    );

    if (
      !contentProvided &&
      !startDateProvided &&
      !dueDateProvided &&
      !completedProvided
    ) {
      res.status(400).json({
        error:
          "At least one of 'content', 'start_date', 'due_date', or 'completed' is required",
      });
      return;
    }

    if (contentProvided && typeof body.content !== "string") {
      res.status(400).json({ error: "'content' must be a string" });
      return;
    }

    const patch: {
      content?: string;
      start_date?: string | null;
      due_date?: string | null;
      completed?: boolean;
    } = {};
    if (contentProvided) patch.content = body.content as string;
    if (startDateProvided) patch.start_date = body.start_date ?? null;
    if (dueDateProvided) patch.due_date = body.due_date ?? null;
    if (completedProvided) patch.completed = body.completed as boolean;

    const task = await updateTask(id, patch, req.userId!, body.revision);
    res.json(task);
  }),
);

/**
 * PUT /api/tasks/:id/snapshot
 * タスク編集モーダルの内容を単一トランザクションで一括保存する。
 */
router.put(
  "/:id/snapshot",
  taskJsonBody,
  validateBody(taskSnapshotBodySchema),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }

    const payload = req.body as TaskSnapshotPayload;

    const task = await saveTaskSnapshot(
      id,
      payload,
      payload.due_date,
      req.userId!,
    );
    res.json(task);
  }),
);

/**
 * PUT /api/tasks/:id/move
 * タスクを別カラムへ移動する。
 */
router.put(
  "/:id/move",
  validateBody(moveTaskBodySchema),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const { column_id, position } = req.body as {
      column_id: number;
      position: number;
    };
    const { task, rebalanced } = await moveTask(
      id,
      column_id,
      position,
      req.userId!,
    );
    res.json(withRebalanced(task, rebalanced));
  }),
);

/**
 * POST /api/tasks/:id/copy
 * タスクを複製する(未完了状態でコピー)。
 */
router.post(
  "/:id/copy",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }

    const copied = await copyTask(id, req.userId!);
    res.status(201).json(copied);
  }),
);

/**
 * DELETE /api/tasks/:id
 * タスクを削除する。
 */
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const deleted = await deleteTask(id, req.userId!);
    if (!deleted) {
      throw new NotFoundError("Task not found");
    }
    res.json({ success: true });
  }),
);

/** タスク CRUD・移動・スナップショット保存 API の Express ルーター。 */
export default router;
