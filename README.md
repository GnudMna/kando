<div align="center">
  <img src="frontend/public/favicon.svg" width="128" height="128" alt="Kando Logo">
  <h1 align="center">Kando</h1>
  <p>行ベースで管理できる、実用志向のかんばんボードアプリ</p>

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.0-646CFF?logo=vite)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-26%2B-339933?logo=node.js)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express)](https://expressjs.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker)](https://www.docker.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?logo=opensourceinitiative)](LICENSE)

</div>

---

## 目次

- [機能](#features)
- [アーキテクチャ](#architecture)
- [クイックスタート](#quickstart)
- [ローカル開発](#local-dev)
- [開発スクリプト](#scripts)
- [テスト](#testing)
- [DB バックアップ / 復元](#backup)
- [API 概要](#api)
- [ドキュメント](#docs)

---

<a id="features"></a>

## ✨ 機能

- 🔐 **ユーザー認証**: 初回登録・ログイン・ログアウトに対応（JWT ベース、HttpOnly Cookie、有効期限 7 日、ログアウトで即時失効、パスワード 12 文字以上・72 バイト以下）
- 🗂️ **行ベースのかんばん管理**: 行（プロジェクト）ごとに複数カラムを管理
- 🧱 **行作成時のデフォルト列生成**: 「未着手 / 進行中 / 完了」を自動作成
- 🔀 **ドラッグ&ドロップ並び替え**: カラム・タスクの順序変更と列間移動に対応
- 🧾 **表示切り替え**: かんばん表示・一覧表示・ガントチャートをワンクリックで切替。ガントチャートはタスクとサブタスクの開始日〜期限をバーで表示し、ドラッグで日付を変更でき、表示期間（すべて・今月・3か月・半年・期間指定）を選べる
- 🔎 **横断検索**: タスク本文、サブタスク、チェックリスト、コメントを対象に検索
- 📅 **期限管理と強調表示**: 期限切れ・期限間近を自動判定（しきい値は 0〜30 日で調整可能）。サブタスクにも期限を設定でき、カードと一覧に未完了サブタスクの最も早い期限を表示
- 🧰 **タスク編集モーダル**: タスク本文、開始日、期限、完了状態、サブタスク、チェックリスト、コメント、関連メモを一括編集。新規タスクは「保存して閉じる」を押した時点で初めて作成する（途中で閉じても空のタスクは残らない）
- ✅ **完了ステータス**: タスク・サブタスクの完了/未完了を切り替え（完了時は期限強調を抑制）
- 💾 **スナップショット保存**: 編集モーダルの内容を単一 API でトランザクション保存する。詳細の読み込み完了後に送り、`revision` が一致しない古い内容は 409 で拒否する
- 📋 **タスクのコピー**: サブタスク・チェックリスト・コメントを含めて複製
- 📝 **メモ帳**: メモの作成・編集・自動保存・削除（確認ダイアログ付き）、タスクとの相互リンク。自動保存に失敗するとエラーを表示し、未保存の入力はタブを閉じるときにも送信を試みる（送れない大きさならブラウザの離脱確認を出す）
- ⚡ **段階的データ読み込み**: ボードは 20 行ずつ取得し、画面外の行は描画しない。タスク詳細は表示時に遅延読み込み
- 🌓 **テーマ切り替え**: ダーク/ライトモード (初期値は OS 設定に追従)
- ⚠️ **操作エラー通知**: API 失敗時に共通バナーでユーザーへ通知

---

<a id="architecture"></a>

## 🏗️ アーキテクチャ

React + TypeScript + Vite のフロントエンド、Express 5 のバックエンド（`routes → services → repositories`）、共有型 `@kando/types`、PostgreSQL 18、Nginx 配信の構成です。レイヤーの詳細・セキュリティヘッダー・プロジェクト構成は [docs/dev/architecture.md](docs/dev/architecture.md) を参照してください。

---

<a id="quickstart"></a>

## 🚀 クイックスタート（Docker Compose 推奨）

```bash
AUTH_SECRET=$(openssl rand -hex 32) docker compose up --build
```

`AUTH_SECRET` は必須です。未設定、開発用の `dev-only-secret-change-in-production` のまま、または 32 バイト未満では backend は起動しません。Compose は `NODE_ENV=production` で動き、公開ポートが平文 HTTP のため `COOKIE_SECURE` は既定で `false` です。TLS の前段を置いたら `COOKIE_SECURE=true` にしてください。

起動後:

- フロントエンド: http://localhost:8080
- バックエンド API: Docker ネットワーク内のみ（クライアントPCからは直接アクセスしない）
- ヘルスチェック: http://localhost:8080/api/health

### 初回セットアップ

1. ブラウザで http://localhost:8080 を開く
2. ユーザーが未登録の場合、**初回セットアップ画面**（ユーザー登録）が表示される
3. ユーザー名とパスワード（12 文字以上・UTF-8 で 72 バイト以下）を入力して登録する
4. 登録完了後、自動的にログインされボード画面へ遷移する

2回目以降はログイン画面から既存アカウントでサインインします。登録は最初の 1 人だけです。

- `GET /api/auth/status` が `{ "hasUsers": false }` の間だけ登録画面が出る
- backend に接続できないときは接続エラー画面になり、3 秒ごとに自動で再確認する (起動直後に開いた場合も、起動が済めば登録画面かログイン画面に切り替わる)
- ユーザーが既にいると登録 API は成功しない。ログイン画面に新規登録の導線はない
- セットアップ前から残っている所有者なしの行は、この初回登録だけに割り当てる
- ログアウトすると、その端末・ブラウザのログインだけが期限前でも無効になる。ほかの端末のログインは維持される

### Compose 環境変数

| 変数名              | 既定値                  | 用途                                                                               |
| ------------------- | ----------------------- | ---------------------------------------------------------------------------------- |
| `POSTGRES_USER`     | `kando_user`            | DB ユーザー                                                                        |
| `POSTGRES_PASSWORD` | `kando_password`        | DB パスワード                                                                      |
| `POSTGRES_DB`       | `kanban_db`             | DB 名                                                                              |
| `AUTH_SECRET`       | なし（必須）            | JWT 署名シークレット。開発用の既定値では起動しない                                 |
| `CORS_ORIGIN`       | `http://localhost:8080` | 許可するブラウザオリジン                                                           |
| `COOKIE_SECURE`     | `false`                 | 平文 HTTP のため。TLS の前段を置いたら `true`                                      |
| `TRUST_PROXY`       | `1`                     | 信頼するプロキシの段数。TLS の前段を置いたら `2`（レートリミットの IP 判定に使う） |

例:

```bash
POSTGRES_USER=my_user POSTGRES_PASSWORD=my_pass POSTGRES_DB=my_db AUTH_SECRET=$(openssl rand -hex 32) docker compose up --build
```

---

<a id="local-dev"></a>

## 💻 ローカル開発

Docker Compose・Dev Container・ネイティブの 3 方式で開発できます。前提・環境変数・起動手順は [docs/dev/setup.md](docs/dev/setup.md) を参照してください。

```bash
pnpm run dev   # Windows / Linux / macOS 共通
```

---

<a id="scripts"></a>

## 🧰 開発スクリプト

`pnpm run` / `scripts/` のスクリプト一覧は [docs/dev/setup.md](docs/dev/setup.md#開発スクリプト) を参照してください。

---

<a id="testing"></a>

## 🧪 テスト

```bash
pnpm run test        # 整形チェック・lint・型チェック・単体/ルーターテスト・カバレッジ
pnpm run test:e2e    # Playwright E2E
```

個別実行・E2E の前提は [docs/dev/testing.md](docs/dev/testing.md) を参照してください。

---

<a id="backup"></a>

## 🗄️ DB バックアップ / 復元

手順は [docs/dev/db-backup.md](docs/dev/db-backup.md) を参照してください（復元は破壊的操作です）。

---

<a id="api"></a>

## 🔌 API 概要

エンドポイントの一覧・リクエスト/レスポンス形式・認証の詳細は **[backend/README.md](backend/README.md)** を参照してください。

| ドメイン       | ベースパス                     | 概要                                                             |
| -------------- | ------------------------------ | ---------------------------------------------------------------- |
| ヘルス         | `/api/health`, `/api/liveness` | 死活監視                                                         |
| 認証           | `/api/auth`                    | 登録・ログイン・ログアウト・初回判定                             |
| ボード         | `/api/board`                   | 行単位の階層取得（ページング・`detail` 対応）                    |
| 行             | `/api/rows`                    | 行 CRUD・デフォルト列付き作成                                    |
| カラム         | `/api/columns`                 | カラム CRUD・並び替え                                            |
| タスク         | `/api/tasks`                   | タスク CRUD・スナップショット保存・コピー                        |
| サブタスク     | `/api/subtasks`                | サブタスク CRUD                                                  |
| チェックリスト | `/api/checklist-items`         | チェックリスト項目 CRUD                                          |
| コメント       | `/api/task-comments`           | コメント CRUD                                                    |
| メモ           | `/api/memos`                   | メモ CRUD・タスクリンク（一覧は本文なし、本文は 1 件取得で返す） |

**OpenAPI（機械可読）:** `GET /api/openapi.json` / Swagger UI `GET /api/docs`（Compose 起動時: http://localhost:8080/api/docs）。Swagger UI は unpkg から読み込むため、閲覧にはインターネット接続が必要

横断的な仕様（認証・`revision` による 409・並び順の振り直し・ボディ上限など）は [docs/dev/api.md](docs/dev/api.md) を参照してください。

---

<a id="docs"></a>

## 📘 ドキュメント

| ドキュメント                                         | 内容                                                   |
| ---------------------------------------------------- | ------------------------------------------------------ |
| [docs/dev/setup.md](docs/dev/setup.md)               | ローカル開発・環境変数・開発スクリプト                 |
| [docs/dev/testing.md](docs/dev/testing.md)           | テストの実行方法                                       |
| [docs/dev/architecture.md](docs/dev/architecture.md) | アーキテクチャ・セキュリティヘッダー・プロジェクト構成 |
| [docs/dev/api.md](docs/dev/api.md)                   | API の横断的な仕様                                     |
| [docs/dev/db-backup.md](docs/dev/db-backup.md)       | DB バックアップ / 復元                                 |
| [docs/dev/contributing.md](docs/dev/contributing.md) | Git 運用・開発規約                                     |
| [README.md](README.md)（本ファイル）                 | 概要・機能・クイックスタート                           |
| [backend/README.md](backend/README.md)               | API エンドポイント・環境変数・マイグレーション         |
| [frontend/README.md](frontend/README.md)             | 画面機能・フロントエンド構成・Vite 設定                |
| [packages/types/README.md](packages/types/README.md) | 共有型・Zod スキーマ・OpenAPI 生成                     |
| [CHANGELOG.md](CHANGELOG.md)                         | 変更履歴                                               |

---

## 📄 ライセンス

[MIT](LICENSE) © 2026 GnudMna
