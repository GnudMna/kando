import type { TestProject } from "vitest/node";
import {
  dropTestDatabase,
  migrate,
  recreateTestDatabase,
} from "./helpers/testDb.js";

/** リポジトリ・サービスの結合テストが使う DB 名。 */
const REPOSITORY_DB_NAME = "kanban_db_it";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * 専用 DB を作り直して全マイグレーションを適用し、接続 URL をテストに渡す。
 * @param project - Vitest のプロジェクト
 * @returns 全テスト終了後に専用 DB を削除する関数
 */
export default async function setup(project: TestProject) {
  const url = await recreateTestDatabase(REPOSITORY_DB_NAME);
  await migrate(url, "up");
  project.provide("databaseUrl", url);
  return async () => {
    await dropTestDatabase(REPOSITORY_DB_NAME);
  };
}
