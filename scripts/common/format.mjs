/**
 * ESLint の自動修正と Prettier による整形をリポジトリ全体に実行する。
 * Usage: node scripts/common/format.mjs [--install|-i]
 */
import { installIfRequested, pnpm } from "./lib.mjs";

console.log(
  "ESLint の自動修正と Prettier によるコード整形を実行しています...\n",
);
installIfRequested();

// ルートの lint:fix は各 workspace の分も続けて実行する
pnpm("ESLint 自動修正", ["run", "lint:fix"]);
pnpm("Prettier によるコード整形", ["run", "format"]);

console.log("ESLint 自動修正と Prettier によるコード整形が完了しました");
