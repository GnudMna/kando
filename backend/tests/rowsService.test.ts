import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db.js", () => ({
  pool: {
    connect: vi.fn(),
  },
}));

vi.mock("../src/repositories/rowsRepository.js", () => ({
  insertRow: vi.fn(),
  updateRowTitle: vi.fn(),
  deleteRow: vi.fn(),
  fetchRowRole: vi.fn(),
  fetchRowMembers: vi.fn(),
  insertRowMember: vi.fn(),
  deleteRowMember: vi.fn(),
}));

vi.mock("../src/repositories/usersRepository.js", () => ({
  fetchUserByUsername: vi.fn(),
}));

vi.mock("../src/repositories/columnsRepository.js", () => ({
  insertColumn: vi.fn(),
}));

import * as repository from "../src/repositories/rowsRepository.js";
import * as columnsRepository from "../src/repositories/columnsRepository.js";
import * as usersRepository from "../src/repositories/usersRepository.js";
import * as service from "../src/services/rowsService.js";
import { pool } from "../src/db.js";

type DbRow = {
  id: number;
  title: string;
  position: number;
  user_id: number | null;
  owner_username: string | null;
  member_count: number;
};

/**
 * テスト用の行レコードを作る。
 * @param id - 行 ID
 * @param title - タイトル
 * @param position - 表示順
 * @returns 所有者 99 の、共有していない行
 */
function makeRow(id: number, title: string, position: number): DbRow {
  return {
    id,
    title,
    position,
    user_id: 99,
    owner_username: "alice",
    member_count: 0,
  };
}

/**
 * トランザクション用のモッククライアントを `pool.connect` に設定する。
 * @returns モッククライアント
 */
function mockTransactionClient() {
  const client = { query: vi.fn(), release: vi.fn() };
  client.query.mockResolvedValue({ rows: [] });
  vi.mocked(pool.connect).mockResolvedValue(client as never);
  return client;
}

describe("rowsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("createRow は repository を呼び出して行を作成する", async () => {
    const row = makeRow(1, "新しい行", 1000);
    vi.mocked(repository.insertRow).mockResolvedValue(row);

    const result = await service.createRow("新しい行", 1000, 99);

    expect(result).toBe(row);
    expect(repository.insertRow).toHaveBeenCalledWith(
      pool,
      "新しい行",
      1000,
      99,
    );
  });

  it("createRow・updateRowTitle はタイトルの前後の空白を除く", async () => {
    vi.mocked(repository.insertRow).mockResolvedValue(makeRow(1, "行", 1000));
    vi.mocked(repository.updateRowTitle).mockResolvedValue(
      makeRow(1, "行", 1000),
    );

    await service.createRow("  行 ", 1000, 99);
    await service.updateRowTitle(1, " 行  ", 99);

    expect(repository.insertRow).toHaveBeenCalledWith(pool, "行", 1000, 99);
    expect(repository.updateRowTitle).toHaveBeenCalledWith(pool, 1, "行", 99);
  });

  it("createRowWithDefaultColumns はトランザクションで行とカラムを作成する", async () => {
    const client = {
      query: vi.fn(),
      release: vi.fn(),
    };

    vi.mocked(repository.insertRow).mockResolvedValue(
      makeRow(11, "新しい行", 2000),
    );
    vi.mocked(columnsRepository.insertColumn).mockImplementation(
      async (_client, title, position, row_id) => ({
        id: position / 1000 + 10,
        title,
        position,
        row_id,
      }),
    );
    vi.mocked(pool.connect).mockResolvedValue(client);

    client.query.mockResolvedValue({ rows: [] });

    const result = await service.createRowWithDefaultColumns(
      "新しい行",
      2000,
      99,
    );

    expect(result.id).toBe(11);
    expect(result.columns).toHaveLength(3);
    expect(client.query).toHaveBeenCalledWith("BEGIN");
    expect(client.query).toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("updateRowTitle は repository を呼び出して行を更新する", async () => {
    const row = makeRow(1, "変更後", 1000);
    vi.mocked(repository.updateRowTitle).mockResolvedValue(row);

    const result = await service.updateRowTitle(1, "変更後", 99);

    expect(result).toBe(row);
    expect(repository.updateRowTitle).toHaveBeenCalledWith(
      pool,
      1,
      "変更後",
      99,
    );
  });

  it("deleteRow は所有者なら repository を呼び出して削除する", async () => {
    vi.mocked(repository.deleteRow).mockResolvedValue(true);

    await expect(service.deleteRow(1, 99)).resolves.toBeUndefined();

    expect(repository.deleteRow).toHaveBeenCalledWith(pool, 1, 99);
    expect(repository.fetchRowRole).not.toHaveBeenCalled();
  });

  it("deleteRow・updateRowTitle は共有メンバーなら 403 を返す", async () => {
    vi.mocked(repository.deleteRow).mockResolvedValue(false);
    vi.mocked(repository.updateRowTitle).mockResolvedValue(null);
    vi.mocked(repository.fetchRowRole).mockResolvedValue("member");

    await expect(service.deleteRow(1, 99)).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.updateRowTitle(1, "行", 99)).rejects.toMatchObject({
      status: 403,
    });
  });

  it("deleteRow はアクセスできない行なら 404 を返す", async () => {
    vi.mocked(repository.deleteRow).mockResolvedValue(false);
    vi.mocked(repository.fetchRowRole).mockResolvedValue(null);

    await expect(service.deleteRow(1, 99)).rejects.toMatchObject({
      status: 404,
      message: "Row not found",
    });
  });

  it("getRowMembers はメンバーなら所有者とメンバーを返し、アクセスできなければ 404", async () => {
    const members = {
      owner: { id: 1, username: "owner" },
      members: [{ id: 99, username: "alice" }],
    };
    vi.mocked(repository.fetchRowRole).mockResolvedValueOnce("member");
    vi.mocked(repository.fetchRowMembers).mockResolvedValue(members);

    await expect(service.getRowMembers(1, 99)).resolves.toEqual(members);

    vi.mocked(repository.fetchRowRole).mockResolvedValueOnce(null);
    await expect(service.getRowMembers(1, 99)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("addRowMember は所有者ならユーザー名で探してメンバーに加える", async () => {
    mockTransactionClient();
    vi.mocked(repository.fetchRowRole).mockResolvedValue("owner");
    vi.mocked(usersRepository.fetchUserByUsername).mockResolvedValue({
      id: 5,
      username: "bob",
    });
    vi.mocked(repository.fetchRowMembers).mockResolvedValue({
      owner: { id: 99, username: "alice" },
      members: [{ id: 5, username: "bob" }],
    });

    const result = await service.addRowMember(1, " bob ", 99);

    expect(result.members).toEqual([{ id: 5, username: "bob" }]);
    expect(usersRepository.fetchUserByUsername).toHaveBeenCalledWith(
      expect.anything(),
      "bob",
    );
    expect(repository.insertRowMember).toHaveBeenCalledWith(
      expect.anything(),
      1,
      5,
    );
  });

  it("addRowMember は所有者でなければ 403、存在しないユーザーは 404、自分は 409", async () => {
    mockTransactionClient();
    vi.mocked(repository.fetchRowRole).mockResolvedValueOnce("member");
    await expect(service.addRowMember(1, "bob", 99)).rejects.toMatchObject({
      status: 403,
    });

    vi.mocked(repository.fetchRowRole).mockResolvedValue("owner");
    vi.mocked(usersRepository.fetchUserByUsername).mockResolvedValueOnce(null);
    await expect(service.addRowMember(1, "nobody", 99)).rejects.toMatchObject({
      status: 404,
    });

    vi.mocked(usersRepository.fetchUserByUsername).mockResolvedValueOnce({
      id: 99,
      username: "alice",
    });
    await expect(service.addRowMember(1, "alice", 99)).rejects.toMatchObject({
      status: 409,
    });
    expect(repository.insertRowMember).not.toHaveBeenCalled();
  });

  it("removeRowMember はメンバーなら自分だけを外せる", async () => {
    mockTransactionClient();
    vi.mocked(repository.fetchRowRole).mockResolvedValue("member");
    vi.mocked(repository.deleteRowMember).mockResolvedValue(true);

    await expect(service.removeRowMember(1, 99, 99)).resolves.toBeUndefined();
    await expect(service.removeRowMember(1, 5, 99)).rejects.toMatchObject({
      status: 403,
    });
    expect(repository.deleteRowMember).toHaveBeenCalledTimes(1);
  });

  it("removeRowMember は所有者ならほかのメンバーを外せ、メンバーでなければ 404", async () => {
    mockTransactionClient();
    vi.mocked(repository.fetchRowRole).mockResolvedValue("owner");
    vi.mocked(repository.deleteRowMember).mockResolvedValueOnce(true);

    await expect(service.removeRowMember(1, 5, 99)).resolves.toBeUndefined();

    vi.mocked(repository.deleteRowMember).mockResolvedValueOnce(false);
    await expect(service.removeRowMember(1, 6, 99)).rejects.toMatchObject({
      status: 404,
      message: "Member not found",
    });
  });
});
