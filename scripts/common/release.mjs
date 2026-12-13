/**
 * リリース手順を一括実行する (バージョン更新 / CHANGELOG / 品質チェック / Git コミット / Docker イメージの保存)。
 * DevContainer 内での実行が前提 (PostgreSQL への接続と Docker CLI が必要なため)。
 * ホストで実行すると中断する。
 *
 * Usage (DevContainer のターミナルで):
 *   git fetch origin develop
 *   git switch -c release/v1.1.0 origin/develop
 *   pnpm run release --version 1.1.0
 *   pnpm run release --bump patch --dry-run
 *
 * Options:
 *   --bump patch|minor|major  現在のバージョンから SemVer インクリメント
 *   --version x.y.z           明示的な新バージョン (--bump と排他)
 *   --date yyyy-MM-dd         リリース日 (既定: 本日)
 *   --dry-run                 変更内容を表示するのみ
 *   --skip-check              ライセンス・脆弱性・品質チェック・ビルドをスキップ
 *   --skip-e2e                E2E をスキップ
 *   --no-commit               Git コミットを作成しない
 *   --allow-dirty             未コミット変更があっても続行する
 *   --skip-docker             Docker イメージのビルドと保存をスキップ
 *
 * Docker イメージは kando-backend:{version} / kando-frontend:{version} としてビルドし、
 * dist/docker/ に .tar.gz で保存する (gunzip -c <file> | docker load で読み込める)。
 *
 * Git タグは Gitea 上で付与する (本スクリプトでは作成しない)。
 */
import { spawnSync } from "node:child_process";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import path from "node:path";
import { parseArgs } from "node:util";
import { projectRoot } from "./lib.mjs";
import {
  assertNewVersionIsGreater,
  bumpSemVer,
  isSemVer,
  readPackageVersion,
  releaseChangelog,
  setPackageVersion,
  versionedPackageFiles,
} from "./release-version.mjs";

/**
 * エラーを表示して終了する。
 * @param {string} message - 表示するメッセージ
 * @returns {never}
 */
function fail(message) {
  console.error(`エラー: ${message}`);
  rollback?.();
  process.exit(1);
}

/**
 * チェック失敗時に更新前の内容へ戻す処理。書き込み後、コミット前だけ設定する。
 * @type {(() => void) | undefined}
 */
let rollback;

/**
 * コマンドを同期実行する。失敗したら終了する。
 * @param {string} label - 実行内容の説明
 * @param {string} command - コマンド名
 * @param {string[]} args - 引数
 * @param {{ capture?: boolean }} [options] - capture が true なら標準出力を返す
 * @returns {string} capture 指定時の標準出力 (それ以外は空文字)
 */
function run(label, command, args, options = {}) {
  if (!options.capture) console.log(`${label}を実行中...`);
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: options.capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
  });
  if (result.status !== 0) fail(`${label}に失敗しました`);
  if (!options.capture) console.log();
  return options.capture ? result.stdout.trim() : "";
}

// DevContainer 外 (ホスト) では DB も Docker CLI も揃わないため、何も変更する前に止める
if (!process.env.REMOTE_CONTAINERS && !existsSync("/.dockerenv")) {
  fail(
    "リリースは DevContainer 内で実行してください。\n" +
      "エディタで「Dev Containers: Reopen in Container」を実行し、コンテナ内のターミナルで\n" +
      "  pnpm run release --version x.y.z\n" +
      "を実行します (docs/dev/contributing.md のリリースを参照)。",
  );
}

const { values } = parseArgs({
  options: {
    bump: { type: "string" },
    version: { type: "string" },
    date: { type: "string", default: new Date().toLocaleDateString("sv-SE") },
    "dry-run": { type: "boolean", default: false },
    "skip-check": { type: "boolean", default: false },
    "skip-e2e": { type: "boolean", default: false },
    "no-commit": { type: "boolean", default: false },
    "allow-dirty": { type: "boolean", default: false },
    "skip-docker": { type: "boolean", default: false },
  },
});
const dryRun = values["dry-run"];

if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) {
  fail(`--date は yyyy-MM-dd 形式で指定してください: ${values.date}`);
}
if (values.version && values.bump) {
  fail("--version と --bump は同時に指定できません");
}

const rootPackagePath = path.join(projectRoot, "package.json");
const currentVersion = readPackageVersion(
  readFileSync(rootPackagePath, "utf8"),
);

let newVersion;
try {
  if (values.version) {
    if (!isSemVer(values.version)) {
      fail(`--version は x.y.z 形式で指定してください: ${values.version}`);
    }
    newVersion = values.version;
  } else if (values.bump) {
    newVersion = bumpSemVer(currentVersion, values.bump);
  } else {
    fail("--version または --bump を指定してください (例: --bump patch)");
  }
  assertNewVersionIsGreater(currentVersion, newVersion);
} catch (error) {
  fail(error.message);
}

const releaseBranch = `release/v${newVersion}`;
console.log("kando リリース準備");
console.log(`  現在のバージョン: ${currentVersion}`);
console.log(`  新しいバージョン: ${newVersion}`);
console.log(`  リリース日:       ${values.date}`);
console.log(`  リリースブランチ: ${releaseBranch}`);
if (dryRun) console.log("  モード:           dry-run (ファイルは変更しません)");
console.log();

const currentBranch = run(
  "現在のブランチの確認",
  "git",
  ["branch", "--show-current"],
  {
    capture: true,
  },
);
if (currentBranch !== releaseBranch) {
  fail(
    `リリースブランチが一致しません。\n  現在のブランチ: ${currentBranch}\n  必要なブランチ: ${releaseBranch}\n` +
      "release/v{version} ブランチを checkout してから実行してください。",
  );
}

if (!dryRun && !values["allow-dirty"]) {
  const status = run("作業ツリーの確認", "git", ["status", "--porcelain"], {
    capture: true,
  });
  if (status) {
    fail(
      "作業ツリーに未コミットの変更があります。\nリリース前にコミットするか、意図的に続行する場合は --allow-dirty を指定してください。\n\n" +
        status,
    );
  }
}

// Docker が使えないと最後に失敗するため、書き込む前に確認する
const needsDocker = !dryRun && !values["skip-docker"];
if (needsDocker) run("Docker の確認", "docker", ["version"]);

// すべて計算し終えてから書き込む (途中で失敗しても中途半端に更新しない)
console.log("バージョン関連ファイルを更新します...");
const updates = [];
try {
  for (const file of versionedPackageFiles) {
    const full = path.join(projectRoot, file);
    updates.push([
      file,
      full,
      setPackageVersion(readFileSync(full, "utf8"), newVersion),
    ]);
  }
  const changelogPath = path.join(projectRoot, "CHANGELOG.md");
  updates.push([
    "CHANGELOG.md",
    changelogPath,
    releaseChangelog(
      readFileSync(changelogPath, "utf8"),
      newVersion,
      values.date,
    ),
  ]);
} catch (error) {
  fail(error.message);
}
// 更新前の内容を保持し、チェックが失敗したら戻す (同じコマンドで再実行できるようにする)
const originals = updates.map(([file, full]) => [
  file,
  full,
  readFileSync(full, "utf8"),
]);
for (const [file, full, content] of updates) {
  if (dryRun) {
    console.log(`[dry-run] ${file} を更新`);
  } else {
    writeFileSync(full, content);
    console.log(`${file} を更新しました`);
  }
}
console.log();
if (!dryRun) {
  rollback = () => {
    for (const [, full, content] of originals) writeFileSync(full, content);
    console.error(
      "チェックが失敗したため、更新したファイルを元に戻しました。修正してから同じコマンドで再実行できます",
    );
  };
}

if (dryRun) {
  console.log("dry-run のため、品質チェック・Git コミットは実行しません");
  process.exit(0);
}

if (!values["skip-check"]) {
  run("ライセンスと依存の脆弱性チェック", "pnpm", ["run", "check:compliance"]);
  run("品質チェック", "pnpm", ["run", "test"]);
  run("ビルド", "pnpm", ["run", "build"]);
  if (!values["skip-e2e"]) run("E2E テスト", "pnpm", ["run", "test:e2e"]);
  else console.log("E2E テストをスキップしました (--skip-e2e)\n");
} else {
  console.log("品質チェックをスキップしました (--skip-check)\n");
}

// チェックを通ったので、以降は更新を元に戻さない
rollback = undefined;
const files = updates.map(([file]) => file);
if (!values["no-commit"]) {
  run("ステージング", "git", ["add", "--", ...files]);
  run("コミット", "git", ["commit", "-m", `Release: v${newVersion}`]);
} else {
  console.log("Git コミットをスキップしました (--no-commit)");
  console.log(`  手動でコミットする場合: git add ${files.join(" ")}`);
  console.log(`  推奨メッセージ: Release: v${newVersion}\n`);
}

if (needsDocker) {
  // バージョンを書き込んだ後のソースからビルドする
  const outDir = path.join(projectRoot, "dist", "docker");
  mkdirSync(outDir, { recursive: true });
  for (const [name, dockerfile] of [
    ["kando-backend", "backend/Dockerfile"],
    ["kando-frontend", "frontend/Dockerfile"],
  ]) {
    const image = `${name}:${newVersion}`;
    run(`Docker イメージ ${image} のビルド`, "docker", [
      "build",
      "-f",
      dockerfile,
      "-t",
      image,
      ".",
    ]);
    const tarPath = path.join(outDir, `${name}-${newVersion}.tar`);
    run(`Docker イメージ ${image} の保存`, "docker", [
      "save",
      "-o",
      tarPath,
      image,
    ]);
    const gzPath = `${tarPath}.gz`;
    await pipeline(
      createReadStream(tarPath),
      createGzip(),
      createWriteStream(gzPath),
    );
    rmSync(tarPath);
    console.log(`保存しました: ${path.relative(projectRoot, gzPath)}\n`);
  }
} else if (!dryRun) {
  console.log("Docker イメージの保存をスキップしました (--skip-docker)\n");
}

console.log("リリース手順が完了しました\n");
console.log("次の作業 (手動):");
console.log(`  - リモートへ push: git push -u origin ${releaseBranch}`);
console.log(
  `  - ${releaseBranch} から main への Pull Request を作成し、Merge Commit で取り込む`,
);
console.log(`  - Gitea 上で main に v${newVersion} タグを付与する`);
console.log(
  "  - main から develop への Pull Request を作成し、Merge Commit で取り込む",
);
console.log(`  - ${releaseBranch} を削除する`);
if (needsDocker) {
  console.log("  - dist/docker/ のイメージ (.tar.gz) を配布先へ渡す");
}
