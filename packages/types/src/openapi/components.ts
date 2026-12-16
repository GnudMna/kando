/**
 * OpenAPI components(スキーマ・セキュリティ定義)を登録する。
 */
import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "./setup.js";
import {
  createChecklistItemBodySchema,
  createColumnBodySchema,
  createMemoBodySchema,
  createRowBodySchema,
  createSubtaskBodySchema,
  createTaskBodySchema,
  createTaskCommentBodySchema,
  linkMemoTaskBodySchema,
  loginBodySchema,
  moveColumnBodySchema,
  moveRowBodySchema,
  moveTaskBodySchema,
  registerBodySchema,
  taskSnapshotBodySchema,
  updateChecklistItemBodySchema,
  updateColumnTitleBodySchema,
  updateMemoBodySchema,
  MEMO_PERMISSIONS,
  ROW_PERMISSIONS,
  updateRowMemberBodySchema,
  updateMemoSharedBodySchema,
  changePasswordBodySchema,
  createUserBodySchema,
  resetPasswordBodySchema,
  updateUserAdminBodySchema,
  addRowMemberBodySchema,
  updateRowTitleBodySchema,
  updateSubtaskBodySchema,
  updateTaskBodySchema,
  updateTaskCommentBodySchema,
} from "../validation/schemas.js";

/** パスパラメータ用の正の整数 ID。 */
export const pathIdParam = z
  .string()
  .regex(/^\d+$/)
  .openapi({ param: { name: "id", in: "path" }, example: "1" });

/** パスパラメータ用のユーザー ID。 */
export const pathUserIdParam = z
  .string()
  .regex(/^\d+$/)
  .openapi({ param: { name: "userId", in: "path" }, example: "2" });

/** パスパラメータ用のタスク ID。 */
export const pathTaskIdParam = z
  .string()
  .regex(/^\d+$/)
  .openapi({ param: { name: "taskId", in: "path" }, example: "1" });

export const ErrorResponse = z
  .object({
    error: z.string().openapi({ example: "Invalid ID" }),
  })
  .openapi("ErrorResponse");

export const OkResponse = z
  .object({
    ok: z.boolean().openapi({ example: true }),
  })
  .openapi("OkResponse");

export const SuccessResponse = z
  .object({
    success: z.boolean().openapi({ example: true }),
  })
  .openapi("SuccessResponse");

export const AuthStatusResponse = z
  .object({
    hasUsers: z.boolean().openapi({ example: true }),
  })
  .openapi("AuthStatusResponse");

export const HealthResponse = z
  .object({
    status: z.enum(["ok", "error"]).openapi({ example: "ok" }),
  })
  .openapi("HealthResponse");

export const LivenessResponse = z
  .object({
    status: z.literal("alive").openapi({ example: "alive" }),
  })
  .openapi("LivenessResponse");

export const ChecklistItem = z
  .object({
    id: z.number().int(),
    task_id: z.number().int().nullable(),
    subtask_id: z.number().int().nullable(),
    content: z.string(),
    completed: z.boolean(),
    position: z.number(),
  })
  .openapi("ChecklistItem");

export const TaskComment = z
  .object({
    id: z.number().int(),
    task_id: z.number().int(),
    content: z.string(),
    created_at: z.string().datetime(),
    position: z.number(),
  })
  .openapi("TaskComment");

export const Subtask = z
  .object({
    id: z.number().int(),
    task_id: z.number().int(),
    content: z.string(),
    start_date: z.string().nullable(),
    due_date: z.string().nullable(),
    completed: z.boolean(),
    position: z.number(),
    checklists: z.array(ChecklistItem),
  })
  .openapi("Subtask");

export const Task = z
  .object({
    permission: z.enum(ROW_PERMISSIONS).optional().openapi({
      description: "取得したユーザーの行の権限。GET /api/tasks/{id} だけが返す",
    }),
    id: z.number().int(),
    column_id: z.number().int(),
    content: z.string(),
    start_date: z.string().nullable(),
    due_date: z.string().nullable(),
    position: z.number(),
    completed: z.boolean(),
    revision: z.number().int(),
    subtasks: z.array(Subtask),
    checklists: z.array(ChecklistItem),
    comments: z.array(TaskComment),
  })
  .openapi("Task");

export const Column = z
  .object({
    id: z.number().int(),
    title: z.string(),
    position: z.number(),
    row_id: z.number().int(),
    tasks: z.array(Task).optional(),
  })
  .openapi("Column");

export const PositionUpdate = z
  .object({
    id: z.number().int(),
    position: z.number(),
  })
  .openapi("PositionUpdate");

const rebalancedField = z.array(PositionUpdate).optional().openapi({
  description:
    "position の衝突で並び全体が 1000 刻みに振り直された場合のみ含まれる、他アイテムの新しい position。",
});

export const TaskWithRebalance = Task.extend({
  rebalanced: rebalancedField,
}).openapi("TaskWithRebalance");

export const ColumnWithRebalance = Column.extend({
  rebalanced: rebalancedField,
}).openapi("ColumnWithRebalance");

export const RowPositionWithRebalance = PositionUpdate.extend({
  rebalanced: rebalancedField,
}).openapi("RowPositionWithRebalance");

export const Row = z
  .object({
    id: z.number().int(),
    title: z.string(),
    position: z.number(),
    user_id: z
      .number()
      .int()
      .nullable()
      .openapi({ description: "所有者のユーザー ID" }),
    owner_username: z
      .string()
      .nullable()
      .openapi({ description: "所有者のユーザー名" }),
    member_count: z.number().int().openapi({
      description: "所有者を除く共有メンバーの人数。0 なら共有していない",
    }),
    permission: z.enum(ROW_PERMISSIONS).openapi({
      description: "取得したユーザーの権限。所有者は常に edit",
    }),
    columns: z.array(Column).optional(),
  })
  .openapi("Row");

export const RowSummary = z
  .object({
    id: z.number().int(),
    title: z.string(),
    position: z.number(),
    user_id: z
      .number()
      .int()
      .nullable()
      .openapi({ description: "所有者のユーザー ID" }),
    owner_username: z
      .string()
      .nullable()
      .openapi({ description: "所有者のユーザー名" }),
    member_count: z.number().int().openapi({
      description: "所有者を除く共有メンバーの人数。0 なら共有していない",
    }),
    permission: z.enum(ROW_PERMISSIONS).openapi({
      description: "取得したユーザーの権限。所有者は常に edit",
    }),
    column_count: z.number().int(),
    task_count: z.number().int(),
  })
  .openapi("RowSummary");

export const DbSubtask = z
  .object({
    id: z.number().int(),
    task_id: z.number().int(),
    content: z.string(),
    start_date: z.string().nullable(),
    due_date: z.string().nullable(),
    completed: z.boolean(),
    position: z.number(),
  })
  .openapi("DbSubtask");

export const DbChecklistItem = z
  .object({
    id: z.number().int(),
    task_id: z.number().int().nullable(),
    subtask_id: z.number().int().nullable(),
    content: z.string(),
    completed: z.boolean(),
    position: z.number(),
  })
  .openapi("DbChecklistItem");

export const DbTaskComment = z
  .object({
    id: z.number().int(),
    task_id: z.number().int(),
    content: z.string(),
    created_at: z.string().datetime(),
    position: z.number(),
  })
  .openapi("DbTaskComment");

export const MemoTaskLink = z
  .object({
    id: z.number().int(),
    content: z.string(),
  })
  .openapi("MemoTaskLink");

export const Memo = z
  .object({
    id: z.number().int(),
    user_id: z.number().int(),
    title: z.string(),
    content: z.string(),
    revision: z.number().int(),
    shared: z.boolean().openapi({
      description:
        "共有フラグ。true のメモは、紐付いたタスクの行のメンバーも閲覧できる",
    }),
    shared_permission: z.enum(MEMO_PERMISSIONS).openapi({
      description:
        "共有相手の権限。view は閲覧のみ、edit はタイトル・本文の編集、manage は編集に加えて削除・共有設定の変更ができる",
    }),
    owner_username: z.string().openapi({ description: "作成者のユーザー名" }),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
    tasks: z.array(MemoTaskLink).openapi({
      description: "紐付いたタスクのうち、取得したユーザーがアクセスできるもの",
    }),
  })
  .openapi("Memo");

export const UserRef = z
  .object({
    id: z.number().int(),
    username: z.string(),
  })
  .openapi("UserRef");

export const CurrentUser = UserRef.extend({
  is_admin: z.boolean(),
}).openapi("CurrentUser");

export const AdminUser = CurrentUser.extend({
  created_at: z.string().datetime(),
}).openapi("AdminUser");

export const RowMembers = z
  .object({
    owner: UserRef.nullable(),
    members: z.array(UserRef.extend({ permission: z.enum(ROW_PERMISSIONS) })),
  })
  .openapi("RowMembers");

export const MemoSummary = Memo.omit({ content: true }).openapi("MemoSummary");

const requestBodySchemas = {
  RegisterBody: registerBodySchema,
  LoginBody: loginBodySchema,
  CreateRowBody: createRowBodySchema,
  UpdateRowTitleBody: updateRowTitleBodySchema,
  CreateColumnBody: createColumnBodySchema,
  UpdateColumnTitleBody: updateColumnTitleBodySchema,
  MoveColumnBody: moveColumnBodySchema,
  MoveRowBody: moveRowBodySchema,
  CreateTaskBody: createTaskBodySchema,
  UpdateTaskBody: updateTaskBodySchema,
  MoveTaskBody: moveTaskBodySchema,
  TaskSnapshotBody: taskSnapshotBodySchema,
  CreateSubtaskBody: createSubtaskBodySchema,
  UpdateSubtaskBody: updateSubtaskBodySchema,
  CreateTaskCommentBody: createTaskCommentBodySchema,
  UpdateTaskCommentBody: updateTaskCommentBodySchema,
  CreateChecklistItemBody: createChecklistItemBodySchema,
  UpdateChecklistItemBody: updateChecklistItemBodySchema,
  CreateMemoBody: createMemoBodySchema,
  UpdateMemoBody: updateMemoBodySchema,
  LinkMemoTaskBody: linkMemoTaskBodySchema,
  UpdateMemoSharedBody: updateMemoSharedBodySchema,
  ChangePasswordBody: changePasswordBodySchema,
  CreateUserBody: createUserBodySchema,
  ResetPasswordBody: resetPasswordBodySchema,
  UpdateUserAdminBody: updateUserAdminBodySchema,
  AddRowMemberBody: addRowMemberBodySchema,
  UpdateRowMemberBody: updateRowMemberBodySchema,
} as const;

/**
 * 共有コンポーネントとセキュリティスキームをレジストリへ登録する。
 * @param registry - OpenAPI レジストリ
 */
export function registerComponents(registry: OpenAPIRegistry): void {
  for (const [name, schema] of Object.entries(requestBodySchemas)) {
    registry.register(name, schema);
  }

  registry.registerComponent("securitySchemes", "cookieAuth", {
    type: "apiKey",
    in: "cookie",
    name: "token",
    description: "HttpOnly JWT Cookie(推奨)",
  });

  registry.registerComponent("securitySchemes", "bearerAuth", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description: "Authorization: Bearer <token> ヘッダー(フォールバック)",
  });
}

/** 認証が必要なエンドポイント向けのセキュリティ定義(Cookie または Bearer)。 */
export const authenticatedSecurity: Array<Record<string, string[]>> = [
  { cookieAuth: [] },
  { bearerAuth: [] },
];

/** JSON レスポンス定義を生成する。
 * @param schema - レスポンスボディの Zod スキーマ
 * @param description - OpenAPI レスポンス説明
 * @returns OpenAPI JSON レスポンス定義オブジェクト
 */
export function jsonResponse(
  schema: z.ZodType,
  description: string,
): {
  description: string;
  content: { "application/json": { schema: z.ZodType } };
} {
  return {
    description,
    content: {
      "application/json": { schema },
    },
  };
}

/** よく使うエラーレスポンス群。 */
export const standardErrors = {
  400: jsonResponse(ErrorResponse, "リクエストが不正"),
  401: jsonResponse(ErrorResponse, "未認証"),
  403: jsonResponse(ErrorResponse, "禁止"),
  404: jsonResponse(ErrorResponse, "リソースが見つからない"),
  409: jsonResponse(ErrorResponse, "競合"),
  503: jsonResponse(ErrorResponse, "サービス利用不可"),
};
