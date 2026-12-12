import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveE2eDatabase } from "./e2e-db.mjs";

const base = "postgres://u:p@db:5432/kanban_db";

test("DB 名だけを E2E 専用に置き換え、管理用は postgres に接続する", () => {
  const { e2eUrl, adminUrl } = resolveE2eDatabase(base, "kanban_db_e2e");
  assert.equal(e2eUrl, "postgres://u:p@db:5432/kanban_db_e2e");
  assert.equal(adminUrl, "postgres://u:p@db:5432/postgres");
});

test("_e2e で終わらない名前は拒否する", () => {
  for (const name of ["kanban_db", "postgres", "e2e", "kanban_e2e_db", ""]) {
    assert.throws(() => resolveE2eDatabase(base, name), /_e2e/, name);
  }
});

test("引用符や記号を含む名前は拒否する", () => {
  for (const name of ['x"; DROP DATABASE y; --_e2e', "Kanban_e2e", "a-b_e2e"]) {
    assert.throws(() => resolveE2eDatabase(base, name), /_e2e/, name);
  }
});

test("DATABASE_URL が指す DB と同名なら拒否する", () => {
  assert.throws(
    () =>
      resolveE2eDatabase(
        "postgres://u:p@db:5432/kanban_db_e2e",
        "kanban_db_e2e",
      ),
    /同じ/,
  );
});
