# テスト

## 全体チェック

```bash
# Linux / macOS
pnpm run test
# または
./scripts/linux/test.sh
```

```powershell
# Windows
pnpm run test:win
# または
scripts\windows\test.bat
```

## 個別実行

```bash
# 共有型パッケージ（Zod スキーマ・OpenAPI 生成元）
pnpm --filter @kando/types run test
pnpm --filter @kando/types run test:coverage

# backend（単体テスト: services / middleware 等）
pnpm --filter ./backend run test
# backend（ルーターテスト: DB モックで HTTP 結合を検証）
pnpm --filter ./backend run test:router
pnpm --filter ./backend run test:coverage

# frontend
pnpm --filter ./frontend run test
pnpm --filter ./frontend run test:coverage
```

## E2E テスト（Playwright）

```bash
pnpm run test:e2e:install   # 初回のみ
pnpm run test:e2e
```

- Playwright は `scripts/linux/e2e-server.sh` でマイグレーション後に backend（`:3001`）と frontend（`:5173`）を起動してからテストする。PostgreSQL は事前に起動しておく
- `e2e-server.sh` の `DATABASE_URL` 既定値は Dev Container の `db` ホストを指す。ホストから実行するときは `DATABASE_URL` を指定する
- E2E 実行時は `E2E_TEST=true` が設定され、認証レートリミットが無効になる

## CI 用チェック

```bash
pnpm run test:ci
```
