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

# backend（単体テストとルーターテスト。結合テスト以外のすべて）
pnpm --filter ./backend run test
# backend（ルーターテストだけ: DB モックで HTTP 結合を検証）
pnpm --filter ./backend run test:router
pnpm --filter ./backend run test:coverage

# backend（結合テスト: 実際の PostgreSQL でマイグレーションとサービス・リポジトリを検証）
pnpm run test:integration

# frontend
pnpm --filter ./frontend run test
pnpm --filter ./frontend run test:coverage
```

## 結合テスト（実際の PostgreSQL）

```bash
pnpm run test:integration
```

単体テストとルーターテストは `pg` をモックするため、SQL の誤り・マイグレーション・制約は確かめられない。結合テストは実際の PostgreSQL に接続して、次を検証する（`backend/tests/integration/`）。

- `migrations.integration.test.ts`: 空の DB への全マイグレーションの適用、1 件ずつの down → up → down、全件の巻き戻しと再適用
- `services.integration.test.ts`: マイグレーション済みの DB に対する services / repositories の実行。一意制約・CHECK 制約・CASCADE・検索・行の共有・revision による競合検出

- PostgreSQL は事前に起動しておく。`DATABASE_URL` の既定値は Dev Container の `db` ホストを指す。ホストから実行するときは `DATABASE_URL` を指定する。`pnpm run dev` のような `.env` の自動読み込みはないので、シェルで設定しておく（bash の例: `DATABASE_URL=postgres://kando_user:kando_password@localhost:5432/kanban_db pnpm run test:integration`。PowerShell では先に `$env:DATABASE_URL = "postgres://..."` を実行する）
- 専用 DB（`kanban_db_it`、マイグレーションのテストは `kanban_db_migration_it`）を実行のたびに削除して作成し、終了時に削除する。接続先サーバーと認証情報だけを `DATABASE_URL` から使うため、開発用 DB は変更されない。DB を作成できる権限が要る。誤削除防止のため、DB 名は `_it` で終わる名前に限る（`backend/tests/integration/helpers/testDb.ts`）
- 通常の `test`（`test:coverage`）には含まれない。ファイル名は `*.integration.test.ts` とし、モックを使うテストと混ぜない
- SQL を組み立てる処理を足したら、モックのテストに加えてここにも実 DB で通るテストを足す

## E2E テスト（Playwright）

```bash
pnpm run test:e2e:install   # 初回のみ
pnpm run test:e2e
```

- Playwright は `scripts/common/e2e-server.mjs` で E2E 専用 DB を作り直し、マイグレーション後に backend（`:3001`）と frontend（`:5173`）を起動してからテストする。PostgreSQL は事前に起動しておく
- E2E 専用 DB 名の既定は `kanban_db_e2e`（`E2E_DB_NAME` で変更可。誤削除防止のため `_e2e` で終わる名前のみで、`DATABASE_URL` の DB と同名なら中止する。判定は `scripts/common/e2e-db.mjs`）。`DATABASE_URL` からは接続先サーバーと認証情報だけを使うため、開発用 DB は変更されない。実行のたびに DB を削除して作成するので、DB を作成できる権限が要る
- `DATABASE_URL` の既定値は Dev Container の `db` ホストを指す。ホストから実行するときは `DATABASE_URL` を指定する。結合テストと違い、ルートの `.env` があれば自動で読み込む
- 開発サーバーを再利用しないため、`:3001` / `:5173` で開発サーバーが動いていると起動に失敗する。先に停止する
- E2E 実行時は `E2E_TEST=true` が設定され、認証レートリミットが無効になる。フロントエンドには `VITE_E2E_TEST=true` が渡り、仮想スクロールを使わず全行を描画する（`frontend/src/utils/e2e.ts`）。仮想スクロールの動作は E2E では確かめられない

## ローカルでの全チェック

CI は置いていないため、PR 前などに手元で全チェックを通すときに使う。

```bash
pnpm run test:full
```

`check:compliance`（ライセンス・脆弱性）、`test`（整形・lint・型チェック・単体・ルーターテスト・カバレッジ）、`test:integration`（実 DB の結合テスト）、`build`（本番が読む `dist/` の確認）、`test:e2e` を続けて実行する。
