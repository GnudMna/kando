# DB バックアップ / 復元

## バックアップ

```bash
# Linux / macOS
./scripts/linux/db-backup.sh
```

```powershell
# Windows
scripts\windows\db-backup.bat
```

## 復元（破壊的操作）

```bash
# Linux / macOS
./scripts/linux/db-restore.sh backups/kanban_db-YYYYMMDD-HHMMSS.sql
```

```powershell
# Windows
scripts\windows\db-restore.bat backups\kanban_db-YYYYMMDD-HHMMSS.sql
```

補足:

- 復元時は既存 `public` スキーマを削除して再作成します。
- Linux 版は `--yes` を付与すると確認プロンプトを省略できます。
