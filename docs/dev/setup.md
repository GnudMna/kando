# ローカル開発

## 開発環境の選び方

| 方式           | 向いている用途                                                                             |
| -------------- | ------------------------------------------------------------------------------------------ |
| Docker Compose | 本番に近い構成（Nginx 配信）で手早く動かす（[導入ガイド](../user/getting-started.md)参照） |
| Dev Container  | VS Code / Cursor 上で DB 付き開発環境を再現（下記参照）                                    |
| ネイティブ     | ホストに Node.js + PostgreSQL を直接入れて開発                                             |

## Dev Container（VS Code / Cursor）

`.devcontainer/` を使うと、`app`（Node.js 26）と `db`（PostgreSQL 18）が起動する開発用コンテナ内で作業できます。

1. エディタで「**Dev Containers: Reopen in Container**」を実行
2. `postCreateCommand` により、`packageManager` と同じバージョンの pnpm の導入、`pnpm install --frozen-lockfile` が行われる（`pnpm-lock.yaml` が `package.json` と食い違うと失敗する）
3. ターミナルで `pnpm run dev` または[手動起動](#手動起動)を実行

転送される主なポート:

| ポート | 用途                                        |
| ------ | ------------------------------------------- |
| `5173` | フロントエンド（Vite 開発サーバー）         |
| `3001` | バックエンド API                            |
| `8080` | Nginx（Compose 本番構成を別途起動した場合） |

PostgreSQL は転送しない。`app` コンテナからはホスト名 `db`（`db:5432`）で接続する。

`DATABASE_URL` と開発用の `AUTH_SECRET` は `.devcontainer/compose.yaml` が設定するため、ルートの `.env` は作らなくても動く。

### worktree での利用

- コンテナと DB（名前付きボリューム `pgdata`）は worktree ごとに分かれる。起動前にホストで `.devcontainer/init.mjs` が `.devcontainer/.env`（Git 管理外）に `COMPOSE_PROJECT_NAME` を書き、フォルダ名が日本語でも ASCII の名前になる
- ホストに Node.js が無い場合は `.env` が作られず、プロジェクト名は固定の `kando-devcontainer` になる。この場合はコンテナと DB が worktree 間で共有され、複数の worktree で同時に起動すると衝突する
- pnpm のストアは名前付きボリューム `kando-pnpm-store` に置き、全 worktree で共有する。`node_modules` は別のファイルシステムになるため、ハードリンクではなくコピーになる
- `.devcontainer/.env` を自分で作った場合は上書きされない。その場合は `COMPOSE_PROJECT_NAME=<worktree ごとに別の ASCII の名前>` を自分で書く（書かないと固定名になり、コンテナと DB が worktree 間で共有される）
- `postCreateCommand` は pnpm ストアの所有者を直すために `sudo` を使う。`app` のイメージを `sudo` の無いものに変えると、コンテナの作成に失敗する
- 以前の `../pgdata`（バインドマウント）のデータは引き継がれない。必要なら移行前に `pg_dump` で退避する

Docker Compose との違い: frontend / backend / db の 3 サービス構成ではなく、**開発用 app コンテナ + db** の 2 サービスです。Nginx による静的配信は含まれません。

## 前提（ネイティブで開発する場合）

- Node.js 26+（`package.json` の `engines.node` と `.node-version` で固定。満たさない場合は pnpm が `engineStrict` でエラーにする）
- pnpm 12+（`packageManager`: pnpm@12.31.0。Node.js 26 は Corepack を同梱しないため `npm install -g pnpm@12.31.0` などで導入）
- PostgreSQL 18（Dev Container / Compose 利用時はホストへのインストール不要。`compose.yaml` の `db` はホストにポートを公開しないため、ネイティブの backend からは接続できない）

DB とユーザーは、`psql` で管理者として次を実行して作ります（名前とパスワードは `.env.example` の値）。`CREATEDB` は、専用 DB を作り直す結合テストと E2E に必要です。

```sql
CREATE ROLE kando_user LOGIN CREATEDB PASSWORD 'kando_password';
CREATE DATABASE kanban_db OWNER kando_user;
```

## 環境変数

ルートの `.env.example` をコピーして利用します。

```bash
cp .env.example .env
```

`pnpm run dev` と E2E のサーバー起動（`scripts/common/e2e-server.mjs`）は、ルートの `.env` があれば `process.loadEnvFile()` で自動的に読み込みます（OS を問いません）。`.env` が無ければ何もしません。シェルですでに設定した環境変数は `.env` の値で上書きされません。`VITE_*` も子プロセスの Vite に引き継がれるため、`frontend/.env` へ写す必要はありません。

ルートの `.env` は Docker Compose と共用です。`NODE_ENV=production` や本番用の `AUTH_SECRET`・`COOKIE_SECURE` などを入れたままにすると、`pnpm run dev` でもその値が効きます。開発用と本番用で `.env` を使い分けてください。

スクリプトを使わず backend / frontend を個別に起動する場合は、自分でシェルに読み込ませてください（bash / zsh の例）。

```bash
set -a && source .env && set +a
```

| ファイル        | 読み込み対象                                                    | 用途                        |
| --------------- | --------------------------------------------------------------- | --------------------------- |
| ルート `.env`   | Docker Compose、`pnpm run dev`、`scripts/common/e2e-server.mjs` | DB 接続・JWT シークレット等 |
| `frontend/.env` | Vite 開発サーバー（任意。`VITE_*` を個別に上書きするとき）      | `VITE_API_URL` 等           |

最低限必要な変数:

```bash
# bash / zsh
export DATABASE_URL=postgres://kando_user:kando_password@localhost:5432/kanban_db
export AUTH_SECRET=dev-only-secret-change-in-production  # development のみ可
```

```powershell
# PowerShell
$env:DATABASE_URL = "postgres://kando_user:kando_password@localhost:5432/kanban_db"
$env:AUTH_SECRET = "dev-only-secret-change-in-production"
```

`CORS_ORIGIN` は、開発時は未設定でも `http://localhost:5173` になります。

`NODE_ENV=development` では上の開発用 `AUTH_SECRET` で起動できます。未設定でも起動はしますが、登録とログインが 503 になります。`NODE_ENV=production`（Compose を含む）では未設定、この開発用の値のまま、または 32 バイト未満だと起動しません。本番では `openssl rand -hex 32` で生成してください。

Docker Compose 利用時はルート `.env` を置くだけで自動読み込みされます（[導入ガイドの環境変数](../user/getting-started.md#設定-環境変数)参照）。

## API 通信（ローカル開発）

開発時、ブラウザからの `/api/*` リクエストは Vite 開発サーバー（`:5173`）のプロキシ経由でバックエンド（`:3001`）へ転送されます。

```text
Browser → http://localhost:5173/api/...
       → Vite proxy（frontend/vite.config.ts）
       → http://localhost:3001/api/...
```

そのため `VITE_API_URL=/api`（既定）のままで動作します。プロキシの転送先は `http://localhost:3001` に固定しているため、バックエンドを別ホストやポート（`PORT`）で動かす場合のみ、`VITE_API_URL` をその URL（例: `http://localhost:4000/api`）で上書きしてください。

## ワンコマンド起動

```bash
pnpm run dev   # Windows / Linux / macOS 共通
```

`migrate:dev` 実行後、backend（`:3001`）と frontend（`:5173`）を同じターミナルで同時起動します。Ctrl+C で両方停止します。依存関係のインストールも行うときは `pnpm run dev -- --install` とします。

## 手動起動

```bash
pnpm install
pnpm --filter ./backend run migrate:dev
```

別ターミナルで:

```bash
pnpm --filter ./backend run dev
```

別ターミナルで:

```bash
pnpm --filter ./frontend run dev --host
```

## 開発スクリプト

| スクリプト                                                            | 説明                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm run setup`                                                      | 依存関係をインストール（`pnpm install`）                                                                                                                                                               |
| `pnpm run dev`                                                        | 開発サーバー起動（`migrate:dev` 後に backend/frontend を起動。`scripts/common/dev.mjs`）                                                                                                               |
| `pnpm run build`                                                      | frontend と backend をビルド（`@kando/types` も事前にビルド）                                                                                                                                          |
| `pnpm run lint`                                                       | ルート直下（`e2e/`・`scripts/`・`playwright.config.mjs`・`.claude/hooks/`・`.devcontainer/`）と backend / frontend / `@kando/types` の ESLint を実行                                                   |
| `pnpm run lint:fix`                                                   | ルート直下と backend / frontend / `@kando/types` の ESLint 自動修正                                                                                                                                    |
| `pnpm run format`                                                     | リポジトリ全体の Prettier 整形（設定は `.prettierrc.json`、除外は `.prettierignore` と `.gitignore`）                                                                                                  |
| `pnpm run format:check`                                               | 整形のずれを検出（Prettier `--check`。修正はしない）。`pnpm run test` にも含まれる                                                                                                                     |
| `pnpm run format:all`                                                 | `lint:fix` と `format` を続けて実行（`scripts/common/format.mjs`）                                                                                                                                     |
| `pnpm run typecheck`                                                  | backend / frontend / `@kando/types` の型チェック                                                                                                                                                       |
| `pnpm run test`                                                       | 品質チェック（`scripts/common/test.mjs`）。整形チェック（`format:check`）、lint、型チェック、単体・ルーターテスト、カバレッジ。E2E は含まない                                                          |
| `pnpm run test:scripts`                                               | `scripts/common/*.test.mjs` のテスト（`node --test`）。`pnpm run test` にも含まれる                                                                                                                    |
| `pnpm run test:integration`                                           | backend の結合テスト（実際の PostgreSQL。専用 DB を作り直す。[テスト](testing.md#結合テスト実際の-postgresql) 参照）。`pnpm run test` には含まれない                                                   |
| `pnpm run test:coverage`                                              | ルートワークスペースのテストカバレッジを生成                                                                                                                                                           |
| `pnpm run test:full`                                                  | ローカルでの全チェック。`check:compliance` → `test` → `test:integration` → `build` → `test:e2e` を実行                                                                                                 |
| `pnpm run test:e2e`                                                   | Playwright による E2E テストを実行                                                                                                                                                                     |
| `pnpm run test:e2e:install`                                           | Playwright の Chromium をインストール                                                                                                                                                                  |
| `pnpm run check:licenses`                                             | 本番依存のライセンスチェック（Blue Oak bronze 以上、`scripts/common/check-licenses.mjs`）                                                                                                              |
| `pnpm run check:audit`                                                | 本番依存の脆弱性チェック（`pnpm audit`、moderate 以上で失敗）                                                                                                                                          |
| `pnpm run check:compliance`                                           | `check:licenses` と `check:audit` を続けて実行                                                                                                                                                         |
| `bash scripts/linux/db-backup.sh` / `scripts\windows\db-backup.bat`   | Compose 上の DB を論理バックアップ（`.sql`）。手順は [docs/user/backup.md](../user/backup.md)                                                                                                          |
| `bash scripts/linux/db-restore.sh` / `scripts\windows\db-restore.bat` | `.sql` から DB 復元（`public` スキーマを再作成。事前に自動バックアップ）                                                                                                                               |
| `pnpm run release`                                                    | リリース準備（バージョン・CHANGELOG 更新、品質チェック、コミット、Docker イメージの保存。Dev Container 内で実行。`scripts/common/release.mjs`。手順は [開発規約のリリース](contributing.md#リリース)） |
