// 保存応答の revision に応じたマージのテスト
import { describe, it, expect } from "vitest";
import {
  applyReloadedTask,
  applySavedTask,
  needsTaskReload,
} from "../utils/taskRevision";
import { baseTask, taskWithChecklists } from "./testUtils";

const prev = { ...taskWithChecklists, revision: 3 };

describe("needsTaskReload", () => {
  it("応答の revision が手元の値 + 1 のときだけ取り直さないこと", () => {
    expect(needsTaskReload(prev, { revision: 4 })).toBe(false);
    expect(needsTaskReload(prev, { revision: 5 })).toBe(true);
  });
});

describe("applySavedTask", () => {
  it("直後の revision なら応答をマージして revision を進めること", () => {
    expect(applySavedTask(prev, { completed: true, revision: 4 })).toEqual({
      ...prev,
      completed: true,
      revision: 4,
    });
  });

  it("間に他の更新があれば revision を進めないこと", () => {
    expect(applySavedTask(prev, { completed: true, revision: 5 })).toEqual({
      ...prev,
      completed: true,
    });
  });

  it("手元が応答以上に新しければ何も変えないこと", () => {
    expect(applySavedTask(prev, { completed: true, revision: 3 })).toBe(prev);
  });
});

describe("applyReloadedTask", () => {
  it("新しい詳細に置き換え、カラムと並び順は保つこと", () => {
    const fetched = { ...baseTask, column_id: 99, position: 9, revision: 5 };
    expect(applyReloadedTask(prev, fetched)).toEqual({
      ...fetched,
      column_id: prev.column_id,
      position: prev.position,
    });
  });
});
