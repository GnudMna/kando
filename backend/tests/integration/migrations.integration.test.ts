import { readdirSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MIGRATIONS_DIR,
  dropTestDatabase,
  migrate,
  recreateTestDatabase,
} from "./helpers/testDb.js";

/** 1 件ずつの巻き戻し・再適用を行うテストのタイムアウト。マイグレーションの件数に比例して長くなるため、既定より長く取る。 */
const MIGRATION_STEP_TIMEOUT_MS = 120_000;

const DB_NAME = "kanban_db_migration_it";
const migrationNames = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => f.replace(/\.sql$/, ""))
  .sort();

let url: string;
let client: pg.Client;

/**
 * public スキーマのテーブル名 (マイグレーション履歴を除く) を返す。
 * @returns テーブル名の配列
 */
async function listTables(): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name <> 'pgmigrations'
     ORDER BY table_name`,
  );
  return rows.map((r) => r.table_name);
}

/**
 * public スキーマのインデックス名を返す。
 * @returns インデックス名の配列
 */
async function listIndexes(): Promise<string[]> {
  const { rows } = await client.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`,
  );
  return rows.map((r) => r.indexname);
}

describe("マイグレーション (実 DB)", () => {
  beforeAll(async () => {
    url = await recreateTestDatabase(DB_NAME);
    client = new pg.Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
    await dropTestDatabase(DB_NAME);
  });

  it("マイグレーションファイルが存在する", () => {
    expect(migrationNames.length).toBeGreaterThan(0);
  });

  it("空の DB に全マイグレーションを順に適用できる", async () => {
    const applied = await migrate(url, "up");

    expect(applied).toEqual(migrationNames);
    expect(await listTables()).toEqual(
      expect.arrayContaining([
        "users",
        "rows",
        "columns",
        "tasks",
        "subtasks",
        "checklist_items",
        "task_comments",
        "memos",
        "user_sessions",
        "row_members",
      ]),
    );
  });

  it("適用済みなら再実行しても何も起きない", async () => {
    expect(await migrate(url, "up")).toEqual([]);
  });

  it(
    "新しい順に 1 件ずつ、巻き戻し→再適用→巻き戻しができる",
    async () => {
      // 各マイグレーションの Down が、その時点のスキーマに対して実行できることと、
      // Down のあとに Up をやり直せることを確かめる。最後は全件が巻き戻された状態になる
      for (const name of [...migrationNames].reverse()) {
        expect(await migrate(url, "down")).toEqual([name]);
        expect(await migrate(url, "up", 1)).toEqual([name]);
        expect(await migrate(url, "down")).toEqual([name]);
      }
      expect(await listTables()).toEqual([]);
      expect(await migrate(url, "up")).toEqual(migrationNames);
    },
    MIGRATION_STEP_TIMEOUT_MS,
  );

  it("全件を巻き戻すとアプリのテーブルが残らず、再適用で元のスキーマに戻る", async () => {
    const tablesBefore = await listTables();
    const indexesBefore = await listIndexes();

    expect(await migrate(url, "down", Infinity)).toEqual(
      [...migrationNames].reverse(),
    );
    expect(await listTables()).toEqual([]);

    expect(await migrate(url, "up")).toEqual(migrationNames);
    expect(await listTables()).toEqual(tablesBefore);
    expect(await listIndexes()).toEqual(indexesBefore);
  });
});
