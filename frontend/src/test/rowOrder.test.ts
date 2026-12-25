import { describe, expect, it } from "vitest";
import { applyRowPositions } from "../hooks/useBoard/boardCache";
import { computeMoveRow } from "../hooks/useBoard/boardOptimisticUpdates";
import type { Row } from "../types";

const rows = [1, 2, 3].map(
  (id) => ({ id, position: id * 1000, columns: [] }) as unknown as Row,
);

describe("行の並べ替え", () => {
  it("隣の行を越える position を計算する", () => {
    expect(computeMoveRow(rows, 3, "up")?.position).toBe(1500);
    expect(computeMoveRow(rows, 2, "up")?.position).toBe(500);
    expect(computeMoveRow(rows, 1, "down")?.position).toBe(2500);
    expect(computeMoveRow(rows, 2, "down")?.position).toBe(4000);
  });

  it("端の行は外側へ動かせない", () => {
    expect(computeMoveRow(rows, 1, "up")).toBeNull();
    expect(computeMoveRow(rows, 3, "down")).toBeNull();
  });

  it("前後が同じ position でも 1 回で 1 つだけ動く", () => {
    const tied = [1000, 1000, 2000].map(
      (position, i) => ({ id: i + 1, position, columns: [] }) as unknown as Row,
    );

    const move = computeMoveRow(tied, 3, "up");

    expect(move?.afterRowId).toBe(1);
    expect(
      applyRowPositions(tied, move?.updates ?? []).map((row) => row.id),
    ).toEqual([1, 3, 2]);
  });

  it("position を反映して並べ直す", () => {
    const next = applyRowPositions(rows, [{ id: 3, position: 500 }]);

    expect(next.map((row) => row.id)).toEqual([3, 1, 2]);
    expect(next[1]).toBe(rows[0]);
  });
});
