# API リファレンス

backend (`/api`) のエンドポイントと、エンドポイントをまたぐ仕様です。リクエスト・レスポンスの正確な形は OpenAPI 仕様 (Swagger UI) を正とし、ここには OpenAPI だけでは分からない挙動を書きます。backend の実装構成は [backend/README.md](../../backend/README.md) を参照してください。

## OpenAPI 仕様

Zod バリデーションスキーマ（`@kando/types/validation`）からビルド時に生成した OpenAPI 3.1 仕様を配信しています。

| 形式 | URL                     | 説明                                |
| ---- | ----------------------- | ----------------------------------- |
| JSON | `GET /api/openapi.json` | OpenAPI 3.1 仕様（機械可読）        |
| HTML | `GET /api/docs`         | Swagger UI による対話的ドキュメント |

- 仕様のソース: [`packages/types/src/openapi/`](../../packages/types/src/openapi/)（生成手順は [packages/types/README.md](../../packages/types/README.md) 参照）
- リクエストボディ・クエリパラメータは Zod スキーマと同期（単一の真実の源）
- 認証方式: HttpOnly Cookie（`token`）を優先、`Authorization: Bearer <JWT>` にフォールバック
- `GET /api/docs` の Swagger UI は unpkg から配信されるため、閲覧にはインターネット接続が必要。このページだけ、unpkg とインラインスクリプトを許可する nonce 付き CSP を返す。それ以外の API は `helmet` の既定 CSP のまま

Docker Compose 起動時:

- http://localhost:8080/api/openapi.json
- http://localhost:8080/api/docs

## 共通仕様

- 認証が要らないのは `/api/health`・`/api/liveness`・`/api/auth/*`・`/api/openapi.json`・`/api/docs` だけ。それ以外は JWT 認証が必須 ([認証](#認証))
- リクエストボディとクエリパラメータは [`@kando/types`](../../packages/types/README.md) の Zod スキーマで検証し、違反は 400 を返す
- 共有とアクセス権: ボードのデータ (行とその配下のカラム・タスク・サブタスク・チェックリスト・コメント) は、行の所有者と共有メンバーが読み書きできる。行の名前変更・削除とメンバーの管理は所有者だけ ([行の共有](#行の共有))。アクセスできない対象は 404、見えるが権限のない操作は 403 を返す
- ほかのブラウザへの反映: 更新が成功すると、同じユーザーと、行を共有しているユーザーの接続へ [変更通知](#変更通知-apievents) を送る
- 同時更新の検出: タスク (スナップショット保存) とメモは `revision` を持ち、古い `revision` での更新は 409 を返す ([スナップショット保存](#タスクのスナップショット保存)・[メモ](#メモ-apimemos))
- JSON ボディの上限は 100kb。`/api/memos` はメモ本文（最大 50,000 文字）を収めるため 512kb、`POST /api/tasks` と `PUT /api/tasks/:id/snapshot` はコメント・サブタスクを全件送るため 2mb
- 不正な JSON は 400、ボディの上限超過は 413 を返す
- パス・ボディ・クエリの ID は PostgreSQL の `INTEGER` 上限（2147483647）以下でなければ 400 になる
- タスクとカラムの並び順は対象行をロックしてから採番する。希望位置が衝突するか間隔が潰れたときは並び全体を 1000 刻みに振り直し、`POST /api/tasks`・`PUT /api/tasks/:id/move`・`PUT /api/columns/:id/move`・`POST /api/columns` のレスポンスに `rebalanced: [{ id, position }]` を含める。振り直しがなければ `rebalanced` は含まれない

## ヘルスチェック

| メソッド | パス            | 説明                         |
| -------- | --------------- | ---------------------------- |
| `GET`    | `/api/health`   | DB 接続を含むヘルスチェック  |
| `GET`    | `/api/liveness` | アプリが応答可能かを確認する |

## 認証

| メソッド | パス                 | 説明                                                                                           |
| -------- | -------------------- | ---------------------------------------------------------------------------------------------- |
| `GET`    | `/api/auth/status`   | ユーザー登録済みかどうかを返す（認証不要）                                                     |
| `POST`   | `/api/auth/register` | 初回ユーザー登録・JWT 発行（パスワード 12 文字以上・UTF-8 で 72 バイト以下。登録済みなら 403） |
| `POST`   | `/api/auth/login`    | ログイン・JWT 発行                                                                             |
| `POST`   | `/api/auth/logout`   | ログアウト（この端末のセッションを削除し、Cookie を削除）                                      |
| `GET`    | `/api/auth/me`       | ログイン中のユーザー（`id`・`username`・`is_admin`）。要認証                                   |
| `PUT`    | `/api/auth/password` | 自分のパスワード変更（`current_password`・`new_password`）。要認証                             |

補足:

- `/api/auth/login`・`/api/auth/register`・`/api/auth/password` には認証レートリミットが適用される（IP ごとに、失敗したリクエストが 15 分間に 10 回まで。成功したリクエストは数えない）。`/api/auth/status` は対象外
- 全 API には IP ごとに 15 分間 3000 リクエストの共通レートリミットが適用される
- 前段に TLS 用プロキシを置く場合は `TRUST_PROXY=2` にする。段数が足りないと全ユーザーがプロキシの IP 1 つにまとまり、1 人の失敗で全員がロックアウトされる
- 発行された JWT は HttpOnly Cookie（`token`）に保存される。API クライアント向けには `Authorization: Bearer <token>` ヘッダーも利用可能（有効期限 7 日）
- 初回起動時は `GET /api/auth/status` が `{ "hasUsers": false }` を返し、フロントエンドは登録画面を表示する。初回に登録したユーザーは管理者になる。ユーザーが既にいる場合、登録は 403 になり、2 人目以降は管理者が [ユーザー管理](#ユーザー管理-apiadminusers) で作る
- `PUT /api/auth/password` は現在のパスワードが違えば 400 を返す。変更するとほかの端末のセッションは削除され、リクエストした端末はログインしたまま残る
- JWT にはセッション ID（`jti`）が入り、`user_sessions` の行と対応する。ログアウトはその 1 行だけを削除するため、ほかの端末のログインは維持される。行がない・期限切れ・`jti` のないトークンは 401 になる
- パスワードの上限を文字数ではなくバイト数で検証するのは、bcrypt が先頭 72 バイトしか使わず、それ以降を黙って切り捨てるため
- ログインはユーザーが存在しない場合も bcrypt の比較を実行し、応答時間からユーザー名の有無が判別されないようにする。比較用のダミーハッシュは、実際の cost（12）で起動時に生成する

## ボード取得

| メソッド | パス              | 説明                                                                                                              |
| -------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/board`      | 行単位で階層構造を返却                                                                                            |
| `GET`    | `/api/board/rows` | 全行の目次 (`id`・`title`・`position`・`user_id`・`owner_username`・`member_count`・`column_count`・`task_count`) |

フロントエンドは最初に `/api/board/rows` の目次と先頭 20 行の中身を取得し、ほかの行は画面に表示される範囲 (前後 5 行の先読みを含む) だけ `row_ids` で取得します。目次は行テーブルと件数の集計だけを読むため、行が多くても軽く済みます。

`GET /api/board` のクエリパラメータ（任意、`boardQuerySchema` で検証）:

- `row_id`: 正の整数
- `row_ids`: カンマ区切りの正の整数（最大 100 件、重複は除く）。指定した行のうち、本人が所有する行と共有された行だけを返す。存在しない行は結果に含まれない
- `limit`: `1` 〜 `100`
- `offset`: `0` 以上の整数
- `detail`: `summary`（既定）または `full`
  - `summary`: 子要素は件数のみ返し、表示時に `GET /api/tasks/:id` で遅延読み込み。未完了サブタスクのうち最も早い期限を `subtask_due_date` で返す。ガントチャート用に、サブタスクの `id` / `content` / `start_date` / `due_date` / `completed` だけを `subtask_schedule` で返す（`subtasks` は空のまま）
  - `full`: サブタスク・チェックリスト・コメントをすべて含めて返却
- `q`: 検索文字列（最大 200 文字）。タスク本文・サブタスク・チェックリスト・コメントを `ILIKE` で部分一致検索し、一致タスクのみを返却（`pg_trgm` の GIN インデックスを使用）

対象は本人が所有する行と共有された行です。行には所有者の `user_id`・`owner_username` と、所有者を除く共有メンバーの人数 `member_count` が付きます (行の作成・タイトル更新のレスポンスも同じ)。

行は `position`、同値なら `id` の昇順で返します。`position` が重複していても順序が確定するため、`limit` / `offset` によるページングが安定します。

## 行 (`/api/rows`)

| メソッド | パス                             | 説明                                         |
| -------- | -------------------------------- | -------------------------------------------- |
| `POST`   | `/api/rows`                      | 行を作成                                     |
| `POST`   | `/api/rows/with-default-columns` | 行 + デフォルト3列を作成                     |
| `PUT`    | `/api/rows/:id`                  | 行タイトル更新（所有者のみ）                 |
| `DELETE` | `/api/rows/:id`                  | 行削除（配下は CASCADE。所有者のみ）         |
| `GET`    | `/api/rows/:id/members`          | 所有者と共有メンバーを取得                   |
| `POST`   | `/api/rows/:id/members`          | 共有メンバーを追加（`username`。所有者のみ） |
| `DELETE` | `/api/rows/:id/members/:userId`  | 共有メンバーを外す                           |

### 行の共有

- 行の所有者は `rows.user_id`、共有メンバーは `row_members` に持つ。アクセスの判定は、両者をまとめたビュー `row_access (row_id, user_id)` で `r.id IN (SELECT row_id FROM row_access WHERE user_id = $n)` と書く
- メンバーは行の中身 (カラム・タスク・サブタスク・チェックリスト・コメント) を所有者と同じく作成・更新・削除できる。行タイトルの更新・行の削除・メンバーの追加は所有者だけで、メンバーが行うと 403
- `POST /api/rows/:id/members` は存在しないユーザー名なら 404、所有者自身なら 409。すでにメンバーなら何もしない
- `DELETE /api/rows/:id/members/:userId` は、所有者なら誰でも外せる。メンバーは自分だけを外せ (共有から抜ける)、ほかのメンバーを外すと 403。メンバーでないユーザーは 404
- 共有相手の選択には `GET /api/users`（全ユーザーの `id`・`username`。認証済みなら誰でも取得できる）を使う

## ユーザー管理 (`/api/admin/users`)

管理者だけが使える。管理者でなければ 403。権限は毎回 DB で確かめるため、管理者から外した直後から拒否される。

| メソッド | パス                            | 説明                                                           |
| -------- | ------------------------------- | -------------------------------------------------------------- |
| `GET`    | `/api/admin/users`              | 全ユーザー（`id`・`username`・`is_admin`・`created_at`）       |
| `POST`   | `/api/admin/users`              | ユーザー作成（`username`・`password`・`is_admin`。重複は 409） |
| `PUT`    | `/api/admin/users/:id/password` | パスワード再設定                                               |
| `PUT`    | `/api/admin/users/:id/admin`    | 管理者権限の付与・解除（`is_admin`）                           |
| `DELETE` | `/api/admin/users/:id`          | ユーザー削除                                                   |

- パスワードを再設定すると、対象ユーザーのセッションはすべて削除される (管理者が自分を再設定した場合は、リクエストした端末だけ残る)
- 最後の管理者から権限を外すと 409。権限の変更とユーザーの削除は、どちらも最初に管理者の行を id 順にすべてロックして直列化する。そのうえで、実行者がまだ管理者であることをトランザクション内で確かめる (権限の確認からロックまでの間に外された場合は 403)。同時に互いを外す・削除しても、管理者はいなくならない
- 削除するユーザーが所有していた行は、操作した管理者の所有に移る (共有メンバーのデータを消さないため)。メモ・セッション・共有メンバーとしての参加は削除される。自分自身は削除できない (400)

## カラム (`/api/columns`)

| メソッド | パス                    | 説明                               |
| -------- | ----------------------- | ---------------------------------- |
| `POST`   | `/api/columns`          | カラム作成                         |
| `PUT`    | `/api/columns/:id`      | カラムタイトル更新                 |
| `PUT`    | `/api/columns/:id/move` | カラム並び順更新                   |
| `DELETE` | `/api/columns/:id`      | カラム削除（配下タスクは CASCADE） |

## タスク (`/api/tasks`)

| メソッド | パス                      | 説明                                         |
| -------- | ------------------------- | -------------------------------------------- |
| `GET`    | `/api/tasks/:id`          | タスク詳細を取得                             |
| `POST`   | `/api/tasks`              | タスク作成（子要素も同時に作成可）           |
| `PUT`    | `/api/tasks/:id`          | タスク本文・開始日・期限・完了状態を部分更新 |
| `PUT`    | `/api/tasks/:id/snapshot` | タスク詳細を一括保存                         |
| `PUT`    | `/api/tasks/:id/move`     | 所属カラム・並び順更新                       |
| `POST`   | `/api/tasks/:id/copy`     | タスクを複製（配下データ含む）               |
| `DELETE` | `/api/tasks/:id`          | タスク削除（配下は CASCADE）                 |

補足:

- `PUT /api/tasks/:id` のボディは `content` / `start_date` / `due_date` / `completed` のいずれか 1 つ以上を指定
- `start_date`（開始日）と `due_date`（期限）は `YYYY-MM-DD` 形式（`null` で解除可）
- 開始日は期限以前でなければならない。両方を送ったときは入力検証で、片方だけを更新して逆転する場合は DB の CHECK 制約で 400 を返す（タスク・サブタスク共通）
- `POST /api/tasks` に `completed` / `checklists` / `subtasks` / `comments` を指定すると、タスクと子要素を単一トランザクションで作成する。子要素の形式はスナップショット保存と同じだが、すべて新規作成のため `id` は指定できない
- `position` は小数も受け付ける（DB は `FLOAT`）

## サブタスク (`/api/subtasks`)

| メソッド | パス                | 説明                                           |
| -------- | ------------------- | ---------------------------------------------- |
| `POST`   | `/api/subtasks`     | サブタスク作成                                 |
| `PUT`    | `/api/subtasks/:id` | サブタスクの本文・開始日・期限・完了状態の更新 |
| `DELETE` | `/api/subtasks/:id` | サブタスク削除（配下チェックリストは CASCADE） |

- `start_date` / `due_date` は `YYYY-MM-DD` 形式の文字列か `null`（未設定）。`completed` は boolean で、作成時に省略すると `false`
- `PUT` は `content` / `start_date` / `due_date` / `completed` のいずれか 1 つ以上が必須で、指定した項目だけを更新する。`start_date: null` / `due_date: null` で解除する

## チェックリスト (`/api/checklist-items`)

| メソッド | パス                       | 説明                           |
| -------- | -------------------------- | ------------------------------ |
| `POST`   | `/api/checklist-items`     | チェックリスト項目作成         |
| `PUT`    | `/api/checklist-items/:id` | 項目本文・完了状態・並び順更新 |
| `DELETE` | `/api/checklist-items/:id` | 項目削除                       |

補足:

- `task_id` と `subtask_id` は **どちらか一方のみ** 指定可能

## コメント (`/api/task-comments`)

| メソッド | パス                     | 説明                     |
| -------- | ------------------------ | ------------------------ |
| `POST`   | `/api/task-comments`     | コメント作成             |
| `PUT`    | `/api/task-comments/:id` | コメント本文・並び順更新 |
| `DELETE` | `/api/task-comments/:id` | コメント削除             |

## メモ (`/api/memos`)

| メソッド | パス                           | 説明                                                                 |
| -------- | ------------------------------ | -------------------------------------------------------------------- |
| `GET`    | `/api/memos`                   | メモ一覧（自分のメモと共有されたメモ。紐付くタスクを含む・本文なし） |
| `GET`    | `/api/memos/:id`               | メモ 1 件（本文付き）                                                |
| `POST`   | `/api/memos`                   | メモ作成                                                             |
| `PUT`    | `/api/memos/:id`               | メモタイトル・本文更新（`revision` 必須）                            |
| `DELETE` | `/api/memos/:id`               | メモ削除（204。作成者のみ）                                          |
| `PUT`    | `/api/memos/:id/shared`        | 共有設定（`shared`。作成者のみ）                                     |
| `POST`   | `/api/memos/:id/tasks`         | タスクをメモにリンク（作成者のみ）                                   |
| `DELETE` | `/api/memos/:id/tasks/:taskId` | タスクとメモのリンク解除（作成者のみ）                               |

- `PUT /api/memos/:id` はリクエストの `revision` が現在値と一致するときだけタイトル・本文を更新し、`revision` を 1 進める。不一致は 409 を返す
- 関連タスクの追加・解除と共有設定の変更では `revision` は進まない
- `shared` が `true` のメモは、紐付いたタスクの行にアクセスできるユーザー (所有者・共有メンバー) も取得・更新できる。削除・共有設定・関連タスクの変更は作成者だけで、共有先のユーザーが行うと 403
- メモの `tasks` には、取得したユーザーがアクセスできる行のタスクだけが入る。`owner_username` は作成者のユーザー名

## 変更通知 (`/api/events`)

| メソッド | パス          | 説明                                            |
| -------- | ------------- | ----------------------------------------------- |
| `GET`    | `/api/events` | データ変更の通知を受け取る (Server-Sent Events) |

同じユーザーが複数のブラウザで開いているときや、行を共有しているほかのユーザーが更新したときに、画面へ反映するために使います。

- 更新系 API (`/api/memos` と、`/api/rows`・`/api/columns`・`/api/tasks`・`/api/subtasks`・`/api/checklist-items`・`/api/task-comments`・`/api/admin/users`) の `POST`・`PUT`・`DELETE` が 2xx で終わると、同じユーザーのすべての接続と、変更された行を共有しているユーザーの接続へ `change` イベントを送る。共有から外したユーザーと、削除した行のメンバーにも送る
- 通知先は変更された行のメンバー (所有者・共有メンバー) に絞る。パスの ID から求めた行のメンバーは処理前に、作成先・移動先などボディの ID から求めた行のメンバーは処理後に調べる。メモの変更は、メモの所有者と、共有メモに紐付いたタスクの行のメンバーへ送る。行を特定できない `/api/admin/users` は、行を共有している全員へ送る。操作したユーザー以外の接続がないときは、メンバーを DB に問い合わせない
- data は `{ "scope": "board" | "memos", "origin": string | null }`。`scope` はメモの更新なら `memos`、それ以外は `board`
- `origin` は更新リクエストの `X-Client-Id` ヘッダーの値 (英数字とハイフンで 64 文字まで。それ以外は `null`)。フロントエンドはタブごとの ID を更新リクエストに付け、自分の変更の通知を無視する
- 通知は「何かが変わった」ことだけを伝え、変更内容は含まない。受け取ったクライアントは API で取り直す。フロントエンドは `board` なら行の目次を取り直して取得済みの行を古いものとし、表示範囲の行だけ中身を取り直す (表示範囲外の行はスクロールで表示されたときに取り直す)
- 25 秒ごとにコメント行 (`: ping`) を送って接続を保つ。そのたびにセッションを確かめ、ログアウト・期限切れなら接続を閉じる
- 1 ユーザーあたりの同時接続は 20 本まで。超えると 429 を返す
- 通知はバックエンドのプロセス内で配るため、backend を複数台に増やす構成では台をまたいで届かない

## タスクのスナップショット保存

`PUT /api/tasks/:id/snapshot` は、編集モーダル全体を 1 回で保存するための API です。
タスク本体、サブタスク、チェックリスト、コメントを単一トランザクションで同期します。

フロントエンドは `detail=summary` で取得したタスクを編集する際、保存前に `GET /api/tasks/:id` で詳細を読み込みます。詳細未取得のまま保存すると、チェックリスト等が意図せず削除されるため、クライアント側でも読み込み完了を待ってからリクエストします。

`revision` には取得時のタスクの値を入れます。サーバーの現在値と一致したときだけ保存し、`revision` を 1 進めます。一致しなければ別の更新が先に入っているため 409 を返します。`PUT /api/tasks/:id` など他の更新でも `revision` は進むので、クライアントは更新レスポンスの `revision` をキャッシュへ反映する必要があります。

サブタスク・チェックリスト項目・コメントの個別 API（`/api/subtasks`、`/api/checklist-items`、`/api/task-comments` の作成・更新・削除）も、親タスクを `FOR UPDATE` でロックしたうえで同じトランザクション内で `revision` を 1 進めます。これらのレスポンスは子要素だけで `revision` を含まないため、クライアントは `GET /api/tasks/:id` でタスクを取り直して `revision` を更新します。

`id` を持つ子要素は更新、`id` のない子要素は新規作成、リクエストに含まれない既存の子要素は削除されます。並び順は配列の順になります。そのタスクに属さない `id` を指定すると 400 を返します。タスク・サブタスクの `start_date` とサブタスクの `due_date` を省略すると未設定、`completed` を省略すると未完了として保存します。

リクエスト例:

```json
{
  "revision": 3,
  "content": "タスク本文",
  "start_date": "2026-11-20",
  "due_date": "2026-12-01",
  "completed": false,
  "checklists": [{ "id": 21, "content": "項目", "completed": false }],
  "subtasks": [
    {
      "id": 11,
      "content": "サブタスク",
      "start_date": "2026-11-25",
      "due_date": "2026-11-30",
      "completed": false,
      "checklists": [{ "content": "新規サブ項目", "completed": false }]
    }
  ],
  "comments": [{ "content": "新しいコメント" }]
}
```
