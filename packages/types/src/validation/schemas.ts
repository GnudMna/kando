/**
 * API リクエストボディ用の Zod スキーマ定義。
 * バックエンドのルートバリデーションと型推論の両方で利用する。
 */
import { z } from "zod";
import {
  idField,
  INT4_MAX,
  numberField,
  optionalBooleanField,
  optionalDateField,
  optionalNonEmptyString,
  optionalPositiveNumberField,
  optionalString,
  passwordField,
  positiveNumberField,
  requiredString,
} from "./fields.js";
import {
  MAX_CHECKLIST_CONTENT_LENGTH,
  MAX_COMMENT_CONTENT_LENGTH,
  MAX_MEMO_CONTENT_LENGTH,
  MAX_COLUMN_TITLE_LENGTH,
  MAX_MEMO_TITLE_LENGTH,
  MAX_ROW_TITLE_LENGTH,
  MAX_SUBTASK_CONTENT_LENGTH,
  MAX_TASK_CONTENT_LENGTH,
} from "./limits.js";
import {
  detailQueryField,
  optionalIdListQueryField,
  optionalNonNegativeIntQueryField,
  optionalPositiveIntQueryField,
  searchQueryField,
} from "./queryFields.js";

/** 認証: ユーザー登録リクエストボディ */
export const registerBodySchema = z.object({
  username: requiredString("username", 100),
  password: passwordField("password"),
});

/** 認証: ログインリクエストボディ */
export const loginBodySchema = z.object({
  username: requiredString("username", 100),
  password: passwordField("password", { minLength: 1 }),
});

/** 認証: 自分のパスワード変更リクエストボディ */
export const changePasswordBodySchema = z.object({
  current_password: passwordField("current_password", { minLength: 1 }),
  new_password: passwordField("new_password"),
});

/** 管理: ユーザー作成リクエストボディ */
export const createUserBodySchema = z.object({
  username: requiredString("username", 100),
  password: passwordField("password"),
  is_admin: optionalBooleanField("is_admin"),
});

/** 管理: パスワード再設定リクエストボディ */
export const resetPasswordBodySchema = z.object({
  password: passwordField("password"),
});

/** 管理: 管理者権限の変更リクエストボディ */
export const updateUserAdminBodySchema = z.object({
  is_admin: z.boolean({ error: () => "'is_admin' must be a boolean" }),
});

/** 行の共有メンバー追加リクエストボディ */
export const addRowMemberBodySchema = z.object({
  username: requiredString("username", 100),
});

/** 行作成リクエストボディ */
export const createRowBodySchema = z.object({
  title: requiredString("title", MAX_ROW_TITLE_LENGTH),
  position: positiveNumberField("position"),
});

/** 行タイトル更新リクエストボディ */
export const updateRowTitleBodySchema = z.object({
  title: requiredString("title", MAX_ROW_TITLE_LENGTH),
});

/** 行移動リクエストボディ */
export const moveRowBodySchema = z.object({
  position: positiveNumberField("position"),
  /** 直前に来る行。先頭は `null`。position が同じ値の行の間に置くために使う */
  after_row_id: idField("after_row_id", { required: false })
    .nullable()
    .optional(),
});

/** カラム作成リクエストボディ */
export const createColumnBodySchema = z.object({
  title: requiredString("title", MAX_COLUMN_TITLE_LENGTH),
  position: positiveNumberField("position"),
  row_id: idField("row_id"),
});

/** カラムタイトル更新リクエストボディ */
export const updateColumnTitleBodySchema = z.object({
  title: requiredString("title", MAX_COLUMN_TITLE_LENGTH),
});

/** カラム移動リクエストボディ */
export const moveColumnBodySchema = z.object({
  position: positiveNumberField("position"),
});

/**
 * 開始日と期限日が両方指定されている場合に、開始日が期限日より後でないことを検証する。
 * 片方だけの部分更新は DB の CHECK 制約で検証する。
 * @param dates - 開始日と期限日。`YYYY-MM-DD` 形式なので文字列比較で前後を判定できる
 * @param ctx - Zod refinement コンテキスト
 * @param fieldPath - エラーメッセージ用のフィールドパスの接頭辞。最上位の場合は省略
 */
function ensureStartNotAfterDue(
  dates: { start_date?: string | null; due_date?: string | null },
  ctx: z.RefinementCtx,
  fieldPath?: string,
): void {
  const { start_date, due_date } = dates;
  if (!start_date || !due_date || start_date <= due_date) return;
  const prefix = fieldPath ? `${fieldPath}.` : "";
  ctx.addIssue({
    code: "custom",
    message: `'${prefix}start_date' must be on or before '${prefix}due_date'`,
  });
}

/** タスク部分更新リクエストボディ */
export const updateTaskBodySchema = z
  .object({
    content: optionalNonEmptyString("content", MAX_TASK_CONTENT_LENGTH),
    start_date: optionalDateField("start_date"),
    due_date: optionalDateField("due_date"),
    completed: optionalBooleanField("completed"),
    revision: idField("revision", { required: false }).optional(),
  })
  .superRefine((body, ctx) => ensureStartNotAfterDue(body, ctx));

/** タスク移動リクエストボディ */
export const moveTaskBodySchema = z.object({
  column_id: idField("column_id"),
  position: positiveNumberField("position"),
});

/** サブタスク作成リクエストボディ */
export const createSubtaskBodySchema = z
  .object({
    task_id: idField("task_id"),
    content: requiredString("content", MAX_SUBTASK_CONTENT_LENGTH),
    start_date: optionalDateField("start_date"),
    due_date: optionalDateField("due_date"),
    completed: optionalBooleanField("completed"),
  })
  .superRefine((body, ctx) => ensureStartNotAfterDue(body, ctx));

/**
 * サブタスク更新リクエストボディ。`content` / `start_date` / `due_date` / `completed` / `position` のいずれか 1 つ以上を指定する。
 * `start_date: null` / `due_date: null` で開始日・期限を解除する。
 */
export const updateSubtaskBodySchema = z
  .object({
    content: optionalNonEmptyString("content", MAX_SUBTASK_CONTENT_LENGTH),
    start_date: optionalDateField("start_date"),
    due_date: optionalDateField("due_date"),
    completed: optionalBooleanField("completed"),
    position: optionalPositiveNumberField("position"),
  })
  .superRefine((body, ctx) => {
    if (
      body.content === undefined &&
      body.start_date === undefined &&
      body.due_date === undefined &&
      body.completed === undefined &&
      body.position === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "At least one of 'content', 'start_date', 'due_date', 'completed', or 'position' is required",
      });
    }
    ensureStartNotAfterDue(body, ctx);
  });

/** タスクコメント作成リクエストボディ */
export const createTaskCommentBodySchema = z.object({
  task_id: idField("task_id"),
  content: requiredString("content", MAX_COMMENT_CONTENT_LENGTH),
});

/** タスクコメント更新リクエストボディ */
export const updateTaskCommentBodySchema = z.object({
  content: optionalNonEmptyString("content", MAX_COMMENT_CONTENT_LENGTH),
  position: optionalPositiveNumberField("position"),
});

/** チェックリスト項目作成リクエストボディ */
export const createChecklistItemBodySchema = z
  .object({
    content: requiredString("content", MAX_CHECKLIST_CONTENT_LENGTH),
    task_id: idField("task_id", { required: false }).optional(),
    subtask_id: idField("subtask_id", { required: false }).optional(),
  })
  .superRefine((body, ctx) => {
    const hasTaskId = body.task_id !== undefined;
    const hasSubtaskId = body.subtask_id !== undefined;
    if (hasTaskId === hasSubtaskId) {
      ctx.addIssue({
        code: "custom",
        message: "Exactly one of 'task_id' or 'subtask_id' is required",
      });
    }
  });

/** チェックリスト項目更新リクエストボディ */
export const updateChecklistItemBodySchema = z.object({
  content: optionalNonEmptyString("content", MAX_CHECKLIST_CONTENT_LENGTH),
  completed: optionalBooleanField("completed"),
  position: optionalPositiveNumberField("position", { integer: true }),
});

/** メモ作成リクエストボディ */
export const createMemoBodySchema = z.object({
  title: optionalString("title", MAX_MEMO_TITLE_LENGTH),
  content: optionalString("content", MAX_MEMO_CONTENT_LENGTH),
});

/** メモ更新リクエストボディ */
export const updateMemoBodySchema = z.object({
  title: optionalString("title", MAX_MEMO_TITLE_LENGTH),
  content: optionalString("content", MAX_MEMO_CONTENT_LENGTH),
  revision: idField("revision"),
});

/** 行の共有メンバーの権限。後ろほど強く、前の権限でできる操作をすべて含む */
export const ROW_PERMISSIONS = ["view", "comment", "edit"] as const;

/** 行の共有メンバーの権限変更リクエストボディ */
export const updateRowMemberBodySchema = z.object({
  permission: z.enum(ROW_PERMISSIONS, {
    error: () => "'permission' must be one of view, comment, edit",
  }),
});

/** 共有メモの共有相手の権限。後ろほど強く、前の権限でできる操作をすべて含む */
export const MEMO_PERMISSIONS = ["view", "edit", "manage"] as const;

/** メモの共有設定リクエストボディ */
export const updateMemoSharedBodySchema = z.object({
  shared: z.boolean({ error: () => "'shared' must be a boolean" }),
  shared_permission: z
    .enum(MEMO_PERMISSIONS, {
      error: () => "'shared_permission' must be one of view, edit, manage",
    })
    .optional(),
});

/** メモとタスクの関連付けリクエストボディ */
export const linkMemoTaskBodySchema = z.object({
  task_id: idField("task_id"),
});

const taskSnapshotChecklistSchema = z.object({
  id: idField("id", { required: false }).optional(),
  content: requiredString("content", MAX_CHECKLIST_CONTENT_LENGTH),
  completed: z.boolean({
    error: () => "must be a boolean",
  }),
});

/**
 * スナップショット内のサブタスク。
 * `start_date` / `due_date` の省略は `null` (未設定)、`completed` の省略は `false` (未完了) として扱う。
 */
const taskSnapshotSubtaskSchema = z.object({
  id: idField("id", { required: false }).optional(),
  content: requiredString("content", MAX_SUBTASK_CONTENT_LENGTH),
  start_date: optionalDateField("start_date"),
  due_date: optionalDateField("due_date"),
  completed: optionalBooleanField("completed"),
  checklists: z.array(taskSnapshotChecklistSchema),
});

const taskSnapshotCommentSchema = z.object({
  id: idField("id", { required: false }).optional(),
  content: requiredString("content", MAX_COMMENT_CONTENT_LENGTH),
});

/**
 * 配列内の ID 重複を検証する。
 * @param values - ID を持つオブジェクト配列
 * @param fieldPath - エラーメッセージ用フィールドパス
 * @param ctx - Zod refinement コンテキスト
 */
function ensureNoDuplicateIds(
  values: Array<{ id?: number }>,
  fieldPath: string,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<number>();
  for (const value of values) {
    if (value.id === undefined) continue;
    if (seen.has(value.id)) {
      ctx.addIssue({
        code: "custom",
        message: `Duplicate '${fieldPath}.id': ${value.id}`,
      });
      return;
    }
    seen.add(value.id);
  }
}

/** タスクスナップショット一括保存リクエストボディ */
export const taskSnapshotBodySchema = z
  .object({
    content: requiredString("content", MAX_TASK_CONTENT_LENGTH),
    start_date: optionalDateField("start_date"),
    due_date: optionalDateField("due_date").unwrap(),
    completed: z
      .boolean({
        error: () => "'completed' must be a boolean",
      })
      .optional()
      .default(false),
    checklists: z.array(taskSnapshotChecklistSchema),
    subtasks: z.array(taskSnapshotSubtaskSchema),
    comments: z.array(taskSnapshotCommentSchema),
    revision: idField("revision"),
  })
  .superRefine((body, ctx) => {
    ensureStartNotAfterDue(body, ctx);
    for (const [index, subtask] of body.subtasks.entries()) {
      ensureStartNotAfterDue(subtask, ctx, `subtasks[${index}]`);
    }
    ensureNoDuplicateIds(body.checklists, "checklists", ctx);
    ensureNoDuplicateIds(body.subtasks, "subtasks", ctx);
    ensureNoDuplicateIds(body.comments, "comments", ctx);
    for (const [index, subtask] of body.subtasks.entries()) {
      ensureNoDuplicateIds(
        subtask.checklists,
        `subtasks[${index}].checklists`,
        ctx,
      );
    }
  });

/**
 * タスク作成リクエストボディ。
 * `completed` / `checklists` / `subtasks` / `comments` を指定すると、
 * タスクの INSERT と同一トランザクションでそれらも保存する(いずれも新規行のみで `id` は指定不可)。
 */
export const createTaskBodySchema = z
  .object({
    column_id: idField("column_id"),
    content: requiredString("content", MAX_TASK_CONTENT_LENGTH),
    start_date: optionalDateField("start_date"),
    due_date: optionalDateField("due_date"),
    position: positiveNumberField("position"),
    completed: z
      .boolean({
        error: () => "'completed' must be a boolean",
      })
      .optional(),
    checklists: z.array(taskSnapshotChecklistSchema).optional(),
    subtasks: z.array(taskSnapshotSubtaskSchema).optional(),
    comments: z.array(taskSnapshotCommentSchema).optional(),
  })
  .superRefine((body, ctx) => {
    ensureStartNotAfterDue(body, ctx);
    for (const [index, subtask] of (body.subtasks ?? []).entries()) {
      ensureStartNotAfterDue(subtask, ctx, `subtasks[${index}]`);
    }
    ensureNoDuplicateIds(body.checklists ?? [], "checklists", ctx);
    ensureNoDuplicateIds(body.subtasks ?? [], "subtasks", ctx);
    ensureNoDuplicateIds(body.comments ?? [], "comments", ctx);
    for (const [index, subtask] of (body.subtasks ?? []).entries()) {
      ensureNoDuplicateIds(
        subtask.checklists,
        `subtasks[${index}].checklists`,
        ctx,
      );
    }
  });

/** ボード取得 API のクエリパラメータ上限 */
export const MAX_BOARD_LIMIT = 100;

/** ボード検索クエリの最大文字数 */
export const MAX_SEARCH_QUERY_LENGTH = 200;

/** ボード取得 API のクエリパラメータ */
export const boardQuerySchema = z.object({
  row_id: optionalPositiveIntQueryField("row_id", { max: INT4_MAX }),
  row_ids: optionalIdListQueryField("row_ids", {
    maxItems: MAX_BOARD_LIMIT,
    max: INT4_MAX,
  }),
  limit: optionalPositiveIntQueryField("limit", { max: MAX_BOARD_LIMIT }),
  offset: optionalNonNegativeIntQueryField("offset"),
  detail: detailQueryField(),
  q: searchQueryField("q", MAX_SEARCH_QUERY_LENGTH),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;
export type CreateUserBody = z.infer<typeof createUserBodySchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;
export type UpdateUserAdminBody = z.infer<typeof updateUserAdminBodySchema>;
export type AddRowMemberBody = z.infer<typeof addRowMemberBodySchema>;
export type UpdateRowMemberBody = z.infer<typeof updateRowMemberBodySchema>;
export type UpdateMemoSharedBody = z.infer<typeof updateMemoSharedBodySchema>;
export type CreateRowBody = z.infer<typeof createRowBodySchema>;
export type UpdateRowTitleBody = z.infer<typeof updateRowTitleBodySchema>;
export type CreateColumnBody = z.infer<typeof createColumnBodySchema>;
export type UpdateColumnTitleBody = z.infer<typeof updateColumnTitleBodySchema>;
export type MoveColumnBody = z.infer<typeof moveColumnBodySchema>;
export type MoveRowBody = z.infer<typeof moveRowBodySchema>;
export type CreateTaskBody = z.infer<typeof createTaskBodySchema>;
export type UpdateTaskBody = z.infer<typeof updateTaskBodySchema>;
export type MoveTaskBody = z.infer<typeof moveTaskBodySchema>;
export type CreateSubtaskBody = z.infer<typeof createSubtaskBodySchema>;
export type UpdateSubtaskBody = z.infer<typeof updateSubtaskBodySchema>;
export type CreateTaskCommentBody = z.infer<typeof createTaskCommentBodySchema>;
export type UpdateTaskCommentBody = z.infer<typeof updateTaskCommentBodySchema>;
export type CreateChecklistItemBody = z.infer<
  typeof createChecklistItemBodySchema
>;
export type UpdateChecklistItemBody = z.infer<
  typeof updateChecklistItemBodySchema
>;
export type CreateMemoBody = z.infer<typeof createMemoBodySchema>;
export type UpdateMemoBody = z.infer<typeof updateMemoBodySchema>;
export type LinkMemoTaskBody = z.infer<typeof linkMemoTaskBodySchema>;
export type TaskSnapshotBody = z.infer<typeof taskSnapshotBodySchema>;
export type BoardQuery = z.infer<typeof boardQuerySchema>;

/** validate.test.ts 用の汎用スキーマ */
export const validateTestBodySchema = z.object({
  title: requiredString("title", 10_000),
  position: numberField("position"),
});

/** validate.test.ts 用のタイトル最大長スキーマ */
export const validateTestTitleMaxSchema = z.object({
  title: requiredString("title", 10),
});

/** validate.test.ts 用の position スキーマ */
export const validateTestPositionSchema = z.object({
  position: numberField("position"),
});

/** validate.test.ts 用の row_id 整数スキーマ */
export const validateTestRowIdSchema = z.object({
  row_id: idField("row_id"),
});

/** validate.test.ts 用の positive position スキーマ */
export const validateTestPositivePositionSchema = z.object({
  position: positiveNumberField("position"),
});

/** validate.test.ts 用の score 範囲スキーマ */
export const validateTestScoreSchema = z.object({
  score: numberField("score").superRefine((value, ctx) => {
    if (value < 0) {
      ctx.addIssue({
        code: "custom",
        message: "'score' must be greater than or equal to 0",
      });
    }
    if (value > 100) {
      ctx.addIssue({
        code: "custom",
        message: "'score' must be less than or equal to 100",
      });
    }
  }),
});

/** validate.test.ts 用の複合数値スキーマ */
export const validateTestRowAndPositionSchema = z.object({
  row_id: idField("row_id"),
  position: numberField("position").superRefine((value, ctx) => {
    if (value < 0.5) {
      ctx.addIssue({
        code: "custom",
        message: "'position' must be greater than or equal to 0.5",
      });
    }
    if (value > 10) {
      ctx.addIssue({
        code: "custom",
        message: "'position' must be less than or equal to 10",
      });
    }
  }),
});
