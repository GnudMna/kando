# DB バックアップ / 復元

Docker Compose で起動している Kando のデータを、SQL ファイルとしてバックアップ・復元する手順です。どちらも `db` サービスが起動している必要があります (`docker compose up -d db`)。

DB ユーザー名・DB 名 (`POSTGRES_USER` / `POSTGRES_DB`) は `db` コンテナに渡された値を使うため、`.env` で変えていても追加の設定は要りません。

## バックアップ

```bash
# Linux / macOS
./scripts/linux/db-backup.sh
```

```powershell
# Windows
scripts\windows\db-backup.bat
```

リポジトリ直下の `backups/` に `kanban_db-YYYYMMDD-HHMMSS.sql` が作られます。失敗した場合、途中まで書かれたファイルは削除されます。

更新の前や定期的にバックアップを取り、`backups/` は別の場所にも保管してください。

## 復元 (破壊的操作)

> [!WARNING]
> 復元すると、現在のデータはすべて削除されてバックアップの内容に置き換わります。必要なら先に現在の状態をバックアップしてください。

```bash
# Linux / macOS
./scripts/linux/db-restore.sh backups/kanban_db-YYYYMMDD-HHMMSS.sql
```

```powershell
# Windows
scripts\windows\db-restore.bat backups\kanban_db-YYYYMMDD-HHMMSS.sql
```

- 実行すると確認を求められます。Linux / macOS は `YES`、Windows は `Y` を入力すると続行します
- 既存の `public` スキーマを削除して作り直してから、バックアップを流し込みます
- 2 つ目の引数に `--yes` を付けると確認を省略できます

復元後は、ブラウザで開いている画面を再読み込みしてください。
