/**
 * 共有 API 型パッケージ
 * - バックエンド・フロントエンドの両方で同じ型を参照するための共通定義
 */

export * from "./validation/index.js";

/** 行に対する権限 (`view`: 閲覧のみ、`comment`: コメントの投稿も可、`edit`: 編集可) */
export type RowPermission =
  (typeof import("./validation/index.js").ROW_PERMISSIONS)[number];

/** DB の `rows` テーブルに対応する行レコード。 */
export interface DbRow {
  /** 行の一意 ID */
  id: number;
  /** 行タイトル */
  title: string;
  /** 表示順を表す浮動小数点値 */
  position: number;
  /** 所有者のユーザー ID。初回セットアップ前に作られた行は `null` */
  user_id: number | null;
}

/** 行の所有者名と共有の状態。行を返す API はすべてこれを含む。 */
export interface RowSharing {
  /** 所有者のユーザー名。所有者がいない場合は `null` */
  owner_username: string | null;
  /** 所有者を除く共有メンバーの人数。0 なら共有していない */
  member_count: number;
  /** 取得したユーザーの権限。所有者は常に `edit` */
  permission: RowPermission;
}

/** 共有の状態を含む行レコード。行の作成・タイトル更新 API が返す。 */
export interface RowRecord extends DbRow, RowSharing {}

/** DB の `columns` テーブルに対応するカラムレコード。 */
export interface DbColumn {
  /** カラムの一意 ID */
  id: number;
  /** カラムタイトル */
  title: string;
  /** 表示順を表す浮動小数点値 */
  position: number;
  /** 所属行の ID */
  row_id: number;
}

/** DB の `tasks` テーブルに対応するタスクレコード。 */
export interface DbTask {
  /** タスクの一意 ID */
  id: number;
  /** 所属カラムの ID */
  column_id: number;
  /** タスク内容 */
  content: string;
  /** 開始日。`YYYY-MM-DD` 形式、未設定の場合は `null`。期限日がある場合はそれ以前 */
  start_date: string | null;
  /** 期限日。`YYYY-MM-DD` 形式、未設定の場合は `null` */
  due_date: string | null;
  /** 表示順を表す浮動小数点値 */
  position: number;
  /** 完了済みフラグ */
  completed: boolean;
  /**
   * 内容の改訂番号。スナップショット保存のたびに増える。
   * 古い番号での保存は 409 になる。
   */
  revision: number;
}

/** タスク・サブタスクの期間。どちらも `YYYY-MM-DD` 形式、未設定の場合は `null`。 */
export interface DateRange {
  /** 開始日 */
  start_date: string | null;
  /** 期限日 */
  due_date: string | null;
}

/** DB の `task_comments` テーブルに対応するコメントレコード。 */
export interface DbTaskComment {
  /** コメントの一意 ID */
  id: number;
  /** 親タスクの ID */
  task_id: number;
  /** コメント内容 */
  content: string;
  /** 作成日時。ISO 8601 形式 */
  created_at: string;
  /** 表示順を表す浮動小数点値 */
  position: number;
  /** 投稿者のユーザー ID。投稿者の記録がないか、削除されたユーザーの場合は `null` */
  user_id: number | null;
}

/** DB の `subtasks` テーブルに対応するサブタスクレコード。 */
export interface DbSubtask {
  /** サブタスクの一意 ID */
  id: number;
  /** 親タスクの ID */
  task_id: number;
  /** サブタスク内容 */
  content: string;
  /** 開始日。`YYYY-MM-DD` 形式、未設定の場合は `null`。期限日がある場合はそれ以前 */
  start_date: string | null;
  /** 期限日。`YYYY-MM-DD` 形式、未設定の場合は `null` */
  due_date: string | null;
  /** 完了済みフラグ */
  completed: boolean;
  /** 表示順を表す浮動小数点値 */
  position: number;
}

/** DB の `checklist_items` テーブルに対応するチェックリスト項目レコード。 */
export interface DbChecklistItem {
  /** チェックリスト項目の一意 ID */
  id: number;
  /** 紐付くタスクの ID。サブタスク配下の場合は `null` */
  task_id: number | null;
  /** 紐付くサブタスクの ID。タスク直下の場合は `null` */
  subtask_id: number | null;
  /** 項目内容 */
  content: string;
  /** 完了済みフラグ */
  completed: boolean;
  /** 表示順を表す浮動小数点値 */
  position: number;
}

/** API レスポンスで使用するチェックリスト項目型。 */
export interface ChecklistItem extends DbChecklistItem {}
/** API レスポンスで使用するタスクコメント型。 */
export interface TaskComment extends DbTaskComment {
  /** 投稿者のユーザー名。投稿者不明の場合は `null` */
  author_name: string | null;
}

/** チェックリスト項目を含むサブタスク型。 */
export interface Subtask extends DbSubtask {
  /** 配下のチェックリスト項目 */
  checklists: ChecklistItem[];
}

/** サブタスク・チェックリスト・コメントを含むタスク型。 */
export interface Task extends DbTask {
  /** 取得したユーザーの行の権限。`GET /api/tasks/:id` だけが返す */
  permission?: RowPermission;
  /** 取得したユーザーが行の所有者かどうか。`GET /api/tasks/:id` だけが返す */
  is_row_owner?: boolean;
  /** 配下のサブタスク */
  subtasks: Subtask[];
  /** タスク直下のチェックリスト項目 */
  checklists: ChecklistItem[];
  /** タスクコメント */
  comments: TaskComment[];
  /**
   * `GET /api/board?detail=summary` 時のコメント件数。
   * 子配列は空のため、カード表示や遅延読み込み判定に使用する。
   */
  comment_count?: number;
  /** `detail=summary` 時のサブタスク件数 */
  subtask_count?: number;
  /** `detail=summary` 時の、未完了サブタスクのうち最も早い期限日。該当が無い場合は `null` */
  subtask_due_date?: string | null;
  /** `detail=summary` 時のチェックリスト件数(タスク直下およびサブタスク配下の合計) */
  checklist_count?: number;
  /**
   * `detail=summary` 時の、サブタスクの日程。ガントチャートの子行に使う。
   * `subtasks` は空のままなので、詳細を読み込み済みかの判定には影響しない。
   */
  subtask_schedule?: SubtaskSchedule[];
}

/** ガントチャート表示に必要なサブタスクの項目だけを抜き出した型。 */
export type SubtaskSchedule = Pick<
  DbSubtask,
  "id" | "content" | "start_date" | "due_date" | "completed"
>;

/** position 振り直しで更新された他アイテムの新しい表示順。 */
export interface PositionUpdate {
  /** 更新されたアイテムの ID */
  id: number;
  /** 振り直し後の position */
  position: number;
}

/**
 * 作成・移動 API のレスポンス。position の衝突で並び全体が振り直された場合のみ
 * `rebalanced` に他アイテムの新しい position が入る。
 */
export type WithRebalanced<T> = T & { rebalanced?: PositionUpdate[] };

/** タスク一覧を含むカラム型。 */
export interface Column extends DbColumn {
  /** カラム内のタスク */
  tasks: Task[];
}

/** カラム一覧を含む行型。 */
export interface Row extends RowRecord {
  /** 行内のカラム */
  columns: Column[];
}

/**
 * `GET /api/board/rows` が返す行の目次。中身を取得していない行の表示と件数の集計に使う。
 */
export interface RowSummary extends RowRecord {
  /** 行内のカラム数 */
  column_count: number;
  /** 行内のタスク数 */
  task_count: number;
}

/** タスク一括保存ペイロードのチェックリスト項目。 */
export interface TaskSnapshotChecklistPayload {
  /** 既存項目の ID。新規の場合は省略 */
  id?: number;
  /** 項目内容 */
  content: string;
  /** 完了済みフラグ */
  completed: boolean;
}

/** タスク一括保存ペイロードのサブタスク。 */
export interface TaskSnapshotSubtaskPayload {
  /** 既存サブタスクの ID。新規の場合は省略 */
  id?: number;
  /** サブタスク内容 */
  content: string;
  /** 開始日。`YYYY-MM-DD` 形式。省略・`null` は開始日なし */
  start_date?: string | null;
  /** 期限日。`YYYY-MM-DD` 形式。省略・`null` は期限なし */
  due_date?: string | null;
  /** 完了済みフラグ。省略は未完了 */
  completed?: boolean;
  /** 配下チェックリスト */
  checklists: TaskSnapshotChecklistPayload[];
}

/** タスク一括保存ペイロードのコメント。 */
export interface TaskSnapshotCommentPayload {
  /** 既存コメントの ID。新規の場合は省略 */
  id?: number;
  /** コメント内容 */
  content: string;
}

/** タスク編集モーダルの一括保存 API に渡すペイロード。 */
export interface TaskSnapshotPayload {
  /** タスク内容 */
  content: string;
  /** 開始日。`YYYY-MM-DD` 形式。省略・`null` は開始日なし */
  start_date?: string | null;
  /** 期限日。`YYYY-MM-DD` 形式、未設定の場合は `null` */
  due_date: string | null;
  /** 完了済みフラグ */
  completed: boolean;
  /** タスク直下のチェックリスト項目 */
  checklists: TaskSnapshotChecklistPayload[];
  /** サブタスク */
  subtasks: TaskSnapshotSubtaskPayload[];
  /** コメント */
  comments: TaskSnapshotCommentPayload[];
  /** 読み込んだ時点の改訂番号。一致しない保存は拒否される */
  revision: number;
}

/** 行の共有メンバー */
export interface RowMember extends UserRef {
  /** メンバーの権限 */
  permission: RowPermission;
}

/** 共有メモの共有相手の権限 (`view`: 閲覧のみ、`edit`: 編集可、`manage`: 管理) */
export type MemoPermission =
  (typeof import("./validation/index.js").MEMO_PERMISSIONS)[number];

/** DB の `memos` テーブルに対応するメモレコード。 */
export interface DbMemo {
  /** メモの一意 ID */
  id: number;
  /** 所有ユーザーの ID */
  user_id: number;
  /** メモタイトル */
  title: string;
  /** メモ内容 */
  content: string;
  /** 改訂番号。タイトル・本文の更新ごとに 1 進む。更新時に読み込んだ値を送り、古い番号での更新は 409 になる */
  revision: number;
  /** 共有フラグ。`true` のメモは、紐付いたタスクの行のメンバーも閲覧できる */
  shared: boolean;
  /** 共有相手の権限。`shared` が `false` の間は使わない */
  shared_permission: MemoPermission;
  /** 作成日時。ISO 8601 形式 */
  created_at: string;
  /** 更新日時。ISO 8601 形式 */
  updated_at: string;
}

/** API レスポンスで使用するメモ型。 */
export interface Memo extends DbMemo {
  /** 所有者のユーザー名 */
  owner_username: string;
  /** 紐付くタスクの一覧 */
  tasks: { id: number; content: string }[];
}

/** メモ一覧 API が返す、本文を含まないメモ型。 */
export type MemoSummary = Omit<Memo, "content">;

/** ほかのユーザーを指すときの最小限の情報。 */
export interface UserRef {
  /** ユーザー ID */
  id: number;
  /** ユーザー名 */
  username: string;
}

/** `GET /api/auth/me` が返すログイン中のユーザー。 */
export interface CurrentUser extends UserRef {
  /** 管理者か */
  is_admin: boolean;
}

/** 管理者向けユーザー一覧 (`GET /api/admin/users`) の 1 件。 */
export interface AdminUser extends CurrentUser {
  /** 作成日時。ISO 8601 形式 */
  created_at: string;
}

/** `GET /api/rows/:id/members` が返す、行の所有者と共有メンバー。 */
export interface RowMembers {
  /** 所有者。所有者がいない行は `null` */
  owner: UserRef | null;
  /** 所有者を除く共有メンバー (ユーザー名順) */
  members: RowMember[];
}
