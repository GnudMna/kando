// useTaskReload の応答順のテスト
import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTaskReload } from "../hooks/useTaskReload";
import * as tasksApi from "../api/tasks";
import type { Task } from "../types";
import { baseTask } from "./testUtils";

vi.mock("../api/tasks");

describe("useTaskReload", () => {
  it("要求が重なったら最後の要求の応答だけを反映すること", async () => {
    const resolvers: ((task: Task) => void)[] = [];
    vi.mocked(tasksApi.fetchTask).mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve)),
    );
    const onTaskPatched = vi.fn();
    const { result } = renderHook(() => useTaskReload(onTaskPatched));

    await act(async () => {
      const first = result.current(baseTask.id);
      const second = result.current(baseTask.id);
      resolvers[0]({ ...baseTask, revision: 2 });
      await first;
      expect(onTaskPatched).not.toHaveBeenCalled();
      resolvers[1]({ ...baseTask, revision: 3 });
      await second;
    });

    expect(onTaskPatched).toHaveBeenCalledTimes(1);
    const updater = onTaskPatched.mock.calls[0][1] as (prev: Task) => Task;
    expect(updater(baseTask).revision).toBe(3);
  });
});
