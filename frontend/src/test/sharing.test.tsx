import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement, type ReactNode } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { BoardRowHeader } from "../components/kanban/BoardRowHeader";
import { MemoLinkSection } from "../components/taskEdit/MemoLinkSection";
import { AccountDialog } from "../components/account/AccountDialog";
import { UserAdminDialog } from "../components/account/UserAdminDialog";
import { CurrentUserContext } from "../context/currentUserContext";
import { createQueryClient } from "../api/queryClient";
import { queryKeys } from "../api/queryKeys";
import type { BoardCache } from "../hooks/useBoard/boardCache";
import type { CurrentUser, MemoSummary } from "../api";
import type { Row } from "../types";
import { createQueryWrapper } from "./testUtils";
import * as rowsApi from "../api/rows";
import * as usersApi from "../api/users";

vi.mock("../api/rows");
vi.mock("../api/users");

const alice: CurrentUser = { id: 1, username: "alice", is_admin: true };
const bob: CurrentUser = { id: 2, username: "bob", is_admin: false };

/**
 * テスト用の行を作る。
 * @param overrides - 上書きする項目
 * @returns 行
 */
const makeRow = (overrides: Partial<Row> = {}): Row => ({
  id: 5,
  title: "共有PJ",
  position: 1000,
  user_id: alice.id,
  owner_username: alice.username,
  member_count: 0,
  permission: "edit",
  columns: [],
  ...overrides,
});

/**
 * ログイン中のユーザーと React Query を与えて描画するラッパーを作る。
 * @param me - ログイン中のユーザー
 * @param queryClient - 使う QueryClient
 * @returns ラッパーコンポーネント
 */
function createWrapper(me: CurrentUser, queryClient?: QueryClient) {
  const QueryWrapper = createQueryWrapper(queryClient);
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryWrapper,
      null,
      createElement(CurrentUserContext.Provider, { value: me }, children),
    );
  };
}

/**
 * 行ヘッダーを描画する。
 * @param row - 行
 * @param me - ログイン中のユーザー
 * @param queryClient - 使う QueryClient
 */
function renderRowHeader(row: Row, me: CurrentUser, queryClient?: QueryClient) {
  return render(
    <BoardRowHeader
      row={row}
      editingRowTitles={new Map()}
      onEditingRowTitleChange={vi.fn()}
      onSaveRowTitle={vi.fn()}
      addingColumnRowId={null}
      newColumnTitle=""
      isSubmittingColumn={false}
      onNewColumnTitleChange={vi.fn()}
      onSubmitAddColumn={vi.fn()}
      onCancelAddColumn={vi.fn()}
      onStartAddColumn={vi.fn()}
      onRemoveRow={vi.fn()}
      confirmAction={vi.fn()}
    />,
    { wrapper: createWrapper(me, queryClient) },
  );
}

describe("BoardRowHeader の共有表示", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("所有者には名前の変更・削除と共有ボタンを表示する", () => {
    renderRowHeader(makeRow(), alice);

    expect(screen.getByRole("button", { name: "共有PJ" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "行「共有PJ」を削除" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "行「共有PJ」の共有" }),
    ).toHaveTextContent("共有");
  });

  it("共有された行では名前の変更と削除を出さず、所有者名を表示する", () => {
    renderRowHeader(makeRow({ member_count: 1 }), bob);

    expect(screen.queryByRole("button", { name: "共有PJ" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "行「共有PJ」を削除" }),
    ).toBeNull();
    expect(screen.getByText("alice さんから共有")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "行「共有PJ」の共有" }),
    ).toHaveTextContent("共有中 2人");
  });

  it("所有者は共有ダイアログからメンバーを追加でき、ボードの共有人数が増える", async () => {
    const queryClient = createQueryClient();
    const row = makeRow();
    queryClient.setQueryData<BoardCache>(queryKeys.board.list(), {
      rows: [row],
      pending: {},
      counts: {},
    });
    vi.mocked(rowsApi.fetchRowMembers).mockResolvedValue({
      owner: { id: 1, username: "alice" },
      members: [],
    });
    vi.mocked(usersApi.fetchUsers).mockResolvedValue([
      { id: 1, username: "alice" },
      { id: 2, username: "bob" },
    ]);
    vi.mocked(rowsApi.addRowMember).mockResolvedValue({
      owner: { id: 1, username: "alice" },
      members: [{ id: 2, username: "bob", permission: "view" }],
    });

    renderRowHeader(row, alice, queryClient);
    fireEvent.click(screen.getByRole("button", { name: "行「共有PJ」の共有" }));

    const select = await screen.findByLabelText("メンバーを追加");
    // 所有者自身は候補に出さない
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "bob" })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("option", { name: "alice" })).toBeNull();
    fireEvent.change(select, { target: { value: "bob" } });
    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() =>
      expect(rowsApi.addRowMember).toHaveBeenCalledWith(5, "bob"),
    );
    await waitFor(() =>
      expect(
        queryClient.getQueryData<BoardCache>(queryKeys.board.list())?.rows[0]
          .member_count,
      ).toBe(1),
    );
    expect(
      screen.getByRole("button", { name: "「bob」を共有から外す" }),
    ).toBeInTheDocument();
  });

  it("メンバーは共有から抜けられ、行がボードから消える", async () => {
    const queryClient = createQueryClient();
    const row = makeRow({ member_count: 1 });
    queryClient.setQueryData<BoardCache>(queryKeys.board.list(), {
      rows: [row],
      pending: {},
      counts: {},
    });
    vi.mocked(rowsApi.fetchRowMembers).mockResolvedValue({
      owner: { id: 1, username: "alice" },
      members: [{ id: 2, username: "bob", permission: "view" }],
    });
    vi.mocked(rowsApi.removeRowMember).mockResolvedValue(undefined);

    renderRowHeader(row, bob, queryClient);
    fireEvent.click(screen.getByRole("button", { name: "行「共有PJ」の共有" }));

    await screen.findByText("所有者");
    // メンバーはほかのメンバーを外せず、追加フォームもない
    expect(screen.queryByLabelText("メンバーを追加")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "「bob」を共有から外す" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "共有から抜ける" }));
    fireEvent.click(screen.getByRole("button", { name: "抜ける" }));

    await waitFor(() =>
      expect(rowsApi.removeRowMember).toHaveBeenCalledWith(5, 2),
    );
    await waitFor(() =>
      expect(
        queryClient.getQueryData<BoardCache>(queryKeys.board.list())?.rows,
      ).toEqual([]),
    );
  });
});

describe("MemoLinkSection の共有メモ", () => {
  const memos: MemoSummary[] = [
    {
      id: 1,
      user_id: alice.id,
      title: "自分のメモ",
      revision: 1,
      shared: false,
      shared_permission: "edit",
      owner_username: "alice",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      tasks: [],
    },
    {
      id: 2,
      user_id: bob.id,
      title: "bob のメモ",
      revision: 1,
      shared: true,
      shared_permission: "edit",
      owner_username: "bob",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      tasks: [],
    },
  ];

  it("ほかのユーザーのメモは追加の候補に出さず、関連付けの解除もできない", () => {
    render(
      <MemoLinkSection
        allMemos={memos}
        linkedMemoIds={new Set([2])}
        onLinkedMemoIdsChange={vi.fn()}
        memoLinkError={null}
        showMemoPicker
        onShowMemoPickerChange={vi.fn()}
      />,
      { wrapper: createWrapper(alice) },
    );

    expect(
      screen.getByRole("option", { name: "自分のメモ" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "「bob のメモ」を開く" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "「bob のメモ」の関連付けを解除" }),
    ).toBeNull();
  });
});

describe("AccountDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /**
   * パスワード欄を入力する。
   * @param current - 現在のパスワード
   * @param next - 新しいパスワード
   * @param confirm - 確認用
   */
  function fillPasswords(current: string, next: string, confirm: string) {
    fireEvent.change(screen.getByLabelText("現在のパスワード"), {
      target: { value: current },
    });
    fireEvent.change(screen.getByLabelText("新しいパスワード"), {
      target: { value: next },
    });
    fireEvent.change(screen.getByLabelText("新しいパスワード (確認)"), {
      target: { value: confirm },
    });
  }

  it("確認用のパスワードが違えば送信しない", () => {
    render(<AccountDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    fillPasswords("old-password", "new-password-1", "new-password-2");
    fireEvent.click(screen.getByRole("button", { name: "パスワードを変更" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "新しいパスワードと確認用のパスワードが一致しません",
    );
    expect(usersApi.changePassword).not.toHaveBeenCalled();
  });

  it("パスワードを変更し、完了を表示する", async () => {
    vi.mocked(usersApi.changePassword).mockResolvedValue(undefined);
    render(<AccountDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    expect(screen.getByText("alice")).toBeInTheDocument();
    fillPasswords("old-password", "new-password-1", "new-password-1");
    fireEvent.click(screen.getByRole("button", { name: "パスワードを変更" }));

    await screen.findByRole("status");
    expect(usersApi.changePassword).toHaveBeenCalledWith(
      "old-password",
      "new-password-1",
    );
  });

  it("サーバーのエラーを表示する", async () => {
    vi.mocked(usersApi.changePassword).mockRejectedValue(
      new Error("現在のパスワードが正しくありません"),
    );
    render(<AccountDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    fillPasswords("wrong", "new-password-1", "new-password-1");
    fireEvent.click(screen.getByRole("button", { name: "パスワードを変更" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "現在のパスワードが正しくありません",
    );
  });
});

describe("UserAdminDialog", () => {
  const adminUsers = [
    {
      id: 1,
      username: "alice",
      is_admin: true,
      created_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: 2,
      username: "bob",
      is_admin: false,
      created_at: "2026-01-02T00:00:00.000Z",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usersApi.fetchAdminUsers).mockResolvedValue(adminUsers);
  });

  it("ユーザー一覧を表示し、自分は削除できない", async () => {
    render(<UserAdminDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    await screen.findByText("bob");
    expect(
      screen.queryByRole("button", { name: "「alice」を削除" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "「bob」を削除" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "「bob」を管理者にする" }),
    ).toBeInTheDocument();
  });

  it("ユーザーを作成する", async () => {
    vi.mocked(usersApi.createUser).mockResolvedValue({
      id: 3,
      username: "carol",
      is_admin: false,
      created_at: "2026-01-03T00:00:00.000Z",
    });
    render(<UserAdminDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    fireEvent.change(screen.getByLabelText("ユーザー名"), {
      target: { value: " carol " },
    });
    fireEvent.change(screen.getByLabelText("初期パスワード"), {
      target: { value: "validpassword12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await screen.findByText("「carol」を作成しました");
    expect(usersApi.createUser).toHaveBeenCalledWith(
      "carol",
      "validpassword12",
      false,
    );
  });

  it("確認のうえでユーザーを削除する", async () => {
    vi.mocked(usersApi.deleteUser).mockResolvedValue(undefined);
    render(<UserAdminDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    fireEvent.click(
      await screen.findByRole("button", { name: "「bob」を削除" }),
    );
    expect(
      screen.getByRole("dialog", { name: "ユーザーの削除" }),
    ).toHaveTextContent("所有している行はあなたの所有に移り");
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));

    await waitFor(() => expect(usersApi.deleteUser).toHaveBeenCalledWith(2));
  });

  it("パスワードを再設定する", async () => {
    vi.mocked(usersApi.resetUserPassword).mockResolvedValue(undefined);
    render(<UserAdminDialog onClose={vi.fn()} />, {
      wrapper: createWrapper(alice),
    });

    fireEvent.click(
      await screen.findByRole("button", {
        name: "「bob」のパスワードを再設定",
      }),
    );
    fireEvent.change(screen.getByLabelText("新しいパスワード"), {
      target: { value: "validpassword12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "再設定" }));

    await waitFor(() =>
      expect(usersApi.resetUserPassword).toHaveBeenCalledWith(
        2,
        "validpassword12",
      ),
    );
  });
});

describe("行の共有メンバーの権限", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usersApi.fetchUsers).mockResolvedValue([]);
    vi.mocked(rowsApi.fetchRowMembers).mockResolvedValue({
      owner: { id: 1, username: "alice" },
      members: [{ id: 2, username: "bob", permission: "view" }],
    });
  });

  it("閲覧のみの行はステータスを追加できず、閲覧のみと表示する", () => {
    renderRowHeader(makeRow({ permission: "view", member_count: 1 }), bob);

    expect(
      screen.queryByRole("button", { name: /ステータスを追加/ }),
    ).toBeNull();
    expect(screen.getByText("閲覧のみ")).toBeInTheDocument();
  });

  it("所有者はメンバーの権限を変えられる", async () => {
    vi.mocked(rowsApi.updateRowMember).mockResolvedValue({
      owner: { id: 1, username: "alice" },
      members: [{ id: 2, username: "bob", permission: "comment" }],
    });
    renderRowHeader(makeRow({ member_count: 1 }), alice);
    fireEvent.click(screen.getByRole("button", { name: "行「共有PJ」の共有" }));

    const select = await screen.findByRole("combobox", {
      name: "「bob」の権限",
    });
    fireEvent.change(select, { target: { value: "comment" } });

    await waitFor(() =>
      expect(rowsApi.updateRowMember).toHaveBeenCalledWith(5, 2, "comment"),
    );
    await waitFor(() => expect(select).toHaveValue("comment"));
  });
});
