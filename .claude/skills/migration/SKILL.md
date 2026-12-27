---
name: migration
description: kando の DB スキーマ変更用に node-pg-migrate の SQL マイグレーションを追加する。テーブル・カラム・インデックス・制約の追加や変更が必要なときに使う。
argument-hint: "<kebab-case の名前 (例: add-task-due-date)>"
---

# マイグレーションの追加

マイグレーションは `backend/migrations/` の SQL ファイルで、`node-pg-migrate` が UTC タイムスタンプ順に適用する。

## 手順

1. 既存のマイグレーション (`backend/migrations/*.sql`) を読み、現在のスキーマを把握する。既存のファイルは書き換えない
2. ファイルを作る

   ```bash
   pnpm --filter ./backend run migrate:create $ARGUMENTS
   ```

   名前は英小文字の kebab-case。`<UTC タイムスタンプ>_<名前>.sql` ができる

3. `-- Up Migration` と `-- Down Migration` の両方を書く
   - Down は Up を逆順に打ち消す
   - NOT NULL 化や制約の追加の前に、違反する既存データの扱い (削除・既定値の埋め込み) を書き、その理由をコメントに残す
   - 既存データを消す・書き換える処理は、内容をユーザーに確認してから入れる
4. スキーマに合わせて利用側を更新する
   - `backend/src/repositories/` の SQL
   - `packages/types/src/` の型と Zod スキーマ (API の入出力が変わる場合)
   - テストの fixture やモック (`backend/tests/`)
5. `backend/README.md` の「マイグレーション履歴」の表に今回のファイルと内容を 1 行足す。テーブルや関連が変わるなら `docs/dev/architecture.md` の「データモデル」も更新する。利用者に影響するなら `CHANGELOG.md` の `Unreleased` にも追記する
6. 確認する
   - DB が起動していれば `pnpm --filter ./backend run migrate:dev` で適用し、`pnpm --filter ./backend run migrate:down` で戻せることも確かめてから再適用する。DB がなければ未確認であることを報告する
   - `/check backend` (共有型を変えたら `/check types`) を実行する
