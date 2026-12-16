/**
 * OpenAPI パス定義モジュール。
 */
import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "./setup.js";
import {
  AdminUser,
  AuthStatusResponse,
  CurrentUser,
  RowMembers,
  UserRef,
  pathUserIdParam,
  Column,
  ColumnWithRebalance,
  RowPositionWithRebalance,
  DbChecklistItem,
  DbSubtask,
  DbTaskComment,
  ErrorResponse,
  HealthResponse,
  LivenessResponse,
  Memo,
  MemoSummary,
  OkResponse,
  Row,
  RowSummary,
  Subtask,
  SuccessResponse,
  Task,
  TaskWithRebalance,
  authenticatedSecurity,
  jsonResponse,
  pathIdParam,
  pathTaskIdParam,
  registerComponents,
  standardErrors,
} from "./components.js";
import {
  addRowMemberBodySchema,
  changePasswordBodySchema,
  createUserBodySchema,
  resetPasswordBodySchema,
  updateMemoSharedBodySchema,
  updateRowMemberBodySchema,
  updateUserAdminBodySchema,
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
  updateRowTitleBodySchema,
  updateSubtaskBodySchema,
  updateTaskBodySchema,
  updateTaskCommentBodySchema,
} from "../validation/schemas.js";
import { boardQueryOpenApiSchema } from "../validation/boardQueryOpenApi.js";

/**
 * 全 API エンドポイントの OpenAPI パス定義を登録する。
 * @param registry - OpenAPI レジストリ
 */
export function registerPaths(registry: OpenAPIRegistry): void {
  registerComponents(registry);

  // ── ヘルスチェック ──────────────────────────────────────────────────────

  registry.registerPath({
    method: "get",
    path: "/api/health",
    summary: "ヘルスチェック",
    description: "API の稼働状態と DB 疎通を確認する。",
    tags: ["System"],
    responses: {
      200: jsonResponse(HealthResponse, "正常"),
      503: jsonResponse(HealthResponse, "DB 接続エラー"),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/liveness",
    summary: "ライブネスチェック",
    description: "コンテナが応答可能かを確認する。",
    tags: ["System"],
    responses: {
      200: jsonResponse(LivenessResponse, "応答可能"),
    },
  });

  // ── 認証 ────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "get",
    path: "/api/auth/status",
    summary: "ユーザー登録状態の確認",
    description:
      "ユーザーが1人以上登録されているかを返す。初回セットアップ画面の判定に使用する。",
    tags: ["Auth"],
    responses: {
      200: jsonResponse(AuthStatusResponse, "登録状態"),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/register",
    summary: "ユーザー登録",
    description:
      "ユーザーが未登録のときだけアカウントを作り、JWT を HttpOnly Cookie にセットする。初回のユーザーは管理者になる。2 人目以降は管理者が `POST /api/admin/users` で作る。パスワードは12文字以上。登録済みの場合は 403。セットアップ前の所有者なし行は、この初回登録だけに割り当てる。",
    tags: ["Auth"],
    request: {
      body: {
        content: { "application/json": { schema: registerBodySchema } },
      },
    },
    responses: {
      201: jsonResponse(OkResponse, "登録成功"),
      400: standardErrors[400],
      403: standardErrors[403],
      409: standardErrors[409],
      503: standardErrors[503],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/login",
    summary: "ログイン",
    description:
      "ユーザー名とパスワードを検証し JWT を HttpOnly Cookie にセットする。",
    tags: ["Auth"],
    request: {
      body: {
        content: { "application/json": { schema: loginBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(OkResponse, "ログイン成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      503: standardErrors[503],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/logout",
    summary: "ログアウト",
    description:
      "提示された JWT のセッションを削除し、HttpOnly Cookie を削除する。セッションは端末ごとのため、同じユーザーのほかの端末のログインは維持される。削除したセッションのトークンは期限前でも拒否される。",
    tags: ["Auth"],
    responses: {
      200: jsonResponse(OkResponse, "ログアウト成功"),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/auth/verify",
    summary: "認証状態の確認",
    description: "Cookie / Bearer トークンを検証し、認証済みなら 200 を返す。",
    tags: ["Auth"],
    security: authenticatedSecurity,
    responses: {
      200: jsonResponse(OkResponse, "認証済み"),
      401: standardErrors[401],
      503: standardErrors[503],
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/auth/me",
    summary: "ログイン中のユーザーの取得",
    tags: ["Auth"],
    security: authenticatedSecurity,
    responses: {
      200: jsonResponse(CurrentUser, "ログイン中のユーザー"),
      401: standardErrors[401],
      503: standardErrors[503],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/auth/password",
    summary: "自分のパスワードの変更",
    description:
      "現在のパスワードを確かめてから変更する。違う場合は 400。ほかの端末のセッションは失効し、今の端末はログインしたまま残る。失敗はログインと同じレート制限で数える。",
    tags: ["Auth"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: changePasswordBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(OkResponse, "変更成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      503: standardErrors[503],
    },
  });

  // ── ユーザー ────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "get",
    path: "/api/users",
    summary: "ユーザー一覧の取得",
    description:
      "全ユーザーの ID とユーザー名をユーザー名順で返す。行を共有する相手の選択に使う。",
    tags: ["Users"],
    security: authenticatedSecurity,
    responses: {
      200: jsonResponse(z.array(UserRef), "ユーザー一覧"),
      401: standardErrors[401],
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/admin/users",
    summary: "ユーザー一覧の取得(管理者)",
    description: "全ユーザーを作成順で返す。管理者以外は 403。",
    tags: ["Admin"],
    security: authenticatedSecurity,
    responses: {
      200: jsonResponse(z.array(AdminUser), "ユーザー一覧"),
      401: standardErrors[401],
      403: standardErrors[403],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/admin/users",
    summary: "ユーザーの作成(管理者)",
    description:
      "ユーザー名の前後の空白は除く。ユーザー名が使われていれば 409。パスワードは12文字以上。",
    tags: ["Admin"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createUserBodySchema } },
      },
    },
    responses: {
      201: jsonResponse(AdminUser, "作成したユーザー"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      409: standardErrors[409],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/admin/users/{id}/password",
    summary: "パスワードの再設定(管理者)",
    description:
      "対象ユーザーのセッションはすべて失効する。管理者が自分を再設定した場合は、今の端末のセッションだけ残る。",
    tags: ["Admin"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: resetPasswordBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(OkResponse, "再設定成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/admin/users/{id}/admin",
    summary: "管理者権限の変更(管理者)",
    description: "最後の管理者から権限を外すと 409。",
    tags: ["Admin"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: {
          "application/json": { schema: updateUserAdminBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(AdminUser, "更新後のユーザー"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
      409: standardErrors[409],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/admin/users/{id}",
    summary: "ユーザーの削除(管理者)",
    description:
      "削除するユーザーが所有していた行は、操作した管理者の所有に移る。メモ・セッション・共有メンバーとしての参加は削除される。自分自身は削除できない(400)。",
    tags: ["Admin"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  // ── ボード ──────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "get",
    path: "/api/board",
    summary: "ボード全体の取得",
    description:
      "自分が所有する行と共有された行について、行・カラム・タスク・サブタスク・チェックリスト・コメントを階層構造で返す。`q` 指定時の検索は最大 200 件(新しいタスク優先)で打ち切り、打ち切ったときは応答ヘッダー `X-Search-Truncated: true` を付ける。",
    tags: ["Board"],
    security: authenticatedSecurity,
    request: {
      query: boardQueryOpenApiSchema,
    },
    responses: {
      200: jsonResponse(z.array(Row), "ボード階層データ"),
      400: standardErrors[400],
      401: standardErrors[401],
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/board/rows",
    summary: "行の目次の取得",
    description:
      "自分が所有する行と共有された行の ID・タイトル・並び順・所有者・共有人数と、カラム数・タスク数を並び順で返す。行の中身は含まない。中身は `GET /api/board?row_ids=` で表示範囲の行だけ取得する。",
    tags: ["Board"],
    security: authenticatedSecurity,
    responses: {
      200: jsonResponse(z.array(RowSummary), "行の目次"),
      401: standardErrors[401],
    },
  });

  // ── 行 ──────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "post",
    path: "/api/rows",
    summary: "行の作成",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createRowBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Row, "作成した行"),
      400: standardErrors[400],
      401: standardErrors[401],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/rows/with-default-columns",
    summary: "行とデフォルトカラムの一括作成",
    description: "「未着手 / 進行中 / 完了」の3カラムを同時に作成する。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createRowBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Row, "デフォルトカラム付きの行"),
      400: standardErrors[400],
      401: standardErrors[401],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/rows/{id}",
    summary: "行タイトルの更新",
    description: "所有者だけが更新できる。共有メンバーは 403。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: {
          "application/json": { schema: updateRowTitleBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(Row, "更新後の行"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/rows/{id}/move",
    summary: "行の並び替え",
    description:
      "リクエストしたユーザーから見た表示順だけを変える。閲覧できる行なら、所有者でなくても並べ替えられる。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: moveRowBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(RowPositionWithRebalance, "移動後の行の position"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/rows/{id}",
    summary: "行の削除",
    description:
      "配下のカラム・タスクも CASCADE で削除される。所有者だけが削除できる。共有メンバーは 403。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/rows/{id}/members",
    summary: "行の共有メンバーの取得",
    description:
      "所有者と、所有者を除く共有メンバー(ユーザー名順)を返す。所有者・メンバーのどちらでも取得できる。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(RowMembers, "所有者とメンバー"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/rows/{id}/members",
    summary: "行の共有メンバーの追加",
    description:
      "ユーザー名を指定してメンバーに加える。所有者だけが追加できる(メンバーは 403)。存在しないユーザーは 404、所有者自身は 409。すでにメンバーなら何もしない。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: addRowMemberBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(RowMembers, "追加後の所有者とメンバー"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
      409: standardErrors[409],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/rows/{id}/members/{userId}",
    summary: "行の共有メンバーの権限変更",
    description: "所有者だけが変えられる(メンバーは 403)。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam, userId: pathUserIdParam }),
      body: {
        content: {
          "application/json": { schema: updateRowMemberBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(RowMembers, "変更後の所有者とメンバー"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/rows/{id}/members/{userId}",
    summary: "行の共有メンバーの削除",
    description:
      "所有者は誰でも外せる。メンバーは自分だけを外せ(共有から抜ける)、ほかのメンバーを外そうとすると 403。",
    tags: ["Rows"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam, userId: pathUserIdParam }),
    },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  // ── カラム ──────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "post",
    path: "/api/columns",
    summary: "カラムの作成",
    tags: ["Columns"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createColumnBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Column, "作成したカラム"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/columns/{id}",
    summary: "カラムタイトルの更新",
    tags: ["Columns"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: {
          "application/json": { schema: updateColumnTitleBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(Column, "更新後のカラム"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/columns/{id}/move",
    summary: "カラムの並び替え",
    tags: ["Columns"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: moveColumnBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(ColumnWithRebalance, "移動後のカラム"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/columns/{id}",
    summary: "カラムの削除",
    description: "配下のタスクも CASCADE で削除される。",
    tags: ["Columns"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  // ── タスク ──────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "post",
    path: "/api/tasks",
    summary: "タスクの作成",
    description:
      "completed / checklists / subtasks / comments を指定すると、タスクの作成と同一トランザクションで保存する。",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createTaskBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(TaskWithRebalance, "作成したタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/tasks/{id}",
    summary: "タスク詳細の取得",
    description: "サブタスク・チェックリスト・コメントを含むタスク詳細を返す。",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
    },
    responses: {
      200: jsonResponse(Task, "タスク詳細"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/tasks/{id}",
    summary: "タスクの部分更新",
    description:
      "content / start_date / due_date / completed のいずれか1つ以上を指定する。revision を指定すると現在値と照合し、違う場合は 409 を返す(省略時は後勝ちで更新する)。",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: updateTaskBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Task, "更新後のタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
      409: standardErrors[409],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/tasks/{id}/snapshot",
    summary: "タスク編集内容の一括保存",
    description:
      "タスク本文・期限・サブタスク・チェックリスト・コメントを単一トランザクションで保存する。リクエストの revision が現在値と違う場合は 409 を返す。",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: taskSnapshotBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Task, "保存後のタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
      409: standardErrors[409],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/tasks/{id}/move",
    summary: "タスクの移動",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: moveTaskBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(TaskWithRebalance, "移動後のタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/tasks/{id}/copy",
    summary: "タスクのコピー",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      201: jsonResponse(Task, "コピーしたタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/tasks/{id}",
    summary: "タスクの削除",
    tags: ["Tasks"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  // ── サブタスク ──────────────────────────────────────────────────────────

  registry.registerPath({
    method: "post",
    path: "/api/subtasks",
    summary: "サブタスクの作成",
    tags: ["Subtasks"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createSubtaskBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Subtask, "作成したサブタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/subtasks/{id}",
    summary: "サブタスクの更新",
    tags: ["Subtasks"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: updateSubtaskBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(DbSubtask, "更新後のサブタスク"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/subtasks/{id}",
    summary: "サブタスクの削除",
    tags: ["Subtasks"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  // ── タスクコメント ──────────────────────────────────────────────────────

  registry.registerPath({
    method: "post",
    path: "/api/task-comments",
    summary: "タスクコメントの作成",
    tags: ["TaskComments"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: {
          "application/json": { schema: createTaskCommentBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(DbTaskComment, "作成したコメント"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/task-comments/{id}",
    summary: "タスクコメントの更新",
    tags: ["TaskComments"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: {
          "application/json": { schema: updateTaskCommentBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(DbTaskComment, "更新後のコメント"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/task-comments/{id}",
    summary: "タスクコメントの削除",
    tags: ["TaskComments"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  // ── チェックリスト ──────────────────────────────────────────────────────

  registry.registerPath({
    method: "post",
    path: "/api/checklist-items",
    summary: "チェックリスト項目の作成",
    description: "task_id または subtask_id のどちらか一方のみ必須。",
    tags: ["ChecklistItems"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: {
          "application/json": { schema: createChecklistItemBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(DbChecklistItem, "作成した項目"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/checklist-items/{id}",
    summary: "チェックリスト項目の更新",
    tags: ["ChecklistItems"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: {
          "application/json": { schema: updateChecklistItemBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(DbChecklistItem, "更新後の項目"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/checklist-items/{id}",
    summary: "チェックリスト項目の削除",
    tags: ["ChecklistItems"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(SuccessResponse, "削除成功"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  // ── メモ ────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "get",
    path: "/api/memos",
    summary: "メモ一覧の取得(本文は含まない)",
    description:
      "自分のメモと、共有されたメモ(共有フラグが立ち、アクセスできる行のタスクに紐付いたもの)を更新日時の新しい順で返す。",
    tags: ["Memos"],
    security: authenticatedSecurity,
    responses: {
      200: jsonResponse(z.array(MemoSummary), "メモ一覧(本文なし)"),
      401: standardErrors[401],
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/memos/{id}",
    summary: "メモ1件の取得(本文を含む)",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      200: jsonResponse(Memo, "メモ"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/memos",
    summary: "メモの作成",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: {
      body: {
        content: { "application/json": { schema: createMemoBodySchema } },
      },
    },
    responses: {
      201: jsonResponse(Memo, "作成したメモ"),
      400: standardErrors[400],
      401: standardErrors[401],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/memos/{id}",
    summary: "メモの更新",
    description:
      "タイトル・本文を更新する。共有されたメモは、紐付いたタスクの行のメンバーも更新できる。リクエストの revision が現在値と違う場合は 409 を返す。",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: updateMemoBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Memo, "更新後のメモ"),
      400: standardErrors[400],
      401: standardErrors[401],
      404: standardErrors[404],
      409: standardErrors[409],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/memos/{id}",
    summary: "メモの削除",
    description:
      "作成者と、管理権限を持つ共有先のユーザーが削除できる。それ以外の共有先は 403。",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: { params: z.object({ id: pathIdParam }) },
    responses: {
      204: { description: "削除成功(ボディなし)" },
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "put",
    path: "/api/memos/{id}/shared",
    summary: "メモの共有設定の変更",
    description:
      "作成者と、管理権限を持つ共有先のユーザーが変えられる(それ以外の共有先は 403)。shared_permission を省略すると権限は変わらない。revision は進まない。",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: {
          "application/json": { schema: updateMemoSharedBodySchema },
        },
      },
    },
    responses: {
      200: jsonResponse(Memo, "更新後のメモ"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/memos/{id}/tasks",
    summary: "メモとタスクの関連付け",
    description: "メモの作成者だけが行える。共有先は 403。",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam }),
      body: {
        content: { "application/json": { schema: linkMemoTaskBodySchema } },
      },
    },
    responses: {
      200: jsonResponse(Memo, "関連付け後のメモ"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/memos/{id}/tasks/{taskId}",
    summary: "メモとタスクの関連付け解除",
    description: "メモの作成者だけが行える。共有先は 403。",
    tags: ["Memos"],
    security: authenticatedSecurity,
    request: {
      params: z.object({ id: pathIdParam, taskId: pathTaskIdParam }),
    },
    responses: {
      200: jsonResponse(Memo, "関連付け解除後のメモ"),
      400: standardErrors[400],
      401: standardErrors[401],
      403: standardErrors[403],
      404: standardErrors[404],
    },
  });

  // ── 変更通知 ────────────────────────────────────────────────────────────

  registry.registerPath({
    method: "get",
    path: "/api/events",
    summary: "データ変更の通知(Server-Sent Events)",
    description:
      '同じユーザーがほかのブラウザで行った更新と、行を共有しているユーザーの更新を `change` イベントで通知する。data は `{ "scope": "board" | "memos", "origin": string | null }`。`origin` は更新リクエストの `X-Client-Id` ヘッダーの値で、送信元のタブが自分の変更を見分けるのに使う。接続維持のため 25 秒ごとにコメント行を送り、そのたびにセッションを確かめて、無効なら接続を閉じる。1 ユーザーあたりの同時接続数を超えると 429 を返す。',
    tags: ["Events"],
    security: authenticatedSecurity,
    responses: {
      200: {
        description: "イベントストリーム",
        content: { "text/event-stream": { schema: z.string() } },
      },
      401: standardErrors[401],
      429: jsonResponse(ErrorResponse, "同時接続数の上限を超えた"),
      503: standardErrors[503],
    },
  });
}
