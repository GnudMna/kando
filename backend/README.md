# Kando Backend

Kando のバックエンド API（Express + TypeScript + PostgreSQL）です。

ここには backend の実装構成・環境変数・起動・マイグレーションを書きます。ほかの情報は次を参照してください。

- エンドポイントと API の仕様: [API リファレンス](../docs/dev/api.md) (起動中は Swagger UI `/api/docs` でも確認できる)
- 開発環境の用意: [ローカル開発](../docs/dev/setup.md)
- テストの実行: [テスト](../docs/dev/testing.md)
- リクエスト/レスポンスの型と Zod スキーマ: [`@kando/types`](../packages/types/README.md)

## アーキテクチャ

HTTP ルートは **routes → services → repositories** の 3 層構成です。ルートハンドラは薄く保ち、ビジネスロジックは `services/`、SQL は `repositories/` に集約します。

| 層              | 役割                                           | 例                                         |
| --------------- | ---------------------------------------------- | ------------------------------------------ |
| `routes/`       | HTTP 入出力、ミドルウェア適用                  | `board.ts`, `tasks.ts`                     |
| `services/`     | 所有権チェック、階層組み立て、トランザクション | `boardService.ts`, `tasksService.ts`       |
| `repositories/` | SQL 実行、行の取得・更新                       | `boardRepository.ts`, `tasksRepository.ts` |

横断的な処理:

- **`asyncHandler`**: 非同期ルートの例外を `errorHandler` へ委譲
- **`validateBody` / `validateQuery`**: Zod スキーマによる入力検証（スキーマは `@kando/types/validation`）
- **`authenticate`**: JWT とセッションの検証、`req.userId`・`req.sessionId` の設定

## 環境変数

| 変数名                | 必須     | 説明                                                                                                                                                              | 既定値                                     |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `DATABASE_URL`        | はい     | PostgreSQL 接続文字列                                                                                                                                             | なし                                       |
| `AUTH_SECRET`         | 条件付き | JWT 署名シークレット（`NODE_ENV=production` では必須。開発用プレースホルダと 32 バイト未満は拒否。それ以外では未設定でも起動するが、登録・ログインが 503 になる） | なし                                       |
| `COOKIE_SECURE`       | いいえ   | 認証 Cookie の Secure 属性。`true` / `false`。未指定時は production だけ true                                                                                     | production で true                         |
| `TRUST_PROXY`         | いいえ   | 信頼するリバースプロキシの段数（0 以上の整数）。nginx の前段にプロキシを足したら増やす                                                                            | `1`                                        |
| `PORT`                | いいえ   | API 待ち受けポート（1〜65535 の整数。不正な値では起動しない）                                                                                                     | `3001`                                     |
| `NODE_ENV`            | いいえ   | 実行環境 (`production` で挙動変更)                                                                                                                                | `development`                              |
| `CORS_ORIGIN`         | 条件付き | CORS 許可オリジン（`NODE_ENV=production` では必須、カンマ区切りで複数指定可）                                                                                     | `http://localhost:5173`（production 以外） |
| `SHUTDOWN_TIMEOUT_MS` | いいえ   | Graceful shutdown で接続の終了を待つ上限（ミリ秒、正の整数。不正な値では起動しない）                                                                              | `30000`                                    |
| `E2E_TEST`            | いいえ   | `true` で認証レートリミットを無効化する（E2E 専用。`scripts/common/e2e-server.mjs` が設定）                                                                       | なし                                       |

値の例はルートの `.env.example` を参照してください。変数を追加・変更するときは `.env.example` とこの表をそろえます。

## 起動方法

以下の `pnpm run` は `backend/` で実行します。リポジトリのルートからは `pnpm --filter ./backend run <スクリプト名>` で実行できます。`.env` は自動では読み込まれません ([ローカル開発の環境変数](../docs/dev/setup.md#環境変数))。

### 開発

```bash
pnpm run migrate:dev
pnpm run dev
```

### 本番

```bash
pnpm run build
pnpm run migrate
pnpm run start
```

Docker イメージ（`backend/Dockerfile`）は root ではなく `node` ユーザーで実行します。アプリは実行時にファイルを書き込みません。

コンテナの起動コマンドは `node dist/migrate.js && exec node dist/server.js` です。pnpm 経由にしないのは、`exec` で node を PID 1 にして `docker stop` の SIGTERM を `server.ts` のシャットダウン処理まで届けるためです。

### Graceful shutdown

SIGTERM / SIGINT を受けると新規接続を止め、既存の接続が終わるのを待って DB 接続を閉じます。`SHUTDOWN_TIMEOUT_MS` を過ぎても終わらない場合は、残った接続を破棄して終了コード 1 で強制終了します。

`compose.yaml` の `backend` は、この処理が終わる前に Docker が SIGKILL しないよう `stop_grace_period` を `35s` にしています。`SHUTDOWN_TIMEOUT_MS` は `.env` などで Compose に渡せます。35 秒以上にする場合は、`compose.yaml` の `stop_grace_period` もそれより長くします。

### DB 接続の切断

DB の再起動やネットワーク断でプール内のアイドル接続が切れても、プロセスは落ちません。エラーをログに出して接続を破棄し、次のクエリで再接続します。

## マイグレーション

[node-pg-migrate](https://salsita.github.io/node-pg-migrate/) によるバージョン管理マイグレーションを使用しています。
マイグレーションファイルは `migrations/` ディレクトリに SQL 形式で配置されます。

```bash
# TypeScript を直接実行（開発時）
pnpm run migrate:dev

# ビルド済み dist/migrate.js を実行（本番）
pnpm run migrate

# 新しいマイグレーションファイルを作成
pnpm run migrate:create <migration_name>

# 直前のマイグレーションをロールバック（開発時）
pnpm run migrate:down
```

### マイグレーション履歴

| ファイル                                            | 内容                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `20260101000000_initial_schema.sql`                 | テーブル・インデックス・制約の作成                                                                                                      |
| `20260101000001_seed_data.sql`                      | 初期データ投入・レガシーデータ移行                                                                                                      |
| `20260924140000_user_token_version.sql`             | `users.token_version` を追加（ログアウトで JWT を失効させる。後続の user_sessions で置き換え済み）                                      |
| `20260924150000_task_revision.sql`                  | `tasks.revision` を追加（スナップショット保存の競合検出）                                                                               |
| `20261028000000_search_trgm_indexes.sql`            | `pg_trgm` と検索対象 `content` の GIN インデックスを追加                                                                                |
| `20261115000000_tighten_schema_constraints.sql`     | `columns.row_id`・`tasks.column_id`・`checklist_items.completed` を NOT NULL 化（親のない孤児行は削除）                                 |
| `20261212083832_subtask_due_date_and_completed.sql` | `subtasks.due_date`・`subtasks.completed` を追加                                                                                        |
| `20261213035916_user_sessions.sql`                  | `user_sessions` を追加し `users.token_version` を削除（ログアウトを端末単位にする）                                                     |
| `20261213035931_memo_revision.sql`                  | `memos.revision` を追加（メモ更新の競合検出）                                                                                           |
| `20261213064508_start_date.sql`                     | `tasks.start_date`・`subtasks.start_date` と、開始日 <= 期限日の CHECK 制約を追加                                                       |
| `20261213110034_trim-usernames.sql`                 | `users.username` の前後の空白を除く（JS の trim と同じ範囲。除去後に重複する行は変更しない）                                            |
| `20261213142218_multi-user-sharing.sql`             | `users.is_admin`（既存の最初のユーザーを管理者にする）・`row_members`・ビュー `row_access`・`memos.shared` を追加（複数ユーザーと共有） |
| `20261214000000_username-case-insensitive.sql`      | `lower(username)` の一意インデックスを追加（大文字小文字違いの重複ユーザー名があると失敗するので、先に整理が必要）                      |
| `20261214090000_subtask_position.sql`               | `subtasks.position` を追加（既存は ID 順で採番し、サブタスクを並べ替え可能にする）                                                      |
| `20261216000000_memo-share-permission.sql`          | `memos.shared_permission` を追加（共有相手の権限。共有中のメモは編集可にする）                                                          |
| `20261216010000_row-member-permission.sql`          | `row_members.permission` を追加し、ビュー `row_access` に権限を含める（既存のメンバーは編集可にする）                                   |
| `20261216030000_row-positions.sql`                  | 利用者ごとの行の並び順 `row_positions` を追加                                                                                           |
| `20261216040000_task-comment-author.sql`            | `task_comments.user_id` を追加（コメントの投稿者。既存のコメントは投稿者不明）                                                          |

`20261214000000_username-case-insensitive.sql` は、大文字小文字だけが異なるユーザー名があると失敗する。更新前に次で確認し、該当があればどちらかを削除するか名前を変える。

```sql
SELECT lower(username), count(*) FROM users GROUP BY 1 HAVING count(*) > 1;
```

### レガシー DB からの移行

旧 `migrate.ts`（単一スクリプト方式）で構築済みの DB は、起動時に自動検出されます。
`users` テーブルが存在し `pgmigrations` に記録がない場合、既存マイグレーションを fake モードで履歴登録のみ行い、スキーマ変更は実行しません。
その後 `repairLegacyData()` により、コメント・チェックリストの `position` 修復と XOR 制約の検証を行います。

### 新規マイグレーションの追加手順

1. `pnpm run migrate:create add-new-feature` で SQL ファイルを生成 (名前は英小文字の kebab-case。既存のファイルは書き換えない)
2. `-- Up Migration` / `-- Down Migration` セクションに SQL を記述
3. `pnpm run migrate:dev` で適用を、`pnpm run migrate:down` で巻き戻しを確認
4. 上の [マイグレーション履歴](#マイグレーション履歴) に 1 行追記する

## pnpm scripts

| コマンド                    | 説明                                                    |
| --------------------------- | ------------------------------------------------------- |
| `pnpm run migrate:dev`      | マイグレーションを TypeScript で実行                    |
| `pnpm run migrate`          | ビルド済みマイグレーションを実行                        |
| `pnpm run migrate:create`   | 新しい SQL マイグレーションファイルを作成               |
| `pnpm run migrate:down`     | 直前のマイグレーションをロールバック                    |
| `pnpm run dev`              | 開発サーバー起動（`tsx watch src/server.ts`）           |
| `pnpm run build`            | TypeScript ビルド + OpenAPI JSON 生成 (`dist/` 生成)    |
| `pnpm run openapi:generate` | `backend/openapi/openapi.json` を再生成                 |
| `pnpm run start`            | 本番サーバー起動 (`dist/server.js`)                     |
| `pnpm run lint`             | ESLint 実行                                             |
| `pnpm run lint:fix`         | ESLint 自動修正                                         |
| `pnpm run format`           | Prettier 整形                                           |
| `pnpm run typecheck`        | TypeScript 型チェック                                   |
| `pnpm run test`             | 単体テストとルーターテストを実行                        |
| `pnpm run test:router`      | ルーターテストだけを実行（DB モック）                   |
| `pnpm run test:integration` | 結合テスト実行（実際の PostgreSQL。専用 DB を作り直す） |
| `pnpm run test:coverage`    | カバレッジ付きテスト実行                                |
| `pnpm run test:watch`       | Vitest watch                                            |

## ディレクトリ構成

```text
backend/
├── migrations/   # バージョン管理された SQL マイグレーション
├── openapi/      # ビルド時生成の OpenAPI JSON（`openapi:generate`）
├── scripts/      # OpenAPI 生成スクリプト等
├── tests/        # Vitest テスト（services / middleware / router。integration/ は実 DB の結合テスト）
├── src/
│   ├── middleware/   # asyncHandler, authenticate, requireAdmin, validateBody/validateQuery, jsonBody, errorHandler, requestLogger, publishChanges
│   ├── repositories/ # DB アクセス層
│   │   ├── boardRepository.ts
│   │   ├── rowsRepository.ts, columnsRepository.ts, tasksRepository.ts
│   │   ├── memosRepository.ts, subtasksRepository.ts
│   │   ├── checklistItemsRepository.ts, taskCommentsRepository.ts
│   │   ├── usersRepository.ts          # ユーザー・パスワード・セッション
│   │   ├── collaboratorsRepository.ts  # 変更通知の宛先 (変更された行のメンバー)
│   │   ├── ownershipRepository.ts      # タスク・メモのアクセス確認
│   │   └── rowAccess.ts                # 行の権限で絞り込む SQL の条件
│   ├── routes/       # HTTP ルーティング（薄いハンドラ）
│   ├── services/     # ビジネスロジック
│   │   ├── boardService.ts
│   │   ├── rowsService.ts, columnsService.ts, tasksService.ts
│   │   ├── memosService.ts, subtasksService.ts
│   │   ├── checklistItemsService.ts, taskCommentsService.ts
│   │   ├── usersService.ts             # パスワード変更・ユーザー管理
│   │   ├── rowPermission.ts            # 権限不足 (403) と対象なし (404) の区別
│   │   └── commentPermission.ts        # コメントの編集・削除の可否
│   ├── utils/        # groupMap（汎用ヘルパー）、positionSlot（並び順の採番と振り直し）
│   ├── authToken.ts      # JWT の署名・検証（セッション ID を含む）
│   ├── changeEvents.ts   # 変更通知 (SSE) の購読者と配信
│   ├── db.ts             # DB 接続と接続待機
│   ├── errors.ts         # HTTP ステータス付きエラー
│   ├── express.d.ts      # `req.userId` などの型の追加
│   ├── migrate.ts        # マイグレーション実行エントリーポイント
│   ├── password.ts       # パスワードのハッシュ化・照合（@node-rs/bcrypt。スレッドプールで実行）
│   ├── productionEnv.ts  # 本番環境変数の検査、Cookie / プロキシ設定の解決
│   ├── rateLimits.ts     # レートリミット設定
│   ├── server.ts         # Express エントリーポイント
│   ├── sessionCleanup.ts # 期限切れセッションの定期削除（起動時と 1 時間ごと）
│   ├── transaction.ts    # `withTransaction`（専用接続で BEGIN / COMMIT / ROLLBACK）
│   └── types.ts          # @kando/types の再エクスポート
├── tsconfig.json         # 型チェック用（scripts・設定ファイルを含む）
└── tsconfig.build.json   # ビルド用（src のみ、出力は dist/）
```

## 関連ドキュメント

- [README.md](../README.md) — プロジェクト全体
- [packages/types/README.md](../packages/types/README.md) — 共有型・Zod・OpenAPI 生成
- [frontend/README.md](../frontend/README.md) — フロントエンド
