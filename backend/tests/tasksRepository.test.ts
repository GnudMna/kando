// tasksRepository のスナップショット同期の単体テスト
import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  fetchTaskSnapshot,
  syncChecklists,
  syncTaskComments,
  updateTaskPositions,
} from "../src/repositories/tasksRepository.js";

/**
 * 最初の問い合わせ (既存 ID の取得) にだけ行を返すクライアントを作る。
 * @param ids - DB 上の既存 ID
 */
function clientWithExisting(...ids: number[]) {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  query.mockResolvedValueOnce({ rows: ids.map((id) => ({ id })) });
  return { client: { query } as unknown as PoolClient, query };
}

describe("syncChecklists", () => {
  it("未知の ID は 400 にして何も書き換えない", async () => {
    const { client, query } = clientWithExisting(1);

    await expect(
      syncChecklists(client, { type: "subtask", id: 5 }, [
        { id: 99, content: "x", completed: false },
      ]),
    ).rejects.toMatchObject({
      status: 400,
      message: "'subtasks.checklists.id' contains unknown id 99",
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["task", "SELECT $1, NULL"],
    ["subtask", "SELECT NULL, $1"],
  ] as const)(
    "%s の項目は削除・更新・追加を配列の順で反映する",
    async (type, insertShape) => {
      const { client, query } = clientWithExisting(1, 2);

      await syncChecklists(client, { type, id: 5 }, [
        { content: "新規", completed: false },
        { id: 2, content: "更新", completed: true },
      ]);

      const [, remove, update, insert] = query.mock.calls;
      expect(remove[1]).toEqual([[1]]);
      expect(update[1]).toEqual([[2], ["更新"], [true], [2000]]);
      expect(insert[0]).toContain(insertShape);
      expect(insert[1]).toEqual([5, ["新規"], [false], [1000]]);
    },
  );
});

describe("syncTaskComments", () => {
  it("未知の ID は 400 にして何も書き換えない", async () => {
    const { client, query } = clientWithExisting();

    await expect(
      syncTaskComments(client, 5, [{ id: 99, content: "x" }], 9),
    ).rejects.toMatchObject({ status: 400 });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("新規コメントだけに投稿者を設定し、含まれないコメントは削除する", async () => {
    const { client, query } = clientWithExisting(1, 2);

    await syncTaskComments(
      client,
      5,
      [{ id: 2, content: "更新" }, { content: "新規" }],
      9,
    );

    const [, remove, update, insert] = query.mock.calls;
    expect(remove[1]).toEqual([[1]]);
    expect(update[0]).not.toContain("user_id");
    expect(update[1]).toEqual([[2], ["更新"], [1000]]);
    expect(insert[1]).toEqual([5, ["新規"], [2000], 9]);
  });
});

describe("tasksRepository", () => {
  it("updateTaskPositions は更新がなければ問い合わせない", async () => {
    const query = vi.fn();

    await updateTaskPositions({ query } as unknown as PoolClient, []);

    expect(query).not.toHaveBeenCalled();
  });

  it("fetchTaskSnapshot はタスクがなければ null を返す", async () => {
    const { client } = clientWithExisting();

    expect(await fetchTaskSnapshot(client, 5)).toBeNull();
  });
});
