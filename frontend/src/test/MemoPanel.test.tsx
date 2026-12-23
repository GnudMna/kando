import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { MemoPanel } from "../components/MemoPanel";
import {
  createMemo,
  deleteMemo,
  fetchMemo,
  fetchMemos,
  setMemoShared,
  updateMemo,
} from "../api/memos";
import { CurrentUserContext } from "../context/currentUserContext";
import type { Memo } from "../api/memos";
import {
  MAX_MEMO_CONTENT_LENGTH,
  MAX_MEMO_TITLE_LENGTH,
} from "@kando/types/validation";
import { useAppNavigation } from "../context/useAppNavigation";
import { ApiError } from "../api/client";
import { createQueryWrapper } from "./testUtils";
import { createQueryClient } from "../api/queryClient";
import { queryKeys } from "../api/queryKeys";
import { flushPendingSaves, resetPendingSaves } from "../api/pendingSaves";

vi.mock("../api/memos");
vi.mock("../hooks/useDraggable", () => ({
  useDraggable: () => ({
    containerRef: { current: null },
    onHandleMouseDown: vi.fn(),
    posStyle: {},
    isDragging: false,
  }),
}));

const sampleMemos: Memo[] = [
  {
    id: 1,
    user_id: 1,
    title: "メモA",
    content: "内容A",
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
    user_id: 1,
    title: "メモB",
    content: "内容B",
    revision: 1,
    shared: false,
    shared_permission: "edit",
    owner_username: "alice",
    created_at: "2026-01-02T00:00:00.000Z",
    updated_at: "2026-01-02T00:00:00.000Z",
    tasks: [{ id: 10, content: "関連タスク" }],
  },
];

describe("MemoPanel", () => {
  const onClose = vi.fn();

  const renderMemoPanel = () =>
    render(<MemoPanel onClose={onClose} />, {
      wrapper: createQueryWrapper(),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingSaves();
    // 一覧は本文を含まない。本文は fetchMemo で個別取得する
    vi.mocked(fetchMemos).mockResolvedValue(
      sampleMemos.map(({ content: _content, ...summary }) => summary),
    );
    vi.mocked(fetchMemo).mockImplementation(async (id) =>
      structuredClone(sampleMemos.find((m) => m.id === id)!),
    );
  });

  it("読み込み後にメモ一覧を表示する", async () => {
    renderMemoPanel();

    expect(screen.getByText("読み込み中…")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("メモA")).toBeInTheDocument();
      expect(screen.getByText("メモB")).toBeInTheDocument();
    });
    expect(fetchMemos).toHaveBeenCalledTimes(1);
  });

  it("activeMemoId で指定メモを選択する", async () => {
    function MemoPanelWithMemoId() {
      const { openMemo } = useAppNavigation();
      return (
        <>
          <button type="button" onClick={() => openMemo(2)}>
            メモ2を開く
          </button>
          <MemoPanel onClose={onClose} />
        </>
      );
    }

    render(<MemoPanelWithMemoId />, { wrapper: createQueryWrapper() });
    await waitFor(() => screen.getByText("メモA"));
    fireEvent.click(screen.getByRole("button", { name: "メモ2を開く" }));

    await waitFor(() => {
      expect(screen.getByDisplayValue("メモB")).toBeInTheDocument();
      expect(screen.getByDisplayValue("内容B")).toBeInTheDocument();
    });
  });

  it("取得失敗時にエラーを表示する", async () => {
    vi.mocked(fetchMemos).mockRejectedValue(new Error("取得エラー"));

    renderMemoPanel();

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("取得エラー");
    });
  });

  it("新しいメモを作成できる", async () => {
    const created: Memo = {
      id: 3,
      user_id: 1,
      title: "新しいメモ",
      content: "",
      revision: 1,
      shared: false,
      shared_permission: "edit",
      owner_username: "alice",
      created_at: "2026-01-03T00:00:00.000Z",
      updated_at: "2026-01-03T00:00:00.000Z",
      tasks: [],
    };
    vi.mocked(createMemo).mockResolvedValue(created);

    renderMemoPanel();
    await waitFor(() => screen.getByText("メモA"));

    fireEvent.click(screen.getByRole("button", { name: "新しいメモを作成" }));

    await waitFor(() => {
      expect(createMemo).toHaveBeenCalledWith("新しいメモ", "");
      expect(screen.getByDisplayValue("新しいメモ")).toBeInTheDocument();
    });
  });

  it.each([
    { timing: "作成ボタンを押す前", typeWhileCreating: false },
    { timing: "作成の応答待ちの間", typeWhileCreating: true },
  ])(
    "$timing の入力は、新しいメモに切り替えても保存する",
    async ({ typeWhileCreating }) => {
      let resolveCreate: (memo: Memo) => void = () => {};
      vi.mocked(createMemo).mockImplementation(
        () =>
          new Promise<Memo>((resolve) => {
            resolveCreate = resolve;
          }),
      );
      vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

      renderMemoPanel();
      await waitFor(() => screen.getByDisplayValue("メモA"));
      const type = () =>
        fireEvent.change(screen.getByLabelText("メモ内容"), {
          target: { value: "直前の入力" },
        });
      const create = () =>
        fireEvent.click(
          screen.getByRole("button", { name: "新しいメモを作成" }),
        );

      if (typeWhileCreating) {
        create();
        await waitFor(() => expect(createMemo).toHaveBeenCalled());
        type();
      } else {
        type();
        create();
        await waitFor(() => expect(createMemo).toHaveBeenCalled());
      }
      await act(async () => {
        resolveCreate({ ...sampleMemos[0], id: 3, title: "新しいメモ" });
      });

      await waitFor(() =>
        expect(updateMemo).toHaveBeenCalledWith(1, {
          title: "メモA",
          content: "直前の入力",
          revision: 1,
        }),
      );
      expect(updateMemo).toHaveBeenCalledTimes(1);
    },
  );

  it("メモを削除できる", async () => {
    vi.mocked(deleteMemo).mockResolvedValue(undefined);

    renderMemoPanel();
    await waitFor(() => screen.getByText("メモA"));

    fireEvent.click(screen.getByRole("button", { name: "「メモA」を削除" }));
    expect(deleteMemo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));

    await waitFor(() => {
      expect(deleteMemo).toHaveBeenCalledWith(1);
      expect(screen.queryByText("メモA")).not.toBeInTheDocument();
    });
  });

  it("削除確認でキャンセルするとメモを削除しない", async () => {
    renderMemoPanel();
    await waitFor(() => screen.getByText("メモA"));

    fireEvent.click(screen.getByRole("button", { name: "「メモA」を削除" }));
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(deleteMemo).not.toHaveBeenCalled();
    expect(screen.getByText("メモA")).toBeInTheDocument();
  });

  it("削除ボタンで Enter を押してもメモを選択しない", async () => {
    renderMemoPanel();
    await waitFor(() => screen.getByText("メモB"));
    const item = screen.getByText("メモB").closest('[role="listitem"]')!;
    expect(item).not.toHaveAttribute("aria-current");

    fireEvent.keyDown(screen.getByRole("button", { name: "「メモB」を削除" }), {
      key: "Enter",
    });
    expect(item).not.toHaveAttribute("aria-current");

    fireEvent.keyDown(item, { key: "Enter" });
    expect(item).toHaveAttribute("aria-current", "true");
  });

  it("メモ帳を閉じる", async () => {
    renderMemoPanel();
    await waitFor(() => screen.getByText("メモA"));

    fireEvent.click(screen.getByRole("button", { name: "メモ帳を閉じる" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("関連タスクを表示する", async () => {
    function MemoPanelWithMemo2() {
      const { openMemo } = useAppNavigation();
      return (
        <>
          <button type="button" onClick={() => openMemo(2)}>
            メモ2を開く
          </button>
          <MemoPanel onClose={onClose} />
        </>
      );
    }

    render(<MemoPanelWithMemo2 />, { wrapper: createQueryWrapper() });
    await waitFor(() => screen.getByText("メモA"));
    fireEvent.click(screen.getByRole("button", { name: "メモ2を開く" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "「関連タスク」を開く" }),
      ).toBeInTheDocument();
      expect(screen.getByText("1件のタスク")).toBeInTheDocument();
    });
  });

  it("メモ内容を編集できる", async () => {
    vi.mocked(updateMemo).mockResolvedValue({
      ...sampleMemos[0],
      title: "編集後",
      content: "編集本文",
    });

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    const titleInput = screen.getByLabelText("メモタイトル");
    fireEvent.change(titleInput, { target: { value: "編集後" } });

    expect(titleInput).toHaveValue("編集後");
  });

  it("タイトルと本文の入力欄にサーバーと同じ文字数上限が付いている", async () => {
    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    expect(screen.getByLabelText("メモタイトル")).toHaveAttribute(
      "maxlength",
      String(MAX_MEMO_TITLE_LENGTH),
    );
    expect(screen.getByLabelText("メモ内容")).toHaveAttribute(
      "maxlength",
      String(MAX_MEMO_CONTENT_LENGTH),
    );
  });

  it("自動保存に失敗したらエラーを表示し、成功したら消える", async () => {
    vi.mocked(updateMemo).mockRejectedValueOnce(new Error("サーバーエラー"));
    vi.mocked(updateMemo).mockResolvedValueOnce({
      ...sampleMemos[0],
      content: "再編集",
    });

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "編集1" },
    });
    await waitFor(
      () => {
        expect(screen.getByRole("alert")).toHaveTextContent("サーバーエラー");
      },
      { timeout: 3000 },
    );
    expect(screen.getByRole("alert")).toHaveTextContent("「メモA」");

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "再編集" },
    });
    await waitFor(
      () => {
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });

  it("保存リクエストは直列化され、前の保存が完了するまで次を送らない", async () => {
    let resolveFirst: (memo: Memo) => void = () => {};
    vi.mocked(updateMemo).mockImplementationOnce(
      () =>
        new Promise<Memo>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    vi.mocked(updateMemo).mockResolvedValueOnce({
      ...sampleMemos[0],
      content: "2回目",
    });

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "1回目" },
    });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "2回目" },
    });
    await new Promise((r) => setTimeout(r, 1000));
    expect(updateMemo).toHaveBeenCalledTimes(1);

    resolveFirst({ ...sampleMemos[0], content: "1回目", revision: 2 });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(vi.mocked(updateMemo).mock.calls[1][1]).toEqual({
      title: "メモA",
      content: "2回目",
      revision: 2,
    });
  });

  it("ログアウト前の保存で、自動保存を待っている入力を送る", async () => {
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "ログアウト直前の入力" },
    });
    await act(() => flushPendingSaves());

    expect(updateMemo).toHaveBeenCalledTimes(1);
    expect(updateMemo).toHaveBeenCalledWith(1, {
      title: "メモA",
      content: "ログアウト直前の入力",
      revision: 1,
    });
  });

  it("パネルを閉じたあとも、順番待ちの保存の完了を待てる", async () => {
    let finishFirst: () => void = () => undefined;
    vi.mocked(updateMemo)
      .mockImplementationOnce(
        () =>
          new Promise<Memo>((resolve) => {
            finishFirst = () => resolve({ ...sampleMemos[0], revision: 2 });
          }),
      )
      .mockResolvedValue({ ...sampleMemos[0], revision: 3 });

    const { unmount } = renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    const textarea = screen.getByLabelText("メモ内容");
    fireEvent.change(textarea, { target: { value: "1回目" } });
    await act(async () => void flushPendingSaves());
    fireEvent.change(textarea, { target: { value: "2回目" } });
    unmount();

    let flushed = false;
    const flushing = flushPendingSaves().then(() => {
      flushed = true;
    });
    await act(async () => {});
    expect(flushed).toBe(false);

    await act(async () => {
      finishFirst();
      await flushing;
    });
    expect(updateMemo).toHaveBeenCalledTimes(2);
    expect(updateMemo).toHaveBeenLastCalledWith(1, {
      title: "メモA",
      content: "2回目",
      revision: 2,
    });
  });

  it("ログアウト前の保存に失敗したことを返し、入力は残す", async () => {
    vi.mocked(updateMemo).mockRejectedValue(new ApiError("失敗", 500));

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "保存できない入力" },
    });
    let saved: boolean | undefined;
    await act(async () => {
      saved = await flushPendingSaves();
    });

    expect(saved).toBe(false);
    expect(screen.getByDisplayValue("保存できない入力")).toBeInTheDocument();
  });

  it("閉じた後に確定した保存の失敗も、ログアウト前の確認の対象にする", async () => {
    vi.mocked(updateMemo).mockRejectedValue(new ApiError("失敗", 500));

    const { unmount } = renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "保存できない入力" },
    });
    await act(async () => unmount());

    expect(updateMemo).toHaveBeenCalledTimes(1);
    await expect(flushPendingSaves()).resolves.toBe(false);
  });

  it("保存に失敗したメモを削除したら、ログアウト前の確認の対象から外す", async () => {
    vi.mocked(updateMemo).mockRejectedValue(new ApiError("失敗", 500));
    vi.mocked(deleteMemo).mockResolvedValue(undefined);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "保存できない入力" },
    });
    await act(async () => void (await flushPendingSaves()));
    fireEvent.click(screen.getByRole("button", { name: "「メモA」を削除" }));
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));
    await waitFor(() =>
      expect(screen.queryByText("メモA")).not.toBeInTheDocument(),
    );

    await expect(flushPendingSaves()).resolves.toBe(true);
  });

  it("保存に失敗した入力を保存済みの内容へ戻したら、確認の対象から外す", async () => {
    vi.mocked(updateMemo).mockRejectedValue(new ApiError("失敗", 500));

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    const textarea = screen.getByLabelText("メモ内容");
    fireEvent.change(textarea, { target: { value: "保存できない入力" } });
    await act(async () => void (await flushPendingSaves()));
    fireEvent.change(textarea, { target: { value: "内容A" } });

    await act(async () => {
      await expect(flushPendingSaves()).resolves.toBe(true);
    });
  });

  it("保存中に保存済みの内容へ戻した入力は、失敗しても確認の対象にしない", async () => {
    let failSave: () => void = () => undefined;
    vi.mocked(updateMemo).mockImplementation(
      () =>
        new Promise<Memo>((_resolve, reject) => {
          failSave = () => reject(new ApiError("失敗", 500));
        }),
    );

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    const textarea = screen.getByLabelText("メモ内容");
    fireEvent.change(textarea, { target: { value: "保存できない入力" } });
    await act(async () => void flushPendingSaves());
    fireEvent.change(textarea, { target: { value: "内容A" } });

    await act(async () => {
      const flushing = flushPendingSaves();
      failSave();
      await expect(flushing).resolves.toBe(true);
    });
  });

  it("失敗した入力を破棄して開き直しても、確認の対象に残す", async () => {
    vi.mocked(updateMemo).mockRejectedValue(new ApiError("失敗", 500));

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "保存できない入力" },
    });
    await act(async () => void (await flushPendingSaves()));
    fireEvent.click(screen.getByText("メモB"));
    await waitFor(() => screen.getByDisplayValue("内容B"));
    fireEvent.click(screen.getByText("メモA"));
    await waitFor(() => screen.getByDisplayValue("内容A"));

    await act(async () => {
      await expect(flushPendingSaves()).resolves.toBe(false);
    });
  });

  it("破棄した入力の失敗は、同じメモを開き直して戻しても確認の対象に残す", async () => {
    vi.mocked(updateMemo).mockRejectedValue(new ApiError("失敗", 500));

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "破棄される入力" },
    });
    await act(async () => void (await flushPendingSaves()));
    fireEvent.click(screen.getByText("メモB"));
    await waitFor(() => screen.getByDisplayValue("内容B"));
    fireEvent.click(screen.getByText("メモA"));
    await waitFor(() => screen.getByDisplayValue("内容A"));

    const textarea = screen.getByLabelText("メモ内容");
    fireEvent.change(textarea, { target: { value: "2回目の入力" } });
    await act(async () => void (await flushPendingSaves()));
    fireEvent.change(textarea, { target: { value: "内容A" } });

    await act(async () => {
      await expect(flushPendingSaves()).resolves.toBe(false);
    });
  });

  it("保存中に削除したメモは、後で失敗しても確認の対象にしない", async () => {
    let failSave: () => void = () => undefined;
    vi.mocked(updateMemo).mockImplementation(
      () =>
        new Promise<Memo>((_resolve, reject) => {
          failSave = () => reject(new ApiError("失敗", 404));
        }),
    );
    vi.mocked(deleteMemo).mockResolvedValue(undefined);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "削除前の入力" },
    });
    await act(async () => void flushPendingSaves());
    fireEvent.click(screen.getByRole("button", { name: "「メモA」を削除" }));
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));
    await waitFor(() =>
      expect(screen.queryByText("メモA")).not.toBeInTheDocument(),
    );

    await act(async () => {
      failSave();
      await expect(flushPendingSaves()).resolves.toBe(true);
    });
  });

  it("ページ離脱時に未保存の入力を keepalive で送信する", async () => {
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱前の入力" },
    });
    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    window.dispatchEvent(new Event("pagehide"));

    expect(updateMemo).toHaveBeenCalledTimes(1);
    expect(updateMemo).toHaveBeenCalledWith(
      1,
      { title: "メモA", content: "離脱前の入力", revision: 1 },
      { keepalive: true },
    );
    expect(beforeUnload.defaultPrevented).toBe(false);
  });

  it("キャッシュから復元されたら詳細を取り直し、離脱時に進んだ revision に合わせる", async () => {
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱前の入力" },
    });
    window.dispatchEvent(new Event("pagehide"));
    // 離脱時の送信が通り、サーバー側の revision が進んだ状態
    vi.mocked(fetchMemo).mockResolvedValue({
      ...sampleMemos[0],
      content: "離脱前の入力",
      revision: 2,
    });
    vi.mocked(updateMemo).mockClear();
    const restore = new Event("pageshow");
    Object.defineProperty(restore, "persisted", { value: true });
    window.dispatchEvent(restore);
    await waitFor(() => expect(fetchMemo).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "復元後の入力" },
    });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    expect(updateMemo).toHaveBeenCalledWith(1, {
      title: "メモA",
      content: "復元後の入力",
      revision: 2,
    });
  });

  it("復元の取り直し完了前に入力しても、離脱時に進んだ revision に合わせる", async () => {
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱前の入力" },
    });
    window.dispatchEvent(new Event("pagehide"));
    vi.mocked(fetchMemo).mockResolvedValue({
      ...sampleMemos[0],
      content: "離脱前の入力",
      revision: 2,
    });
    vi.mocked(updateMemo).mockClear();
    const restore = new Event("pageshow");
    Object.defineProperty(restore, "persisted", { value: true });
    window.dispatchEvent(restore);
    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "復元直後の入力" },
    });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    expect(updateMemo).toHaveBeenCalledWith(1, {
      title: "メモA",
      content: "復元直後の入力",
      revision: 2,
    });
  });

  it("復元時にサーバーの内容が送信した内容と違えば revision を合わせず 409 の警告になる", async () => {
    vi.mocked(updateMemo).mockResolvedValueOnce(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱前の入力" },
    });
    window.dispatchEvent(new Event("pagehide"));
    vi.mocked(fetchMemo).mockResolvedValue({
      ...sampleMemos[0],
      content: "他の場所の内容",
      revision: 3,
    });
    vi.mocked(updateMemo).mockClear();
    vi.mocked(updateMemo).mockRejectedValue(
      new ApiError("他の変更が先に保存されています", 409),
    );
    const restore = new Event("pageshow");
    Object.defineProperty(restore, "persisted", { value: true });
    window.dispatchEvent(restore);
    await waitFor(() => expect(fetchMemo).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "復元後の入力" },
    });
    await waitFor(
      () =>
        expect(screen.getByRole("alert")).toHaveTextContent(
          "他の場所で先に更新された",
        ),
      { timeout: 3000 },
    );
    expect(vi.mocked(updateMemo).mock.calls[0][1]).toMatchObject({
      revision: 1,
    });
  });

  it("persisted が false の pageshow では取り直さない", async () => {
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱前の入力" },
    });
    window.dispatchEvent(new Event("pagehide"));
    const show = new Event("pageshow");
    Object.defineProperty(show, "persisted", { value: false });
    window.dispatchEvent(show);

    expect(fetchMemo).toHaveBeenCalledTimes(1);
  });

  it("復元時の取り直しに失敗したらエラーを表示する", async () => {
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱前の入力" },
    });
    window.dispatchEvent(new Event("pagehide"));
    vi.mocked(fetchMemo).mockRejectedValue(new Error("通信エラー"));
    const restore = new Event("pageshow");
    Object.defineProperty(restore, "persisted", { value: true });
    window.dispatchEvent(restore);

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "取得できませんでした",
      ),
    );
  });

  it("keepalive の上限を超える未保存の入力は送信せず、離脱時に警告する", async () => {
    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "あ".repeat(30000) },
    });
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    window.dispatchEvent(new Event("pagehide"));

    expect(updateMemo).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it("入力を保存し終えたあとにほかのブラウザで更新されたら、最新の内容を表示する", async () => {
    const queryClient = createQueryClient();
    vi.mocked(updateMemo).mockResolvedValue({
      ...sampleMemos[0],
      content: "自分の入力",
      revision: 2,
    });
    render(<MemoPanel onClose={onClose} />, {
      wrapper: createQueryWrapper(queryClient),
    });
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "自分の入力" },
    });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    await waitFor(() => expect(screen.queryByText("保存中…")).toBeNull());

    // 変更通知で詳細を取り直した結果
    act(() => {
      queryClient.setQueryData(queryKeys.memos.detail(1), {
        ...sampleMemos[0],
        content: "別ブラウザの更新",
        revision: 3,
      });
    });

    await waitFor(() =>
      expect(screen.getByLabelText("メモ内容")).toHaveValue("別ブラウザの更新"),
    );

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "続きの入力" },
    });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(vi.mocked(updateMemo).mock.calls[1][1]).toMatchObject({
      revision: 3,
    });
  });

  it("メモを選んでいない状態で一覧の順序が変わっても、編集中のメモを切り替えない", async () => {
    const queryClient = createQueryClient();
    vi.mocked(updateMemo).mockResolvedValue({
      ...sampleMemos[0],
      content: "入力中の文章",
      revision: 2,
    });
    render(<MemoPanel onClose={onClose} />, {
      wrapper: createQueryWrapper(queryClient),
    });
    await waitFor(() => screen.getByDisplayValue("内容A"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "入力中の文章" },
    });
    // ほかのタブや共有相手の更新で、別のメモが一覧の先頭になる
    act(() => {
      queryClient.setQueryData(
        queryKeys.memos.list(),
        [sampleMemos[1], sampleMemos[0]].map(
          ({ content: _content, ...summary }) => summary,
        ),
      );
    });
    await waitFor(() =>
      expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("メモB"),
    );

    expect(screen.getByLabelText("メモ内容")).toHaveValue("入力中の文章");
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    expect(updateMemo).toHaveBeenCalledWith(1, {
      title: "メモA",
      content: "入力中の文章",
      revision: 1,
    });
  });

  describe("最初に表示したメモが一覧から消えた場合", () => {
    const renderAndRemoveFirst = async (input?: string) => {
      const queryClient = createQueryClient();
      render(<MemoPanel onClose={onClose} />, {
        wrapper: createQueryWrapper(queryClient),
      });
      await waitFor(() => screen.getByDisplayValue("内容A"));
      if (input !== undefined) {
        fireEvent.change(screen.getByLabelText("メモ内容"), {
          target: { value: input },
        });
      }
      // 再取得で、ほかの場所で削除されたメモが一覧から外れる
      const { content: _content, ...rest } = sampleMemos[1];
      act(() => {
        queryClient.setQueryData(queryKeys.memos.list(), [rest]);
      });
      await waitFor(() => expect(screen.queryByText("メモA")).toBeNull());
    };

    it("未入力なら新しい先頭を表示する", async () => {
      await renderAndRemoveFirst();

      await waitFor(() =>
        expect(screen.getByLabelText("メモ内容")).toHaveValue("内容B"),
      );
      expect(updateMemo).not.toHaveBeenCalled();
    });

    it("入力していれば別のメモへ切り替えない", async () => {
      await renderAndRemoveFirst("入力中の文章");

      expect(screen.queryByDisplayValue("内容B")).toBeNull();
      expect(
        screen.getByText("メモを選択するか、新しいメモを作成してください。"),
      ).toBeInTheDocument();
    });
  });

  it("未保存の入力があるときは、ほかのブラウザの更新で上書きしない", async () => {
    const queryClient = createQueryClient();
    render(<MemoPanel onClose={onClose} />, {
      wrapper: createQueryWrapper(queryClient),
    });
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "保存前の入力" },
    });
    act(() => {
      queryClient.setQueryData(queryKeys.memos.detail(1), {
        ...sampleMemos[0],
        content: "別ブラウザの更新",
        revision: 2,
      });
    });

    expect(screen.getByLabelText("メモ内容")).toHaveValue("保存前の入力");
  });

  it("409 のときは警告を表示し、入力を残したまま上書きしない", async () => {
    vi.mocked(updateMemo).mockRejectedValue(
      new ApiError("他の変更が先に保存されています", 409),
    );

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "競合する編集" },
    });
    await waitFor(
      () => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "他の場所で先に更新された",
        );
      },
      { timeout: 3000 },
    );
    expect(screen.getByLabelText("メモ内容")).toHaveValue("競合する編集");
    expect(vi.mocked(updateMemo).mock.calls[0][1]).toMatchObject({
      revision: 1,
    });
  });

  it("保存の送信中に離脱すると、その保存が通った後の revision で送る", async () => {
    vi.mocked(updateMemo).mockImplementationOnce(() => new Promise(() => {}));
    vi.mocked(updateMemo).mockResolvedValue(sampleMemos[0]);

    renderMemoPanel();
    await waitFor(() => screen.getByDisplayValue("メモA"));

    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "送信中の入力" },
    });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    fireEvent.change(screen.getByLabelText("メモ内容"), {
      target: { value: "離脱直前の入力" },
    });
    window.dispatchEvent(new Event("pagehide"));

    expect(updateMemo).toHaveBeenCalledTimes(2);
    expect(updateMemo).toHaveBeenLastCalledWith(
      1,
      { title: "メモA", content: "離脱直前の入力", revision: 2 },
      { keepalive: true },
    );
  });

  it("本文の取得前は編集できない", async () => {
    vi.mocked(fetchMemo).mockImplementation(() => new Promise(() => {}));

    renderMemoPanel();
    await waitFor(() => screen.getByText("メモA"));

    expect(screen.getByLabelText("メモ内容")).toBeDisabled();
    expect(updateMemo).not.toHaveBeenCalled();
  });

  describe("共有", () => {
    const bobMemo: Memo = {
      ...sampleMemos[0],
      id: 3,
      user_id: 2,
      title: "bobのメモ",
      shared: true,
      shared_permission: "edit",
      owner_username: "bob",
    };

    /** alice (ID 1) としてログインした状態で描画する。 */
    const renderAsAlice = () => {
      const Wrapper = createQueryWrapper();
      render(
        <CurrentUserContext.Provider
          value={{ id: 1, username: "alice", is_admin: false }}
        >
          <MemoPanel onClose={onClose} />
        </CurrentUserContext.Provider>,
        { wrapper: Wrapper },
      );
    };

    it("自分のメモは共有を切り替えられる", async () => {
      vi.mocked(setMemoShared).mockResolvedValue({
        ...sampleMemos[0],
        shared: true,
        shared_permission: "edit",
      });
      renderAsAlice();

      const toggle = await screen.findByRole("checkbox", { name: /共有する/ });
      expect(toggle).not.toBeChecked();
      fireEvent.click(toggle);

      await waitFor(() =>
        expect(setMemoShared).toHaveBeenCalledWith(1, true, undefined),
      );
      await waitFor(() =>
        expect(
          screen.getByRole("checkbox", { name: /共有する/ }),
        ).toBeChecked(),
      );
      expect(screen.getByTitle("共有中")).toBeInTheDocument();
    });

    it("共有されたメモは作成者名を表示し、削除と共有の切り替えを出さない", async () => {
      vi.mocked(fetchMemos).mockResolvedValue(
        [bobMemo].map(({ content: _content, ...summary }) => summary),
      );
      vi.mocked(fetchMemo).mockResolvedValue(structuredClone(bobMemo));
      renderAsAlice();

      await screen.findByText("bobのメモ");
      expect(screen.getByTitle("bob さんから共有")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "「bobのメモ」を削除" }),
      ).toBeNull();
      expect(
        screen.getByText(/bob さんが共有したメモです/),
      ).toBeInTheDocument();
      expect(screen.queryByRole("checkbox", { name: /共有する/ })).toBeNull();
      // 本文は編集できる
      await waitFor(() =>
        expect(screen.getByLabelText("メモ内容")).not.toBeDisabled(),
      );
    });

    /** 指定した権限の共有メモだけを一覧に持つ状態にする。 */
    const shareBobMemo = (shared_permission: "view" | "manage") => {
      const memo: Memo = { ...bobMemo, shared_permission };
      vi.mocked(fetchMemos).mockResolvedValue(
        [memo].map(({ content: _content, ...summary }) => summary),
      );
      vi.mocked(fetchMemo).mockResolvedValue(memo);
    };

    it("閲覧のみのメモは本文を編集できない", async () => {
      shareBobMemo("view");
      renderAsAlice();

      await waitFor(() =>
        expect(screen.getByLabelText("メモ内容")).not.toBeDisabled(),
      );
      expect(screen.getByLabelText("メモ内容")).toHaveAttribute("readonly");
      expect(screen.getByLabelText("メモタイトル")).toHaveAttribute("readonly");
    });

    it("管理権限があれば削除でき、共有を解除すると一覧から外れる", async () => {
      shareBobMemo("manage");
      vi.mocked(setMemoShared).mockResolvedValue({
        ...bobMemo,
        shared: false,
        shared_permission: "manage",
      });
      renderAsAlice();

      const toggle = await screen.findByRole("checkbox", { name: /共有する/ });
      expect(
        screen.getByRole("button", { name: "「bobのメモ」を削除" }),
      ).toBeInTheDocument();
      fireEvent.click(toggle);

      await waitFor(() => expect(screen.queryByText("bobのメモ")).toBeNull());
    });

    it("作成者は共有相手の権限を変えられる", async () => {
      vi.mocked(fetchMemos).mockResolvedValue(
        [{ ...sampleMemos[0], shared: true }].map(
          ({ content: _content, ...summary }) => summary,
        ),
      );
      vi.mocked(setMemoShared).mockResolvedValue({
        ...sampleMemos[0],
        shared: true,
        shared_permission: "manage",
      });
      renderAsAlice();

      const select = await screen.findByRole("combobox", {
        name: "共有相手の権限",
      });
      fireEvent.change(select, { target: { value: "manage" } });

      await waitFor(() =>
        expect(setMemoShared).toHaveBeenCalledWith(1, true, "manage"),
      );
      await waitFor(() => expect(select).toHaveValue("manage"));
    });
  });
});
