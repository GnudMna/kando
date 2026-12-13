/**
 * リリース用のバージョン・CHANGELOG 更新ロジック (副作用なしの純粋関数)。
 * scripts/common/release.mjs から使う。
 */

/** バージョンを持つ package.json (ルート・各 workspace) */
export const versionedPackageFiles = [
  "package.json",
  "backend/package.json",
  "frontend/package.json",
  "packages/types/package.json",
];

/**
 * SemVer (x.y.z) かどうかを返す。
 * @param {string} version - 検証するバージョン
 * @returns {boolean} x.y.z 形式なら true
 */
export function isSemVer(version) {
  return /^\d+\.\d+\.\d+$/.test(version);
}

/**
 * @param {string} version - x.y.z 形式のバージョン
 * @returns {[number, number, number]} major / minor / patch
 */
function parseSemVer(version) {
  if (!isSemVer(version)) {
    throw new Error(`バージョンが x.y.z 形式ではありません: ${version}`);
  }
  const [major, minor, patch] = version.split(".").map(Number);
  return [major, minor, patch];
}

/**
 * 指定した種別でバージョンを 1 つ進める。
 * @param {string} version - 現在のバージョン
 * @param {"patch" | "minor" | "major"} bump - 進める桁
 * @returns {string} 新しいバージョン
 */
export function bumpSemVer(version, bump) {
  const [major, minor, patch] = parseSemVer(version);
  switch (bump) {
    case "major":
      return `${major + 1}.0.0`;
    case "minor":
      return `${major}.${minor + 1}.0`;
    case "patch":
      return `${major}.${minor}.${patch + 1}`;
    default:
      throw new Error(`bump は patch / minor / major のいずれかです: ${bump}`);
  }
}

/**
 * 新バージョンが現在より大きいことを検証する。
 * @param {string} current - 現在のバージョン
 * @param {string} next - 新しいバージョン
 * @returns {void}
 */
export function assertNewVersionIsGreater(current, next) {
  const a = parseSemVer(current);
  const b = parseSemVer(next);
  for (let i = 0; i < 3; i++) {
    if (b[i] > a[i]) return;
    if (b[i] < a[i]) {
      throw new Error(
        `新バージョン (${next}) は現在 (${current}) より大きい必要があります`,
      );
    }
  }
  throw new Error(`新バージョン (${next}) は現在 (${current}) と同じです`);
}

/**
 * package.json の文字列から version を読み取る。
 * @param {string} content - package.json の内容
 * @returns {string} version の値
 */
export function readPackageVersion(content) {
  const match = /^\s*"version"\s*:\s*"([^"]+)"/m.exec(content);
  if (!match) throw new Error("package.json から version を読み取れません");
  return match[1];
}

/**
 * package.json の先頭の version だけを書き換える (他の整形は保つ)。
 * @param {string} content - package.json の内容
 * @param {string} version - 新しいバージョン
 * @returns {string} 更新後の内容
 */
export function setPackageVersion(content, version) {
  const pattern = /^(\s*"version"\s*:\s*")[^"]+(")/m;
  if (!pattern.test(content)) {
    throw new Error("package.json の version を更新できません");
  }
  return content.replace(
    pattern,
    (_, head, tail) => `${head}${version}${tail}`,
  );
}

/**
 * CHANGELOG の Unreleased 節をリリース見出しへ移し、空の Unreleased 節を残す。
 * @param {string} content - CHANGELOG.md の内容
 * @param {string} version - 新しいバージョン
 * @param {string} date - リリース日 (yyyy-MM-dd)
 * @returns {string} 更新後の内容
 */
export function releaseChangelog(content, version, date) {
  // 初回リリースでは Unreleased 節の後ろにバージョン節が無いため、末尾まで節とみなす
  const pattern = /^## Unreleased\r?\n([\s\S]*?)(?=^## \d|(?![\s\S]))/m;
  const match = pattern.exec(content);
  if (!match) throw new Error("CHANGELOG.md に ## Unreleased 節がありません");

  const body = match[1].trim();
  if (!/^- /m.test(body)) {
    throw new Error(
      "CHANGELOG.md の Unreleased 節に変更項目がありません (- で始まる行が必要)",
    );
  }

  // 既存ファイルの改行に合わせる
  const nl = content.includes("\r\n") ? "\r\n" : "\n";
  const replacement = `## Unreleased${nl}${nl}## ${version} - ${date}${nl}${nl}${body}${nl}${nl}`;
  const updated = content.replace(pattern, () => replacement);
  return updated.trimEnd() + nl;
}
