/**
 * ESLint の自動修正と Prettier による整形を全パッケージに実行する。
 * Usage: node scripts/common/format.mjs [--install|-i]
 */
import { installIfRequested, pnpm } from "./lib.mjs";

console.log("ESLint の自動修正と Prettier によるコード整形を実行しています...\n");
installIfRequested();

const packages = [
  ["共有型パッケージ", "@kando/types"],
  ["バックエンド", "./backend"],
  ["フロントエンド", "./frontend"],
];

for (const [name, filter] of packages) {
  pnpm(`${name}の ESLint 自動修正`, ["--filter", filter, "run", "lint:fix"]);
}
for (const [name, filter] of packages) {
  pnpm(`${name}の Prettier によるコード整形`, [
    "--filter",
    filter,
    "run",
    "format",
  ]);
}

console.log("ESLint 自動修正と Prettier によるコード整形が完了しました");
