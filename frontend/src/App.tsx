import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Moon,
  Sun,
  NotebookPen,
  LogOut,
  UserRound,
  UsersRound,
} from "lucide-react";
import { fetchMe, queryKeys } from "./api";
import { AccountDialog } from "./components/account/AccountDialog";
import { UserAdminDialog } from "./components/account/UserAdminDialog";
import { CurrentUserContext } from "./context/currentUserContext";
import { KanbanBoard } from "./components/kanban/KanbanBoard";
import { ErrorBanner } from "./components/ErrorBanner";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LoginScreen } from "./components/LoginScreen";
import { MemoPanel } from "./components/MemoPanel";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ServerUnavailableScreen } from "./components/ServerUnavailableScreen";
import { useAuth } from "./hooks/useAuth";
import { useRealtimeSync } from "./hooks/useRealtimeSync";
import { useAppNavigation } from "./context/useAppNavigation";
import { OperationErrorProvider } from "./providers/OperationErrorProvider";
import { useOperationError } from "./context/useOperationError";

type ThemeMode = "dark" | "light";

const THEME_STORAGE_KEY = "kando-theme";
const LIGHT_SCHEME_QUERY = "(prefers-color-scheme: light)";

/**
 * 保存済みのテーマを読み出す。未保存・不正値なら `null`。
 * @returns 保存済みのテーマ
 */
function readStoredTheme(): ThemeMode | null {
  if (typeof window === "undefined") return null;
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : null;
}

/**
 * OS のカラースキーム設定からテーマを決める。判定できなければダーク。
 * @returns OS 設定に対応するテーマ
 */
function readSystemTheme(): ThemeMode {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia(LIGHT_SCHEME_QUERY).matches ? "light" : "dark";
}

/**
 * テーマを管理する。利用者が切り替えるまでは OS 設定に追従し、
 * 切り替えた後は保存したテーマを使う。
 * @returns 現在のテーマと切り替え関数
 */
function useThemeMode() {
  const [storedTheme, setStoredTheme] = useState<ThemeMode | null>(
    readStoredTheme,
  );
  const [systemTheme, setSystemTheme] = useState<ThemeMode>(readSystemTheme);
  const themeMode = storedTheme ?? systemTheme;

  useEffect(() => {
    if (!window.matchMedia) return;
    const query = window.matchMedia(LIGHT_SCHEME_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? "light" : "dark");
    };
    query.addEventListener?.("change", handleChange);
    return () => query.removeEventListener?.("change", handleChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
  }, [themeMode]);

  const toggleTheme = () => {
    const next: ThemeMode = themeMode === "dark" ? "light" : "dark";
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    setStoredTheme(next);
  };

  return { themeMode, toggleTheme };
}

/**
 * アプリケーションのルートレイアウトを描画する。
 * @returns ルートアプリの JSX 要素
 */
function App() {
  const {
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
  } = useAuth();

  const { themeMode, toggleTheme } = useThemeMode();

  const { memoOpen, setMemoOpen, closeMemo } = useAppNavigation();

  const isDarkMode = themeMode === "dark";

  // 認証確認中はスピナーなしで待機(チラつき防止)
  if (status === "checking") {
    return null;
  }

  // サーバーに接続できない場合は、登録とログインのどちらを出すか決められないため接続エラーを表示
  if (status === "unavailable") {
    return <ServerUnavailableScreen onRetry={retry} />;
  }

  // ユーザー未登録の場合は登録画面を表示(初回セットアップ)
  if (status === "unregistered") {
    return (
      <LoginScreen
        initialMode="register"
        allowRegister
        onLogin={login}
        onRegister={register}
        error={error}
        onClearError={clearError}
      />
    );
  }

  // 未ログインの場合はログイン画面を表示
  if (status === "unauthenticated") {
    return (
      <LoginScreen
        onLogin={login}
        onRegister={register}
        error={error}
        onClearError={clearError}
      />
    );
  }

  return (
    <OperationErrorProvider>
      <AuthenticatedApp
        status={status}
        logout={logout}
        logoutUnsaved={logoutUnsaved}
        confirmLogout={confirmLogout}
        cancelLogout={cancelLogout}
        authError={error}
        clearAuthError={clearError}
        onToggleTheme={toggleTheme}
        isDarkMode={isDarkMode}
        memoOpen={memoOpen}
        setMemoOpen={setMemoOpen}
        closeMemo={closeMemo}
      />
    </OperationErrorProvider>
  );
}

type AuthenticatedAppProps = {
  status: ReturnType<typeof useAuth>["status"];
  logout: () => Promise<void>;
  logoutUnsaved: boolean;
  confirmLogout: () => Promise<void>;
  cancelLogout: () => void;
  authError: string | null;
  clearAuthError: () => void;
  onToggleTheme: () => void;
  isDarkMode: boolean;
  memoOpen: boolean;
  setMemoOpen: Dispatch<SetStateAction<boolean>>;
  closeMemo: () => void;
};

function AuthenticatedApp({
  status,
  logout,
  logoutUnsaved,
  confirmLogout,
  cancelLogout,
  authError,
  clearAuthError,
  onToggleTheme,
  isDarkMode,
  memoOpen,
  setMemoOpen,
  closeMemo,
}: AuthenticatedAppProps) {
  const { error: operationError, clearError } = useOperationError();
  // ほかのブラウザでの変更を受け取って表示を最新にする
  useRealtimeSync();
  const bannerError = authError ?? operationError;
  const dismissBanner = authError ? clearAuthError : clearError;
  // 所有者だけの操作の表示切り替えと、ヘッダーのユーザー名・管理メニューに使う
  const { data: me = null } = useQuery({
    queryKey: queryKeys.me,
    queryFn: fetchMe,
    staleTime: Infinity,
  });
  const [accountOpen, setAccountOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  return (
    <CurrentUserContext.Provider value={me}>
      <div className="App app-shell">
        <header className="app-header">
          <div className="app-header-inner">
            <div className="app-brand">
              <img
                src="/favicon.svg"
                alt=""
                className="app-logo"
                aria-hidden="true"
              />
              <h1 className="app-title">Kando</h1>
            </div>
            <div className="app-header-right">
              {status === "authenticated" && (
                <button
                  type="button"
                  className={`header-btn${memoOpen ? " is-active" : ""}`}
                  onClick={() => setMemoOpen((prev) => !prev)}
                  aria-label="メモ帳を開く"
                  aria-expanded={memoOpen}
                >
                  <NotebookPen size={16} />
                  <span className="header-btn-label">メモ帳</span>
                </button>
              )}
              {me?.is_admin && (
                <button
                  type="button"
                  className="header-btn"
                  onClick={() => setAdminOpen(true)}
                  aria-label="ユーザー管理を開く"
                >
                  <UsersRound size={16} />
                  <span className="header-btn-label">ユーザー管理</span>
                </button>
              )}
              {me && (
                <button
                  type="button"
                  className="header-btn"
                  onClick={() => setAccountOpen(true)}
                  aria-label={`アカウント (${me.username})`}
                  title="アカウント"
                >
                  <UserRound size={16} />
                  <span className="header-btn-label">{me.username}</span>
                </button>
              )}
              <button
                type="button"
                className="header-btn header-icon-btn"
                onClick={onToggleTheme}
                aria-label={
                  isDarkMode
                    ? "ライトモードに切り替え"
                    : "ダークモードに切り替え"
                }
                title={isDarkMode ? "ライトモード" : "ダークモード"}
              >
                {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              {status === "authenticated" && (
                <button
                  type="button"
                  className="header-btn header-icon-btn"
                  onClick={logout}
                  aria-label="ログアウト"
                  title="ログアウト"
                >
                  <LogOut size={16} />
                </button>
              )}
            </div>
          </div>
        </header>
        {bannerError && (
          <div className="app-error-banner-wrap">
            <ErrorBanner message={bannerError} onDismiss={dismissBanner} />
          </div>
        )}
        <main className="app-main">
          <ErrorBoundary>
            <KanbanBoard />
          </ErrorBoundary>
        </main>
        {memoOpen && status === "authenticated" && (
          <MemoPanel onClose={closeMemo} />
        )}
        {accountOpen && <AccountDialog onClose={() => setAccountOpen(false)} />}
        {adminOpen && <UserAdminDialog onClose={() => setAdminOpen(false)} />}
        {logoutUnsaved && (
          <ConfirmDialog
            title="保存できていない入力があります"
            message="保存に失敗したメモがあります。閉じたり切り替えたりしたメモの入力は元に戻せません。メモ帳に残っている入力も、ログアウトすると失われます。"
            confirmLabel="破棄してログアウト"
            onConfirm={() => void confirmLogout()}
            onCancel={cancelLogout}
          />
        )}
      </div>
    </CurrentUserContext.Provider>
  );
}

export default App;
