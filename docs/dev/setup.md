# ローカル開発

## 開発環境の選び方

| 方式 | 向いている用途 |
|---|---|
| Docker Compose | 本番に近い構成（Nginx 配信）で手早く動かす（[README のクイックスタート](../../README.md#quickstart)参照） |
| Dev Container | VS Code / Cursor 上で DB 付き開発環境を再現（下記参照） |
| ネイティブ | ホストに Node.js + PostgreSQL を直接入れて開発 |

## Dev Container（VS Code / Cursor）

`.devcontainer/` を使うと、`app`（Node.js 26）と `db`（PostgreSQL 18）が起動する開発用コンテナ内で作業できます。

1. エディタで「**Dev Containers: Reopen in Container**」を実行
2. `postCreateCommand` により依存関係のインストールと共有型パッケージのビルドが行われる
3. ターミナルで `./scripts/linux/dev.sh` または[手動起動](#手動起動)を実行

転送される主なポート:

| ポート | 用途 |
|---|---|
| `5173` | フロントエンド（Vite 開発サーバー） |
| `3001` | バックエンド API |
| `5432` | PostgreSQL |
| `8080` | Nginx（Compose 本番構成を別途起動した場合） |

Docker Compose との違い: frontend / backend / db の 3 サービス構成ではなく、**開発用 app コンテナ + db** の 2 サービスです。Nginx による静的配信は含まれません。

## 前提

- Node.js 26+
- npm 12+（`packageManager`: npm@12.2.2）
- PostgreSQL（Dev Container / Compose 利用時はホストへのインストール不要）

## 環境変数

ルートの `.env.example` をコピーして利用します。Vite は **`frontend/.env`** を読み込むため、`VITE_*` 変数はそこへ渡してください（`.env.local` も利用可）。

```bash
cp .env.example .env
# バックエンド用（bash / zsh）
set -a && source .env && set +a
# フロントエンド用（VITE_* のみ frontend/.env へ）
grep '^VITE_' .env > frontend/.env
```

| ファイル | 読み込み対象 | 用途 |
|---|---|---|
| ルート `.env` | Docker Compose、`dev.sh` 実行時のシェル | DB 接続・JWT シークレット等 |
| `frontend/.env` | Vite 開発サーバー | `VITE_API_URL` 等 |

最低限必要な変数:

```bash
export DATABASE_URL=postgres://kando_user:kando_password@localhost:5432/kanban_db
export AUTH_SECRET=dev-only-secret-change-in-production  # development のみ可
export CORS_ORIGIN=http://localhost:5173
```

`NODE_ENV=development` では上の開発用 `AUTH_SECRET` で起動できます。`NODE_ENV=production`（Compose を含む）では未設定、またはこの開発用の値のままだと起動しません。本番では `openssl rand -hex 32` で生成してください。

Docker Compose 利用時はルート `.env` を置くだけで自動読み込みされます（[README の Compose 環境変数](../../README.md#quickstart)参照）。

## API 通信（ローカル開発）

開発時、ブラウザからの `/api/*` リクエストは Vite 開発サーバー（`:5173`）のプロキシ経由でバックエンド（`:3001`）へ転送されます。

```text
Browser → http://localhost:5173/api/...
       → Vite proxy（frontend/vite.config.ts）
       → http://localhost:3001/api/...
```

そのため `VITE_API_URL=/api`（既定）のままで動作します。バックエンドを別ホストやポートで動かす場合のみ、`frontend/.env` で上書きしてください。

## ワンコマンド起動

```bash
# Linux / macOS
npm run dev
# または
./scripts/linux/dev.sh
```

```powershell
# Windows（npm run dev は Linux 用スクリプトのため dev:win を使用）
npm run dev:win
# または
scripts\windows\dev.bat
```

いずれも `migrate:dev` 実行後、backend（`:3001`）と frontend（`:5173`）を同時起動します。

## 手動起動

```bash
npm install
npm --workspace backend run migrate:dev
```

別ターミナルで:

```bash
npm --workspace backend run dev
```

別ターミナルで:

```bash
npm --workspace frontend run dev -- --host
```

## 開発スクリプト

| スクリプト | 説明 |
|---|---|
| `npm run setup` | 依存関係をインストール（`npm install`） |
| `npm run dev` | 開発サーバー起動（Linux / macOS） |
| `npm run dev:win` | 開発サーバー起動（Windows） |
| `npm run build` | frontend と backend をビルド（`@kando/types` も事前にビルド） |
| `npm run lint` | backend / frontend / `@kando/types` の ESLint を実行 |
| `npm run lint:fix` | backend / frontend / `@kando/types` の ESLint 自動修正 |
| `npm run format` | backend / frontend / `@kando/types` の Prettier 整形 |
| `npm run typecheck` | backend / frontend / `@kando/types` の型チェック |
| `npm run test` | 品質チェック（Linux / macOS）。lint、型チェック、単体・ルーターテスト、カバレッジ。E2E は含まない |
| `npm run test:win` | 品質チェック（Windows）。内容は `npm run test` と同じ |
| `npm run test:coverage` | ルートワークスペースのテストカバレッジを生成 |
| `npm run test:ci` | CI 向けに compliance/lint/typecheck/test/e2e を実行 |
| `npm run test:e2e` | Playwright による E2E テストを実行 |
| `npm run test:e2e:install` | Playwright の Chromium をインストール |
| `npm run check:licenses` | 本番依存のライセンスチェック（`licensee`） |
| `npm run check:audit` | 本番依存の脆弱性チェック（`npm audit`、moderate 以上で失敗） |
| `npm run check:compliance` | `check:licenses` と `check:audit` を続けて実行（Linux / macOS） |
| `npm run check:compliance:win` | 依存関係のライセンス・監査チェック（Windows） |
| `./scripts/linux/dev.sh` / `scripts\windows\dev.bat` | 開発起動スクリプト（`migrate:dev` 実行後に backend/frontend を起動） |
| `./scripts/linux/test.sh` / `scripts\windows\test.bat` | 品質チェック（`@kando/types` / backend / frontend の lint、型チェック、単体・ルーターテスト、カバレッジ） |
| `./scripts/linux/format.sh` / `scripts\windows\format.bat` | `@kando/types` / backend / frontend の `lint:fix` と `format` を実行 |
| `./scripts/linux/db-backup.sh` / `scripts\windows\db-backup.bat` | Compose 上の DB を論理バックアップ（`.sql`） |
| `./scripts/linux/db-restore.sh` / `scripts\windows\db-restore.bat` | `.sql` から DB 復元（`public` スキーマを再作成） |
