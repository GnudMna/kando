/**
 * 品質チェック（Lint / 型チェック / テスト / カバレッジ）を一括実行する。
 * Usage: node scripts/common/test.mjs [--install|-i]
 */
import { installIfRequested, pnpm } from "./lib.mjs";

console.log("品質チェック（Lint / 型チェック / テスト）を実行しています...\n");
installIfRequested();

// 手で書いたコードの整形漏れ (Claude Code の hook は編集したファイルしか整形しない) を拾う
pnpm("整形チェック（Prettier）", ["run", "format:check"]);
pnpm("ルート直下のスクリプト・E2E の Lint", ["exec", "eslint", "."]);

// 単体テストはカバレッジ付きの test:coverage で一度だけ実行する
pnpm("共有型パッケージの Lint", ["--filter", "@kando/types", "run", "lint"]);
pnpm("共有型パッケージの型チェック", [
  "--filter",
  "@kando/types",
  "run",
  "typecheck",
]);
pnpm("共有型パッケージの単体テスト（カバレッジ付き）", [
  "--filter",
  "@kando/types",
  "run",
  "test:coverage",
]);

pnpm("スクリプトのテスト", ["run", "test:scripts"]);

// backend のテストと frontend のテストは実行時に @kando/types の dist を読む
pnpm("共有型パッケージのビルド", ["--filter", "@kando/types", "run", "build"]);

pnpm("バックエンドの Lint", ["--filter", "./backend", "run", "lint"]);
pnpm("バックエンドの型チェック", ["--filter", "./backend", "run", "typecheck"]);
pnpm("バックエンドのルーターテスト（DB モック）", [
  "--filter",
  "./backend",
  "run",
  "test:router",
]);
pnpm("バックエンドの単体テスト（カバレッジ付き）", [
  "--filter",
  "./backend",
  "run",
  "test:coverage",
]);

pnpm("フロントエンドの Lint", ["--filter", "./frontend", "run", "lint"]);
pnpm("フロントエンドの型チェック", [
  "--filter",
  "./frontend",
  "run",
  "typecheck",
]);
pnpm("フロントエンドの単体テスト（カバレッジ付き）", [
  "--filter",
  "./frontend",
  "run",
  "test:coverage",
]);

console.log("すべての品質チェックが完了しました");
console.log("E2E テストは pnpm run test:e2e で別途実行できます");
