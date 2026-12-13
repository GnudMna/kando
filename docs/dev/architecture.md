# アーキテクチャ

## 構成

| レイヤー       | 実装                                                                                    |
| -------------- | --------------------------------------------------------------------------------------- |
| フロントエンド | React 19 + TypeScript + Vite + TanStack Query / Virtual                                 |
| バックエンド   | Express 5 + TypeScript（`routes → services → repositories` の 3 層構成）                |
| 共有型         | `@kando/types`（型定義・Zod 4・OpenAPI 生成）                                           |
| DB             | PostgreSQL 18                                                                           |
| 配信           | Nginx（SPA フォールバック対応。`index.html` は `Cache-Control: no-cache` で毎回再検証） |
| テスト         | Vitest（単体・ルーター）と Playwright（E2E）                                            |

`compose.yaml` では `db`（PostgreSQL）、`backend`（Node.js API）、`frontend`（Nginx で静的Reactアプリ配信）を起動します。
`backend` コンテナ内では起動時にマイグレーション（`node-pg-migrate` によるバージョン管理。`node dist/migrate.js`）を実行したあと、API サーバーを開始します。サーバーは `exec` で起動して node を PID 1 にしているため、`docker stop` の SIGTERM が届いて graceful shutdown が動きます。backend コンテナは root ではなく `node` ユーザーで動きます。

バックエンドの `validateBody` / `validateQuery`、フロントのログインフォーム、OpenAPI 仕様はいずれも `@kando/types/validation` の Zod スキーマを参照します。

## セキュリティヘッダー

| 配信元         | 内容                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nginx（SPA）   | `Content-Security-Policy`（スクリプトは `'self'` のみ。外部許可は Google Fonts の CSS / フォントだけ）、`X-Frame-Options`、`X-Content-Type-Options`、`Referrer-Policy`、`Permissions-Policy` |
| Express（API） | `helmet` の既定ヘッダー。Swagger UI が使う unpkg とインラインスクリプトの許可は `/api/docs` だけに、nonce 付き CSP で限定                                                                    |

フロントエンドで外部のスクリプト・スタイル・フォントを追加する場合は、`frontend/nginx.conf` の CSP も更新してください。

## プロジェクト構成

pnpm workspace で 3 パッケージを管理しています。

| パッケージ       | パス              | 役割                             |
| ---------------- | ----------------- | -------------------------------- |
| ルート           | `.`               | 開発スクリプト・E2E・Compose     |
| `kando-backend`  | `backend/`        | Express API・DB マイグレーション |
| `kando-frontend` | `frontend/`       | React SPA                        |
| `@kando/types`   | `packages/types/` | 共有型・Zod・OpenAPI 生成元      |

```text
.
├── backend/              # Express API
│   ├── migrations/       # node-pg-migrate（初期スキーマ、token_version（後に user_sessions へ置き換え）、task.revision、検索用 pg_trgm インデックス、NOT NULL 制約の追加、サブタスクの期限と完了状態、端末単位のセッション user_sessions、memo.revision、タスク・サブタスクの開始日と開始日 <= 期限日の CHECK 制約）
│   ├── openapi/          # 生成済み OpenAPI JSON
│   ├── scripts/          # OpenAPI JSON 生成など
│   ├── tests/
│   └── src/
│       ├── middleware/   # 認証・asyncHandler・validateBody/validateQuery・エラー処理
│       ├── repositories/ # DB アクセス層（board, rows, columns, tasks, memos 等）
│       ├── routes/       # HTTP ルーター（薄いハンドラ）
│       ├── services/     # ビジネスロジック（board, rows, columns, tasks, memos 等）
│       ├── utils/        # groupMap・positionSlot（並び順の採番と振り直し）
│       ├── authToken.ts  # JWT 署名（セッション ID を含む）
│       ├── errors.ts     # HTTP ステータス付きエラー（404 / 409 等）
│       ├── migrate.ts
│       ├── productionEnv.ts  # 本番の AUTH_SECRET / CORS / Cookie / プロキシ設定
│       ├── rateLimits.ts     # レートリミット設定
│       ├── server.ts
│       └── transaction.ts    # withTransaction（BEGIN / COMMIT / ROLLBACK）
├── frontend/             # React + Vite
│   ├── public/
│   └── src/
│       ├── api/          # ドメイン別 API クライアント・QueryClient
│       ├── components/   # kanban/, list/, gantt/, taskEdit/（各画面の親コンポーネントも各ディレクトリ内）, LoginScreen, MemoPanel 等
│       ├── context/      # OperationError・ナビゲーションの Context と hook
│       ├── hooks/        # useBoard/, useTaskEditForm 等
│       ├── providers/    # QueryProvider・OperationErrorProvider・AppNavigationProvider
│       ├── test/
│       ├── types/
│       └── utils/
├── packages/
│   └── types/            # @kando/types（共有型・Zod・OpenAPI）
│       └── src/
│           ├── openapi/
│           └── validation/   # schemas, fields, queryFields
├── .devcontainer/        # Dev Container（VS Code / Cursor）
├── docs/dev/             # 開発者向けドキュメント
├── e2e/                  # Playwright E2E テスト
├── scripts/              # dev / test / format / release / db-backup（linux・windows）
├── .env.example
├── .editorconfig
├── .prettierrc.json      # Prettier 設定（.prettierignore で除外を指定）
├── eslint.config.mjs     # ルート直下（e2e / scripts 等）の ESLint 設定
├── compose.yaml
└── package.json          # workspace ルート
```
