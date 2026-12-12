---
name: check
description: kando の品質チェック (lint・型チェック・単体/ルーターテスト) を実行して結果を報告する。変更後の確認、PR 作成前、「テストを回して」「チェックして」と言われたときに使う。
argument-hint: "[all | types | backend | frontend | e2e]"
---

# 品質チェック

引数 `$ARGUMENTS` で範囲を決める。省略時は変更したファイルから範囲を選ぶ。

## 範囲の決め方

1. `git status --short` と `git diff --stat origin/develop...HEAD` で変更したファイルを確かめる
2. 引数がなければ次のように選ぶ
   - `packages/types/` を変えた → `types` に加えて `backend` と `frontend` (共有型の利用側が壊れうる)
   - `backend/` だけ → `backend`
   - `frontend/` だけ → `frontend`
   - 複数にまたがる・ルートの設定を変えた → `all`
   - ドキュメントだけ → チェック不要と報告して終える

## コマンド

| 範囲       | コマンド                                                                                       |
| :--------- | :--------------------------------------------------------------------------------------------- |
| `all`      | `pnpm run test`                                                                                |
| `types`    | `pnpm --filter @kando/types run lint`、`run typecheck`、`run test`、続けて `run build`         |
| `backend`  | `pnpm --filter ./backend run lint`、`run typecheck`、`run test`、`run test:router`             |
| `frontend` | `pnpm --filter ./frontend run lint`、`run typecheck`、`run test`                               |
| `e2e`      | `pnpm run test:e2e`。PostgreSQL が起動していないと失敗する。起動していなければ実行せずに伝える |

- backend / frontend のテストは `@kando/types` の `src/` を直接読むので、先にビルドする必要はない
- 失敗したら原因を調べて修正し、同じコマンドで再実行する。修正の方針が決まらないときは止めて相談する
- テストのスキップ (`.skip`・`--exclude`・カバレッジ閾値の変更など) で通さない
- OpenAPI のスナップショットだけが失敗した場合は差分を確認し、意図した変更なら `pnpm --filter @kando/types run test -u` で更新する

## 報告

結論を先に書く。実行したコマンドごとに成否を並べ、失敗が残っていればそのエラー出力の要点を添える。
