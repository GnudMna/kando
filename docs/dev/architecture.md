# アーキテクチャ

## 構成

| レイヤー       | 実装                                                                                    |
| -------------- | --------------------------------------------------------------------------------------- |
| フロントエンド | React 19 + TypeScript + Vite + TanStack Query / Virtual                                 |
| バックエンド   | Express 5 + TypeScript（`routes → services → repositories` の 3 層構成）                |
| 共有型         | `@kando/types`（型定義・Zod 4・OpenAPI 生成）                                           |
| DB             | PostgreSQL 18                                                                           |
| 配信           | Nginx（SPA フォールバック対応。`index.html` は `Cache-Control: no-cache` で毎回再検証） |
| テスト         | Vitest（単体・ルーター・実 DB の結合）と Playwright（E2E）                              |

`compose.yaml` では `db`（PostgreSQL）、`backend`（Node.js API）、`frontend`（Nginx で静的 React アプリを配信し、`/api` を backend へ中継）を起動します。外部に公開するのは `frontend` の `8080` 番だけです。frontend コンテナも root ではなく一般ユーザーで動きます。
`backend` コンテナ内では起動時にマイグレーション（`node-pg-migrate` によるバージョン管理。`node dist/migrate.js`）を実行したあと、API サーバーを開始します。サーバーは `exec` で起動して node を PID 1 にしているため、`docker stop` の SIGTERM が届いて graceful shutdown が動きます。backend コンテナは root ではなく `node` ユーザーで動きます。

バックエンドの `validateBody` / `validateQuery`、フロントのログイン・パスワード変更・ユーザー管理のフォーム、OpenAPI 仕様はいずれも `@kando/types/validation` の Zod スキーマを参照します。

ほかのブラウザ・共有相手への変更の反映は、backend の更新系 API が成功したときに Server-Sent Events (`GET /api/events`) で「変わった」ことだけを通知し、フロントエンドが API で取り直す方式です。通知は backend のプロセス内で配るため、backend は 1 台で動かす前提です (詳細は [API リファレンスの変更通知](api.md#変更通知-apievents))。

## セキュリティヘッダー

| 配信元         | 内容                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nginx（SPA）   | `Content-Security-Policy`（スクリプトは `'self'` のみ。外部許可は Google Fonts の CSS / フォントだけ）、`X-Frame-Options`、`X-Content-Type-Options`、`Referrer-Policy`、`Permissions-Policy` |
| Express（API） | `helmet` の既定ヘッダー。Swagger UI が使うインラインスクリプトの許可は `/api/docs` だけに、nonce 付き CSP で限定                                                                             |

フロントエンドで外部のスクリプト・スタイル・フォントを追加する場合は、`frontend/nginx.conf` の CSP も更新してください。

## プロジェクト構成

pnpm workspaces で、ルートと 3 つのパッケージを管理しています。

| パッケージ       | パス              | 役割                             |
| ---------------- | ----------------- | -------------------------------- |
| ルート           | `.`               | 開発スクリプト・E2E・Compose     |
| `kando-backend`  | `backend/`        | Express API・DB マイグレーション |
| `kando-frontend` | `frontend/`       | React SPA                        |
| `@kando/types`   | `packages/types/` | 共有型・Zod・OpenAPI 生成元      |

```text
.
├── backend/              # Express API・DB マイグレーション（詳細は backend/README.md）
│   ├── migrations/       # node-pg-migrate の SQL マイグレーション（履歴は backend/README.md）
│   ├── scripts/          # OpenAPI JSON 生成
│   ├── src/              # routes / services / repositories / middleware ほか
│   └── tests/            # 単体テスト・*.router.test.ts（ルーターテスト）・integration/（実 DB の結合テスト）
├── frontend/             # React SPA（詳細は frontend/README.md）
│   ├── nginx.conf        # 本番配信の設定・CSP
│   └── src/              # api / components / hooks / context / providers ほか
├── packages/
│   └── types/            # @kando/types（共有型・Zod・OpenAPI 生成元。詳細は packages/types/README.md）
├── e2e/                  # Playwright E2E テスト
├── scripts/
│   ├── common/           # dev / test / format / release / E2E 用 DB などの Node.js スクリプトと、.sh / .bat の共通処理
│   ├── linux/            # DB バックアップ・復元（.sh）
│   └── windows/          # DB バックアップ・復元（.bat）
├── docs/
│   ├── dev/              # 開発者向けドキュメント
│   └── user/             # 利用者向けドキュメント（導入・使い方・バックアップ）
├── .claude/              # Claude Code の設定・フック・スキル
├── .devcontainer/        # Dev Container（VS Code / Cursor）
├── .gitea/               # Pull Request テンプレート・マージメッセージのテンプレート
├── .env.example          # 環境変数のテンプレート（開発用の値）
├── .prettierrc.json      # Prettier 設定（.prettierignore で除外を指定）
├── eslint.config.mjs     # ルート直下（e2e / scripts 等）の ESLint 設定
├── playwright.config.mjs
├── compose.yaml
└── package.json          # workspace ルート
```
