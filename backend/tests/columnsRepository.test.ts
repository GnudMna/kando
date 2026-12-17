// columnsRepository の単体テスト (権限の確認と position の採番)
import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  createColumn,
  deleteColumn,
  moveColumn,
  updateColumnTitle,
} from "../src/repositories/columnsRepository.js";

/**
 * 呼び出し順に結果を返すクライアントを作る。
 * @param results - 各クエリの結果
 */
function clientReturning(
  ...results: Array<{ rows?: unknown[]; rowCount?: number | null }>
) {
  const query = vi.fn();
  for (const result of results) query.mockResolvedValueOnce(result);
  return { client: { query } as unknown as PoolClient, query };
}

describe("columnsRepository", () => {
  it("createColumn: 編集権限がなければ何も挿入しない", async () => {
    const { client, query } = clientReturning({ rows: [] });

    expect(await createColumn(client, "t", 1000, 1, 9)).toBeNull();

    expect(query).toHaveBeenCalledTimes(1);
  });

  it("createColumn: 空きがあれば指定の position で挿入する", async () => {
    const column = { id: 3, title: "t", position: 3000, row_id: 1 };
    const { client, query } = clientReturning(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 2, position: 1000 }] },
      { rows: [column] },
    );

    expect(await createColumn(client, "t", 3000, 1, 9)).toEqual({
      column,
      rebalanced: [],
    });

    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[2][1]).toEqual(["t", 3000, 1]);
  });

  it("createColumn: position が衝突したら他カラムを振り直してから挿入する", async () => {
    const { client, query } = clientReturning(
      { rows: [{ id: 1 }] },
      {
        rows: [
          { id: 2, position: 1000 },
          { id: 3, position: 1000 },
        ],
      },
      { rows: [] },
      { rows: [{ id: 4 }] },
    );

    const created = await createColumn(client, "t", 1000, 1, 9);

    expect(created?.rebalanced.length).toBeGreaterThan(0);
    const [updateSql, updateParams] = query.mock.calls[2];
    expect(updateSql).toContain("UPDATE columns SET position");
    expect(updateParams).toEqual([
      created?.rebalanced.map((item) => item.id),
      created?.rebalanced.map((item) => item.position),
    ]);
  });

  it("moveColumn: 編集権限がなければロックも更新もしない", async () => {
    const { client, query } = clientReturning({ rows: [] });

    expect(await moveColumn(client, 2, 500, 9)).toBeNull();

    expect(query).toHaveBeenCalledTimes(1);
  });

  it("moveColumn: 同じ行のカラムをロックして position を更新する", async () => {
    const column = { id: 2, title: "t", position: 500, row_id: 7 };
    const { client, query } = clientReturning(
      { rows: [{ row_id: 7 }] },
      {
        rows: [
          { id: 1, position: 1000 },
          { id: 2, position: 2000 },
        ],
      },
      { rows: [column] },
    );

    expect(await moveColumn(client, 2, 500, 9)).toEqual({
      column,
      rebalanced: [],
    });

    expect(query.mock.calls[1][0]).toContain("FOR UPDATE");
    expect(query.mock.calls[1][1]).toEqual([7]);
    expect(query.mock.calls[2][1]).toEqual([500, 2]);
  });

  it("moveColumn: 更新対象が消えていたら null を返す", async () => {
    const { client } = clientReturning(
      { rows: [{ row_id: 7 }] },
      { rows: [{ id: 2, position: 2000 }] },
      { rows: [] },
    );

    expect(await moveColumn(client, 2, 500, 9)).toBeNull();
  });

  it("updateColumnTitle: 対象がなければ null を返す", async () => {
    const { client } = clientReturning({ rows: [] });

    expect(await updateColumnTitle(client, 2, "t", 9)).toBeNull();
  });

  it.each([
    [1, true],
    [0, false],
    [null, false],
  ])(
    "deleteColumn: rowCount が %s なら %s を返す",
    async (rowCount, expected) => {
      const { client } = clientReturning({ rowCount });

      expect(await deleteColumn(client, 2, 9)).toBe(expected);
    },
  );
});
