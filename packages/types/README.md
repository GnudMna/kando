# @kando/types

Kando のバックエンド・フロントエンド共有型パッケージです。

## 役割

- ドメイン型（`Row`, `Task`, `Memo` 等）の単一の定義源
- リクエストバリデーション用 Zod スキーマ（`@kando/types/validation`）
- OpenAPI 3.1 仕様の生成元（`@kando/types/openapi`）

バックエンドの `validateBody` / `validateQuery` と OpenAPI ドキュメントは、いずれもこのパッケージのスキーマを参照します。

## エクスポート

| サブパス                  | 内容                                      | 主な利用者                                                                                                                                                       |
| ------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kando/types`            | ドメイン型 + validation の再エクスポート  | frontend, backend                                                                                                                                                |
| `@kando/types/validation` | Zod スキーマ（`createTaskBodySchema` 等） | backend（`middleware/validate`、`routes/auth`）, frontend（スキーマは `LoginScreen`、`AccountDialog`、`UserAdminDialog`。文字数の上限（`limits.ts`）は各入力欄） |
| `@kando/types/openapi`    | OpenAPI ドキュメント生成関数              | backend（`scripts/generate-openapi.ts`）                                                                                                                         |

## ディレクトリ構成

```text
packages/types/
└── src/
    ├── index.ts          # ドメイン型定義
    ├── validation/       # Zod スキーマ（fields, queryFields, schemas, limits, format, boardQueryOpenApi）
    └── openapi/          # OpenAPI 生成（document, paths, components, setup）とスナップショットテスト
```

## ビルド

```bash
pnpm --filter @kando/types run build
```

`dist/` を読むのは本番ビルド (`backend` / `frontend` の `build`、Docker) だけで、それらは実行前にこのビルドを自動で行います。

開発中は `package.json` の `exports` にある `development` 条件で `src/` を直接読むため、共有型を変えてもビルドは不要です。dev サーバー・テストはそのまま変更を拾います。

- Vite / Vitest: `resolve.conditions` (frontend)、`ssr.resolve.conditions` (backend の Vitest)
- tsx: `--conditions=development`

## OpenAPI 仕様の更新手順

1. `src/validation/` または `src/openapi/` のスキーマ・パス定義を変更
2. `pnpm --filter @kando/types run test` でスナップショットの差分を確認し、意図どおりなら `pnpm --filter @kando/types run test -u` で更新 (`src/openapi/__snapshots__/`)
3. `pnpm --filter ./backend run openapi:generate` で `backend/openapi/openapi.json` を再生成（生成物は Git 管理外。`backend` の `build` / `dev` でも自動生成される）
4. `GET /api/openapi.json` および Swagger UI に反映される

## テスト

```bash
pnpm --filter @kando/types run test
pnpm --filter @kando/types run test:coverage
```

## 関連ドキュメント

- [docs/dev/api.md](../../docs/dev/api.md) — API リファレンス・OpenAPI 配信
- [backend/README.md](../../backend/README.md) — バックエンド
- [README.md](../../README.md) — プロジェクト全体
