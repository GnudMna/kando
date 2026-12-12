/**
 * E2E テスト用に、専用 DB を作り直してから backend / frontend の開発サーバーを起動する。
 *
 * 開発用 DB を汚さず、「最初の 1 人だけ登録できる」前提を毎回満たすため、
 * 実行のたびに E2E 専用 DB（既定: kanban_db_e2e）を削除して作成する。
 *
 * 環境変数:
 *   DATABASE_URL      接続先サーバーと認証情報の取得元（DB 名は E2E_DB_NAME で置き換える）
 *   E2E_DB_NAME       E2E 専用 DB 名。誤削除防止のため `_e2e` で終わり、DATABASE_URL の DB と異なる名前だけ許可する
 */
import { createRequire } from "node:module";
import path from "node:path";
import { resolveE2eDatabase } from "./e2e-db.mjs";
import {
  pnpm,
  projectRoot,
  spawnPnpm,
  superviseUntilExit,
} from "./lib.mjs";

const baseUrl =
  process.env.DATABASE_URL ??
  "postgres://kando_user:kando_password@db:5432/kanban_db";
const dbName = process.env.E2E_DB_NAME ?? "kanban_db_e2e";

let e2eUrl;
let adminUrl;
try {
  ({ e2eUrl, adminUrl } = resolveE2eDatabase(baseUrl, dbName));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

const port = process.env.PORT ?? "3001";
const env = {
  DATABASE_URL: e2eUrl,
  AUTH_SECRET:
    process.env.AUTH_SECRET ?? "dev-only-secret-change-in-production",
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  PORT: port,
  E2E_TEST: "true",
  VITE_E2E_TEST: "true",
};

/**
 * E2E 専用 DB を削除して作り直す。
 * @returns {Promise<void>} 作成完了時に解決される Promise
 */
async function recreateDatabase() {
  // pg は backend の依存なので、backend 側から解決する
  const require = createRequire(path.join(projectRoot, "backend/package.json"));
  const { Client } = require("pg");
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    // dbName は上で形式を検証済み。識別子はパラメーター化できないため引用して埋め込む
    await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await client.end();
  }
}

console.log(`E2E: 専用 DB (${dbName}) を作り直しています...`);
try {
  await recreateDatabase();
} catch (err) {
  console.error(
    `E2E: 専用 DB の作成に失敗しました: ${err instanceof Error ? err.message : err}`,
  );
  process.exit(1);
}

pnpm("E2E: DB マイグレーション", ["--filter", "./backend", "run", "migrate:dev"], {
  env,
});
pnpm("E2E: 共有型パッケージのビルド", [
  "--filter",
  "@kando/types",
  "run",
  "build",
]);

const backend = spawnPnpm("E2E: バックエンド (port " + port + ")", [
  "--filter",
  "./backend",
  "run",
  "dev",
], { env });
const frontend = spawnPnpm("E2E: フロントエンド (port 5173)", [
  "--filter",
  "./frontend",
  "run",
  "dev",
  "--host",
  "--port",
  "5173",
], { env });

// 起動完了の判定は Playwright の webServer.url が行う
await superviseUntilExit([backend, frontend]);
