import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadRootEnv } from "./lib.mjs";

const KEY = "KANDO_LOAD_ENV_TEST";

/**
 * 一時ディレクトリと環境変数を用意して fn を実行し、後始末する。
 * @param {string | null} envContent - `.env` の内容。null なら `.env` を作らない
 * @param {(dir: string) => void} fn - 検証処理
 * @returns {void}
 */
function withTempDir(envContent, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), "kando-env-"));
  const original = process.env[KEY];
  delete process.env[KEY];
  try {
    if (envContent !== null) writeFileSync(path.join(dir, ".env"), envContent);
    fn(dir);
  } finally {
    if (original === undefined) delete process.env[KEY];
    else process.env[KEY] = original;
    rmSync(dir, { recursive: true, force: true });
  }
}

test(".env が無ければ何もせず false を返す", () => {
  withTempDir(null, (dir) => {
    assert.equal(loadRootEnv(dir), false);
    assert.equal(process.env[KEY], undefined);
  });
});

test(".env があれば読み込んで true を返す", () => {
  withTempDir(`${KEY}=from-file\n`, (dir) => {
    assert.equal(loadRootEnv(dir), true);
    assert.equal(process.env[KEY], "from-file");
  });
});

test("設定済みの環境変数は .env で上書きしない", () => {
  withTempDir(`${KEY}=from-file\n`, (dir) => {
    process.env[KEY] = "from-shell";
    assert.equal(loadRootEnv(dir), true);
    assert.equal(process.env[KEY], "from-shell");
  });
});
