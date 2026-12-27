import { describe, it, expect } from "vitest";
import { reapplyTaskEdits } from "../utils/taskMerge";
import { baseTask, taskWithChecklists, taskWithSubtasks } from "./testUtils";
import type { LocalTask, TempId } from "../types";

const asLocal = (t: unknown) => structuredClone(t) as LocalTask;

describe("reapplyTaskEdits", () => {
  it("編集した項目は残し、編集していない項目は最新を取り込む", () => {
    const base = asLocal(baseTask);
    const mine = { ...base, content: "自分の本文" };
    const latest = {
      ...base,
      content: "他者の本文",
      due_date: "2026-01-01",
      completed: true,
      revision: 5,
    };

    const { task: merged } = reapplyTaskEdits(base, mine, latest);

    expect(merged.content).toBe("自分の本文");
    expect(merged.due_date).toBe("2026-01-01");
    expect(merged.completed).toBe(true);
    expect(merged.revision).toBe(5);
  });

  it("チェックリスト: 自分の編集・削除・追加と他者の追加・編集を両立する", () => {
    const base = asLocal(taskWithChecklists);
    const [a, b] = base.checklists;
    const added = {
      ...a,
      id: "__new__1" as TempId,
      content: "自分が追加",
    };
    const mine = {
      ...base,
      checklists: [{ ...a, content: "Aを自分が編集" }, added],
    }; // b は自分が削除
    const theirsNew = { ...a, id: 103, content: "他者が追加" };
    const latest = {
      ...base,
      revision: 2,
      checklists: [a, { ...b, completed: false }, theirsNew],
    };

    const { task: merged } = reapplyTaskEdits(base, mine, latest);

    expect(merged.checklists.map((c) => c.content)).toEqual([
      "Aを自分が編集",
      "他者が追加",
      "自分が追加",
    ]);
  });

  it("サブタスク: 内容は自分の編集を残し、配下のチェックリストは最新を取り込む", () => {
    const base = asLocal(taskWithSubtasks);
    const sub = base.subtasks[0];
    const mine = {
      ...base,
      subtasks: [{ ...sub, content: "自分のサブタスク" }],
    };
    const newItem = { ...sub.checklists[0], id: 999, content: "他者の項目" };
    const latest = {
      ...base,
      revision: 3,
      subtasks: [{ ...sub, checklists: [...sub.checklists, newItem] }],
    };

    const { task: merged } = reapplyTaskEdits(base, mine, latest);

    expect(merged.subtasks[0].content).toBe("自分のサブタスク");
    expect(merged.subtasks[0].checklists.map((c) => c.id)).toContain(999);
  });

  it("他者が削除した項目は復活させない", () => {
    const base = asLocal(taskWithChecklists);
    const mine = asLocal(base);
    const latest = { ...base, checklists: [base.checklists[0]] };

    const { task: merged } = reapplyTaskEdits(base, mine, latest);

    expect(merged.checklists).toHaveLength(1);
  });

  it("自分が並び替えた順序を維持する", () => {
    const base = asLocal(taskWithChecklists);
    const mine = { ...base, checklists: [...base.checklists].reverse() };
    const latest = { ...base, revision: 2 };

    const { task: merged } = reapplyTaskEdits(base, mine, latest);

    expect(merged.checklists.map((c) => c.id)).toEqual([102, 101]);
  });

  it("編集した項目を他者が削除していたら、新規項目として残して件数を返す", () => {
    const base = asLocal(taskWithChecklists);
    const [a, b] = base.checklists;
    const mine = {
      ...base,
      checklists: [a, { ...b, content: "Bを自分が編集" }],
    };
    const latest = { ...base, revision: 2, checklists: [a] };

    const { task, revived } = reapplyTaskEdits(base, mine, latest);

    expect(revived).toBe(1);
    expect(task.checklists).toHaveLength(2);
    expect(task.checklists[1]).toMatchObject({ content: "Bを自分が編集" });
    expect(typeof task.checklists[1].id).toBe("string");
  });

  it("編集したサブタスクを他者が削除していたら、配下のチェックリストごと新規項目として残す", () => {
    const base = asLocal(taskWithSubtasks);
    const sub = base.subtasks[0];
    const mine = {
      ...base,
      subtasks: [{ ...sub, content: "自分の編集" }],
    };
    const latest = { ...base, revision: 2, subtasks: [] };

    const { task, revived } = reapplyTaskEdits(base, mine, latest);

    expect(revived).toBe(1);
    expect(task.subtasks).toHaveLength(1);
    const revivedSub = task.subtasks[0];
    expect(typeof revivedSub.id).toBe("string");
    expect(revivedSub.content).toBe("自分の編集");
    for (const c of revivedSub.checklists) {
      expect(typeof c.id).toBe("string");
      expect(c.subtask_id).toBe(revivedSub.id);
    }
  });

  it("編集していない項目は、他者が削除しても件数に含めない", () => {
    const base = asLocal(taskWithChecklists);
    const { revived } = reapplyTaskEdits(base, asLocal(base), {
      ...base,
      checklists: [],
    });

    expect(revived).toBe(0);
  });

  it("並べ替えただけのサブタスクは、他者が削除したら復活させない", () => {
    const base = asLocal(taskWithSubtasks);
    const first = { ...base.subtasks[0], position: 1000 };
    const second = { ...first, id: 999, position: 2000, checklists: [] };
    base.subtasks = [first, second];
    // moveSubtask と同じく、並べ替えた後の順で position を振り直す
    const mine = {
      ...base,
      subtasks: [
        { ...second, position: 1000 },
        { ...first, position: 2000 },
      ],
    };
    const latest = { ...base, revision: 2, subtasks: [second] };

    const { task, revived } = reapplyTaskEdits(base, mine, latest);

    expect(revived).toBe(0);
    expect(task.subtasks.map((s) => s.id)).toEqual([999]);
  });

  it("サブタスク内のチェックリストを並べ替えただけなら、他者が削除したサブタスクは復活させない", () => {
    const base = asLocal(taskWithSubtasks);
    const sub = base.subtasks[0];
    const item = sub.checklists[0];
    sub.checklists = [item, { ...item, id: 999 }];
    const mine = {
      ...base,
      subtasks: [{ ...sub, checklists: [...sub.checklists].reverse() }],
    };
    const latest = { ...base, revision: 2, subtasks: [] };

    const { task, revived } = reapplyTaskEdits(base, mine, latest);

    expect(revived).toBe(0);
    expect(task.subtasks).toEqual([]);
  });
});
