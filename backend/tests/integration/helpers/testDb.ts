import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { runner } from "node-pg-migrate";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** マイグレーションファイルのディレクトリ。 */
export const MIGRATIONS_DIR = path.resolve(__dirname, "../../../migrations");

/** マイグレーション履歴テーブル名。本番 (src/migrate.ts) と同じ。 */
export const MIGRATIONS_TABLE = "pgmigrations";

/** 結合テスト専用 DB 名として許可する形式 (英小文字・数字・_ で、_it で終わる)。 */
const TEST_DB_NAME_PATTERN = /^[a-z0-9_]+_it$/;

/** 接続先サーバーの既定値。Dev Container の `db` ホストを指す。 */
const DEFAULT_DATABASE_URL =
  "postgres://kando_user:kando_password@db:5432/kanban_db";

/**
 * 結合テスト専用 DB の接続先 URL を組み立てる。
 * DROP DATABASE を伴うため、開発 DB を消さないよう名前を `_it` で終わるものに限る。
 * @param dbName - 専用 DB 名
 * @param baseUrl - 接続先サーバーと認証情報の取得元。省略時は `DATABASE_URL`
 * @returns 専用 DB の URL と、作成・削除用の管理 DB の URL
 * @throws Error 名前が許可形式でない場合、または baseUrl が指す DB と同名の場合
 */
export function resolveTestDatabase(
  dbName: string,
  baseUrl: string = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
): { url: string; adminUrl: string } {
  if (!TEST_DB_NAME_PATTERN.test(dbName)) {
    throw new Error(
      `結合テスト用 DB 名は英小文字・数字・_ のみで、_it で終わる必要があります: ${dbName}`,
    );
  }
  const url = new URL(baseUrl);
  if (decodeURIComponent(url.pathname.slice(1)) === dbName) {
    throw new Error(
      `結合テスト用 DB が DATABASE_URL の DB と同じです。別の名前にしてください: ${dbName}`,
    );
  }
  url.pathname = `/${dbName}`;
  const admin = new URL(baseUrl);
  admin.pathname = "/postgres";
  return { url: url.toString(), adminUrl: admin.toString() };
}

/**
 * 専用 DB を削除して作り直す。
 * @param dbName - 専用 DB 名 (`_it` で終わること)
 * @returns 専用 DB の接続 URL
 */
export async function recreateTestDatabase(dbName: string): Promise<string> {
  const { url, adminUrl } = resolveTestDatabase(dbName);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    // dbName は上で形式を検証済み。識別子はパラメーター化できないため引用して埋め込む
    await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await client.end();
  }
  return url;
}

/**
 * 専用 DB を削除する。
 * @param dbName - 専用 DB 名 (`_it` で終わること)
 * @returns 削除完了時に解決される Promise
 */
export async function dropTestDatabase(dbName: string): Promise<void> {
  const { adminUrl } = resolveTestDatabase(dbName);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  } finally {
    await client.end();
  }
}

/**
 * マイグレーション履歴の `run_on` を、適用順 (`id` 順) に単調増加する値へ揃える。
 * node-pg-migrate は履歴を `run_on, id` 順に読み、適用済みの一覧がファイル順の先頭から
 * 連続していないと中断する。`run_on` は DB の `NOW()` なので、時計が巻き戻る環境では
 * 適用順と食い違い、テスト対象の SQL と無関係に失敗する。それを避けるために揃える。
 * @param databaseUrl - 対象 DB の URL
 * @returns 揃え終わったときに解決される Promise
 */
async function normalizeMigrationHistory(databaseUrl: string): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ exists: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS exists",
      [MIGRATIONS_TABLE],
    );
    if (rows[0]?.exists) {
      await client.query(
        `UPDATE ${MIGRATIONS_TABLE}
         SET run_on = TIMESTAMP '2000-01-01' + id * INTERVAL '1 second'`,
      );
    }
  } finally {
    await client.end();
  }
}

/**
 * 履歴テーブルの中身を、失敗時の調査用に文字列にする。
 * @param databaseUrl - 対象 DB の URL
 * @returns `id`・`name`・`run_on` の一覧
 */
async function dumpMigrationHistory(databaseUrl: string): Promise<string> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT id, name, run_on FROM ${MIGRATIONS_TABLE} ORDER BY run_on, id`,
    );
    return rows.map((r) => `${r.id} ${r.name} ${r.run_on}`).join("\n");
  } catch {
    return "(履歴テーブルを読めませんでした)";
  } finally {
    await client.end();
  }
}

/**
 * マイグレーションを適用または巻き戻す。
 * @param databaseUrl - 対象 DB の URL
 * @param direction - `up` で適用、`down` で巻き戻し
 * @param count - 対象のマイグレーション数。省略時は up が全件、down が 1 件
 * @returns 実行したマイグレーション名の配列
 */
export async function migrate(
  databaseUrl: string,
  direction: "up" | "down",
  count?: number,
): Promise<string[]> {
  await normalizeMigrationHistory(databaseUrl);
  try {
    const done = await runner({
      databaseUrl,
      migrationsTable: MIGRATIONS_TABLE,
      dir: MIGRATIONS_DIR,
      direction,
      count: count ?? (direction === "up" ? Infinity : 1),
      log: () => {},
    });
    return done.map((m) => m.name);
  } catch (err) {
    const history = await dumpMigrationHistory(databaseUrl);
    throw new Error(
      `マイグレーション (${direction}) に失敗しました: ${err instanceof Error ? err.message : String(err)}\n履歴:\n${history}`,
      { cause: err },
    );
  }
}
