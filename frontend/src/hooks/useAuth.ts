import { useState, useEffect, useCallback } from "react";
import * as api from "../api";
import { setOnUnauthorized } from "../api";
import { queryClient } from "../api/queryClient";
import { flushPendingSaves, resetPendingSaves } from "../api/pendingSaves";

/** 認証フローの現在フェーズ。 */
export type AuthStatus =
  | "checking" // 認証要否を確認中
  | "unregistered" // ユーザー未登録(初回セットアップ)
  | "unauthenticated" // 未ログイン
  | "unavailable" // サーバーに接続できず登録状況を確認できない
  | "authenticated"; // 認証済み

/** `unavailable` のとき自動で再確認するまでの間隔(ミリ秒)。 */
export const AUTH_RETRY_INTERVAL_MS = 3000;

/** `useAuth` フックの戻り値型。 */
export interface UseAuthReturn {
  /** 現在の認証フェーズ */
  status: AuthStatus;
  /** ログイン処理(失敗時は `error` にメッセージを設定) */
  login: (username: string, password: string) => Promise<void>;
  /** 新規ユーザー登録(失敗時は `error` にメッセージを設定) */
  register: (username: string, password: string) => Promise<void>;
  /**
   * ログアウト処理(成功時のみキャッシュを破棄して未ログインへ遷移。失敗時は `error` に設定)。
   * 未保存の入力を保存できなかった場合は中断し、`logoutUnsaved` を `true` にする
   */
  logout: () => Promise<void>;
  /** 保存できない入力があり、ログアウトするかの確認を待っているか */
  logoutUnsaved: boolean;
  /** 未保存の入力を破棄してログアウトする */
  confirmLogout: () => Promise<void>;
  /** ログアウトをやめる */
  cancelLogout: () => void;
  /** 直近の認証エラーメッセージ。なければ `null` */
  error: string | null;
  /** 表示中のエラーメッセージをクリアする */
  clearError: () => void;
  /** 認証状態を確認し直す(`unavailable` からの再試行用) */
  retry: () => void;
}

/**
 * Cookie の JWT を検証し、無効なら登録状況を確認して認証フェーズを決める。
 * 登録状況を確認できない(サーバー停止・起動中など)ときは、ログイン画面に倒すと
 * 未登録環境でも登録画面が出なくなるため `unavailable` を返す。
 * @returns 確認結果の認証フェーズ
 */
async function resolveAuthStatus(): Promise<AuthStatus> {
  if (await api.verify()) return "authenticated";
  try {
    const result = await api.checkStatus();
    return result.hasUsers ? "unauthenticated" : "unregistered";
  } catch {
    return "unavailable";
  }
}

/**
 * 認証状態を管理するカスタムフック。
 *
 * - マウント時に Cookie の JWT を検証して認証状態を決定する
 * - トークンは HttpOnly Cookie で管理し、JS からは操作しない
 * - API が 401 を返した場合は自動的に未ログイン状態へ遷移する
 *
 * @returns 認証状態・ログイン/登録/ログアウトハンドラー・エラー情報
 */
export function useAuth(): UseAuthReturn {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [error, setError] = useState<string | null>(null);
  const [logoutUnsaved, setLogoutUnsaved] = useState(false);

  // 401 受信時に強制ログアウトするコールバックを登録する
  const handleUnauthorized = useCallback(() => {
    queryClient.clear();
    resetPendingSaves();
    setLogoutUnsaved(false);
    setStatus("unauthenticated");
  }, []);

  useEffect(() => {
    setOnUnauthorized(handleUnauthorized);
  }, [handleUnauthorized]);

  // 増やすと認証状態を確認し直す
  const [checkCount, setCheckCount] = useState(0);
  // 接続失敗のたびに増やし、同じ `unavailable` のままでも再試行タイマーを張り直す
  const [failureCount, setFailureCount] = useState(0);

  // マウント時と再確認の要求時に認証状態を確認する
  useEffect(() => {
    let cancelled = false;

    void resolveAuthStatus().then((next) => {
      if (cancelled) return;
      setStatus(next);
      if (next === "unavailable") setFailureCount((n) => n + 1);
    });

    return () => {
      cancelled = true;
    };
  }, [checkCount]);

  // 接続できない間は一定間隔で確認し直す(サーバーの起動待ちを自動で抜ける)
  useEffect(() => {
    if (status !== "unavailable") return;
    const timer = window.setTimeout(() => {
      setCheckCount((n) => n + 1);
    }, AUTH_RETRY_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [status, failureCount]);

  const retry = useCallback(() => setCheckCount((n) => n + 1), []);

  const login = useCallback(async (username: string, password: string) => {
    setError(null);
    try {
      await api.login(username, password);
      setStatus("authenticated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ログインに失敗しました");
    }
  }, []);

  const register = useCallback(async (username: string, password: string) => {
    setError(null);
    try {
      await api.register(username, password);
      setStatus("authenticated");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "ユーザー登録に失敗しました",
      );
    }
  }, []);

  const endSession = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      // Cookie が残っている可能性があるため、認証済みのままエラーを通知する
      setError(err instanceof Error ? err.message : "ログアウトに失敗しました");
      return;
    }
    queryClient.clear();
    resetPendingSaves();
    setStatus("unauthenticated");
  }, []);

  const logout = useCallback(async () => {
    setError(null);
    // セッションが消えたあとの保存は 401 になるため、先に保存し終える
    if (!(await flushPendingSaves())) {
      setLogoutUnsaved(true);
      return;
    }
    await endSession();
  }, [endSession]);

  const confirmLogout = useCallback(async () => {
    setLogoutUnsaved(false);
    setError(null);
    await endSession();
  }, [endSession]);

  const cancelLogout = useCallback(() => setLogoutUnsaved(false), []);

  const clearError = useCallback(() => setError(null), []);

  return {
    status,
    login,
    register,
    logout,
    logoutUnsaved,
    confirmLogout,
    cancelLogout,
    error,
    clearError,
    retry,
  };
}
