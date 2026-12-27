/** 並び順の初期間隔。 */
const POSITION_GAP = 1000;

/** カラム内または行内の既存アイテム。 */
export type PositionSlot = {
  id: number;
  position: number;
};

/**
 * 二つの position が浮動小数の精度で区別できないかを返す。
 * @param left - 比較する値
 * @param right - 比較する値
 * @returns 同一とみなす場合は true
 */
function tooClose(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= scale * 1e-9;
}

/**
 * 希望位置が既存と衝突しないときはその値を使い、衝突するか間隔が潰れているときは
 * 並び全体を 1000 刻みに振り直す。
 * @param slots - ロック済みの既存アイテム
 * @param movingId - 移動対象の ID。新規追加では `null`
 * @param requested - クライアントが希望する position
 * @returns 採用する position と、他アイテムの振り直し
 */
export function assignPosition(
  slots: PositionSlot[],
  movingId: number | null,
  requested: number,
): { position: number; rebalance: PositionSlot[] } {
  const sorted = sortOthers(slots, movingId);

  const requestedIsFree =
    Number.isFinite(requested) &&
    requested > 0 &&
    !sorted.some((slot) => tooClose(slot.position, requested));
  if (requestedIsFree) {
    return { position: requested, rebalance: [] };
  }

  const found = sorted.findIndex((slot) => slot.position > requested);
  return renumber(sorted, found === -1 ? sorted.length : found);
}

/**
 * 指定したアイテムの直後に置く。希望位置が前後の間に収まるときはその値を使い、
 * 収まらないとき (前後が同じ値を含む) は並び全体を 1000 刻みに振り直す。
 * 直後を指定できないとき (対象が並びに無い) は {@link assignPosition} と同じ。
 * @param slots - ロック済みの既存アイテム
 * @param movingId - 移動対象の ID
 * @param afterId - 直前に来るアイテムの ID。先頭に置く場合は `null`
 * @param requested - クライアントが希望する position
 * @returns 採用する position と、他アイテムの振り直し
 */
export function assignPositionAfter(
  slots: PositionSlot[],
  movingId: number,
  afterId: number | null,
  requested: number,
): { position: number; rebalance: PositionSlot[] } {
  const sorted = sortOthers(slots, movingId);
  const afterIndex = sorted.findIndex((slot) => slot.id === afterId);
  if (afterId !== null && afterIndex === -1) {
    return assignPosition(slots, movingId, requested);
  }

  const insertAt = afterIndex + 1;
  const lower = sorted[insertAt - 1]?.position ?? 0;
  const upper = sorted[insertAt]?.position ?? Number.POSITIVE_INFINITY;
  const fits =
    requested > lower &&
    requested < upper &&
    !sorted.some((slot) => tooClose(slot.position, requested));
  return fits
    ? { position: requested, rebalance: [] }
    : renumber(sorted, insertAt);
}

/**
 * 移動対象を除いて、表示順に並べる。
 * @param slots - 既存アイテム
 * @param movingId - 移動対象の ID。新規追加では `null`
 * @returns 表示順のアイテム
 */
function sortOthers(
  slots: PositionSlot[],
  movingId: number | null,
): PositionSlot[] {
  return slots
    .filter((slot) => slot.id !== movingId)
    .sort((a, b) => a.position - b.position || a.id - b.id);
}

/**
 * 移動対象の場所を空けて、並び全体を 1000 刻みに振り直す。
 * @param sorted - 移動対象を除いた表示順のアイテム
 * @param insertAt - 移動対象を入れる添字
 * @returns 移動対象の position と、他アイテムの振り直し
 */
function renumber(
  sorted: PositionSlot[],
  insertAt: number,
): { position: number; rebalance: PositionSlot[] } {
  const sequence: Array<PositionSlot | null> = [...sorted];
  sequence.splice(insertAt, 0, null);

  const rebalance: PositionSlot[] = [];
  let position = POSITION_GAP;
  sequence.forEach((slot, index) => {
    const value = (index + 1) * POSITION_GAP;
    if (slot === null) {
      position = value;
      return;
    }
    rebalance.push({ id: slot.id, position: value });
  });
  return { position, rebalance };
}

/**
 * レスポンスボディに振り直し結果を付与する。振り直しが無い場合は元の値をそのまま返す。
 * @param item - 作成・移動したレコード
 * @param rebalanced - 振り直された他アイテム
 * @returns `rebalanced` を含むレスポンスボディ
 */
export function withRebalanced<T extends object>(
  item: T,
  rebalanced: PositionSlot[],
): T | (T & { rebalanced: PositionSlot[] }) {
  return rebalanced.length > 0 ? { ...item, rebalanced } : item;
}

/**
 * 末尾に置ける position を返す。末尾の加算が衝突する場合は全体を振り直す。
 * @param slots - ロック済みの既存アイテム
 * @returns 末尾の position と、必要な振り直し
 */
export function appendPosition(slots: PositionSlot[]): {
  position: number;
  rebalance: PositionSlot[];
} {
  const max = slots.reduce(
    (current, slot) => Math.max(current, slot.position),
    0,
  );
  return assignPosition(slots, null, max + POSITION_GAP);
}
