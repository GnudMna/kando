#!/usr/bin/env node
/**
 * PostToolUse フック: Claude Code が編集したファイルを Prettier で整形する。
 * リポジトリ直下の Prettier と設定 (.prettierrc.json / .prettierignore) を使い、
 * `pnpm run format` / `pnpm run format:check` と同じ基準で整形する。
 * 整形に失敗しても編集自体は止めない (常に終了コード 0)。
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

function readInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return null;
  }
}

function main() {
  const input = readInput();
  const filePath = input?.tool_input?.file_path;
  if (typeof filePath !== "string" || filePath === "") return;

  const projectDir = resolve(
    process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd(),
  );
  const target = resolve(projectDir, filePath);
  const rel = relative(projectDir, target);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return;
  if (rel.split(sep).includes("node_modules")) return;
  if (!existsSync(target)) return;

  const prettier = join(
    projectDir,
    "node_modules",
    "prettier",
    "bin",
    "prettier.cjs",
  );
  if (!existsSync(prettier)) return;

  const result = spawnSync(
    process.execPath,
    [prettier, "--write", "--ignore-unknown", "--log-level", "warn", target],
    { cwd: projectDir, encoding: "utf8" },
  );
  if (result.status !== 0) {
    process.stderr.write(`prettier failed for ${rel}\n${result.stderr ?? ""}`);
  }
}

main();
