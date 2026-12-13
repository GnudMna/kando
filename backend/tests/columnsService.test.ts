import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/repositories/columnsRepository.js", () => ({
  createColumn: vi.fn(),
  updateColumnTitle: vi.fn(),
  moveColumn: vi.fn(),
  deleteColumn: vi.fn(),
}));

vi.mock("../src/db.js", () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
}));

import * as repository from "../src/repositories/columnsRepository.js";
import * as service from "../src/services/columnsService.js";
import { pool } from "../src/db.js";

type Column = {
  id: number;
  title: string;
  position: number;
  row_id: number;
};

describe("columnsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("createColumn はトランザクション内で repository を呼び出して結果を返す", async () => {
    const column: Column = {
      id: 10,
      title: "新カラム",
      position: 1000,
      row_id: 1,
    };
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(pool.connect).mockResolvedValue(client as never);
    const created = { column, rebalanced: [{ id: 11, position: 2000 }] };
    vi.mocked(repository.createColumn).mockResolvedValue(created);

    const result = await service.createColumn("新カラム", 1000, 1, 99);

    expect(result).toEqual(created);
    expect(repository.createColumn).toHaveBeenCalledWith(
      client,
      "新カラム",
      1000,
      1,
      99,
    );
    expect(client.query).toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalled();
  });

  it("createColumn は所有権チェックが失敗したら null を返す", async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(pool.connect).mockResolvedValue(client as never);
    vi.mocked(repository.createColumn).mockResolvedValue(null);

    const result = await service.createColumn("新カラム", 1000, 1, 99);

    expect(result).toBeNull();
    expect(client.release).toHaveBeenCalled();
  });

  it("createColumn・updateColumnTitle はタイトルの前後の空白を除く", async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(pool.connect).mockResolvedValue(client as never);
    vi.mocked(repository.createColumn).mockResolvedValue({
      column: { id: 10, title: "列", position: 1000, row_id: 1 },
      rebalanced: [],
    });
    vi.mocked(repository.updateColumnTitle).mockResolvedValue({
      id: 10,
      title: "列",
      position: 1000,
      row_id: 1,
    });

    await service.createColumn(" 列 ", 1000, 1, 99);
    await service.updateColumnTitle(10, "  列", 99);

    expect(repository.createColumn).toHaveBeenCalledWith(
      client,
      "列",
      1000,
      1,
      99,
    );
    expect(repository.updateColumnTitle).toHaveBeenCalledWith(
      pool,
      10,
      "列",
      99,
    );
  });

  it("updateColumnTitle は repository を呼び出して更新結果を返す", async () => {
    const column: Column = {
      id: 10,
      title: "更新後",
      position: 1000,
      row_id: 1,
    };
    vi.mocked(repository.updateColumnTitle).mockResolvedValue(column);

    const result = await service.updateColumnTitle(10, "更新後", 99);

    expect(result).toBe(column);
    expect(repository.updateColumnTitle).toHaveBeenCalledWith(
      pool,
      10,
      "更新後",
      99,
    );
  });

  it("moveColumn はトランザクション内で repository を呼び出して position を更新する", async () => {
    const column: Column = {
      id: 10,
      title: "カラム",
      position: 2000,
      row_id: 1,
    };
    const client = { query: vi.fn(), release: vi.fn() };
    client.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql);
      if (statement === "BEGIN" || statement === "COMMIT") return { rows: [] };
      return { rows: [] };
    });
    vi.mocked(pool.connect).mockResolvedValue(client as never);
    const rebalanced = [{ id: 11, position: 1000 }];
    vi.mocked(repository.moveColumn).mockResolvedValue({ column, rebalanced });

    const result = await service.moveColumn(10, 2000, 99);

    expect(result).toEqual({ column, rebalanced });
    expect(repository.moveColumn).toHaveBeenCalledWith(client, 10, 2000, 99);
    expect(client.release).toHaveBeenCalled();
  });

  it("deleteColumn は repository を呼び出して削除結果を返す", async () => {
    vi.mocked(repository.deleteColumn).mockResolvedValue(true);

    const result = await service.deleteColumn(10, 99);

    expect(result).toBe(true);
    expect(repository.deleteColumn).toHaveBeenCalledWith(pool, 10, 99);
  });
});
