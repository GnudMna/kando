import { assertNotForbidden } from "./rowPermission.js";
import { accessibleRowIds } from "../repositories/rowAccess.js";
import type { PoolClient } from "pg";
import { pool } from "../db.js";
import { withTransaction } from "../transaction.js";
import {
  MAX_TASK_CONTENT_LENGTH,
  type DateRange,
  type DbTask,
  type RowPermission,
  type Task,
  type TaskSnapshotPayload,
} from "@kando/types";
import { ConflictError, HttpError, NotFoundError } from "../errors.js";
import {
  appendPosition,
  assignPosition,
  type PositionSlot,
} from "../utils/positionSlot.js";
import {
  TASK_RETURNING_COLUMNS,
  calcPosition,
  fetchTaskSnapshot,
  insertTask,
  idsToDelete,
  lockTasksInColumns,
  syncChecklists,
  syncTaskComments,
  updateTaskPositions,
} from "../repositories/tasksRepository.js";
import {
  isTaskRowOwner,
  lockTaskComments,
} from "../repositories/taskCommentsRepository.js";
import {
  assertCanDeleteComment,
  assertCanEditComment,
  type CommentActor,
} from "./commentPermission.js";

/** moveTask が移動元カラムのずれを検出したときに、ロックをやり直す最大回数。 */
const MOVE_LOCK_MAX_ATTEMPTS = 3;

/**
 * タスクを作成する。カラムの所有権を確認してから INSERT する。
 * @param column_id - タスクを追加するカラム ID
 * @param content - タスク本文
 * @param dates - 開始日と期限日
 * @param position - カラム内の表示順
 * @param userId - 操作ユーザーの ID
 * @param snapshot - 同一トランザクションで保存するサブタスク・チェックリスト・コメント・完了状態。省略時は本文と日付のみ
 * @returns 作成したタスクと、振り直された他タスクの position。`snapshot` 省略時の子要素は空配列
 * @throws NotFoundError カラムがユーザーのものでない場合
 * @throws HttpError `snapshot` のバリデーションエラー
 */
export async function createTask(
  column_id: number,
  content: string,
  dates: DateRange,
  position: number,
  userId: number,
  snapshot?: Omit<SnapshotContent, "content" | "start_date" | "due_date">,
): Promise<{ task: Task; rebalanced: PositionSlot[] }> {
  return withTransaction(async (client) => {
    const colCheck = await client.query<{ id: number }>(
      `SELECT c.id FROM columns c
       JOIN rows r ON r.id = c.row_id
       WHERE c.id = $1 AND r.id IN (${accessibleRowIds("$2", "edit")})`,
      [column_id, userId],
    );
    if (!colCheck.rows[0]) {
      await assertNotForbidden(client, "column", column_id, userId);
      throw new NotFoundError("Column not found");
    }
    const locked = await lockTasksInColumns(client, [column_id]);
    const placed = assignPosition(locked, null, position);
    await updateTaskPositions(client, placed.rebalance);
    const trimmedContent = content.trim();
    const created = await insertTask(
      client,
      column_id,
      trimmedContent,
      dates,
      placed.position,
    );
    const task = snapshot
      ? await applyTaskSnapshot(
          client,
          created.id,
          { ...snapshot, ...dates, content: trimmedContent },
          dates.due_date,
          userId,
        )
      : created;
    return { task, rebalanced: placed.rebalance };
  });
}

type TaskPatch = {
  content?: string;
  start_date?: string | null;
  due_date?: string | null;
  completed?: boolean;
};

/**
 * タスクのフィールドを部分更新する。
 * @param id - 更新対象タスク ID
 * @param patch - 更新するフィールド(`content` / `start_date` / `due_date` / `completed`)
 * @param userId - 操作ユーザーの ID
 * @param revision - クライアントが読み込んだ改訂番号。指定したときだけ現在値と照合する (省略時は後勝ち)
 * @returns 更新後タスク
 * @throws HttpError 更新するフィールドが 1 つもない場合 (400)
 * @throws NotFoundError タスクがユーザーのものでない場合
 * @throws ConflictError `revision` が現在値と一致しない場合
 */
export async function updateTask(
  id: number,
  patch: TaskPatch,
  userId: number,
  revision?: number,
): Promise<Task> {
  const updates: string[] = [];
  const values: Array<string | number | boolean | null> = [];

  // hasOwnProperty でキーの「存在」を判定し、start_date / due_date: null(クリア)と
  // キー未指定(フィールドを変更しない)を区別する
  if (Object.prototype.hasOwnProperty.call(patch, "content")) {
    updates.push(`content = $${values.length + 1}`);
    values.push((patch.content as string).trim());
  }
  if (Object.prototype.hasOwnProperty.call(patch, "start_date")) {
    updates.push(`start_date = $${values.length + 1}`);
    values.push(patch.start_date ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "due_date")) {
    updates.push(`due_date = $${values.length + 1}`);
    values.push(patch.due_date ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(patch, "completed")) {
    updates.push(`completed = $${values.length + 1}`);
    values.push(patch.completed as boolean);
  }
  // 空のパッチは `UPDATE tasks SET  WHERE` の構文エラー (500) になるため、SQL を組み立てる前に弾く
  if (updates.length === 0) {
    throw new HttpError(400, "No fields to update");
  }
  updates.push("revision = revision + 1");

  values.push(id);
  values.push(userId);
  const userParam = values.length;
  // revision 指定時は照合を WHERE に含め、確認と更新の間に別の更新が入る隙をなくす
  let revisionCondition = "";
  if (revision !== undefined) {
    values.push(revision);
    revisionCondition = `AND revision = $${values.length}`;
  }

  const result = await pool.query<DbTask>(
    `UPDATE tasks SET ${updates.join(", ")}
     WHERE id = $${userParam - 1}
       ${revisionCondition}
       AND column_id IN (
         SELECT c.id FROM columns c
         JOIN rows r ON r.id = c.row_id
         WHERE r.id IN (${accessibleRowIds(`$${userParam}`, "edit")})
       )
     RETURNING ${TASK_RETURNING_COLUMNS}`,
    values,
  );
  if (!result.rows[0]) {
    // 更新 0 件は「対象なし」と「別の更新が先に入った」のどちらか
    if (revision !== undefined) {
      const exists = await pool.query(
        `SELECT 1 FROM tasks t
         JOIN columns c ON c.id = t.column_id
         WHERE t.id = $1
           AND c.row_id IN (${accessibleRowIds("$2", "edit")})`,
        [id, userId],
      );
      if (exists.rows[0]) {
        throw new ConflictError(
          "他の変更が先に保存されています。開き直してから保存してください。",
        );
      }
    }
    await assertNotForbidden(pool, "task", id, userId);
    throw new NotFoundError("Task not found");
  }
  return result.rows[0] as Task;
}

/** `applyTaskSnapshot` が必要とするペイロード。`revision` は不要。 */
type SnapshotContent = Omit<TaskSnapshotPayload, "revision">;

/**
 * スナップショット内の全 `content` (タスク・サブタスク・チェックリスト・コメント) の前後空白を除く。
 * @param payload - 保存内容
 * @returns `content` を trim した保存内容
 */
function trimSnapshotContent(payload: SnapshotContent): SnapshotContent {
  const trimItems = <T extends { content: string }>(items: T[]): T[] =>
    items.map((item) => ({ ...item, content: item.content.trim() }));
  return {
    ...payload,
    content: payload.content.trim(),
    checklists: trimItems(payload.checklists),
    subtasks: payload.subtasks.map((subtask) => ({
      ...subtask,
      content: subtask.content.trim(),
      checklists: trimItems(subtask.checklists),
    })),
    comments: trimItems(payload.comments),
  };
}

/**
 * 保存内容に含まれるコメントの書き換えと削除が許されるかを確かめる。
 * 呼び出し元が行の編集権限を確認している前提。
 * @param client - トランザクション中の DB クライアント
 * @param taskId - 対象タスク ID
 * @param comments - 保存後のコメント内容 (trim 済み)
 * @param userId - 操作ユーザー ID
 * @throws ForbiddenError 他人のコメントを書き換えるか、削除する権限がない場合
 */
async function assertCommentChangesAllowed(
  client: PoolClient,
  taskId: number,
  comments: SnapshotContent["comments"],
  userId: number,
): Promise<void> {
  const existing = await lockTaskComments(client, taskId);
  if (existing.length === 0) return;
  const actor: CommentActor = {
    userId,
    permission: "edit",
    isRowOwner: await isTaskRowOwner(client, taskId, userId),
  };
  const incoming = new Map(comments.map((c) => [c.id, c.content]));
  for (const comment of existing) {
    const content = incoming.get(comment.id);
    if (content === undefined) {
      assertCanDeleteComment(comment.user_id, actor);
    } else if (content !== comment.content.trim()) {
      assertCanEditComment(comment.user_id, actor);
    }
  }
}

/**
 * 既存トランザクション内でタスク本体・サブタスク・チェックリスト・コメントを保存する。
 * 呼び出し元が BEGIN/COMMIT と対象タスクの所有権・排他確認を行う前提。
 * @param client - トランザクション中の DB クライアント
 * @param id - 保存対象タスク ID
 * @param payload - 保存内容
 * @param due_date - 正規化済み期限日。未設定は `null`
 * @returns 保存後タスク(全子要素を含む)
 * @throws HttpError タスクが存在しない場合、またはバリデーションエラー
 */
async function applyTaskSnapshot(
  client: PoolClient,
  id: number,
  payload: SnapshotContent,
  due_date: string | null,
  userId: number,
): Promise<Task> {
  payload = trimSnapshotContent(payload);
  await assertCommentChangesAllowed(client, id, payload.comments, userId);
  await client.query(
    `UPDATE tasks
     SET content = $1, start_date = $2, due_date = $3, completed = $4, revision = revision + 1
     WHERE id = $5`,
    [
      payload.content,
      payload.start_date ?? null,
      due_date,
      payload.completed,
      id,
    ],
  );

  const existingSubtaskResult = await client.query<{ id: number }>(
    "SELECT id FROM subtasks WHERE task_id = $1 FOR UPDATE",
    [id],
  );
  const existingSubtaskIds = new Set(
    existingSubtaskResult.rows.map((row) => row.id),
  );
  const keepSubtaskIds = new Set<number>();
  const resolvedSubtasks: Array<{
    id: number;
    checklists: (typeof payload.subtasks)[0]["checklists"];
  }> = [];

  // 並び順は配列の順。既存・新規を問わず index から position を採番する
  const positionOf = new Map<number, number>();
  for (const [index, subtask] of payload.subtasks.entries()) {
    if (subtask.id !== undefined)
      positionOf.set(subtask.id, calcPosition(index));
  }
  const subtasksToUpdate = payload.subtasks.filter(
    (s): s is typeof s & { id: number } => s.id !== undefined,
  );
  for (const subtask of subtasksToUpdate) {
    if (!existingSubtaskIds.has(subtask.id)) {
      throw new HttpError(
        400,
        `'subtasks.id' contains unknown id ${subtask.id}`,
      );
    }
    keepSubtaskIds.add(subtask.id);
  }
  if (subtasksToUpdate.length > 0) {
    await client.query(
      `UPDATE subtasks SET content = updates.content, start_date = updates.start_date, due_date = updates.due_date, completed = updates.completed, position = updates.position
       FROM unnest($1::int[], $2::text[], $3::date[], $4::date[], $5::boolean[], $6::float8[]) AS updates(id, content, start_date, due_date, completed, position)
       WHERE subtasks.id = updates.id`,
      [
        subtasksToUpdate.map((s) => s.id),
        subtasksToUpdate.map((s) => s.content),
        subtasksToUpdate.map((s) => s.start_date ?? null),
        subtasksToUpdate.map((s) => s.due_date ?? null),
        subtasksToUpdate.map((s) => s.completed ?? false),
        subtasksToUpdate.map((s) => positionOf.get(s.id)!),
      ],
    );
  }

  for (const [index, subtask] of payload.subtasks.entries()) {
    if (subtask.id !== undefined) {
      resolvedSubtasks.push({
        id: subtask.id,
        checklists: subtask.checklists,
      });
      continue;
    }

    const createdSubtaskResult = await client.query<{ id: number }>(
      "INSERT INTO subtasks (task_id, content, start_date, due_date, completed, position) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [
        id,
        subtask.content,
        subtask.start_date ?? null,
        subtask.due_date ?? null,
        subtask.completed ?? false,
        calcPosition(index),
      ],
    );
    const createdSubtaskId = createdSubtaskResult.rows[0]?.id;
    if (!createdSubtaskId) {
      throw new Error("Failed to create subtask");
    }
    resolvedSubtasks.push({
      id: createdSubtaskId,
      checklists: subtask.checklists,
    });
  }

  // 新規 INSERT で ID が確定してから削除する(先に DELETE すると CASCADE で子が消える)
  const subtaskIdsForDelete = idsToDelete(existingSubtaskIds, keepSubtaskIds);
  if (subtaskIdsForDelete.length > 0) {
    await client.query("DELETE FROM subtasks WHERE id = ANY($1::int[])", [
      subtaskIdsForDelete,
    ]);
  }

  await syncChecklists(client, { type: "task", id }, payload.checklists);

  for (const subtask of resolvedSubtasks) {
    await syncChecklists(
      client,
      { type: "subtask", id: subtask.id },
      subtask.checklists,
    );
  }

  await syncTaskComments(client, id, payload.comments, userId);

  const savedTask = await fetchTaskSnapshot(client, id);
  if (!savedTask) {
    throw new HttpError(404, "Task not found");
  }
  return savedTask;
}

/**
 * タスク編集モーダルのスナップショットを単一トランザクションで一括保存する。
 *
 * サブタスクは「既存更新 → 新規 INSERT → 削除 → チェックリスト同期」の順で処理する。
 * 削除を先に行うと FK/CASCADE で配下チェックリストが消えるため、新規行の ID 確定後に削除する。
 *
 * @param id - 保存対象タスク ID
 * @param payload - モーダル全体の保存ペイロード
 * @param due_date - 正規化済み期限日。未設定は `null`
 * @param userId - 操作ユーザーの ID
 * @returns 保存後タスク(全子要素を含む)
 * @throws NotFoundError タスクがユーザーのものでない場合
 * @throws HttpError バリデーションエラー
 */
export async function saveTaskSnapshot(
  id: number,
  payload: TaskSnapshotPayload,
  due_date: string | null,
  userId: number,
): Promise<Task> {
  return withTransaction(async (client) => {
    const taskLockResult = await client.query<{ id: number; revision: number }>(
      `SELECT t.id, t.revision FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE t.id = $1 AND r.id IN (${accessibleRowIds("$2", "edit")}) FOR UPDATE OF t`,
      [id, userId],
    );
    const lockedTask = taskLockResult.rows[0];
    if (!lockedTask) {
      await assertNotForbidden(client, "task", id, userId);
      throw new HttpError(404, "Task not found");
    }
    if (lockedTask.revision !== payload.revision) {
      throw new ConflictError(
        "他の変更が先に保存されています。開き直してから保存してください。",
      );
    }

    const savedTask = await applyTaskSnapshot(
      client,
      id,
      payload,
      due_date,
      userId,
    );

    return savedTask;
  });
}

/**
 * タスクを別カラムへ移動する。移動先は移動元と同じ行のカラムに限る
 * (共有行から別の行へタスクを持ち出せないようにするため)。
 * @param id - 移動対象タスク ID
 * @param column_id - 移動先カラム ID
 * @param position - 移動先カラム内の表示順
 * @param userId - 操作ユーザーの ID
 * @returns 更新後タスクと、振り直された他タスクの position
 * @throws NotFoundError タスクまたは移動先カラムがユーザーのものでない場合
 */
export async function moveTask(
  id: number,
  column_id: number,
  position: number,
  userId: number,
): Promise<{ task: Task; rebalanced: PositionSlot[] }> {
  return withTransaction(async (client) => {
    // 移動元カラムはロック前に読むため、読んだ後に別リクエストがタスクを
    // 動かすとロック対象とずれる。ロック後に所属を再確認し、ずれたら
    // ロックを解放して最初からやり直す(ロック順序 = ID 順を崩さないため)。
    // 移動先の所有確認も、やり直しのたびに行う。
    let locked: Awaited<ReturnType<typeof lockTasksInColumns>>;
    for (let attempt = 0; ; attempt++) {
      const source = await client.query<{ column_id: number }>(
        `SELECT t.column_id FROM tasks t
         JOIN columns c ON c.id = t.column_id
         JOIN rows r ON r.id = c.row_id
         WHERE t.id = $1 AND r.id IN (${accessibleRowIds("$2", "edit")})`,
        [id, userId],
      );
      if (!source.rows[0]) {
        await assertNotForbidden(client, "task", id, userId);
        throw new NotFoundError("Task not found");
      }
      const destCheck = await client.query<{ id: number }>(
        `SELECT c.id FROM columns c
         JOIN rows r ON r.id = c.row_id
         WHERE c.id = $1 AND r.id IN (${accessibleRowIds("$2", "edit")})
           AND r.id = (SELECT sc.row_id FROM tasks st
                       JOIN columns sc ON sc.id = st.column_id
                       WHERE st.id = $3)`,
        [column_id, userId, id],
      );
      if (!destCheck.rows[0]) {
        throw new NotFoundError("Column not found");
      }
      const sourceColumnId = source.rows[0].column_id;

      const candidate = await lockTasksInColumns(client, [
        sourceColumnId,
        column_id,
      ]);
      // ロック待ちの間に移動元・移動先以外のカラムへ動かされると、
      // タスクは candidate に含まれない。この場合も再読込してやり直す
      // (削除されていれば次の読み込みで 404 になる)。
      const current = candidate.find((task) => task.id === id);
      if (current && current.column_id === sourceColumnId) {
        locked = candidate;
        break;
      }
      if (attempt + 1 >= MOVE_LOCK_MAX_ATTEMPTS) {
        throw new Error("Failed to lock task source column");
      }
      await client.query("ROLLBACK");
      await client.query("BEGIN");
    }
    const placed = assignPosition(
      locked.filter((task) => task.column_id === column_id),
      id,
      position,
    );
    await updateTaskPositions(client, placed.rebalance);
    const result = await client.query<DbTask>(
      `UPDATE tasks SET column_id = $1, position = $2
       WHERE id = $3
       RETURNING ${TASK_RETURNING_COLUMNS}`,
      [column_id, placed.position, id],
    );
    if (!result.rows[0]) {
      throw new NotFoundError("Task not found");
    }
    return { task: result.rows[0] as Task, rebalanced: placed.rebalance };
  });
}

const COPY_SUFFIX = " のコピー";

/**
 * コピー後のタスク本文を作る。接尾辞を含めて上限を超える場合は元の本文を切り詰める。
 * @param content - コピー元の本文
 * @returns 上限以内に収めたコピー後の本文
 */
function buildCopyContent(content: string): string {
  const maxBodyLength = MAX_TASK_CONTENT_LENGTH - COPY_SUFFIX.length;
  if (content.length <= maxBodyLength) return `${content}${COPY_SUFFIX}`;
  let body = content.slice(0, maxBodyLength);
  // サロゲートペアの途中で切れた場合は、壊れた上位サロゲートを落とす
  const last = body.charCodeAt(body.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) body = body.slice(0, -1);
  return `${body}${COPY_SUFFIX}`;
}

/**
 * タスクを同一カラムの末尾にコピーする(サブタスク・チェックリスト・コメントも複製)。
 * コメントは投稿者と投稿日時をコピー元から引き継ぐ。
 * @param id - コピー元タスク ID
 * @param userId - 操作ユーザーの ID
 * @returns 複製したタスク(全子要素を含む)
 * @throws NotFoundError タスクがユーザーのものでない場合
 */
export async function copyTask(id: number, userId: number): Promise<Task> {
  return withTransaction(async (client) => {
    const ownerCheck = await client.query<{ column_id: number }>(
      `SELECT t.column_id FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE t.id = $1 AND r.id IN (${accessibleRowIds("$2", "edit")})`,
      [id, userId],
    );
    if (!ownerCheck.rows[0]) {
      await assertNotForbidden(client, "task", id, userId);
      throw new NotFoundError("Task not found");
    }

    const locked = await lockTasksInColumns(client, [
      ownerCheck.rows[0].column_id,
    ]);
    if (!locked.some((task) => task.id === id)) {
      throw new NotFoundError("Task not found");
    }

    const srcTask = await fetchTaskSnapshot(client, id);
    if (!srcTask) {
      throw new NotFoundError("Task not found");
    }
    const placed = appendPosition(locked);
    await updateTaskPositions(client, placed.rebalance);
    const newPosition = placed.position;

    // コピー先は未完了タスクとして作成し、サブタスク・チェックリストも未完了で複製する
    const newTaskResult = await client.query<DbTask>(
      `INSERT INTO tasks (column_id, content, start_date, due_date, position, completed)
       VALUES ($1, $2, $3, $4, $5, false)
       RETURNING ${TASK_RETURNING_COLUMNS}`,
      [
        srcTask.column_id,
        buildCopyContent(srcTask.content),
        srcTask.start_date,
        srcTask.due_date,
        newPosition,
      ],
    );
    const newTask = newTaskResult.rows[0];
    if (!newTask) throw new Error("Failed to copy task");

    if (srcTask.checklists.length > 0) {
      await client.query(
        `INSERT INTO checklist_items (task_id, subtask_id, content, completed, position)
         SELECT $1, NULL, content, false, position
         FROM unnest($2::text[], $3::float8[]) AS t(content, position)`,
        [
          newTask.id,
          srcTask.checklists.map((cl) => cl.content),
          srcTask.checklists.map((_, i) => calcPosition(i)),
        ],
      );
    }

    if (srcTask.comments.length > 0) {
      await client.query(
        `INSERT INTO task_comments (task_id, content, position, user_id, created_at)
         SELECT $1, content, position, user_id, created_at
         FROM unnest($2::text[], $3::float8[], $4::int[], $5::timestamptz[])
           AS t(content, position, user_id, created_at)`,
        [
          newTask.id,
          srcTask.comments.map((cm) => cm.content),
          srcTask.comments.map((_, i) => calcPosition(i)),
          srcTask.comments.map((cm) => cm.user_id),
          srcTask.comments.map((cm) => cm.created_at),
        ],
      );
    }

    for (const [subIndex, subtask] of srcTask.subtasks.entries()) {
      const newSubtaskResult = await client.query<{ id: number }>(
        "INSERT INTO subtasks (task_id, content, start_date, due_date, position) VALUES ($1, $2, $3, $4, $5) RETURNING id",
        [
          newTask.id,
          subtask.content,
          subtask.start_date,
          subtask.due_date,
          calcPosition(subIndex),
        ],
      );
      const newSubtaskId = newSubtaskResult.rows[0]?.id;
      if (!newSubtaskId) throw new Error("Failed to copy subtask");

      if (subtask.checklists.length > 0) {
        await client.query(
          `INSERT INTO checklist_items (task_id, subtask_id, content, completed, position)
           SELECT NULL, $1, content, false, position
           FROM unnest($2::text[], $3::float8[]) AS t(content, position)`,
          [
            newSubtaskId,
            subtask.checklists.map((cl) => cl.content),
            subtask.checklists.map((_, i) => calcPosition(i)),
          ],
        );
      }
    }

    const copied = await fetchTaskSnapshot(client, newTask.id);
    return copied!;
  });
}

/**
 * タスク詳細(サブタスク・チェックリスト・コメント含む)を取得する。
 * @param id - 取得対象タスク ID
 * @param userId - 操作ユーザーの ID
 * @returns タスク詳細
 * @throws NotFoundError タスクがユーザーのものでない場合
 */
export async function getTask(id: number, userId: number): Promise<Task> {
  const client = await pool.connect();
  try {
    const ownerCheck = await client.query<{
      id: number;
      permission?: RowPermission;
      is_row_owner?: boolean;
    }>(
      `SELECT t.id, (SELECT ra.permission FROM row_access ra
         WHERE ra.row_id = r.id AND ra.user_id = $2) AS permission,
         COALESCE(r.user_id = $2, false) AS is_row_owner
       FROM tasks t
       JOIN columns c ON c.id = t.column_id
       JOIN rows r ON r.id = c.row_id
       WHERE t.id = $1 AND r.id IN (SELECT row_id FROM row_access WHERE user_id = $2)`,
      [id, userId],
    );
    if (!ownerCheck.rows[0]) {
      throw new NotFoundError("Task not found");
    }

    const task = await fetchTaskSnapshot(client, id);
    if (!task) {
      throw new NotFoundError("Task not found");
    }
    const { permission, is_row_owner } = ownerCheck.rows[0];
    return { ...task, permission, is_row_owner };
  } finally {
    client.release();
  }
}

/**
 * タスクを削除する(サブタスク・チェックリストも CASCADE で削除)。
 * @param id - 削除対象タスク ID
 * @param userId - 操作ユーザーの ID
 * @returns `true`: 削除成功、`false`: 対象なし
 */
export async function deleteTask(id: number, userId: number): Promise<boolean> {
  const result = await pool.query(
    `DELETE FROM tasks WHERE id = $1
     AND column_id IN (
       SELECT c.id FROM columns c
       JOIN rows r ON r.id = c.row_id
       WHERE r.id IN (${accessibleRowIds("$2", "edit")})
     )`,
    [id, userId],
  );
  if ((result.rowCount ?? 0) > 0) return true;
  await assertNotForbidden(pool, "task", id, userId);
  return false;
}
