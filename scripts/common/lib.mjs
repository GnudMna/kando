/**
 * scripts/common/*.mjs が共有する補助関数。
 * Windows / Linux / macOS で同じ手順を実行するため、シェル固有の構文を使わない。
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** プロジェクトのルートディレクトリ */
export const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const isWindows = process.platform === "win32";

/**
 * 指定ディレクトリ（既定はプロジェクトルート）の `.env` があれば process.env に読み込む。
 * すでに設定済みの環境変数は上書きしない（シェルで渡した値が優先される）。
 * `.env` が無ければ何もしない。
 * @param {string} [dir] - `.env` を探すディレクトリ
 * @returns {boolean} 読み込んだ場合は true
 */
export function loadRootEnv(dir = projectRoot) {
  const envPath = path.join(dir, ".env");
  if (!existsSync(envPath)) return false;
  process.loadEnvFile(envPath);
  console.log(".env を読み込みました\n");
  return true;
}

/**
 * コマンドライン引数に `--install` / `-i` が含まれるかを返す。
 * @returns 依存関係のインストールが指定されていれば true
 */
export function wantsInstall() {
  return process.argv.slice(2).some((a) => a === "--install" || a === "-i");
}

/**
 * pnpm を同期実行する。失敗したら失敗メッセージを出して終了する。
 * @param {string} label - 実行内容の説明（進捗表示と失敗表示に使う）
 * @param {string[]} args - pnpm に渡す引数
 * @param {{ env?: NodeJS.ProcessEnv }} [options] - 追加の環境変数
 * @returns {void}
 */
export function pnpm(label, args, options = {}) {
  console.log(`${label}を実行中...`);
  const result = spawnSync("pnpm", args, {
    cwd: projectRoot,
    stdio: "inherit",
    // Windows の pnpm は pnpm.cmd なので shell 経由で起動する
    shell: isWindows,
    env: { ...process.env, ...options.env },
  });
  if (result.status !== 0) {
    console.error(`${label}に失敗しました`);
    process.exit(result.status ?? 1);
  }
  console.log();
}

/**
 * `--install` 指定時に依存関係をインストールする。
 * @returns {void}
 */
export function installIfRequested() {
  if (wantsInstall()) {
    pnpm("ワークスペースの依存関係のインストール", [
      "install",
      "--frozen-lockfile",
    ]);
  }
}

/**
 * 常駐プロセスを pnpm で起動する。子プロセスは親の終了時にまとめて止める。
 * @param {string} label - 表示名
 * @param {string[]} args - pnpm に渡す引数
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [options] - 作業ディレクトリと環境変数
 * @returns {import("node:child_process").ChildProcess} 起動した子プロセス
 */
export function spawnPnpm(label, args, options = {}) {
  console.log(`${label}を起動しています...`);
  const child = spawn("pnpm", args, {
    cwd: options.cwd ?? projectRoot,
    stdio: "inherit",
    shell: isWindows,
    // POSIX ではプロセスグループごと止められるよう独立したグループにする
    detached: !isWindows,
    env: { ...process.env, ...options.env },
  });
  children.add(child);
  child.on("exit", () => children.delete(child));
  return child;
}

/** 起動中の子プロセス */
const children = new Set();

/**
 * 子プロセスとその配下をすべて終了する。
 * @param {import("node:child_process").ChildProcess} child - 終了対象
 * @returns {void}
 */
function killTree(child) {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (isWindows) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // すでに終了している
    }
  }
}

/**
 * 起動した子プロセスをすべて終了する。
 * @returns {void}
 */
export function killAll() {
  for (const child of children) killTree(child);
}

/**
 * 子プロセスのいずれかが終了するか、Ctrl+C を受けるまで待ち、残りを止めて終了する。
 * @param {import("node:child_process").ChildProcess[]} targets - 監視する子プロセス
 * @returns {Promise<never>} 終了コードを設定して process.exit する
 */
export function superviseUntilExit(targets) {
  return new Promise(() => {
    const stop = (code) => {
      killAll();
      process.exit(code);
    };
    process.on("SIGINT", () => stop(0));
    process.on("SIGTERM", () => stop(0));
    process.on("exit", killAll);
    for (const child of targets) {
      child.on("exit", (code) => {
        console.error("サーバーが終了したため、残りも停止します");
        stop(code ?? 1);
      });
    }
  });
}
