#!/usr/bin/env node
/**
 * 本番依存のライセンスが Blue Oak Council の bronze 以上かを検証する。
 * `pnpm -r licenses list --prod` の結果を使い、SPDX 式 (OR / AND) も評価する。
 * 基準を満たさない依存があれば一覧を出して終了コード 1 で終わる。
 */
import { execSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const blueOak = require("@blueoak/list");
const parse = require("spdx-expression-parse");

const ALLOWED_RATINGS = new Set(["model", "gold", "silver", "bronze"]);
const allowed = new Set(
  blueOak
    .filter((rating) => ALLOWED_RATINGS.has(rating.name.toLowerCase()))
    .flatMap((rating) => rating.licenses.map((license) => license.id)),
);

function isAllowed(node) {
  if ("conjunction" in node) {
    const results = [isAllowed(node.left), isAllowed(node.right)];
    return node.conjunction === "or"
      ? results.some(Boolean)
      : results.every(Boolean);
  }
  return allowed.has(node.license);
}

function check(license) {
  try {
    return isAllowed(parse(license));
  } catch {
    return false;
  }
}

const output = execSync("pnpm -r licenses list --prod --json", {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
const byLicense = JSON.parse(output);

const failures = [];
let total = 0;
for (const [license, packages] of Object.entries(byLicense)) {
  for (const pkg of packages) {
    if (pkg.name.startsWith("@kando/")) continue;
    total += pkg.versions.length;
    if (!check(license)) {
      failures.push(`${pkg.name}@${pkg.versions.join(",")}: ${license}`);
    }
  }
}

// 取得結果が空なら対象を拾えていないので、成功扱いにせず失敗させる
if (total === 0) {
  console.error(
    "本番依存を 1 件も取得できませんでした (pnpm licenses の結果が空)",
  );
  process.exit(1);
}

if (failures.length > 0) {
  console.error("Blue Oak bronze 以上ではないライセンスの依存があります:");
  for (const line of failures) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`本番依存 ${total} 件のライセンスは Blue Oak bronze 以上です`);
