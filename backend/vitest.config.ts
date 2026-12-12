import { defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

/** バックエンド単体テスト向け Vitest 設定。 */
export default defineConfig({
  // @kando/types は development 条件で src を直接読む (dist のビルドを不要にする)
  ssr: {
    resolve: { conditions: [...defaultServerConditions, "development"] },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage/backend",
      // 閾値は thresholds の中に書かないと Vitest に読まれない
      thresholds: {
        statements: 60,
        branches: 60,
        functions: 60,
        lines: 60,
      },
      exclude: [
        "**/dist/**",
        "**/node_modules/**",
        "tests/**/*.router.test.ts",
      ],
    },
  },
});
