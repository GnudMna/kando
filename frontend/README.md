# Kando Frontend

Kando のフロントエンド（React + TypeScript + Vite）です。

ここにはフロントエンドの実装上の決まりを書きます。画面の操作は利用者向けの [使い方](../docs/user/usage.md)、開発環境の用意 (環境変数・Vite のプロキシ) は [ローカル開発](../docs/dev/setup.md)、テストの実行は [テスト](../docs/dev/testing.md) を参照してください。

## 主な構成

- サーバーの状態は TanStack Query で管理する (`src/api/queryClient.ts`)。API クライアントはドメイン別に `src/api/` に置く
- 認証トークンは HttpOnly Cookie で、JavaScript からは扱わない
- 入力検証はログイン/登録・パスワード変更・ユーザー管理のフォームで `@kando/types/validation` の Zod スキーマを使う
- 行の権限 (`view` / `comment` / `edit`) による操作の出し分けは `RowPermissionContext` (`useCanEditRow`) で行う。可否の判定はサーバーが行う
- ボードは全行の目次 (`GET /api/board/rows`) と先頭 20 行の中身を取得し、ほかの行は TanStack Virtual の表示範囲 (前後 5 行の先読みを含む) だけ `GET /api/board?row_ids=` で取得する (`useBoardFetch`・`useVirtualRows`)。中身を取得していない行は `RowPlaceholder` で表示する。行は `detail=summary` で取り、タスクの詳細はカードの表示時に `GET /api/tasks/:id` で遅延読み込みする

## タスク編集

- 新規タスクは下書きとしてモーダルを開き、「保存して閉じる」で子要素ごと `POST /api/tasks` 1 回で作成する。途中で失敗しても一部だけ保存されたタスクは残らない
- 既存タスクの保存は `PUT /api/tasks/:id/snapshot`。サマリー状態のタスクは詳細の読み込みが終わるまで保存させない (読み込み前に送るとチェックリストなどが消えるため)
- 409 を受けたら「最新を読み込んで再適用」で最新のタスクを取り直し、編集内容を載せ直す
- 未保存の変更があるときは、閉じる・別のタスクへ切り替える前に破棄を確認し、タブを閉じる・再読み込みでは `beforeunload` で離脱確認を出す。「追加」や「保存」を押していない入力欄の文字も未保存に数える
- 関連メモの追加・解除はモーダル内の選択状態だけを更新し、保存時にサーバー上の状態との差分を反映する。紐付けの失敗はタスクが保存済みのため通知のみ

## メモ帳

- 一覧は本文を含まないため、選択したメモの本文を `GET /api/memos/:id` で取得し、取得が終わってから編集・自動保存を有効にする
- 保存リクエストは直列化する。保存中にメモを切り替えても保存済みの状態は崩れない
- 自動保存に失敗するとメモ名と理由を表示し、未保存のまま残して再送できる
- 未保存の入力は `pagehide` で `keepalive` 付きで送信する。`beforeunload` は警告専用で、保存失敗の通知中、またはボディが `keepalive` の上限 (64KB。余裕を見て 60KB で判定) を超えて送れないときは、ブラウザの離脱確認を出す
- ログアウトの前に、保存待ちの入力を送って完了を待つ (`src/api/pendingSaves.ts`)。セッションが消えたあとの保存は 401 になるため。保存できなければ破棄してよいか確認する

## 入力とダイアログ

- Enter での確定と Escape での取り消しは、`src/utils/keyboard.ts` の `isSubmitEnter` / `isCancelEscape` で判定する。`e.key` だけを見ると、日本語入力の変換を確定・取り消すキーでも動いてしまう
- 枠外のクリックで閉じるダイアログは `useOverlayDismiss` を使う (`DialogShell` と `ConfirmDialog` は対応済み)。`onClick` だけで判定すると、文字を選択しながら枠外でボタンを離したときに閉じてしまう
- 行・ステータスの追加フォームは `useInlineAdd` を使う。応答待ちの間の再送信を無視し、失敗したときは入力を残す

## サーバーとのキャッシュ同期

楽観的更新のあと、サーバーが確定させた値を TanStack Query のキャッシュへ戻します。

- タスクの更新レスポンス（完了トグル等）は子要素を含まないため、既存タスクにマージして `revision` を取り込む。取り込まないと、次のスナップショット保存が 409 になる
- カード上のチェックリスト操作は個別 API で保存され、サーバーが親タスクの `revision` を進める。レスポンスは項目だけなので、反映後に `GET /api/tasks/:id` でタスクを取り直して `revision` だけを取り込む（タスク全体は置き換えず、連続操作の結果を巻き戻さない。`revision` は大きい方を採る）
- `TaskCard` のチェック切り替えなど連続しうる更新は、クリック時点のタスクから新しい状態を組み立てず、応答到着時点の最新タスクに差分だけを適用する（`patchTask(taskId, updater)`）。素早い連続操作で後着の応答が先行する更新を上書きしないため
- 遅延読み込みは詳細が必要な間（`needsLoad`）だけ `onLoaded` を呼ぶ。編集済みのタスクを、無効化されたクエリのキャッシュ（編集前の詳細）で上書きしないため
- メモ一覧のキャッシュは `useMemosQuery`（TanStack Query の `memos.list`）に一本化している。メモパネルでの削除は編集モーダルの選択肢にも反映される
- タスク作成・タスク移動・カラム作成・カラム移動のレスポンスに `rebalanced` があれば、該当アイテムの `position` だけを差し替える（表示順は変えない）
- タスクの更新・削除はボード（`board.list`）と検索結果（`board.search`）の両方のキャッシュに反映する。コピー・新規作成時は検索キャッシュを無効化して取り直す
- ボードのキャッシュ (`BoardCache`) は全行を目次の順に持ち、`pending` で取り直しが必要な行 (`unloaded`: 未取得 / `stale`: ほかのブラウザの変更で古い可能性がある) を管理する。行の取得はこのタブの更新が進行中の間は待ち、取得中に更新が始まったら結果を捨てて取り直す (楽観的更新を古い内容で上書きしないため)。進行中の更新は React Query の mutation と、API クライアントを通る更新系リクエスト (カードの完了切り替えや編集画面の保存など mutation を通らないものを含む) で判定する (`src/api/localWrites.ts`)
- ほかのブラウザの変更通知 (`useRealtimeSync`) では行の目次だけを取り直して取得済みの行を `stale` にし、中身は表示範囲の行だけ取り直す。取り直しは 2 秒に 1 回までにまとめる (API のレートリミットは同じユーザーのブラウザ・タブで共有するため)。`stale` の行は revision が同じタスクの読み込み済みの子要素を引き継ぐ
- 統計の列数・タスク数は、未取得の行について目次の件数で数える
- 行を追加したときは、このタブで追加した行 (`lastAddedRowId`) にだけスクロールする。ほかのブラウザで増えた行ではスクロールしない
- ログアウトの成功時と 401 受信時は TanStack Query のキャッシュを破棄する

## エラー表示

| 種別             | 実装                                      | 表示箇所                                                                            |
| ---------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| 認証エラー       | `useAuth` の `error`                      | ログイン/登録画面。ログアウト失敗はヘッダー下の `ErrorBanner`（ログイン状態は維持） |
| 操作エラー       | `OperationErrorProvider` の `reportError` | ヘッダー下の `ErrorBanner`                                                          |
| タスク編集エラー | `useTaskEditForm` の `saveError`          | 編集モーダル内                                                                      |
| レンダリング例外 | `ErrorBoundary`                           | フォールバック UI                                                                   |

ボード操作・タスク編集・遅延読み込み等の API 失敗は `reportError(message, err)` で共通バナーに集約します。`useOperationError` フックから `reportError` / `clearError` を利用します。

## 本番ビルド

```bash
pnpm run build
pnpm run preview
```

Docker では Nginx が静的ファイルを配信し、`frontend/nginx.conf` で `Content-Security-Policy` を付けます。スクリプトは同一オリジン（`'self'`）のみ、外部に許可しているのは Google Fonts の CSS / フォントだけです。`style-src` の `'unsafe-inline'` は `@hello-pangea/dnd` が `<style>` を動的に挿入するために必要です。外部のスクリプト・スタイル・フォントを追加するときは、この CSP も更新してください。なお `vite dev` / `vite preview` では CSP は付きません。

`index.html` には `Cache-Control: no-cache` を付け、毎回再検証させます（未変更なら 304）。キャッシュされた古い `index.html` が、デプロイで消えたハッシュ付きアセットを参照し続けないためです。

## 環境変数

| 変数名         | 説明                        | 既定値 |
| -------------- | --------------------------- | ------ |
| `VITE_API_URL` | バックエンド API ベース URL | `/api` |

Vite は `frontend/.env` (`.env.local` も可) を読みます。渡し方は [ローカル開発の環境変数](../docs/dev/setup.md#環境変数) を参照してください。

## ローカル保存される設定

認証トークンは HttpOnly Cookie で管理し、JavaScript からは操作しません。

| キー                  | 内容                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `kando-theme`         | テーマ（`light` / `dark`）。未保存なら OS 設定に追従                                                                                  |
| `kando-due-soon-days` | 期限間近と判定する日数（`0`〜`30`）                                                                                                   |
| `kando-gantt-period`  | ガントチャートの表示期間（JSON。`all` / `month` / `quarter` / `half`、または `custom` と開始日・終了日）。壊れた値は `all` として扱う |
| `kando-list-sort`     | リスト表示の並び順（JSON。`key` は `title` / `status` / `due`、`direction` は `asc` / `desc`）。壊れた値は `status` の昇順として扱う  |

## pnpm scripts

| コマンド                 | 説明                             |
| ------------------------ | -------------------------------- |
| `pnpm run dev`           | 開発サーバー起動                 |
| `pnpm run build`         | 本番ビルド                       |
| `pnpm run preview`       | ビルド成果物確認                 |
| `pnpm run lint`          | ESLint 実行                      |
| `pnpm run lint:fix`      | ESLint 自動修正                  |
| `pnpm run format`        | Prettier 整形                    |
| `pnpm run typecheck`     | TypeScript 型チェック (`tsc -b`) |
| `pnpm run test`          | Vitest 実行                      |
| `pnpm run test:coverage` | カバレッジ付きテスト実行         |
| `pnpm run test:watch`    | Vitest watch                     |

## テスト方針（抜粋）

- UI テストは可能な限り `getByRole` + アクセシブル名を使用
- アイコンボタンには `aria-label` を付与して操作対象を明確化
- 期限表示・検索ロジックは `utils` のユニットテストで検証
- ログイン画面の Zod バリデーション、`OperationErrorProvider`、タスク編集フォームの詳細読み込み待ちをテストで検証

## ディレクトリ構成

```text
frontend/
└── src/
    ├── api/          # API クライアント（ドメイン別モジュール + バレルエクスポート）
    │   ├── client.ts       # 共有 fetch クライアント（Cookie 認証）
    │   ├── clientId.ts     # タブごとの ID（`X-Client-Id`。自分の変更通知を無視する）
    │   ├── localWrites.ts  # このタブで進行中の更新系リクエストの追跡
    │   ├── pendingSaves.ts # 自動保存の未送信・未完了分の追跡（ログアウト前に保存し終える）
    │   ├── index.ts        # 公開 API のバレルエクスポート
    │   ├── queryClient.ts  # アプリ共有の QueryClient
    │   ├── queryKeys.ts    # TanStack Query のキー
    │   ├── auth.ts, board.ts, rows.ts, columns.ts, tasks.ts, ...
    │   ├── memos.ts
    │   └── users.ts        # ログイン中のユーザー・パスワード変更・ユーザー管理
    ├── components/   # 画面コンポーネント
    │   ├── ErrorBanner.tsx     # 共通操作エラーバナー
    │   ├── LoginScreen.tsx     # ログイン/登録（Zod 検証）
    │   ├── ServerUnavailableScreen.tsx  # backend に接続できない間の接続エラー画面
    │   ├── TaskEditModal.tsx, MemoPanel.tsx, ...
    │   ├── DialogShell.tsx     # 見出しと閉じるボタンを持つモーダルの枠
    │   ├── account/            # アカウント (パスワード変更)・ユーザー管理ダイアログ
    │   ├── kanban/             # KanbanBoard とかんばん UI サブコンポーネント (行の共有ダイアログを含む)
    │   ├── gantt/              # GanttView とガントチャート UI サブコンポーネント
    │   ├── list/               # ListView と一覧 UI サブコンポーネント
    │   └── taskEdit/           # 編集モーダルのサブタスク・チェックリスト・メモリンク
    ├── hooks/        # 状態管理フック
    │   ├── useAuth.ts
    │   ├── useBoard/           # ボード操作（行・列・タスク・検索を分割）
    │   ├── useKanbanBoardState.tsx  # かんばん画面の状態（編集モーダルの開閉・下書きタスク等）
    │   ├── useMemos.ts         # メモ一覧クエリ・ミューテーション（メモのキャッシュはここに一本化）
    │   ├── useTaskEditForm.ts  # 編集モーダル（詳細読み込み + スナップショット保存）
    │   ├── useLazyTaskDetails.ts
    │   ├── useVirtualRows.ts   # 行の仮想スクロールと表示範囲の行の取得
    │   ├── useRealtimeSync.ts  # 変更通知 (SSE) の受信とキャッシュの取り直し
    │   ├── useTaskReload.ts    # 編集モーダルを開いたまま最新のタスクを取り直す
    │   ├── useDraggable.ts     # 編集モーダル・メモ帳のドラッグ移動
    │   ├── useInlineAdd.ts     # 行・ステータスの追加フォームの入力値と送信状態
    │   ├── useOverlayDismiss.ts  # 枠外のクリックでダイアログを閉じる
    │   ├── useKanbanTouchSensor.ts  # タッチ操作でのドラッグ
    │   └── useGanttDateChange.ts, useGanttScrollSync.ts  # ガントのドラッグでの日付変更・横スクロールの同期
    ├── context/      # Context 定義と、それを読む hook（操作エラー・画面遷移・ログイン中のユーザー・行の権限・行の並べ替え）
    ├── providers/    # Provider コンポーネント（OperationError / AppNavigation / Query）
    ├── styles/       # 機能ごとの CSS（`src/index.css` から読み込む。読み込み順が優先順位）
    ├── test/         # ユニットテスト
    ├── types/        # 型定義
    └── utils/        # 日付/検索/リストの並べ替え/キー入力の判定/operationError/所有者の判定 等の純粋関数
```

## 関連ドキュメント

- [README.md](../README.md) — プロジェクト全体
- [backend/README.md](../backend/README.md) — バックエンド
- [docs/dev/api.md](../docs/dev/api.md) — API リファレンス
- [packages/types/README.md](../packages/types/README.md) — 共有型定義
