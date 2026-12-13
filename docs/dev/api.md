# API の横断的な仕様

エンドポイントの一覧・リクエスト/レスポンス形式・認証の詳細は [backend/README.md](../../backend/README.md) を参照してください。

- `/api/auth/*` 以外は JWT 認証必須（HttpOnly Cookie または `Authorization: Bearer <token>`）
- リクエストバリデーションは [`@kando/types`](../../packages/types/README.md) の Zod スキーマで統一（リクエストボディ + クエリパラメータ）
- ログイン/登録フォームも同一 Zod スキーマで送信前検証
- `PUT /api/tasks/:id/snapshot` はリクエストの `revision` が現在値と一致するときだけ保存し、不一致は 409 を返す。サブタスク・チェックリスト項目・コメントの個別 API も `revision` を進めるため、古い内容でのスナップショット保存は 409 になる
- `PUT /api/memos/:id` も `revision` を必須とし、現在値と一致するときだけタイトル・本文を更新して `revision` を 1 進める。不一致は 409 を返す。関連タスクの追加・解除では進まない
- タスクとカラムの並び順は対象行をロックしてから採番する。希望位置が衝突するか間隔が潰れているときは、1000 刻みに振り直す。振り直しが起きたときは、タスク作成・タスク移動・カラム作成・カラム移動のレスポンスに `rebalanced`（他アイテムの新しい `position`）が入る
- JSON ボディの上限は 100kb（`/api/memos` のみ 512kb）。不正な JSON は 400、上限超過は 413 を返す
- パスやボディの ID は PostgreSQL の `INTEGER` 上限（2147483647）を超えると 400 になる
