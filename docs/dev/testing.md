# テスト

## 全体チェック

```bash
pnpm run test   # Windows / Linux / macOS 共通（scripts/common/test.mjs）
```

単体テストはカバレッジ付き（`test:coverage`）で一度だけ実行する。カバレッジの閾値は各パッケージの Vitest 設定の `coverage.thresholds` に書く（`coverage` 直下に書いても Vitest は読まない）。

## 個別実行

```bash
# 共有型パッケージ（Zod スキーマ・OpenAPI 生成元）
pnpm --filter @kando/types run test
pnpm --filter @kando/types run test:coverage

# backend（単体テスト: services / middleware 等）
pnpm --filter ./backend run test
# backend（ルーターテスト: DB モックで HTTP 結合を検証）
pnpm --filter ./backend run test:router
pnpm --filter ./backend run test:coverage

# frontend
pnpm --filter ./frontend run test
pnpm --filter ./frontend run test:coverage
```

## E2E テスト（Playwright）

```bash
pnpm run test:e2e:install   # 初回のみ
pnpm run test:e2e
```

- Playwright は `scripts/common/e2e-server.mjs` で E2E 専用 DB を作り直し、マイグレーション後に backend（`:3001`）と frontend（`:5173`）を起動してからテストする。PostgreSQL は事前に起動しておく
- E2E 専用 DB 名の既定は `kanban_db_e2e`（`E2E_DB_NAME` で変更可。誤削除防止のため `_e2e` で終わる名前のみで、`DATABASE_URL` の DB と同名なら中止する。判定は `scripts/common/e2e-db.mjs`）。`DATABASE_URL` からは接続先サーバーと認証情報だけを使うため、開発用 DB は変更されない。実行のたびに DB を削除して作成するので、DB を作成できる権限が要る
- `DATABASE_URL` の既定値は Dev Container の `db` ホストを指す。ホストから実行するときは `DATABASE_URL` を指定する
- 開発サーバーを再利用しないため、`:3001` / `:5173` で開発サーバーが動いていると起動に失敗する。先に停止する
- E2E 実行時は `E2E_TEST=true` が設定され、認証レートリミットが無効になる

## ローカルでの全チェック

CI は置いていないため、PR 前などに手元で全チェックを通すときに使う。

```bash
pnpm run test:full
```

`check:compliance`（ライセンス・脆弱性）、`test`（整形・lint・型チェック・単体・ルーターテスト・カバレッジ）、`build`（本番が読む `dist/` の確認）、`test:e2e` を続けて実行する。
