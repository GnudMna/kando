import {
  createTaskComment,
  deleteTaskComment,
  updateTaskComment,
} from "../../src/services/taskCommentsService.js";
import { afterAll, describe, expect, it } from "vitest";
import { pool } from "../../src/db.js";
import {
  ConflictError,
  HttpError,
  NotFoundError,
  ForbiddenError,
} from "../../src/errors.js";
import { isUniqueViolation } from "../../src/repositories/usersRepository.js";
import { getBoard, getRowSummaries } from "../../src/services/boardService.js";
import {
  createMemo,
  getMemo,
  linkTaskToMemo,
  listMemos,
  setMemoShared,
  updateMemo,
  deleteMemo,
  unlinkTaskFromMemo,
} from "../../src/services/memosService.js";
import {
  addRowMember,
  createRow,
  createRowWithDefaultColumns,
  deleteRow,
  moveRow,
  removeRowMember,
  setRowMemberPermission,
} from "../../src/services/rowsService.js";
import {
  createSubtask,
  updateSubtask,
} from "../../src/services/subtasksService.js";
import {
  createTask,
  deleteTask,
  getTask,
  moveTask,
  saveTaskSnapshot,
  updateTask,
  copyTask,
} from "../../src/services/tasksService.js";
import { createUser } from "../../src/services/usersService.js";

const NO_DATES = { start_date: null, due_date: null };
const BOARD_QUERY = {
  row_id: null,
  row_ids: null,
  limit: null,
  offset: null,
  detail: "full",
  q: null,
} as const;

let seq = 0;

/**
 * テストごとに独立したユーザーを作る。DB は全テストで共有するため、名前は重複させない。
 * @param label - ユーザー名に含める目印
 * @returns 作成したユーザー
 */
async function newUser(label: string) {
  seq += 1;
  return createUser(
    `${label}${Date.now().toString(36)}${seq}`,
    "password1",
    false,
  );
}

/**
 * ユーザーの行 (既定の 3 カラム付き) とその先頭カラムにタスクを 1 つ作る。
 * @param userId - 所有者ユーザー ID
 * @param content - タスク本文
 * @returns 行・カラム・タスク
 */
async function newBoard(userId: number, content = "task") {
  const row = await createRowWithDefaultColumns("row", 1000, userId);
  const columns = row.columns;
  const { task } = await createTask(
    columns[0].id,
    content,
    NO_DATES,
    1000,
    userId,
  );
  return { row, columns, task };
}

afterAll(async () => {
  await pool.end();
});

describe("ユーザー (実 DB)", () => {
  it("大文字小文字だけが異なるユーザー名は一意制約で拒否される", async () => {
    const user = await newUser("Alice");
    const other = user.username.toLowerCase();
    expect(other).not.toBe(user.username);

    const err = await createUser(other, "password1", false).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictError);
  });

  it("isUniqueViolation は実際の一意制約違反を判定できる", async () => {
    const user = await newUser("dup");

    const err = await pool
      .query(
        "INSERT INTO users (username, password_hash, is_admin) VALUES ($1, 'x', false)",
        [user.username.toUpperCase()],
      )
      .catch((e) => e);

    expect(isUniqueViolation(err)).toBe(true);
  });
});

describe("行・カラム・タスク (実 DB)", () => {
  it("行を作ると既定のカラムが作成され、目次に件数が出る", async () => {
    const user = await newUser("rows");
    const { row } = await newBoard(user.id);

    const summaries = await getRowSummaries(user.id);

    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      id: row.id,
      column_count: row.columns.length,
      task_count: 1,
    });
  });

  it("moveRow: 並び順は利用者ごとに保存し、目次とボードに反映する", async () => {
    const owner = await newUser("order");
    const member = await newUser("ordermember");
    const first = await createRow("first", 1000, owner.id);
    const second = await createRow("second", 2000, owner.id);
    await addRowMember(first.id, member.username, owner.id);
    await addRowMember(second.id, member.username, owner.id);

    await moveRow(second.id, 500, member.id);

    const ids = async (userId: number) =>
      (await getRowSummaries(userId)).map((row) => row.id);
    expect(await ids(member.id)).toEqual([second.id, first.id]);
    expect(await ids(owner.id)).toEqual([first.id, second.id]);
    const board = await getBoard(member.id, {
      row_id: null,
      row_ids: null,
      limit: 1,
      offset: null,
      detail: "full",
      q: null,
    });
    expect(board.rows.map((row) => row.id)).toEqual([second.id]);
    expect(board.rows[0].position).toBe(500);
  });

  it("moveRow: position が同じ行の間にも 1 回で動かせる", async () => {
    const owner = await newUser("tieowner");
    const member = await newUser("tiemember");
    const own = await createRow("own", 1000, member.id);
    const shared = await createRow("shared", 1000, owner.id);
    const last = await createRow("last", 2000, member.id);
    await addRowMember(shared.id, member.username, owner.id);

    await moveRow(last.id, 1000, member.id, own.id);

    const rows = await getRowSummaries(member.id);
    expect(rows.map((row) => row.id)).toEqual([own.id, last.id, shared.id]);
  });

  it("moveRow: 閲覧できない行は動かせない", async () => {
    const owner = await newUser("orderowner");
    const stranger = await newUser("orderstranger");
    const row = await createRow("row", 1000, owner.id);

    await expect(moveRow(row.id, 500, stranger.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("updateTask: 空のパッチは SQL を発行せず 400 になる (#64)", async () => {
    const user = await newUser("empty");
    const { task } = await newBoard(user.id);

    const err = await updateTask(task.id, {}, user.id).catch((e) => e);

    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(400);
  });

  it("updateTask: 指定したフィールドだけが変わり、revision が進む", async () => {
    const user = await newUser("patch");
    const { task } = await newBoard(user.id, "before");

    const updated = await updateTask(
      task.id,
      { content: "  after  ", due_date: "2026-12-31" },
      user.id,
    );
    const cleared = await updateTask(task.id, { due_date: null }, user.id);

    expect(updated).toMatchObject({
      content: "after",
      due_date: "2026-12-31",
      completed: false,
      revision: task.revision + 1,
    });
    expect(cleared).toMatchObject({
      content: "after",
      due_date: null,
      revision: task.revision + 2,
    });
  });

  it("他のユーザーのタスクは更新・取得できない", async () => {
    const owner = await newUser("owner");
    const stranger = await newUser("stranger");
    const { task } = await newBoard(owner.id);

    await expect(
      updateTask(task.id, { completed: true }, stranger.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(getTask(task.id, stranger.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("moveTask: 同じ行の別カラムへ移動できる", async () => {
    const user = await newUser("move");
    const { columns, task } = await newBoard(user.id);

    const { task: moved } = await moveTask(
      task.id,
      columns[1].id,
      1000,
      user.id,
    );

    expect(moved.column_id).toBe(columns[1].id);
  });

  it("moveTask: 別の行のカラムへは移動できない", async () => {
    const user = await newUser("movefar");
    const { task } = await newBoard(user.id);
    const other = await newBoard(user.id);

    await expect(
      moveTask(task.id, other.columns[0].id, 1000, user.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await getTask(task.id, user.id)).column_id).toBe(task.column_id);
  });

  it("deleteRow で配下のカラム・タスク・サブタスクが CASCADE で消える", async () => {
    const user = await newUser("cascade");
    const { row, task } = await newBoard(user.id);
    const subtask = await createSubtask(
      task.id,
      "sub",
      NO_DATES,
      false,
      user.id,
    );

    await deleteRow(row.id, user.id);

    const counts = await pool.query<{ t: number; s: number }>(
      `SELECT (SELECT COUNT(*) FROM tasks WHERE id = $1)::int AS t,
              (SELECT COUNT(*) FROM subtasks WHERE id = $2)::int AS s`,
      [task.id, subtask.id],
    );
    expect(counts.rows[0]).toEqual({ t: 0, s: 0 });
  });

  it("deleteTask は件数を返し、2 回目は false になる", async () => {
    const user = await newUser("del");
    const { task } = await newBoard(user.id);

    expect(await deleteTask(task.id, user.id)).toBe(true);
    expect(await deleteTask(task.id, user.id)).toBe(false);
  });
});

describe("サブタスク・スナップショット (実 DB)", () => {
  it("サブタスクは末尾に採番され、更新できる", async () => {
    const user = await newUser("sub");
    const { task } = await newBoard(user.id);

    const first = await createSubtask(task.id, "a", NO_DATES, false, user.id);
    const second = await createSubtask(task.id, "b", NO_DATES, false, user.id);
    const done = await updateSubtask(second.id, { completed: true }, user.id);

    expect(second.position).toBeGreaterThan(first.position);
    expect(done.completed).toBe(true);
  });

  it("スナップショットでサブタスク・チェックリスト・コメントを保存して読み戻せる", async () => {
    const user = await newUser("snap");
    const { task } = await newBoard(user.id);

    const saved = await saveTaskSnapshot(
      task.id,
      {
        content: "snap",
        due_date: null,
        completed: false,
        revision: task.revision,
        checklists: [{ content: "check", completed: true }],
        subtasks: [
          {
            content: "sub",
            checklists: [{ content: "sub-check", completed: false }],
          },
        ],
        comments: [{ content: "comment" }],
      },
      null,
      user.id,
    );
    const loaded = await getTask(task.id, user.id);

    expect(saved.revision).toBe(task.revision + 1);
    expect(loaded.checklists.map((c) => c.content)).toEqual(["check"]);
    expect(loaded.subtasks.map((s) => s.content)).toEqual(["sub"]);
    expect(loaded.subtasks[0].checklists.map((c) => c.content)).toEqual([
      "sub-check",
    ]);
    expect(loaded.comments.map((c) => c.content)).toEqual(["comment"]);
  });

  it("古い revision のスナップショットは 409 になる", async () => {
    const user = await newUser("stale");
    const { task } = await newBoard(user.id);
    const payload = {
      content: "x",
      due_date: null,
      completed: false,
      revision: task.revision,
      checklists: [],
      subtasks: [],
      comments: [],
    };
    await saveTaskSnapshot(task.id, payload, null, user.id);

    await expect(
      saveTaskSnapshot(task.id, payload, null, user.id),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("スナップショット保存はカラム・行をロックせず、移動と同じ順のロックとデッドロックしない", async () => {
    const user = await newUser("lockorder");
    const { row, columns, task } = await newBoard(user.id);
    const payload = {
      content: "x",
      due_date: null,
      completed: false,
      revision: task.revision,
      checklists: [],
      subtasks: [],
      comments: [],
    };
    const holder = await pool.connect();
    let saving: Promise<unknown> | undefined;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT id FROM rows WHERE id = $1 FOR UPDATE", [
        row.id,
      ]);
      await holder.query("SELECT id FROM columns WHERE id = $1 FOR UPDATE", [
        columns[0].id,
      ]);
      saving = saveTaskSnapshot(task.id, payload, null, user.id);
      // 保存がカラムを待つ場合に、タスクロックを取った状態になるまで待つ
      await Promise.race([
        saving,
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
      await holder.query("SELECT id FROM tasks WHERE id = $1 FOR UPDATE", [
        task.id,
      ]);
      await holder.query("COMMIT");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }

    await expect(saving).resolves.toMatchObject({ content: "x" });
  });

  it("チェックリストの親が両方 NULL の行は CHECK 制約で拒否される", async () => {
    await expect(
      pool.query(
        "INSERT INTO checklist_items (content, completed, position) VALUES ('x', false, 1)",
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("ボード検索・共有 (実 DB)", () => {
  it("検索はタスク・サブタスク・コメントに一致し、LIKE の特殊文字をそのまま探す", async () => {
    const user = await newUser("search");
    const { task: byTask } = await newBoard(user.id, "needle 100%");
    const { task: bySub } = await newBoard(user.id, "other");
    await createSubtask(bySub.id, "haystack-needle", NO_DATES, false, user.id);
    await newBoard(user.id, "100x");

    const needle = await getBoard(user.id, { ...BOARD_QUERY, q: "needle" });
    const percent = await getBoard(user.id, { ...BOARD_QUERY, q: "100%" });

    const ids = (board: typeof needle) =>
      board.rows.flatMap((r) =>
        r.columns.flatMap((c) => c.tasks.map((t) => t.id)),
      );
    expect(ids(needle).sort()).toEqual([byTask.id, bySub.id].sort());
    expect(ids(percent)).toEqual([byTask.id]);
  });

  it("共有メンバーは行を読めて、解除するとアクセスできなくなる", async () => {
    const owner = await newUser("share");
    const member = await newUser("member");
    const { row, task } = await newBoard(owner.id);

    expect((await getBoard(member.id, BOARD_QUERY)).rows).toHaveLength(0);

    await addRowMember(row.id, member.username, owner.id);
    await setRowMemberPermission(row.id, member.id, "edit", owner.id);
    expect(
      (await getBoard(member.id, BOARD_QUERY)).rows.map((r) => r.id),
    ).toEqual([row.id]);
    await expect(
      updateTask(task.id, { completed: true }, member.id),
    ).resolves.toMatchObject({ completed: true });

    await removeRowMember(row.id, member.id, owner.id);
    expect((await getBoard(member.id, BOARD_QUERY)).rows).toHaveLength(0);
  });
});

describe("メモ (実 DB)", () => {
  it("revision が一致するときだけ更新でき、古い revision は 409 になる", async () => {
    const user = await newUser("memo");
    const memo = await createMemo(user.id, "title", "body");

    const updated = await updateMemo(
      memo.id,
      user.id,
      "new",
      undefined,
      memo.revision,
    );

    expect(updated).toMatchObject({ title: "new", content: "body" });
    expect(updated.revision).toBe(memo.revision + 1);
    await expect(
      updateMemo(memo.id, user.id, "again", undefined, memo.revision),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("共有メモは紐付いたタスクの行のメンバーだけが読める", async () => {
    const owner = await newUser("memoowner");
    const member = await newUser("memomember");
    const { row, task } = await newBoard(owner.id);
    const memo = await createMemo(owner.id, "t", "c");
    await linkTaskToMemo(memo.id, task.id, owner.id);
    await addRowMember(row.id, member.username, owner.id);

    await expect(getMemo(memo.id, member.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await setMemoShared(memo.id, owner.id, true);
    expect((await getMemo(memo.id, member.id)).id).toBe(memo.id);
  });

  it("作成者が行から外れると、その行のメンバーへの共有が止まる", async () => {
    const rowOwner = await newUser("leaveowner");
    const author = await newUser("leaveauthor");
    const viewer = await newUser("leaveviewer");
    const { row, task } = await newBoard(rowOwner.id);
    await addRowMember(row.id, author.username, rowOwner.id);
    await setRowMemberPermission(row.id, author.id, "edit", rowOwner.id);
    await addRowMember(row.id, viewer.username, rowOwner.id);
    const memo = await createMemo(author.id, "t", "c");
    await linkTaskToMemo(memo.id, task.id, author.id);
    await setMemoShared(memo.id, author.id, true, "manage");

    await removeRowMember(row.id, author.id, rowOwner.id);

    for (const userId of [rowOwner.id, viewer.id]) {
      await expect(getMemo(memo.id, userId)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      expect(await listMemos(userId)).toEqual([]);
    }
    expect((await getMemo(memo.id, author.id)).tasks).toEqual([]);

    // 紐付けは残るので、行に戻れば共有も戻る
    await addRowMember(row.id, author.username, rowOwner.id);
    expect((await getMemo(memo.id, viewer.id)).id).toBe(memo.id);
  });

  it("共有先のユーザーができる操作はメモの権限で決まる", async () => {
    const owner = await newUser("permowner");
    const member = await newUser("permmember");
    const { row, task } = await newBoard(owner.id);
    const memo = await createMemo(owner.id, "t", "c");
    await linkTaskToMemo(memo.id, task.id, owner.id);
    await addRowMember(row.id, member.username, owner.id);
    // 関連タスクの変更にはタスクの行の編集権限も要る
    await setRowMemberPermission(row.id, member.id, "edit", owner.id);
    const update = (revision: number) =>
      updateMemo(memo.id, member.id, "x", undefined, revision);

    const shared = await setMemoShared(memo.id, owner.id, true);
    expect(shared.shared_permission).toBe("view");
    await expect(update(1)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteMemo(memo.id, member.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    await setMemoShared(memo.id, owner.id, true, "edit");
    expect((await update(1)).revision).toBe(2);
    await expect(
      setMemoShared(memo.id, member.id, false),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      unlinkTaskFromMemo(memo.id, task.id, member.id),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await setMemoShared(memo.id, owner.id, true, "manage");
    // 関連付けは見られる人を決めるため、管理権限でも変えられない
    await expect(
      linkTaskToMemo(memo.id, task.id, member.id),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      unlinkTaskFromMemo(memo.id, task.id, member.id),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect((await setMemoShared(memo.id, member.id, false)).shared).toBe(false);
    await setMemoShared(memo.id, owner.id, true);
    await deleteMemo(memo.id, member.id);
    await expect(getMemo(memo.id, owner.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("行の共有メンバーができる操作は権限で決まる", async () => {
    const owner = await newUser("rowowner");
    const member = await newUser("rowmember");
    const { row, task } = await newBoard(owner.id);
    const added = await addRowMember(row.id, member.username, owner.id);
    expect(added.members[0].permission).toBe("view");

    const forbidden = async (operation: Promise<unknown>) =>
      expect(operation).rejects.toBeInstanceOf(ForbiddenError);
    const edit = () => updateTask(task.id, { content: "x" }, member.id);
    const comment = () => createTaskComment(task.id, "c", member.id);

    expect((await getTask(task.id, member.id)).id).toBe(task.id);
    await forbidden(edit());
    await forbidden(comment());
    await forbidden(deleteTask(task.id, member.id));
    await forbidden(copyTask(task.id, member.id));
    await forbidden(
      createSubtask(
        task.id,
        "s",
        { start_date: null, due_date: null },
        false,
        member.id,
      ),
    );

    await setRowMemberPermission(row.id, member.id, "comment", owner.id);
    const posted = await comment();
    await deleteTaskComment(posted.id, member.id);
    await forbidden(edit());

    await setRowMemberPermission(row.id, member.id, "edit", owner.id);
    expect((await edit()).content).toBe("x");
    await forbidden(
      setRowMemberPermission(row.id, member.id, "edit", member.id),
    );
  });

  it("コメントは投稿者だけが書き換えられ、行の所有者は削除できる", async () => {
    const owner = await newUser("cmtowner");
    const member = await newUser("cmtmember");
    const { row, task } = await newBoard(owner.id);
    await addRowMember(row.id, member.username, owner.id);
    await setRowMemberPermission(row.id, member.id, "edit", owner.id);
    const byOwner = await createTaskComment(task.id, "owner", owner.id);
    const byMember = await createTaskComment(task.id, "member", member.id);
    expect(byMember).toMatchObject({
      user_id: member.id,
      author_name: member.username,
    });

    expect((await getTask(task.id, owner.id)).is_row_owner).toBe(true);
    expect((await getTask(task.id, member.id)).is_row_owner).toBe(false);

    const forbidden = async (operation: Promise<unknown>) =>
      expect(operation).rejects.toBeInstanceOf(ForbiddenError);
    await forbidden(updateTaskComment(byOwner.id, { content: "x" }, member.id));
    await forbidden(deleteTaskComment(byOwner.id, member.id));
    await forbidden(updateTaskComment(byMember.id, { content: "x" }, owner.id));

    const save = async (
      userId: number,
      comments: { id?: number; content: string }[],
    ) => {
      const current = await getTask(task.id, userId);
      return saveTaskSnapshot(
        task.id,
        {
          content: current.content,
          due_date: null,
          completed: false,
          checklists: [],
          subtasks: [],
          comments,
          revision: current.revision,
        },
        null,
        userId,
      );
    };
    const mine = { id: byMember.id, content: "member" };
    // 一括保存でも同じ制限がかかる
    await forbidden(save(member.id, [mine]));
    await forbidden(save(member.id, [{ id: byOwner.id, content: "x" }, mine]));
    const saved = await save(member.id, [
      { id: byOwner.id, content: "owner" },
      { id: byMember.id, content: "edited" },
      { content: "new" },
    ]);
    expect(saved.comments.map((c) => c.author_name)).toEqual([
      owner.username,
      member.username,
      member.username,
    ]);

    // 投稿日時がコピー時刻にならないことを確かめるため、過去の日時にしておく
    await pool.query(
      "UPDATE task_comments SET created_at = '2026-01-01T00:00:00.123456Z' WHERE task_id = $1",
      [task.id],
    );
    const source = await getTask(task.id, owner.id);
    const copied = await copyTask(task.id, owner.id);
    expect(copied.comments.map((c) => c.created_at)).toEqual(
      source.comments.map((c) => c.created_at),
    );
    expect(copied.comments.map((c) => c.user_id)).toEqual([
      owner.id,
      member.id,
      member.id,
    ]);

    await deleteTaskComment(byMember.id, owner.id);

    // ユーザーを削除したコメントは投稿者不明になる
    await pool.query("DELETE FROM users WHERE id = $1", [member.id]);
    const after = await getTask(task.id, owner.id);
    expect(after.comments.at(-1)).toMatchObject({
      content: "new",
      user_id: null,
      author_name: null,
    });
  });
});
