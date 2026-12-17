import { describe, expect, it } from "vitest";
import {
  boardQuerySchema,
  createChecklistItemBodySchema,
  createSubtaskBodySchema,
  createTaskBodySchema,
  formatZodError,
  loginBodySchema,
  PASSWORD_MIN_LENGTH_MESSAGE,
  registerBodySchema,
  taskSnapshotBodySchema,
  updateSubtaskBodySchema,
  updateTaskBodySchema,
} from "./index.js";

describe("registerBodySchema / loginBodySchema", () => {
  const validPassword = "validpassword12";

  it("有効な認証ボディを受け入れる", () => {
    const body = { username: "alice", password: validPassword };
    expect(registerBodySchema.safeParse(body).success).toBe(true);
    expect(loginBodySchema.safeParse(body).success).toBe(true);
  });

  it("短いパスワードを登録で拒否する", () => {
    const result = registerBodySchema.safeParse({
      username: "alice",
      password: "short",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(PASSWORD_MIN_LENGTH_MESSAGE);
    }
  });

  it("短いパスワードでもログインは受け入れる", () => {
    expect(
      loginBodySchema.safeParse({ username: "alice", password: "short" })
        .success,
    ).toBe(true);
  });

  it("72 バイトちょうどのパスワードを受け入れる", () => {
    const body = { username: "alice", password: "あ".repeat(24) };
    expect(registerBodySchema.safeParse(body).success).toBe(true);
    expect(loginBodySchema.safeParse(body).success).toBe(true);
  });

  it("72 バイトを超えるパスワードを文字数に関わらず拒否する", () => {
    const body = { username: "alice", password: "あ".repeat(25) };
    for (const schema of [registerBodySchema, loginBodySchema]) {
      const result = schema.safeParse(body);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(formatZodError(result.error)).toBe(
          "'password' must be 72 bytes or fewer",
        );
      }
    }
  });

  it("空のユーザー名を拒否する", () => {
    const result = registerBodySchema.safeParse({
      username: "  ",
      password: validPassword,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe("'username' must not be empty");
    }
  });
});

describe("ID フィールドの int4 上限", () => {
  it("int4 の最大値を受け入れ、超過を拒否する", () => {
    expect(
      createTaskBodySchema.safeParse({
        column_id: 2147483647,
        content: "a",
        position: 1,
      }).success,
    ).toBe(true);

    const result = createTaskBodySchema.safeParse({
      column_id: 99999999999,
      content: "a",
      position: 1,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "'column_id' must be less than or equal to 2147483647",
      );
    }
  });

  it("board クエリの row_id が int4 を超えると拒否する", () => {
    expect(boardQuerySchema.safeParse({ row_id: "2147483648" }).success).toBe(
      false,
    );
    expect(boardQuerySchema.safeParse({ row_id: "2147483647" }).success).toBe(
      true,
    );
  });
});

describe("boardQuerySchema", () => {
  it("未指定クエリを既定値で受け入れる", () => {
    const result = boardQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        row_id: null,
        row_ids: null,
        limit: null,
        offset: null,
        detail: "summary",
        q: null,
      });
    }
  });

  it("有効なクエリをパースする", () => {
    const result = boardQuerySchema.safeParse({
      row_id: "2",
      row_ids: "3, 4,3",
      limit: "20",
      offset: "0",
      detail: "full",
      q: "  search  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        row_id: 2,
        row_ids: [3, 4],
        limit: 20,
        offset: 0,
        detail: "full",
        q: "search",
      });
    }
  });

  it("不正な limit を拒否する", () => {
    const result = boardQuerySchema.safeParse({ limit: "101" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "'limit' must be an integer between 1 and 100",
      );
    }
  });

  it.each([["1,abc"], ["1,,2"], ["0"], ["2147483648"]])(
    "不正な row_ids (%s) を拒否する",
    (rowIds) => {
      const result = boardQuerySchema.safeParse({ row_ids: rowIds });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(formatZodError(result.error)).toBe(
          "'row_ids' must be a comma-separated list of integers between 1 and 2147483647",
        );
      }
    },
  );

  it("row_ids の個数の上限を超えると拒否する", () => {
    const ids = Array.from({ length: 101 }, (_, i) => i + 1).join(",");
    const result = boardQuerySchema.safeParse({ row_ids: ids });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "'row_ids' must contain at most 100 ids",
      );
    }
  });

  it("不正な row_id を拒否する", () => {
    const result = boardQuerySchema.safeParse({ row_id: "abc" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe("'row_id' must be an integer");
    }
  });
});

describe("createTaskBodySchema", () => {
  const validBody = {
    column_id: 1,
    content: "タスク",
    position: 1000,
  };

  it("due_date なしで作成できる", () => {
    expect(createTaskBodySchema.safeParse(validBody).success).toBe(true);
  });

  it("小数の position を受け入れる（ドラッグ移動で末尾が小数になるため）", () => {
    expect(
      createTaskBodySchema.safeParse({ ...validBody, position: 2062.5 })
        .success,
    ).toBe(true);
  });

  it("空の due_date を拒否する", () => {
    const result = createTaskBodySchema.safeParse({
      ...validBody,
      due_date: "   ",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "'due_date' must be in YYYY-MM-DD format",
      );
    }
  });

  it("長すぎる due_date を拒否する", () => {
    const result = createTaskBodySchema.safeParse({
      ...validBody,
      due_date: "12345678901",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "'due_date' must be in YYYY-MM-DD format",
      );
    }
  });
});

describe("updateTaskBodySchema", () => {
  it("due_date を null でクリアできる", () => {
    expect(updateTaskBodySchema.safeParse({ due_date: null }).success).toBe(
      true,
    );
  });

  it("completed を更新できる", () => {
    expect(updateTaskBodySchema.safeParse({ completed: true }).success).toBe(
      true,
    );
  });

  it("revision は省略でき、指定するときは 1 以上 int4 上限以下の整数だけ受け入れる", () => {
    const parse = (revision: unknown) =>
      updateTaskBodySchema.safeParse({ completed: true, revision }).success;
    expect(updateTaskBodySchema.safeParse({ completed: true }).success).toBe(
      true,
    );
    expect(parse(1)).toBe(true);
    expect(parse(2_147_483_647)).toBe(true);
    expect(parse(0)).toBe(false);
    expect(parse(1.5)).toBe(false);
    expect(parse(2_147_483_648)).toBe(false);
    expect(parse("1")).toBe(false);
  });
});

describe("開始日", () => {
  const AFTER_DUE = "'start_date' must be on or before 'due_date'";

  /**
   * パース失敗時のエラーメッセージを返す。
   * @param result - safeParse の結果
   * @returns エラーメッセージ。成功時は `null`
   */
  const errorOf = (result: {
    success: boolean;
    error?: Parameters<typeof formatZodError>[0];
  }): string | null =>
    result.success || !result.error ? null : formatZodError(result.error);

  it("開始日と期限日が同じ日なら受け入れる", () => {
    expect(
      updateTaskBodySchema.safeParse({
        start_date: "2026-06-01",
        due_date: "2026-06-01",
      }).success,
    ).toBe(true);
  });

  it("開始日だけの更新と null での解除を受け入れる", () => {
    expect(
      updateTaskBodySchema.safeParse({ start_date: "2026-06-01" }).success,
    ).toBe(true);
    expect(
      updateSubtaskBodySchema.safeParse({ start_date: null }).success,
    ).toBe(true);
  });

  it("不正な形式の開始日を拒否する", () => {
    expect(
      errorOf(updateTaskBodySchema.safeParse({ start_date: "2026/06/01" })),
    ).toBe("'start_date' must be in YYYY-MM-DD format");
  });

  it("タスク・サブタスクの作成と更新で、期限日より後の開始日を拒否する", () => {
    const dates = { start_date: "2026-06-02", due_date: "2026-06-01" };
    expect(errorOf(updateTaskBodySchema.safeParse(dates))).toBe(AFTER_DUE);
    expect(errorOf(updateSubtaskBodySchema.safeParse(dates))).toBe(AFTER_DUE);
    expect(
      errorOf(
        createSubtaskBodySchema.safeParse({
          task_id: 1,
          content: "サブ",
          ...dates,
        }),
      ),
    ).toBe(AFTER_DUE);
    expect(
      errorOf(
        createTaskBodySchema.safeParse({
          column_id: 1,
          content: "タスク",
          position: 1000,
          ...dates,
        }),
      ),
    ).toBe(AFTER_DUE);
  });

  it("スナップショット内のサブタスクの逆転した期間を位置付きで拒否する", () => {
    const result = taskSnapshotBodySchema.safeParse({
      content: "タスク",
      due_date: null,
      checklists: [],
      subtasks: [
        {
          content: "サブ",
          start_date: "2026-06-02",
          due_date: "2026-06-01",
          checklists: [],
        },
      ],
      comments: [],
      revision: 1,
    });
    expect(errorOf(result)).toBe(
      "'subtasks[0].start_date' must be on or before 'subtasks[0].due_date'",
    );
  });
});

describe("createChecklistItemBodySchema", () => {
  it("task_id のみ指定で成功する", () => {
    expect(
      createChecklistItemBodySchema.safeParse({
        content: "項目",
        task_id: 1,
      }).success,
    ).toBe(true);
  });

  it("task_id と subtask_id の同時指定を拒否する", () => {
    const result = createChecklistItemBodySchema.safeParse({
      content: "項目",
      task_id: 1,
      subtask_id: 2,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "Exactly one of 'task_id' or 'subtask_id' is required",
      );
    }
  });
});

describe("taskSnapshotBodySchema", () => {
  const validSnapshot = {
    content: "タスク",
    due_date: null,
    checklists: [{ content: "項目", completed: false }],
    subtasks: [
      {
        content: "サブ",
        checklists: [{ content: "サブ項目", completed: true }],
      },
    ],
    comments: [{ content: "コメント" }],
    revision: 1,
  };

  it("有効なスナップショットを受け入れる", () => {
    expect(taskSnapshotBodySchema.safeParse(validSnapshot).success).toBe(true);
  });

  it("重複 ID を拒否する", () => {
    const result = taskSnapshotBodySchema.safeParse({
      ...validSnapshot,
      checklists: [
        { id: 1, content: "A", completed: false },
        { id: 1, content: "B", completed: true },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe("Duplicate 'checklists.id': 1");
    }
  });

  it("サブタスク内チェックリストの重複 ID を拒否する", () => {
    const result = taskSnapshotBodySchema.safeParse({
      ...validSnapshot,
      subtasks: [
        {
          content: "サブ",
          checklists: [
            { id: 5, content: "A", completed: false },
            { id: 5, content: "B", completed: true },
          ],
        },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe(
        "Duplicate 'subtasks[0].checklists.id': 5",
      );
    }
  });
});

describe("サブタスクの期限", () => {
  /**
   * パース失敗時のエラーメッセージを返す。
   * @param result - safeParse の結果
   * @returns エラーメッセージ。成功時は `null`
   */
  const errorOf = (
    result: ReturnType<typeof updateSubtaskBodySchema.safeParse>,
  ): string | null => (result.success ? null : formatZodError(result.error));

  it("作成時に期限を指定できる", () => {
    const result = createSubtaskBodySchema.safeParse({
      task_id: 1,
      content: "サブタスク",
      due_date: "2026-12-31",
    });
    expect(result.success).toBe(true);
  });

  it("作成時の期限は省略できる", () => {
    expect(
      createSubtaskBodySchema.safeParse({ task_id: 1, content: "サブタスク" })
        .success,
    ).toBe(true);
  });

  it("期限だけの更新と null での解除を受け入れる", () => {
    expect(
      updateSubtaskBodySchema.safeParse({ due_date: "2026-01-15" }).success,
    ).toBe(true);
    expect(updateSubtaskBodySchema.safeParse({ due_date: null }).success).toBe(
      true,
    );
  });

  it("更新項目が無ければ拒否する", () => {
    expect(errorOf(updateSubtaskBodySchema.safeParse({}))).toBe(
      "At least one of 'content', 'start_date', 'due_date', 'completed', or 'position' is required",
    );
  });

  it.each(["2026/01/15", "2026-1-5", "2026-02-30", "", "2026-01-15T00:00:00Z"])(
    "不正な期限 %j を拒否する",
    (dueDate) => {
      expect(
        errorOf(updateSubtaskBodySchema.safeParse({ due_date: dueDate })),
      ).toBe("'due_date' must be in YYYY-MM-DD format");
    },
  );

  it("完了状態だけの更新を受け入れ、boolean 以外は拒否する", () => {
    expect(updateSubtaskBodySchema.safeParse({ completed: true }).success).toBe(
      true,
    );
    expect(
      errorOf(updateSubtaskBodySchema.safeParse({ completed: "yes" })),
    ).toBe("'completed' must be a boolean");
  });

  it("文字列以外の期限を拒否する", () => {
    expect(
      errorOf(updateSubtaskBodySchema.safeParse({ due_date: 20260115 })),
    ).toBe("'due_date' must be a string or null");
  });

  it("スナップショットのサブタスクに期限を指定できる", () => {
    const base = {
      content: "タスク",
      due_date: null,
      checklists: [],
      comments: [],
      revision: 1,
    };
    expect(
      taskSnapshotBodySchema.safeParse({
        ...base,
        subtasks: [{ content: "サブ", due_date: "2026-03-01", checklists: [] }],
      }).success,
    ).toBe(true);
    expect(
      taskSnapshotBodySchema.safeParse({
        ...base,
        subtasks: [{ content: "サブ", due_date: "3/1", checklists: [] }],
      }).success,
    ).toBe(false);
  });
});
