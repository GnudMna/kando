import { useCallback, useRef, useState } from "react";

/**
 * インライン追加フォーム (行・カラム) の入力値と送信状態を管理する。
 * 応答待ちの間の再送信は無視する。
 * @returns 入力値・送信中フラグ・`reset` (フォームの開閉時に呼ぶ)・`submit`
 */
export function useInlineAdd() {
  const [title, setTitle] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  // フォームを開閉するたびに進め、閉じたフォームの応答を区別する
  const sessionRef = useRef(0);
  // 再描画の前に届く 2 回目の送信も止めるため、state ではなく ref で持つ
  const pendingSessionRef = useRef<number | null>(null);

  const reset = useCallback(() => {
    sessionRef.current += 1;
    setTitle("");
    setIsSubmitting(false);
  }, []);

  /**
   * 入力値を追加する。
   * @param add - 追加処理。成功したら `true` を返す
   * @param onAdded - 成功し、フォームが開閉されていないときに呼ぶ
   */
  const submit = useCallback(
    async (
      add: (title: string) => Promise<boolean>,
      onAdded: () => void,
    ): Promise<void> => {
      const trimmed = title.trim();
      const session = sessionRef.current;
      if (!trimmed || pendingSessionRef.current === session) return;
      pendingSessionRef.current = session;
      setIsSubmitting(true);
      const added = await add(trimmed);
      if (sessionRef.current !== session) return;
      pendingSessionRef.current = null;
      setIsSubmitting(false);
      if (added) onAdded();
    },
    [title],
  );

  return { title, setTitle, isSubmitting, reset, submit };
}
