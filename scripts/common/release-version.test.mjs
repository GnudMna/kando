import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertNewVersionIsGreater,
  bumpSemVer,
  readPackageVersion,
  releaseChangelog,
  setPackageVersion,
} from "./release-version.mjs";

test("bumpSemVer は指定した桁を進め、下位を 0 に戻す", () => {
  assert.equal(bumpSemVer("1.2.3", "patch"), "1.2.4");
  assert.equal(bumpSemVer("1.2.3", "minor"), "1.3.0");
  assert.equal(bumpSemVer("1.2.3", "major"), "2.0.0");
});

test("bumpSemVer は x.y.z 以外と未知の種別を拒否する", () => {
  assert.throws(() => bumpSemVer("1.2", "patch"), /x\.y\.z/);
  assert.throws(() => bumpSemVer("1.2.3", "build"), /patch/);
});

test("assertNewVersionIsGreater は大きいときだけ通す", () => {
  assert.doesNotThrow(() => assertNewVersionIsGreater("1.0.0", "1.0.1"));
  assert.doesNotThrow(() => assertNewVersionIsGreater("1.9.9", "2.0.0"));
  assert.doesNotThrow(() => assertNewVersionIsGreater("1.2.0", "1.10.0"));
  assert.throws(() => assertNewVersionIsGreater("1.0.1", "1.0.0"), /大きい/);
  assert.throws(() => assertNewVersionIsGreater("1.0.0", "1.0.0"), /同じ/);
  assert.throws(() => assertNewVersionIsGreater("1.0.0", "v1.0.1"), /x\.y\.z/);
});

test("setPackageVersion は version 行だけを書き換える", () => {
  const src = `{\n  "name": "kando",\n  "version": "1.0.0",\n  "engines": { "node": ">=26" }\n}\n`;
  const out = setPackageVersion(src, "1.1.0");
  assert.equal(out, src.replace("1.0.0", "1.1.0"));
  assert.equal(readPackageVersion(out), "1.1.0");
});

test("setPackageVersion は version が無ければ拒否する", () => {
  assert.throws(() => setPackageVersion("{}", "1.0.1"), /version/);
});

const changelog = `# Changelog

## Unreleased

### Added

- 新機能 $1 を追加

## 1.0.0 - 2026-11-29

- 初回リリース
`;

test("releaseChangelog は Unreleased をバージョン節へ移し、空の Unreleased を残す", () => {
  const out = releaseChangelog(changelog, "1.1.0", "2026-12-13");
  assert.equal(
    out,
    `# Changelog

## Unreleased

## 1.1.0 - 2026-12-13

### Added

- 新機能 $1 を追加

## 1.0.0 - 2026-11-29

- 初回リリース
`,
  );
});

test("releaseChangelog は後続のバージョン節が無くても動き、CRLF を保つ", () => {
  const src = "# Changelog\r\n\r\n## Unreleased\r\n\r\n- 追加\r\n";
  const out = releaseChangelog(src, "1.0.0", "2026-12-13");
  assert.equal(
    out,
    "# Changelog\r\n\r\n## Unreleased\r\n\r\n## 1.0.0 - 2026-12-13\r\n\r\n- 追加\r\n",
  );
});

test("releaseChangelog は Unreleased 節が無い・項目が空のとき拒否する", () => {
  assert.throws(
    () => releaseChangelog("# Changelog\n", "1.0.1", "d"),
    /Unreleased/,
  );
  assert.throws(
    () =>
      releaseChangelog("## Unreleased\n\n## 1.0.0 - x\n\n- a\n", "1.0.1", "d"),
    /変更項目/,
  );
});
