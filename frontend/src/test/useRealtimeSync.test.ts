import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { fetchRowSummaries } from "../api/board";
import { apiClient, UserChangedError } from "../api/client";
import { CLIENT_ID } from "../api/clientId";
import { createQueryClient } from "../api/queryClient";
import { queryKeys } from "../api/queryKeys";
import { fetchMe } from "../api/users";
import type { BoardCache } from "../hooks/useBoard/boardCache";
import {
  RECONNECT_INITIAL_DELAY_MS,
  REFRESH_DEBOUNCE_MS,
  REFRESH_MIN_INTERVAL_MS,
  useRealtimeSync,
} from "../hooks/useRealtimeSync";
import { createQueryWrapper } from "./testUtils";

vi.mock("../api/board");
vi.mock("../api/users");

const mockedFetchRowSummaries = vi.mocked(fetchRowSummaries);
const mockedFetchMe = vi.mocked(fetchMe);

/** テスト用の EventSource。生成されたインスタンスを記録し、イベントを手で発火する。 */
class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readyState = FakeEventSource.CONNECTING;
  private listeners = new Map<string, ((event: Event) => void)[]>();

  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }

  emit(type: string, data?: unknown) {
    if (type === "open") this.readyState = FakeEventSource.OPEN;
    const event =
      data === undefined
        ? new Event(type)
        : new MessageEvent(type, { data: JSON.stringify(data) });
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

const serverSummaries = [
  {
    id: 1,
    title: "サーバーの行",
    position: 1000,
    user_id: 1,
    owner_username: "alice",
    member_count: 0,
    permission: "edit" as const,
    column_count: 0,
    task_count: 0,
  },
];

describe("useRealtimeSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    mockedFetchRowSummaries.mockReset();
    mockedFetchRowSummaries.mockResolvedValue(serverSummaries);
  });

  afterEach(() => {
    apiClient.setUserChanged(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * タブの表示状態を切り替えて `visibilitychange` を発火する。
   * @param state - 切り替え後の表示状態
   */
  const setVisibility = (state: DocumentVisibilityState) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };

  /**
   * ボードを読み込み済みの状態でフックを描画する。
   * @returns QueryClient と描画結果
   */
  const setup = () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData<BoardCache>(queryKeys.board.list(), {
      rows: [
        {
          id: 1,
          title: "古い行",
          position: 1000,
          user_id: 1,
          owner_username: "alice",
          member_count: 0,
          permission: "edit" as const,
          columns: [],
        },
      ],
      pending: {},
      counts: {},
    });
    const rendered = renderHook(() => useRealtimeSync(), {
      wrapper: createQueryWrapper(queryClient),
    });
    return { queryClient, rendered, source: FakeEventSource.instances[0] };
  };

  it("/api/events に接続し、ほかのタブの変更で行の目次を取り直して取得済みの行を古いとする", async () => {
    const { queryClient, source } = setup();
    expect(source.url).toBe("/api/events");

    act(() => source.emit("change", { scope: "board", origin: "other-tab" }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
    const cache = queryClient.getQueryData<BoardCache>(queryKeys.board.list());
    expect(cache?.rows[0].title).toBe("サーバーの行");
    expect(cache?.pending).toEqual({ 1: "stale" });
  });

  it("自分のタブの変更は無視する", async () => {
    const { source } = setup();

    act(() => source.emit("change", { scope: "board", origin: CLIENT_ID }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));

    expect(mockedFetchRowSummaries).not.toHaveBeenCalled();
  });

  it("連続した通知は 1 回の再取得にまとめる", async () => {
    const { source } = setup();

    act(() => {
      source.emit("change", { scope: "board", origin: null });
      source.emit("change", { scope: "board", origin: null });
      source.emit("change", { scope: "board", origin: null });
    });
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
  });

  it("メモの変更ではボードを取り直さずメモを無効化する", async () => {
    const { queryClient, source } = setup();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => source.emit("change", { scope: "memos", origin: null }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));

    expect(mockedFetchRowSummaries).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.memos.all,
    });
  });

  it("このタブの更新が進行中の間は再取得を待つ", async () => {
    const { queryClient, source } = setup();
    let finish!: () => void;
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    let running!: Promise<unknown>;
    act(() => {
      running = mutation.execute(undefined);
    });

    act(() => source.emit("change", { scope: "board", origin: null }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));
    expect(mockedFetchRowSummaries).not.toHaveBeenCalled();

    await act(async () => {
      finish();
      await running;
    });
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
  });

  it("mutation を通らない更新リクエストの進行中も再取得を待つ", async () => {
    const { source } = setup();
    let respond!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            respond = resolve;
          }),
      ),
    );
    let writing!: Promise<unknown>;
    act(() => {
      writing = apiClient.request("/api/tasks/1", { method: "PUT" });
    });

    act(() => source.emit("change", { scope: "board", origin: null }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));
    expect(mockedFetchRowSummaries).not.toHaveBeenCalled();

    await act(async () => {
      respond(new Response("{}", { status: 200 }));
      await writing;
    });
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
  });

  it("取り直しは最短間隔をあけて行う", async () => {
    const { source } = setup();

    act(() => source.emit("change", { scope: "board", origin: null }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));
    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);

    act(() => source.emit("change", { scope: "board", origin: null }));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));
    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MIN_INTERVAL_MS));
    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(2);
  });

  it("再接続したときは切断中の変更に備えて取り直す", async () => {
    const { source } = setup();
    act(() => source.emit("open"));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DEBOUNCE_MS));
    expect(mockedFetchRowSummaries).not.toHaveBeenCalled();

    act(() => source.emit("open"));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
  });

  it("接続が閉じられたら認証を確かめ、待ってから接続し直す", async () => {
    const requestSpy = vi
      .spyOn(apiClient, "request")
      .mockResolvedValue({ ok: true });
    const { source } = setup();

    act(() => {
      source.close();
      source.emit("error");
    });

    expect(requestSpy).toHaveBeenCalledWith("/api/auth/verify");
    expect(FakeEventSource.instances).toHaveLength(1);

    await act(() => vi.advanceTimersByTimeAsync(RECONNECT_INITIAL_DELAY_MS));

    expect(FakeEventSource.instances).toHaveLength(2);
    requestSpy.mockRestore();
  });

  it("非表示になったら切断し、表示されたら接続し直して取り直す", async () => {
    const { source } = setup();
    act(() => source.emit("open"));

    setVisibility("hidden");
    expect(source.readyState).toBe(FakeEventSource.CLOSED);
    expect(FakeEventSource.instances).toHaveLength(1);

    setVisibility("visible");
    expect(FakeEventSource.instances).toHaveLength(2);
    act(() => FakeEventSource.instances[1].emit("open"));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
  });

  it("非表示で開いたタブは表示されるまで接続せず、接続できたら取り直す", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    setup();
    expect(FakeEventSource.instances).toHaveLength(0);

    setVisibility("visible");
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => FakeEventSource.instances[0].emit("open"));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1);
  });

  it("再接続を待つ間に非表示になったら、表示されるまで接続しない", async () => {
    vi.spyOn(apiClient, "request").mockResolvedValue({ ok: true });
    const { source } = setup();
    act(() => {
      source.close();
      source.emit("error");
    });

    setVisibility("hidden");
    await act(() => vi.advanceTimersByTimeAsync(RECONNECT_INITIAL_DELAY_MS));
    expect(FakeEventSource.instances).toHaveLength(1);

    setVisibility("visible");
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it.each([
    { name: "別の利用者に変わっていれば読み込み直す", id: 2, reloads: 1 },
    { name: "同じ利用者ならそのまま取り直す", id: 1, reloads: 0 },
  ])("表示に戻ったとき、$name", async ({ id, reloads }) => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    const me = { id: 1, username: "alice", is_admin: false };
    mockedFetchMe.mockResolvedValue({ ...me, id });
    const { queryClient, source } = setup();
    queryClient.setQueryData(queryKeys.me, me);
    act(() => source.emit("open"));

    setVisibility("hidden");
    setVisibility("visible");
    act(() => FakeEventSource.instances[1].emit("open"));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(reload).toHaveBeenCalledTimes(reloads);
    // 別の利用者のデータは反映しない
    expect(mockedFetchRowSummaries).toHaveBeenCalledTimes(1 - reloads);
  });

  it("読み込み直しを取り消した画面からは、同じ利用者に戻るまで更新を送らない", async () => {
    vi.stubGlobal("location", { reload: vi.fn() });
    const fetchSpy = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchSpy);
    const me = { id: 1, username: "alice", is_admin: false };
    mockedFetchMe.mockResolvedValue({ ...me, id: 2 });
    const { queryClient, source } = setup();
    queryClient.setQueryData(queryKeys.me, me);
    act(() => source.emit("open"));
    const reopen = async () => {
      setVisibility("hidden");
      setVisibility("visible");
      act(() =>
        FakeEventSource.instances[FakeEventSource.instances.length - 1].emit(
          "open",
        ),
      );
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MIN_INTERVAL_MS));
    };
    const save = () => apiClient.request("/api/tasks/1", { method: "PUT" });

    await reopen();
    await expect(save()).rejects.toThrow(UserChangedError);
    expect(fetchSpy).not.toHaveBeenCalled();

    mockedFetchMe.mockResolvedValue(me);
    await reopen();
    await expect(save()).resolves.toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("アンマウントで接続を閉じる", () => {
    const { rendered, source } = setup();

    rendered.unmount();

    expect(source.readyState).toBe(FakeEventSource.CLOSED);
  });
});
