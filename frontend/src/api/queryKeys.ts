/** React Query のクエリキー定義。キャッシュの単一ソース。 */
export const queryKeys = {
  board: {
    all: ["board"] as const,
    list: () => [...queryKeys.board.all, "list"] as const,
    searchAll: () => [...queryKeys.board.all, "search"] as const,
    search: (query: string) =>
      [...queryKeys.board.all, "search", query] as const,
  },
  tasks: {
    all: ["tasks"] as const,
    detail: (id: number) => [...queryKeys.tasks.all, "detail", id] as const,
  },
  memos: {
    all: ["memos"] as const,
    list: () => [...queryKeys.memos.all, "list"] as const,
    detail: (id: number) => [...queryKeys.memos.all, "detail", id] as const,
  },
  /** ログイン中のユーザー */
  me: ["me"] as const,
  users: {
    all: ["users"] as const,
    /** 共有相手の選択に使う全ユーザー */
    list: () => [...queryKeys.users.all, "list"] as const,
    /** 管理画面のユーザー一覧 */
    admin: () => [...queryKeys.users.all, "admin"] as const,
  },
  rowMembers: {
    all: ["rowMembers"] as const,
    detail: (rowId: number) => [...queryKeys.rowMembers.all, rowId] as const,
  },
} as const;
