import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { AUTH_RETRY_INTERVAL_MS, useAuth } from "../hooks/useAuth";
import * as api from "../api";
import { queryClient } from "../api/queryClient";
import { resetPendingSaves, trackPendingSave } from "../api/pendingSaves";

vi.mock("../api");

describe("useAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingSaves();
    vi.mocked(api.setOnUnauthorized).mockImplementation(() => undefined);
  });

  it("verify 成功時は authenticated になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(true);

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.status).toBe("authenticated"));
  });

  it("未登録環境では unregistered になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockResolvedValue({ hasUsers: false });

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.status).toBe("unregistered"));
  });

  it("登録済みで未ログイン時は unauthenticated になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockResolvedValue({ hasUsers: true });

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.status).toBe("unauthenticated"));
  });

  it("checkStatus 失敗時は登録・ログインを決めず unavailable になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockRejectedValue(new Error("network"));

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.status).toBe("unavailable"));
  });

  it("retry で確認し直し、接続できれば登録状況に応じた状態になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ hasUsers: false });

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("unavailable"));

    await act(async () => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.status).toBe("unregistered"));
  });

  it("unavailable の間は一定間隔で自動的に確認し直す", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(api.verify).mockResolvedValue(false);
      vi.mocked(api.checkStatus)
        .mockRejectedValueOnce(new Error("network"))
        .mockRejectedValueOnce(new Error("network"))
        .mockResolvedValueOnce({ hasUsers: false });

      const { result } = renderHook(() => useAuth());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.status).toBe("unavailable");
      expect(api.checkStatus).toHaveBeenCalledTimes(1);

      // 2 回目も失敗して unavailable のまま、さらに次の再試行が予約される
      await act(async () => {
        await vi.advanceTimersByTimeAsync(AUTH_RETRY_INTERVAL_MS);
      });
      expect(api.checkStatus).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe("unavailable");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(AUTH_RETRY_INTERVAL_MS);
      });
      expect(api.checkStatus).toHaveBeenCalledTimes(3);
      expect(result.current.status).toBe("unregistered");
    } finally {
      vi.useRealTimers();
    }
  });

  it("login 成功時は authenticated になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockResolvedValue({ hasUsers: true });
    vi.mocked(api.login).mockResolvedValue(undefined);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("unauthenticated"));

    await act(async () => {
      await result.current.login("alice", "validpassword12");
    });

    expect(api.login).toHaveBeenCalledWith("alice", "validpassword12");
    expect(result.current.status).toBe("authenticated");
    expect(result.current.error).toBeNull();
  });

  it("login 失敗時はエラーメッセージを設定する", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockResolvedValue({ hasUsers: true });
    vi.mocked(api.login).mockRejectedValue(
      new Error("ユーザー名またはパスワードが正しくありません"),
    );

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("unauthenticated"));

    await act(async () => {
      await result.current.login("alice", "wrong");
    });

    expect(result.current.status).toBe("unauthenticated");
    expect(result.current.error).toBe(
      "ユーザー名またはパスワードが正しくありません",
    );
  });

  it("register 成功時は authenticated になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockResolvedValue({ hasUsers: false });
    vi.mocked(api.register).mockResolvedValue(undefined);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("unregistered"));

    await act(async () => {
      await result.current.register("newuser", "validpassword12");
    });

    expect(api.register).toHaveBeenCalledWith("newuser", "validpassword12");
    expect(result.current.status).toBe("authenticated");
  });

  it("logout で unauthenticated になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(true);
    vi.mocked(api.logout).mockResolvedValue(undefined);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("authenticated"));

    const clearSpy = vi.spyOn(queryClient, "clear");
    await act(async () => {
      await result.current.logout();
    });

    expect(api.logout).toHaveBeenCalled();
    expect(clearSpy).toHaveBeenCalled();
    expect(result.current.status).toBe("unauthenticated");
    clearSpy.mockRestore();
  });

  it("logout は保存の完了を待ってからセッションを削除する", async () => {
    vi.mocked(api.verify).mockResolvedValue(true);
    vi.mocked(api.logout).mockResolvedValue(undefined);
    let finishSave: () => void = () => undefined;
    trackPendingSave(
      1,
      1,
      new Promise<boolean>((resolve) => {
        finishSave = () => resolve(true);
      }),
    );

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("authenticated"));

    let logout: Promise<void> = Promise.resolve();
    act(() => {
      logout = result.current.logout();
    });
    expect(api.logout).not.toHaveBeenCalled();

    await act(async () => {
      finishSave();
      await logout;
    });
    expect(api.logout).toHaveBeenCalled();
  });

  it("保存に失敗したら logout を中断し、確認後にログアウトする", async () => {
    vi.mocked(api.verify).mockResolvedValue(true);
    vi.mocked(api.logout).mockResolvedValue(undefined);
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("authenticated"));
    trackPendingSave(1, 1, Promise.resolve(false));

    await act(() => result.current.logout());
    expect(result.current.logoutUnsaved).toBe(true);
    expect(result.current.status).toBe("authenticated");
    expect(api.logout).not.toHaveBeenCalled();

    act(() => result.current.cancelLogout());
    expect(result.current.logoutUnsaved).toBe(false);

    await act(() => result.current.confirmLogout());
    expect(api.logout).toHaveBeenCalled();
    expect(result.current.status).toBe("unauthenticated");
  });

  it("logout 失敗時は authenticated のままエラーを設定しキャッシュを消さない", async () => {
    vi.mocked(api.verify).mockResolvedValue(true);
    vi.mocked(api.logout).mockRejectedValue(
      new Error("ログアウトに失敗しました"),
    );

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("authenticated"));

    const clearSpy = vi.spyOn(queryClient, "clear");
    await act(async () => {
      await result.current.logout();
    });

    expect(result.current.status).toBe("authenticated");
    expect(result.current.error).toBe("ログアウトに失敗しました");
    expect(clearSpy).not.toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it("401 コールバックで unauthenticated になる", async () => {
    vi.mocked(api.verify).mockResolvedValue(true);
    let unauthorizedHandler: (() => void) | undefined;
    vi.mocked(api.setOnUnauthorized).mockImplementation((callback) => {
      unauthorizedHandler = callback;
    });

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("authenticated"));

    act(() => {
      unauthorizedHandler?.();
    });

    expect(result.current.status).toBe("unauthenticated");
  });

  it("clearError でエラーをクリアする", async () => {
    vi.mocked(api.verify).mockResolvedValue(false);
    vi.mocked(api.checkStatus).mockResolvedValue({ hasUsers: true });
    vi.mocked(api.login).mockRejectedValue(new Error("失敗"));

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.status).toBe("unauthenticated"));

    await act(async () => {
      await result.current.login("alice", "wrong");
    });
    expect(result.current.error).toBe("失敗");

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });
});
