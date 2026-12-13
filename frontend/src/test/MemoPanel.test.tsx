import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoPanel } from "../components/MemoPanel";
import {
  createMemo,
  deleteMemo,
  fetchMemo,
  fetchMemos,
  updateMemo,
} from "../api/memos";
import type { Memo } from "../api/memos";
import { useAppNavigation } from "../providers/useAppNavigation";
import { createQueryWrapper } from "./testUtils";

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
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    tasks: [],
  },
  {
    id: 2,
    user_id: 1,
    title: "メモB",
    content: "内容B",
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

    resolveFirst({ ...sampleMemos[0], content: "1回目" });
    await waitFor(() => expect(updateMemo).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(vi.mocked(updateMemo).mock.calls[1][1]).toEqual({
      title: "メモA",
      content: "2回目",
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
      { title: "メモA", content: "離脱前の入力" },
      { keepalive: true },
    );
    expect(beforeUnload.defaultPrevented).toBe(false);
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

  it("本文の取得前は編集できない", async () => {
    vi.mocked(fetchMemo).mockImplementation(() => new Promise(() => {}));

    renderMemoPanel();
    await waitFor(() => screen.getByText("メモA"));

    expect(screen.getByLabelText("メモ内容")).toBeDisabled();
    expect(updateMemo).not.toHaveBeenCalled();
  });
});
