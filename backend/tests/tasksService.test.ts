import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/repositories/tasksRepository.js", () => ({
  TASK_RETURNING_COLUMNS:
    "id, column_id, content, start_date::text AS start_date, due_date::text AS due_date, position, completed",
  calcPosition: vi.fn((index: number) => (index + 1) * 1000),
  fetchTaskSnapshot: vi.fn(),
  insertTask: vi.fn(),
  idsToDelete: vi.fn(),
  syncChecklists: vi.fn(),
  syncTaskComments: vi.fn(),
  lockTasksInColumns: vi.fn(async () => []),
  updateTaskPositions: vi.fn(),
}));

vi.mock("../src/repositories/taskCommentsRepository.js", () => ({
  isTaskRowOwner: vi.fn(async () => false),
  lockTaskComments: vi.fn(async () => []),
}));

vi.mock("../src/db.js", () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
}));

import * as repository from "../src/repositories/tasksRepository.js";
import * as service from "../src/services/tasksService.js";
import { pool } from "../src/db.js";
import { ConflictError, HttpError, NotFoundError } from "../src/errors.js";
import type { Task, TaskSnapshotPayload } from "@kando/types";

type MockFn = ReturnType<typeof vi.fn>;
type MockedClient = { query: MockFn; release: MockFn };
type MockedPool = { query: MockFn; connect: MockFn };

const mockedPool = pool as unknown as MockedPool;

/** 開始日・期限日のどちらも指定しない作成時の日付。 */
const NO_DATES = { start_date: null, due_date: null };

const baseTask: Task = {
  id: 1,
  column_id: 10,
  content: "タスク",
  start_date: null,
  due_date: null,
  position: 1000,
  completed: false,
  revision: 1,
  subtasks: [],
  checklists: [],
  comments: [],
};

/**
 * `pool.connect()` 用のモッククライアントを作成する。
 * @returns モック DB クライアント
 */
function createMockClient(): MockedClient {
  return { query: vi.fn(), release: vi.fn() };
}

describe("tasksService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createTask", () => {
    it("カラムの所有権確認後にタスクを作成して返す", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT")
          return { rows: [] };
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 10 }] };
        return { rows: [] };
      });
      vi.mocked(repository.insertTask).mockResolvedValueOnce(baseTask);

      const result = await service.createTask(
        10,
        "新タスク",
        NO_DATES,
        1000,
        99,
      );

      expect(result).toEqual({ task: baseTask, rebalanced: [] });
      expect(repository.insertTask).toHaveBeenCalledWith(
        client,
        10,
        "新タスク",
        NO_DATES,
        1000,
      );
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it("本文の前後の空白を除いて保存する", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        if (String(sql).includes("SELECT c.id")) return { rows: [{ id: 10 }] };
        return { rows: [] };
      });
      vi.mocked(repository.insertTask).mockResolvedValueOnce(baseTask);

      await service.createTask(10, "  新タスク  ", NO_DATES, 1000, 99);

      expect(repository.insertTask).toHaveBeenCalledWith(
        client,
        10,
        "新タスク",
        NO_DATES,
        1000,
      );
    });

    it("snapshot 指定時は同一トランザクションで子要素も保存する", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT")
          return { rows: [] };
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 10 }] };
        return { rows: [] };
      });
      vi.mocked(repository.insertTask).mockResolvedValueOnce(baseTask);
      vi.mocked(repository.idsToDelete).mockReturnValue([]);
      const saved: Task = { ...baseTask, revision: 2 };
      vi.mocked(repository.fetchTaskSnapshot).mockResolvedValueOnce(saved);
      const comments = [{ content: "コメント" }];

      const result = await service.createTask(
        10,
        "新タスク",
        NO_DATES,
        1000,
        99,
        {
          completed: false,
          checklists: [],
          subtasks: [],
          comments,
        },
      );

      expect(result).toEqual({ task: saved, rebalanced: [] });
      expect(repository.syncTaskComments).toHaveBeenCalledWith(
        client,
        baseTask.id,
        comments,
        99,
      );
      const statements = client.query.mock.calls.map(([sql]) => String(sql));
      expect(statements.at(-1)).toBe("COMMIT");
    });

    it("snapshot の保存に失敗したら ROLLBACK して再スローする", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 10 }] };
        return { rows: [] };
      });
      vi.mocked(repository.insertTask).mockResolvedValueOnce(baseTask);
      vi.mocked(repository.syncTaskComments).mockRejectedValueOnce(
        new Error("fail"),
      );

      await expect(
        service.createTask(10, "新タスク", NO_DATES, 1000, 99, {
          completed: false,
          checklists: [],
          subtasks: [],
          comments: [{ content: "c" }],
        }),
      ).rejects.toThrow("fail");
      const statements = client.query.mock.calls.map(([sql]) => String(sql));
      expect(statements).toContain("ROLLBACK");
      expect(statements).not.toContain("COMMIT");
    });

    it("カラムがユーザーのものでない場合 NotFoundError を投げる", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "ROLLBACK")
          return { rows: [] };
        return { rows: [] };
      });

      await expect(
        service.createTask(10, "新タスク", NO_DATES, 1000, 99),
      ).rejects.toThrow(NotFoundError);
      expect(repository.insertTask).not.toHaveBeenCalled();
      expect(client.release).toHaveBeenCalledTimes(1);
    });
  });

  describe("updateTask", () => {
    it("指定フィールドのみ部分更新する", async () => {
      const updated = { ...baseTask, content: "更新後", completed: true };
      mockedPool.query.mockResolvedValueOnce({ rows: [updated] });

      const result = await service.updateTask(
        1,
        { content: "更新後", completed: true },
        99,
      );

      expect(result).toEqual(updated);
      expect(mockedPool.query).toHaveBeenCalledWith(
        expect.stringContaining(
          "UPDATE tasks SET content = $1, completed = $2",
        ),
        ["更新後", true, 1, 99],
      );
    });

    it("本文の前後の空白を除いて更新する", async () => {
      mockedPool.query.mockResolvedValueOnce({ rows: [baseTask] });

      await service.updateTask(1, { content: "  更新後  " }, 99);

      expect(mockedPool.query).toHaveBeenCalledWith(
        expect.stringContaining("content = $1"),
        ["更新後", 1, 99],
      );
    });

    it("due_date: null で期限をクリアできる", async () => {
      const updated = { ...baseTask, due_date: null };
      mockedPool.query.mockResolvedValueOnce({ rows: [updated] });

      await service.updateTask(1, { due_date: null }, 99);

      expect(mockedPool.query).toHaveBeenCalledWith(
        expect.stringContaining("due_date = $1"),
        [null, 1, 99],
      );
    });

    it("start_date を期限と併せて更新できる", async () => {
      mockedPool.query.mockResolvedValueOnce({ rows: [baseTask] });

      await service.updateTask(
        1,
        { start_date: "2026-06-01", due_date: "2026-06-10" },
        99,
      );

      expect(mockedPool.query).toHaveBeenCalledWith(
        expect.stringContaining("start_date = $1, due_date = $2"),
        ["2026-06-01", "2026-06-10", 1, 99],
      );
    });

    it("対象タスクが無い場合 NotFoundError を投げる", async () => {
      mockedPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(
        service.updateTask(1, { content: "更新" }, 99),
      ).rejects.toThrow(NotFoundError);
    });

    it("revision を指定すると WHERE で照合する", async () => {
      mockedPool.query.mockResolvedValueOnce({ rows: [baseTask] });

      await service.updateTask(1, { completed: true }, 99, 5);

      expect(mockedPool.query).toHaveBeenCalledWith(
        expect.stringContaining("AND revision = $4"),
        [true, 1, 99, 5],
      );
    });

    it("revision が一致せずタスクは存在する場合 ConflictError を投げる", async () => {
      mockedPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });

      await expect(
        service.updateTask(1, { completed: true }, 99, 5),
      ).rejects.toThrow(ConflictError);
    });

    it("revision 指定でもタスクが無ければ NotFoundError を投げる", async () => {
      mockedPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(
        service.updateTask(1, { completed: true }, 99, 5),
      ).rejects.toThrow(NotFoundError);
    });

    it("更新フィールドが空のパッチは 400 を投げ、SQL を実行しない", async () => {
      await expect(service.updateTask(1, {}, 99)).rejects.toMatchObject({
        status: 400,
      });
      await expect(service.updateTask(1, {}, 99)).rejects.toThrow(HttpError);
      expect(mockedPool.query).not.toHaveBeenCalled();
    });
  });

  describe("moveTask", () => {
    it("タスクを別カラムへ移動する", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const moved = { ...baseTask, column_id: 11, position: 2000 };
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT")
          return { rows: [] };
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 11 }] };
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        if (statement.startsWith("UPDATE tasks SET column_id")) {
          return { rows: [moved] };
        }
        return { rows: [] };
      });
      vi.mocked(repository.lockTasksInColumns).mockResolvedValueOnce([
        { id: 1, column_id: 10, position: 1000 },
      ]);

      const result = await service.moveTask(1, 11, 2000, 99);

      expect(result).toEqual({ task: moved, rebalanced: [] });
    });

    it("position が衝突した場合は振り直し結果を返す", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const moved = { ...baseTask, column_id: 11, position: 2000 };
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT")
          return { rows: [] };
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 11 }] };
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        if (statement.startsWith("UPDATE tasks SET column_id")) {
          return { rows: [moved] };
        }
        return { rows: [] };
      });
      vi.mocked(repository.lockTasksInColumns).mockResolvedValueOnce([
        { id: 1, column_id: 10, position: 1000 },
        { id: 2, column_id: 11, position: 1000 },
      ]);

      const result = await service.moveTask(1, 11, 1000, 99);

      expect(result.rebalanced).toEqual([{ id: 2, position: 1000 }]);
      expect(repository.updateTaskPositions).toHaveBeenCalledWith(client, [
        { id: 2, position: 1000 },
      ]);
    });

    it("ロック前後で移動元カラムがずれたらロックをやり直す", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const moved = { ...baseTask, column_id: 11, position: 2000 };
      const sourceColumns = [10, 12];
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (
          statement === "BEGIN" ||
          statement === "COMMIT" ||
          statement === "ROLLBACK"
        )
          return { rows: [] };
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 11 }] };
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: sourceColumns.shift() }] };
        }
        if (statement.startsWith("UPDATE tasks SET column_id")) {
          return { rows: [moved] };
        }
        return { rows: [] };
      });
      // 1 回目: 読んだ後に移動元・移動先以外のカラム (12) へ動かされ、
      // ロック対象の行にタスクが含まれない。2 回目: 読み直した 12 で取得できる
      vi.mocked(repository.lockTasksInColumns)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 1, column_id: 12, position: 1000 }]);

      const result = await service.moveTask(1, 11, 2000, 99);

      expect(result.task).toEqual(moved);
      expect(repository.lockTasksInColumns).toHaveBeenNthCalledWith(
        1,
        client,
        [10, 11],
      );
      expect(repository.lockTasksInColumns).toHaveBeenNthCalledWith(
        2,
        client,
        [12, 11],
      );
      expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    });

    it("移動元がずれ続けたら上限でロック失敗として扱う", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 11 }] };
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        return { rows: [] };
      });
      // 毎回タスクが含まれない。Once で消費し、他のテストへ戻り値を残さない
      vi.mocked(repository.lockTasksInColumns)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      await expect(service.moveTask(1, 11, 2000, 99)).rejects.toThrow(
        "Failed to lock task source column",
      );
      expect(repository.lockTasksInColumns).toHaveBeenCalledTimes(3);
    });

    it("やり直し中に移動先カラムが消えたら NotFoundError を投げる", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const destRows = [[{ id: 11 }], []];
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement.includes("SELECT c.id")) {
          return { rows: destRows.shift() ?? [] };
        }
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        return { rows: [] };
      });
      vi.mocked(repository.lockTasksInColumns).mockResolvedValueOnce([]);

      await expect(service.moveTask(1, 11, 2000, 99)).rejects.toThrow(
        NotFoundError,
      );
    });

    it("移動先カラムが無い場合 NotFoundError を投げる", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "ROLLBACK")
          return { rows: [] };
        return { rows: [] };
      });

      await expect(service.moveTask(1, 11, 2000, 99)).rejects.toThrow(
        NotFoundError,
      );
    });

    it("移動先を移動元と同じ行のカラムに限定して検索する", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        return { rows: [] };
      });

      await expect(service.moveTask(1, 11, 2000, 99)).rejects.toThrow(
        "Column not found",
      );
      const destCall = client.query.mock.calls.find(([sql]) =>
        String(sql).includes("SELECT c.id"),
      );
      expect(String(destCall?.[0])).toContain("sc.row_id");
      expect(destCall?.[1]).toEqual([11, 99, 1]);
    });

    it("タスクが無い場合 NotFoundError を投げる", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "ROLLBACK")
          return { rows: [] };
        if (statement.includes("SELECT c.id")) return { rows: [{ id: 11 }] };
        return { rows: [] };
      });

      await expect(service.moveTask(1, 11, 2000, 99)).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe("deleteTask", () => {
    it("削除成功時は true を返す", async () => {
      mockedPool.query.mockResolvedValueOnce({ rowCount: 1 });

      await expect(service.deleteTask(1, 99)).resolves.toBe(true);
    });

    it("対象が無い場合は false を返す", async () => {
      mockedPool.query
        .mockResolvedValueOnce({ rowCount: 0 })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.deleteTask(1, 99)).resolves.toBe(false);
    });
  });

  describe("saveTaskSnapshot", () => {
    const payload: TaskSnapshotPayload = {
      content: "更新タスク",
      due_date: "2026-12-01",
      completed: false,
      checklists: [],
      subtasks: [{ content: "新サブタスク", checklists: [] }],
      comments: [],
      revision: 1,
    };

    it("新規サブタスクを含むスナップショットを保存する", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const savedTask = {
        ...baseTask,
        content: "更新タスク",
        subtasks: [
          {
            id: 11,
            task_id: 1,
            content: "新サブタスク",
            checklists: [],
          },
        ],
      };

      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT") {
          return { rows: [] };
        }
        if (statement.includes("FOR UPDATE") && statement.includes("tasks t")) {
          return { rows: [{ id: 1, revision: 1 }] };
        }
        if (statement.includes("revision = revision + 1")) {
          return { rows: [] };
        }
        if (statement.includes("SELECT id FROM subtasks WHERE task_id")) {
          return { rows: [] };
        }
        if (statement.startsWith("INSERT INTO subtasks")) {
          return { rows: [{ id: 11 }] };
        }
        throw new Error(`Unexpected SQL: ${statement}`);
      });

      vi.mocked(repository.idsToDelete).mockReturnValue([]);
      vi.mocked(repository.fetchTaskSnapshot).mockResolvedValueOnce(savedTask);

      const result = await service.saveTaskSnapshot(
        1,
        payload,
        "2026-12-01",
        99,
      );

      expect(result).toEqual(savedTask);
      // 期限を省略した新規サブタスクは期限なしで作成する
      const insertSubtask = client.query.mock.calls.find(([sql]) =>
        String(sql).startsWith("INSERT INTO subtasks"),
      );
      expect(insertSubtask?.[1]).toEqual([
        1,
        "新サブタスク",
        null,
        null,
        false,
        1000,
      ]);
      expect(repository.syncChecklists).toHaveBeenCalled();
      expect(repository.syncTaskComments).toHaveBeenCalledWith(
        client,
        1,
        payload.comments,
        99,
      );
      expect(client.query).toHaveBeenCalledWith("COMMIT");
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it("未知の subtasks.id が含まれる場合 400 を投げてロールバックする", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);

      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "ROLLBACK") {
          return { rows: [] };
        }
        if (statement.includes("FOR UPDATE") && statement.includes("tasks t")) {
          return { rows: [{ id: 1, revision: 1 }] };
        }
        if (statement.includes("revision = revision + 1")) {
          return { rows: [] };
        }
        if (statement.includes("SELECT id FROM subtasks WHERE task_id")) {
          return { rows: [{ id: 11 }] };
        }
        throw new Error(`Unexpected SQL: ${statement}`);
      });

      await expect(
        service.saveTaskSnapshot(
          1,
          {
            ...payload,
            subtasks: [{ id: 999, content: "不明", checklists: [] }],
          },
          null,
          99,
        ),
      ).rejects.toMatchObject({ status: 400 });

      expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    });

    it("タスクがロックできない場合 404 を投げる", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);

      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "ROLLBACK") {
          return { rows: [] };
        }
        if (statement.includes("FOR UPDATE") && statement.includes("tasks t")) {
          return { rows: [] };
        }
        if (statement.startsWith("SELECT ra.permission")) return { rows: [] };
        throw new Error(`Unexpected SQL: ${statement}`);
      });

      await expect(
        service.saveTaskSnapshot(1, payload, null, 99),
      ).rejects.toMatchObject({ status: 404, message: "Task not found" });
    });
  });

  describe("copyTask", () => {
    it("タスクと子要素を複製して返す", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const sourceTask: Task = {
        ...baseTask,
        content: "元タスク",
        due_date: "2026-06-01",
        completed: true,
        checklists: [
          {
            id: 21,
            task_id: 1,
            subtask_id: null,
            content: "チェック",
            completed: true,
            position: 1000,
          },
        ],
        comments: [
          {
            id: 31,
            task_id: 1,
            content: "コメント",
            created_at: "2026-01-01T00:00:00.000Z",
            position: 1000,
            user_id: 5,
            author_name: "bob",
          },
        ],
        subtasks: [
          {
            id: 11,
            task_id: 1,
            content: "サブ",
            start_date: "2026-05-10",
            due_date: "2026-05-20",
            checklists: [
              {
                id: 41,
                task_id: null,
                subtask_id: 11,
                content: "サブチェック",
                completed: true,
                position: 1000,
              },
            ],
          },
        ],
      };
      const copiedTask: Task = {
        ...sourceTask,
        id: 2,
        content: "元タスク のコピー",
        completed: false,
      };

      vi.mocked(repository.lockTasksInColumns).mockResolvedValueOnce([
        { id: 1, column_id: 10, position: 1000 },
      ]);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT") {
          return { rows: [] };
        }
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        if (statement.startsWith("INSERT INTO tasks")) {
          return {
            rows: [
              {
                id: 2,
                column_id: 10,
                content: "元タスク のコピー",
                due_date: "2026-06-01",
                position: 2000,
                completed: false,
              },
            ],
          };
        }
        if (statement.includes("INSERT INTO checklist_items")) {
          return { rows: [] };
        }
        if (statement.includes("INSERT INTO task_comments")) {
          return { rows: [] };
        }
        if (statement.startsWith("INSERT INTO subtasks")) {
          return { rows: [{ id: 12 }] };
        }
        throw new Error(`Unexpected SQL: ${statement}`);
      });

      vi.mocked(repository.fetchTaskSnapshot)
        .mockResolvedValueOnce(sourceTask)
        .mockResolvedValueOnce(copiedTask);

      const result = await service.copyTask(1, 99);

      expect(result).toEqual(copiedTask);
      const insertSubtask = client.query.mock.calls.find(([sql]) =>
        String(sql).startsWith("INSERT INTO subtasks"),
      );
      expect(insertSubtask?.[1]).toEqual([
        2,
        "サブ",
        "2026-05-10",
        "2026-05-20",
        1000,
      ]);
      const insertComment = client.query.mock.calls.find(([sql]) =>
        String(sql).includes("INSERT INTO task_comments"),
      );
      expect(insertComment?.[1]).toEqual([
        2,
        ["コメント"],
        [1000],
        [5],
        ["2026-01-01T00:00:00.000Z"],
      ]);
      expect(client.query).toHaveBeenCalledWith("COMMIT");
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it("本文が上限近くの場合は接尾辞を含めて 2000 文字以内に切り詰める", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      const sourceTask: Task = {
        ...baseTask,
        content: "あ".repeat(2000),
        checklists: [],
        comments: [],
        subtasks: [],
      };

      vi.mocked(repository.lockTasksInColumns).mockResolvedValueOnce([
        { id: 1, column_id: 10, position: 1000 },
      ]);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT") {
          return { rows: [] };
        }
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [{ column_id: 10 }] };
        }
        if (statement.startsWith("INSERT INTO tasks")) {
          return { rows: [{ id: 2, column_id: 10 }] };
        }
        throw new Error(`Unexpected SQL: ${statement}`);
      });
      vi.mocked(repository.fetchTaskSnapshot)
        .mockResolvedValueOnce(sourceTask)
        .mockResolvedValueOnce({ ...sourceTask, id: 2 });

      await service.copyTask(1, 99);

      const insertTask = client.query.mock.calls.find(([sql]) =>
        String(sql).startsWith("INSERT INTO tasks"),
      );
      const content = (insertTask?.[1] as unknown[])[1] as string;
      expect(content).toHaveLength(2000);
      expect(content.endsWith(" のコピー")).toBe(true);
    });

    it("タスクが無い場合 NotFoundError を投げる", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);

      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "ROLLBACK") {
          return { rows: [] };
        }
        if (statement.includes("SELECT t.column_id")) {
          return { rows: [] };
        }
        if (statement.startsWith("SELECT ra.permission")) return { rows: [] };
        throw new Error(`Unexpected SQL: ${statement}`);
      });

      await expect(service.copyTask(1, 99)).rejects.toThrow(NotFoundError);
      expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    });
  });

  describe("saveTaskSnapshot", () => {
    it("タスク・サブタスク・チェックリスト・コメントの本文の前後の空白を除いて保存する", async () => {
      const client = createMockClient();
      mockedPool.connect.mockResolvedValueOnce(client);
      client.query.mockImplementation(async (sql: unknown) => {
        const statement = String(sql);
        if (statement.includes("FOR UPDATE") && statement.includes("t.id")) {
          return { rows: [{ id: 1, revision: 1 }] };
        }
        if (statement.includes("SELECT id FROM subtasks")) {
          return { rows: [{ id: 7 }] };
        }
        if (statement.includes("INSERT INTO subtasks")) {
          return { rows: [{ id: 50 }] };
        }
        return { rows: [] };
      });
      vi.mocked(repository.idsToDelete).mockReturnValue([]);
      vi.mocked(repository.fetchTaskSnapshot).mockResolvedValueOnce(baseTask);

      await service.saveTaskSnapshot(
        1,
        {
          content: "  タスク  ",
          due_date: null,
          completed: false,
          checklists: [{ content: " タスク項目 " }],
          subtasks: [
            {
              id: 7,
              content: " 既存サブ ",
              checklists: [{ content: " 既存サブ項目 " }],
            },
            {
              content: " 新規サブ ",
              checklists: [{ content: " 新規サブ項目 " }],
            },
          ],
          comments: [{ content: " コメント " }],
          revision: 1,
        },
        null,
        99,
      );

      const calls = client.query.mock.calls as Array<[string, unknown[]]>;
      const taskUpdate = calls.find(([sql]) => sql.includes("UPDATE tasks"));
      expect(taskUpdate?.[1][0]).toBe("タスク");
      const subtaskUpdate = calls.find(([sql]) =>
        sql.includes("UPDATE subtasks SET"),
      );
      expect(subtaskUpdate?.[1][1]).toEqual(["既存サブ"]);
      // 並び順は配列の順(既存 = 1 番目、新規 = 2 番目)
      expect(subtaskUpdate?.[1][5]).toEqual([1000]);
      const subtaskInsert = calls.find(([sql]) =>
        sql.includes("INSERT INTO subtasks"),
      );
      expect(subtaskInsert?.[1][1]).toBe("新規サブ");
      expect(subtaskInsert?.[1][5]).toBe(2000);
      expect(repository.syncChecklists).toHaveBeenNthCalledWith(
        1,
        client,
        { type: "task", id: 1 },
        [{ content: "タスク項目" }],
      );
      expect(repository.syncChecklists).toHaveBeenNthCalledWith(
        2,
        client,
        { type: "subtask", id: 7 },
        [{ content: "既存サブ項目" }],
      );
      expect(repository.syncChecklists).toHaveBeenNthCalledWith(
        3,
        client,
        { type: "subtask", id: 50 },
        [{ content: "新規サブ項目" }],
      );
      expect(repository.syncTaskComments).toHaveBeenCalledWith(
        client,
        1,
        [{ content: "コメント" }],
        99,
      );
    });
  });
});
