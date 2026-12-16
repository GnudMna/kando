import { describe, expect, it } from "vitest";
import { applyRowPositions } from "../hooks/useBoard/boardCache";
import { computeMoveRowPosition } from "../hooks/useBoard/boardOptimisticUpdates";
import type { Row } from "../types";

const rows = [1, 2, 3].map(
  (id) => ({ id, position: id * 1000, columns: [] }) as unknown as Row,
);

describe("行の並べ替え", () => {
  it("隣の行を越える position を計算する", () => {
    expect(computeMoveRowPosition(rows, 3, "up")).toBe(1500);
    expect(computeMoveRowPosition(rows, 2, "up")).toBe(500);
    expect(computeMoveRowPosition(rows, 1, "down")).toBe(2500);
    expect(computeMoveRowPosition(rows, 2, "down")).toBe(4000);
  });

  it("端の行は外側へ動かせない", () => {
    expect(computeMoveRowPosition(rows, 1, "up")).toBeNull();
    expect(computeMoveRowPosition(rows, 3, "down")).toBeNull();
  });

  it("position を反映して並べ直す", () => {
    const next = applyRowPositions(rows, [{ id: 3, position: 500 }]);

    expect(next.map((row) => row.id)).toEqual([3, 1, 2]);
    expect(next[1]).toBe(rows[0]);
  });
});
