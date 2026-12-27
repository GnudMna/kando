import { describe, expect, it } from "vitest";
import {
  computeMoveColumnUpdate,
  computeMoveTaskUpdate,
  revertColumnMove,
  revertTaskMove,
} from "../hooks/useBoard/boardOptimisticUpdates";
import type { Row } from "../types";

const sampleRows: Row[] = [
  {
    id: 1,
    title: "行1",
    position: 1000,
    user_id: 1,
    owner_username: "alice",
    member_count: 0,
    permission: "edit",
    columns: [
      {
        id: 10,
        row_id: 1,
        title: "カラム1",
        position: 1000,
        tasks: [
          {
            id: 1,
            column_id: 10,
            content: "A",
            start_date: null,
            due_date: null,
            position: 1000,
            completed: false,
            revision: 1,
            subtasks: [],
            checklists: [],
            comments: [],
          },
          {
            id: 2,
            column_id: 10,
            content: "B",
            start_date: null,
            due_date: null,
            position: 2000,
            completed: false,
            revision: 1,
            subtasks: [],
            checklists: [],
            comments: [],
          },
        ],
      },
      {
        id: 11,
        row_id: 1,
        title: "カラム2",
        position: 2000,
        tasks: [],
      },
    ],
  },
];

const columnLocationByDroppableId = new Map([
  ["10", { rowIndex: 0, columnIndex: 0 }],
  ["11", { rowIndex: 0, columnIndex: 1 }],
]);

describe("computeMoveTaskUpdate", () => {
  it("同一カラム内でタスクを並び替えること", () => {
    const result = computeMoveTaskUpdate({
      rows: sampleRows,
      indexMap: columnLocationByDroppableId,
      srcDroppableId: "10",
      dstDroppableId: "10",
      srcIndex: 0,
      dstIndex: 1,
    });

    expect(result).not.toBeNull();
    const tasks = result!.newRows[0].columns[0].tasks;
    expect(tasks.map((t) => t.id)).toEqual([2, 1]);
    expect(tasks[1].position).toBe(3000);
  });

  it("異なるカラム間でタスクを移動すること", () => {
    const result = computeMoveTaskUpdate({
      rows: sampleRows,
      indexMap: columnLocationByDroppableId,
      srcDroppableId: "10",
      dstDroppableId: "11",
      srcIndex: 0,
      dstIndex: 0,
    });

    expect(result).not.toBeNull();
    expect(result!.newRows[0].columns[0].tasks).toHaveLength(1);
    expect(result!.newRows[0].columns[1].tasks[0].id).toBe(1);
    expect(result!.newRows[0].columns[1].tasks[0].column_id).toBe(11);
  });

  it("無効なインデックスの場合 null を返すこと", () => {
    const result = computeMoveTaskUpdate({
      rows: sampleRows,
      indexMap: columnLocationByDroppableId,
      srcDroppableId: "10",
      dstDroppableId: "10",
      srcIndex: 5,
      dstIndex: 0,
    });
    expect(result).toBeNull();
  });
});

describe("revertTaskMove", () => {
  it("移動したタスクだけを元のカラム・位置へ戻し、他の変更は保持すること", () => {
    const moved = computeMoveTaskUpdate({
      rows: sampleRows,
      indexMap: columnLocationByDroppableId,
      srcDroppableId: "10",
      dstDroppableId: "11",
      srcIndex: 0,
      dstIndex: 0,
    })!;
    // 移動の通信中に別のタスクが作成済みとなった状態
    const created = {
      ...sampleRows[0].columns[0].tasks[1],
      id: 99,
      position: 3000,
    };
    const rowsWithOther: Row[] = moved.newRows.map((r) => ({
      ...r,
      columns: r.columns.map((c) =>
        c.id === 10 ? { ...c, tasks: [...c.tasks, created] } : c,
      ),
    }));

    const reverted = revertTaskMove(rowsWithOther, 1, {
      columnId: 10,
      position: 1000,
      prevTaskId: null,
    });

    expect(reverted[0].columns[0].tasks.map((t) => t.id)).toEqual([1, 2, 99]);
    expect(reverted[0].columns[0].tasks[0].column_id).toBe(10);
    expect(reverted[0].columns[0].tasks[0].position).toBe(1000);
    expect(reverted[0].columns[1].tasks).toEqual([]);
  });

  it("同一カラム内の並び替えの失敗を、直前だったタスクの後ろへ戻すこと", () => {
    const moved = computeMoveTaskUpdate({
      rows: sampleRows,
      indexMap: columnLocationByDroppableId,
      srcDroppableId: "10",
      dstDroppableId: "10",
      srcIndex: 0,
      dstIndex: 1,
    })!;
    const reverted = revertTaskMove(moved.newRows, 1, {
      columnId: 10,
      position: 1000,
      prevTaskId: null,
    });
    expect(reverted[0].columns[0].tasks.map((t) => [t.id, t.position])).toEqual(
      [
        [1, 1000],
        [2, 2000],
      ],
    );
  });

  it("途中へ挿入し、position が振り直されていても前後と矛盾しない値にすること", () => {
    const base = sampleRows[0].columns[0].tasks[0];
    const tasks = [
      { ...base, id: 1, position: 1000 },
      { ...base, id: 3, position: 5, column_id: 11 }, // 移動中のタスク
      { ...base, id: 2, position: 20 },
      { ...base, id: 4, position: 30 },
    ];
    // 元カラム(10)が振り直され、タスク 1 が 10、タスク 2 が 20 になった状態
    const rows: Row[] = [
      {
        ...sampleRows[0],
        columns: [
          {
            ...sampleRows[0].columns[0],
            tasks: [{ ...tasks[0], position: 10 }, tasks[2], tasks[3]],
          },
          { ...sampleRows[0].columns[1], tasks: [tasks[1]] },
        ],
      },
    ];
    const reverted = revertTaskMove(rows, 3, {
      columnId: 10,
      position: 1500, // 振り直し前の古い値
      prevTaskId: 1,
    });
    const col = reverted[0].columns[0].tasks;
    expect(col.map((t) => t.id)).toEqual([1, 3, 2, 4]);
    expect(col[1].position).toBe(15);
    expect(reverted[0].columns[1].tasks).toEqual([]);
  });

  it("戻すタスクが見つからない場合は何も変えないこと", () => {
    expect(
      revertTaskMove(sampleRows, 999, {
        columnId: 10,
        position: 1000,
        prevTaskId: null,
      }),
    ).toBe(sampleRows);
  });

  it("戻し先のカラムが無い場合は何も変えないこと", () => {
    expect(
      revertTaskMove(sampleRows, 1, {
        columnId: 999,
        position: 1000,
        prevTaskId: null,
      }),
    ).toBe(sampleRows);
  });
});

describe("computeMoveColumnUpdate", () => {
  const rowIndexById = new Map([[1, 0]]);

  it("カラムの順序を変更すること", () => {
    const result = computeMoveColumnUpdate({
      rows: sampleRows,
      rowIndexById,
      rowId: 1,
      srcIndex: 1,
      dstIndex: 0,
      colId: 11,
    });

    expect(result).not.toBeNull();
    expect(result!.newRows[0].columns.map((c) => c.id)).toEqual([11, 10]);
    expect(result!.newPosition).toBe(500);
  });
});

describe("revertColumnMove", () => {
  const [first, second] = sampleRows[0].columns;
  const withColumns = (columns: Row["columns"]): Row[] => [
    { ...sampleRows[0], columns },
  ];

  it("移動したカラムだけを元の位置へ戻し、他の変更は保持すること", () => {
    // 移動の通信中にカラムの改名と追加が成功した状態
    const added = { ...second, id: 99, position: 3000 };
    const rows = withColumns([
      { ...second, title: "改名後" },
      { ...first, position: 3000 },
      added,
    ]);

    const reverted = revertColumnMove(rows, 10, {
      position: 1000,
      prevColumnId: null,
    });

    expect(reverted[0].columns.map((c) => c.id)).toEqual([10, 11, 99]);
    expect(reverted[0].columns[0].position).toBe(1000);
    expect(reverted[0].columns[1].title).toBe("改名後");
  });

  it("position が振り直されていても、直前だったカラムの後ろへ戻すこと", () => {
    const rows = withColumns([
      { ...second, position: 500 },
      { ...first, position: 5000 },
      { ...second, id: 99, position: 6000 },
    ]);

    const reverted = revertColumnMove(rows, 11, {
      position: 2000,
      prevColumnId: 10,
    });

    expect(reverted[0].columns.map((c) => c.id)).toEqual([10, 11, 99]);
    expect(reverted[0].columns[1].position).toBe(5500);
  });

  it("移動したカラムが削除されていた場合は何もしないこと", () => {
    const rows = withColumns([second]);

    expect(
      revertColumnMove(rows, 10, { position: 1000, prevColumnId: null }),
    ).toBe(rows);
  });
});
