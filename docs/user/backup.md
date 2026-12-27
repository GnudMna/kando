# DB バックアップ / 復元

Docker Compose で起動している Kando のデータを、SQL ファイルとしてバックアップ・復元する手順です。どちらも `db` サービスが起動している必要があります (`docker compose up -d db`)。

DB ユーザー名・DB 名 (`POSTGRES_USER` / `POSTGRES_DB`) は `db` コンテナに渡された値を使うため、`.env` で変えていても追加の設定は要りません。

## バックアップ

```bash
# Linux / macOS
bash scripts/linux/db-backup.sh
```

```powershell
# Windows
scripts\windows\db-backup.bat
```

リポジトリ直下の `backups/` に `kanban_db-YYYYMMDD-HHMMSS.sql` が作られます。失敗した場合、途中まで書かれたファイルは削除されます。

更新の前や定期的にバックアップを取り、`backups/` は別の場所にも保管してください。

## 復元 (破壊的操作)

> [!WARNING]
> 復元すると、現在のデータはすべて削除されてバックアップの内容に置き換わります。

```bash
# Linux / macOS
bash scripts/linux/db-restore.sh backups/kanban_db-YYYYMMDD-HHMMSS.sql
```

```powershell
# Windows
scripts\windows\db-restore.bat backups\kanban_db-YYYYMMDD-HHMMSS.sql
```

- 実行すると確認を求められます。Linux / macOS は `YES`、Windows は `Y` を入力すると続行します
- バックアップが最後まで書かれているかを確認します。途中で切れたファイルや `pg_dump` の SQL でないファイルは、何も変更せずに中止します
- `backend` サービスが起動していれば停止し、終了時に起動し直します
- 復元の直前に、現在の状態を `backups/` へ自動でバックアップします。失敗した場合は復元しません
- DB が壊れていてバックアップできない場合は、`--skip-backup` を付けると自動バックアップを省いて復元します。現在のデータは残りません
- `public` スキーマの作り直しとバックアップの流し込みは 1 つのトランザクションで行います。SQL のエラーで失敗すると、DB は復元前のまま残ります。コンテナとの接続が切れて失敗した場合は、復元が完了していることがあるため、データを確認してください
- スクリプトを途中で強制終了した場合は、`backend` が停止したままになることがあります。`docker compose start backend` で起動してください
- Compose を使わずに起動した backend (`pnpm run dev` など) は停止しません。先に終了してください
- ファイル名の後ろに `--yes` を付けると確認を省略できます

復元後は、ブラウザで開いている画面を再読み込みしてください。
