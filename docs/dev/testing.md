# テスト

## 全体チェック

```bash
# Linux / macOS
npm run test
# または
./scripts/linux/test.sh
```

```powershell
# Windows
npm run test:win
# または
scripts\windows\test.bat
```

## 個別実行

```bash
# 共有型パッケージ（Zod スキーマ・OpenAPI 生成元）
npm --workspace @kando/types run test
npm --workspace @kando/types run test:coverage

# backend（単体テスト: services / middleware 等）
npm --workspace backend run test
# backend（ルーターテスト: DB モックで HTTP 結合を検証）
npm --workspace backend run test:router
npm --workspace backend run test:coverage

# frontend
npm --workspace frontend run test
npm --workspace frontend run test:coverage
```

## E2E テスト（Playwright）

```bash
npm run test:e2e:install   # 初回のみ
npm run test:e2e
```

- Playwright は `scripts/linux/e2e-server.sh` でマイグレーション後に backend（`:3001`）と frontend（`:5173`）を起動してからテストする。PostgreSQL は事前に起動しておく
- `e2e-server.sh` の `DATABASE_URL` 既定値は Dev Container の `db` ホストを指す。ホストから実行するときは `DATABASE_URL` を指定する
- E2E 実行時は `E2E_TEST=true` が設定され、認証レートリミットが無効になる

## CI 用チェック

```bash
npm run test:ci
```
