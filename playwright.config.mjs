/**
 * Playwright E2E テストの設定。
 * 認証セットアップ → Chromium テストの 2 段階プロジェクト構成で実行する。
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173";
const authFile = path.join(__dirname, "e2e/.auth/user.json");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "setup",
      testMatch: /.*\.setup\.mjs/,
    },
    {
      name: "chromium",
      dependencies: ["setup"],
      testIgnore: /.*\.setup\.mjs/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authFile,
      },
    },
  ],
  webServer: {
    command: "node scripts/common/e2e-server.mjs",
    url: `${baseURL}/api/health`,
    // 既存の開発サーバーを再利用すると開発用 DB を触ってしまうため、常に専用 DB 付きで起動し直す
    reuseExistingServer: false,
    // 強制終了されると配下の backend / Vite が残るため、SIGTERM で e2e-server.mjs に後始末させる
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    timeout: 120_000,
  },
});
