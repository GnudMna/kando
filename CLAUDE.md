# kando

カンバン形式のタスク管理アプリ。構成は `backend/` (API)・`frontend/` (UI)・`packages/types/` (共有型)・`e2e/` (Playwright) の pnpm workspaces。開発規約は [docs/dev/contributing.md](docs/dev/contributing.md)、構成は [docs/dev/architecture.md](docs/dev/architecture.md)、テストは [docs/dev/testing.md](docs/dev/testing.md) を参照する。

## コマンド

| 目的              | コマンド                                                                                                                                              |
| :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| lint / 型チェック | `pnpm run lint` / `pnpm run typecheck`                                                                                                                |
| 品質チェック一式  | `pnpm run test`。整形チェック・lint・型チェック・単体・ルーターテスト・カバレッジ。E2E は含まない                                                     |
| 個別のテスト      | `pnpm --filter <backend\|frontend\|@kando/types> run test`。backend のルーターテストは `run test:router`、実 DB の結合テストは `run test:integration` |
| 整形              | `pnpm run format` で整形、`pnpm run format:check` でずれを検出 (Claude Code の編集後は hook が対象ファイルだけ Prettier で整形する)                   |
| E2E               | `pnpm run test:e2e`。PostgreSQL の起動が前提。専用 DB `kanban_db_e2e` を毎回作り直す                                                                  |

作業の確認は `/check`、マイグレーションの追加は `/migration` を使う (`.claude/skills/`)。

## 構成上の決まり

- backend は `routes → services → repositories` の 3 層。ルートは HTTP 入出力とミドルウェアだけ、ロジックと所有権チェック・トランザクションは `services/`、SQL は `repositories/` に置く
- 入力検証の Zod スキーマは `packages/types/src/validation/` にあり、backend の `validateBody` / `validateQuery`・frontend・OpenAPI が共有する。API の入出力を変えるときはまずここを変える
- テストの置き場所: backend は `backend/tests/` (`*.router.test.ts` がルーターテスト、`integration/` が実 DB の結合テスト、それ以外が単体テスト)、frontend は `frontend/src/test/`、共有型はソースと同じ階層の `*.test.ts`

## 間違えやすい点

- `@kando/types` の `exports` には `development` 条件があり、型チェック・テスト・dev サーバーは `src/` を直接読む (Vite / Vitest は `resolve.conditions`・`ssr.resolve.conditions`、tsx は `--conditions=development`)。共有型を変えてもビルドは要らない。本番ビルドと Docker だけが `dist/` を読むので、`pnpm --filter @kando/types run build` はそこでだけ使う。新しい実行経路 (スクリプトなど) を足すときは `development` 条件を渡す
- OpenAPI 仕様は `@kando/types` から生成する。パスやスキーマを変えたら `packages/types/src/openapi/__snapshots__/` のスナップショットが変わるので、差分を確認したうえで `pnpm --filter @kando/types run test -u` で更新する。`backend/openapi/openapi.json` は生成物で Git 管理外
- DB スキーマは既存のマイグレーションを書き換えず、新しいファイルを追加する。追加したら `backend/README.md` のマイグレーション履歴に 1 行足す
- フロントエンドで外部のスクリプト・スタイル・フォントを追加するときは `frontend/nginx.conf` の CSP も更新する
- `scripts/windows/*.bat` (DB バックアップ・復元) と `scripts/common/*.bat` は ASCII のみで書く (日本語を入れない)。cmd は UTF-8 の bat を `chcp 65001` でも誤読し、コメントや echo の一部をコマンドとして実行する。改行は CRLF (`.gitattributes` で保証)
- 環境変数を追加・変更するときは `.env.example` と `backend/README.md` の表をそろえる。Compose で渡す変数なら `docs/user/getting-started.md` の表も更新する
- API のエンドポイントや挙動を変えたら `docs/dev/api.md` を更新する。画面の操作が変わったら利用者向けの `docs/user/usage.md` も更新する
- 利用者に影響する変更は `CHANGELOG.md` の `[Unreleased]` に同じコミットで追記する (書き方は [docs/dev/contributing.md の CHANGELOG](docs/dev/contributing.md#changelog))
- `.env` は読まない・変更しない (`.claude/settings.json` で拒否している)。値の確認が要るときは `.env.example` を見る

## Git

ブランチ名 (prefix の一覧)・コミットメッセージ・CHANGELOG の追記・PR の書き方は [docs/dev/contributing.md の Git 運用](docs/dev/contributing.md#git-運用) に従う。ここには作業時に間違えやすい点だけを置く。

- ブランチは `develop` を checkout / pull せず、`git fetch origin develop` のうえ `origin/develop` から切る (`git switch -c <prefix>/<kebab-case> origin/develop`)。グローバルの「develop で `git pull`」より、このリポジトリではこちらを優先する
- worktree の自動命名ブランチ (`GnudMna/...`) は、最初のコミットの前に `git branch -m` で規約の名前へ改める。新機能・既存機能の変更の prefix は `feat` ではなく `feature`
- リモートは Gitea (`origin`) と GitHub (`github`) の 2 つ。PR は Gitea の `develop` 向けに作る。`gh` は使えない
- フックのスキップ (`--no-verify`) は指示がない限り使わない
