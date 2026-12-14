import { defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

/**
 * 実際の PostgreSQL を使う結合テスト向け Vitest 設定。
 * 専用 DB (`kanban_db_it` など) を作り直して実行するため、接続先サーバーの `DATABASE_URL` と
 * DB 作成権限が要る。
 */
export default defineConfig({
  // @kando/types は development 条件で src を直接読む (dist のビルドを不要にする)
  ssr: {
    resolve: { conditions: [...defaultServerConditions, "development"] },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["tests/integration/**/*.integration.test.ts"],
    globalSetup: ["tests/integration/globalSetup.ts"],
    setupFiles: ["tests/integration/setup.ts"],
    // 同じ DB を共有するため、ファイルは直列に実行する
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
