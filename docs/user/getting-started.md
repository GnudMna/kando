# 導入ガイド

Docker Compose で Kando を起動し、最初のユーザーを登録するまでの手順です。開発環境の構築は [開発者向けのローカル開発](../dev/setup.md) を参照してください。

## 必要なもの

- Docker と Docker Compose (v2 の `docker compose` コマンド)
- 署名用シークレットの生成に使う `openssl` (Windows の PowerShell で作る場合や、別の方法で 32 バイト以上のランダムな値を用意できる場合は不要)

## 起動

リポジトリのルートで実行します。

1. `AUTH_SECRET` を生成し、ルートの `.env` に保存する (初回だけ。既存の `.env` は上書きされるので、ある場合は 1 行書き足す)

   ```bash
   # Linux / macOS
   echo "AUTH_SECRET=$(openssl rand -hex 32)" > .env
   ```

   ```powershell
   # Windows (PowerShell)
   $b = New-Object byte[] 32
   [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
   "AUTH_SECRET=" + -join ($b | ForEach-Object { $_.ToString("x2") }) | Set-Content -Encoding ascii .env
   ```

2. 起動する

   ```bash
   docker compose up --build -d
   ```

`AUTH_SECRET` はログイン状態 (JWT) の署名に使うシークレットで、必須です。未設定では `docker compose up` が失敗し、開発用の `dev-only-secret-change-in-production` のまま、または 32 バイト未満では backend が起動しません。

`.env` は Compose が自動で読み込みます。ほかの設定を変えるときも、[設定](#設定-環境変数) の変数を必要なものだけ書き足します。`.env.example` は開発用のテンプレートです。そのままコピーすると `AUTH_SECRET` や `CORS_ORIGIN` が開発用の値になるため、Compose では使わないでください。

> [!IMPORTANT]
> `AUTH_SECRET` を変えると、それまでのログインはすべて無効になります。一度決めた値は保管し、再起動のたびに作り直さないでください。

起動後のアクセス先:

| 用途                          | URL                              |
| ----------------------------- | -------------------------------- |
| 画面                          | http://localhost:8080            |
| ヘルスチェック                | http://localhost:8080/api/health |
| API ドキュメント (Swagger UI) | http://localhost:8080/api/docs   |

backend の API は Docker ネットワーク内だけで待ち受け、ブラウザからは frontend (Nginx) の `/api` 経由で届きます。Swagger UI も backend が配信するため、閲覧にインターネット接続は不要です。

## 初回セットアップ

1. ブラウザで http://localhost:8080 を開く
2. ユーザーが未登録なら **初回セットアップ画面** (ユーザー登録) が表示される
3. ユーザー名とパスワード (12 文字以上・UTF-8 で 72 バイト以下) を入力して登録する
4. 登録が済むと自動でログインし、ボード画面に移る。最初に登録したユーザーは管理者になる

2 回目以降はログイン画面からサインインします。

- 画面から登録できるのは最初の 1 人だけです。ユーザーがいる状態では登録画面は出ず、ログイン画面に新規登録の導線もありません。2 人目以降は管理者がヘッダーの「ユーザー管理」から追加します ([使い方のユーザーと共有](usage.md#ユーザーと共有))
- 以前のバージョンから更新した場合は、既存のユーザーのうち最初に作られたユーザーが管理者になります
- 起動直後など backend に接続できない間は接続エラー画面になり、3 秒ごとに自動で再確認します。起動が済めば登録画面かログイン画面に切り替わります
- ログインの有効期限は 7 日です。期限の半分(3.5 日)を切ってから使うと 7 日後へ延長されるため、定期的に使っていれば再ログインは要りません(ただしログインから 30 日たつと再ログインが必要です)。1 人が同時にログインできる端末は 10 台までで、超えると古いものからログアウトされます。ログアウトすると、その端末・ブラウザのログインだけが期限前でも無効になり、ほかの端末のログインは維持されます

## 設定 (環境変数)

| 変数名                | 既定値                  | 用途                                                                                                           |
| --------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`         | なし (必須)             | JWT 署名シークレット。32 バイト以上。開発用の既定値では起動しない                                              |
| `POSTGRES_USER`       | `kando_user`            | DB ユーザー                                                                                                    |
| `POSTGRES_PASSWORD`   | `kando_password`        | DB パスワード                                                                                                  |
| `POSTGRES_DB`         | `kanban_db`             | DB 名                                                                                                          |
| `CORS_ORIGIN`         | `http://localhost:8080` | 許可するブラウザのオリジン (CORS)。公開する URL に合わせる (カンマ区切りで複数指定可)                          |
| `COOKIE_SECURE`       | `false`                 | 公開ポートが平文 HTTP のため。TLS の前段を置いたら `true`                                                      |
| `TRUST_PROXY`         | `1`                     | 信頼するプロキシの段数。TLS の前段を置いたら `2` (レートリミットの IP 判定に使う)                              |
| `SHUTDOWN_TIMEOUT_MS` | `30000`                 | 停止時に処理中の接続を待つ上限 (ミリ秒)。35000 以上にする場合は `compose.yaml` の `stop_grace_period` も延ばす |

`.env` の例:

```ini
AUTH_SECRET=<生成した値>
POSTGRES_USER=my_user
POSTGRES_PASSWORD=my_pass
POSTGRES_DB=my_db
```

変更は `docker compose up -d` で反映されます。

`POSTGRES_*` は DB を最初に作るときにだけ反映されます。作成後に変えると backend が DB に接続できなくなるので、変える場合は [バックアップ](backup.md) を取ってから DB を作り直してください。

### HTTPS で公開する

Compose が公開する `8080` 番ポートは平文 HTTP です。社内ネットワーク外など盗聴のおそれがある場所で使うときは、前段に TLS を終端するリバースプロキシを置き、次のように設定します。

- `COOKIE_SECURE=true` (ログインの Cookie を HTTPS でだけ送る)
- `TRUST_PROXY=2` (前段のプロキシ + frontend の Nginx の 2 段)
- `CORS_ORIGIN` を公開する URL (例: `https://kando.example.com`) にする

前段のプロキシ側では、次の点も確認してください。

- 大きなタスクを保存できるよう、リクエストボディの上限を 2MB 以上にする (Nginx の既定は 1MB。`client_max_body_size 2m;`)
- ほかの利用者の変更がすぐに反映されるよう、`/api/events` の応答をバッファリングしない (Nginx なら `proxy_buffering off;`)。この接続には 25 秒ごとに通信があるため、無通信のタイムアウトは 25 秒より長くする

HSTS (`Strict-Transport-Security`) は frontend の Nginx では付けません。平文 HTTP の応答に付けても無効で、TLS を終端する前段のプロキシ側で付けてください。

## 停止・更新

```bash
docker compose stop            # 停止 (コンテナを残す)
docker compose start           # 停止したコンテナを再開
docker compose down            # 停止してコンテナを削除 (データは残る)
```

データはリポジトリ直下の `pgdata/` に保存されます。`docker compose down` でもデータは消えませんが、`pgdata/` を削除するとすべてのデータが失われます。

新しいバージョンに更新するときは、先に [バックアップ](backup.md) を取ってから次を実行します。DB のマイグレーションは backend の起動時に自動で適用されます。

```bash
git pull
docker compose up --build -d
```

`AUTH_SECRET` を `.env` に保存していない場合は、前回の起動時と同じ値を渡してください。

変更内容と更新時の注意 (再ログインが必要になる変更など) は [CHANGELOG.md](../../CHANGELOG.md) を確認してください。

## うまく動かないとき

| 症状                                                                | 対処                                                                                                                                                                      |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `required variable AUTH_SECRET is missing a value` と出て起動しない | ルートの `.env` に `AUTH_SECRET` がない。[起動](#起動) の手順で保存する                                                                                                   |
| 画面が接続エラーのまま切り替わらない                                | `docker compose ps` で backend が `healthy` か確認し、`docker compose logs backend` で原因を見る。`AUTH_SECRET` が短い・開発用の値のままだと起動時に `FATAL` が出て止まる |
| `8080` 番ポートが使用中で起動しない                                 | `compose.yaml` の `frontend` の `ports` を `"<空いているポート>:8080"` に変え、`CORS_ORIGIN` もその URL に合わせる                                                        |
| ログインに失敗し続け、正しい値でも入れない                          | ログイン・登録・パスワード変更は、失敗が続くと 15 分間拒否される (同じユーザー名と IP の組で 10 回、同じ IP 全体で 30 回など)。15 分待ってから再度試す                    |
| ログインしてもすぐログイン画面に戻る                                | `COOKIE_SECURE=true` のときは HTTPS で開いた場合だけログインが保たれる。`http://` で開いていないか確認する                                                                |

パスワードを忘れた場合は、管理者に「ユーザー管理」から再設定してもらってください。管理者が 1 人しかいない場合、その管理者のパスワードを再設定する手段はないため、管理者を 2 人以上にしておくか、パスワードを安全な場所に控えておいてください。
