// useKanbanTouchSensor (かんばんのタッチドラッグ) のユニットテスト
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { SensorAPI } from "@hello-pangea/dnd";
import { useKanbanTouchSensor } from "../hooks/useKanbanTouchSensor";

/**
 * jsdom にない PointerEvent の代わりに、必要な項目を持つイベントを送る。
 * @param type - イベント名
 * @param init - 上書きするプロパティ
 */
function pointer(type: string, init: Record<string, unknown> = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    clientX: 100,
    clientY: 100,
    ...init,
  });
  window.dispatchEvent(event);
  return event;
}

/** センサーを登録し、ドラッグ操作のモックを返す。 */
function setup({ draggableId = "task-1" as string | null } = {}) {
  const drag = { move: vi.fn(), drop: vi.fn(), cancel: vi.fn() };
  const preDrag = { fluidLift: vi.fn(() => drag), abort: vi.fn() };
  const api = {
    findClosestDraggableId: vi.fn(() => draggableId),
    tryGetLock: vi.fn(() => preDrag),
  };
  const hook = renderHook(() =>
    useKanbanTouchSensor(api as unknown as SensorAPI),
  );
  return { api, preDrag, drag, ...hook };
}

describe("useKanbanTouchSensor", () => {
  const root = document.documentElement;

  beforeEach(() => {
    vi.useFakeTimers();
    root.setPointerCapture = vi.fn();
    root.hasPointerCapture = vi.fn(() => true);
    root.releasePointerCapture = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(root, "setPointerCapture");
    Reflect.deleteProperty(root, "hasPointerCapture");
    Reflect.deleteProperty(root, "releasePointerCapture");
    document.body.innerHTML = "";
  });

  it("長押しで持ち上げ、移動して指を離すとドロップする", () => {
    const { preDrag, drag } = setup();

    pointer("pointerdown");
    vi.advanceTimersByTime(159);
    expect(preDrag.fluidLift).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(preDrag.fluidLift).toHaveBeenCalledWith({ x: 100, y: 100 });

    pointer("pointermove", { clientX: 150, clientY: 120 });
    expect(drag.move).toHaveBeenCalledWith({ x: 150, y: 120 });

    pointer("pointerup");
    expect(drag.drop).toHaveBeenCalledWith({ shouldBlockNextClick: true });
    expect(root.releasePointerCapture).toHaveBeenCalledWith(1);
  });

  it("長押し前に大きく動いたらスクロールとみなして取りやめる", () => {
    const { preDrag } = setup();

    pointer("pointerdown");
    pointer("pointermove", { clientY: 137 });
    vi.advanceTimersByTime(200);

    expect(preDrag.abort).toHaveBeenCalledTimes(1);
    expect(preDrag.fluidLift).not.toHaveBeenCalled();
  });

  it("長押し前に指を離したら持ち上げない", () => {
    const { preDrag } = setup();

    pointer("pointerdown");
    pointer("pointerup");
    vi.advanceTimersByTime(200);

    expect(preDrag.abort).toHaveBeenCalledTimes(1);
    expect(preDrag.fluidLift).not.toHaveBeenCalled();
  });

  it("別の指のイベントは無視する", () => {
    const { drag } = setup();

    pointer("pointerdown");
    vi.advanceTimersByTime(160);
    pointer("pointermove", { pointerId: 2, clientX: 300 });
    pointer("pointerup", { pointerId: 2 });

    expect(drag.move).not.toHaveBeenCalled();
    expect(drag.drop).not.toHaveBeenCalled();
  });

  it("ドラッグ中だけ touchmove を止める", () => {
    setup();
    const touchMove = () => {
      const event = new Event("touchmove", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    pointer("pointerdown");
    expect(touchMove()).toBe(false);
    vi.advanceTimersByTime(160);
    expect(touchMove()).toBe(true);
    pointer("pointerup");
    expect(touchMove()).toBe(false);
  });

  it("pointercancel でドラッグを取り消す", () => {
    const { drag } = setup();

    pointer("pointerdown");
    vi.advanceTimersByTime(160);
    pointer("pointercancel");

    expect(drag.cancel).toHaveBeenCalledTimes(1);
    expect(drag.drop).not.toHaveBeenCalled();
  });

  it("ドラッグ中にアンマウントしたら取り消す", () => {
    const { drag, unmount } = setup();

    pointer("pointerdown");
    vi.advanceTimersByTime(160);
    unmount();

    expect(drag.cancel).toHaveBeenCalledTimes(1);
  });

  it("画面端で保持すると、その行のカラム列を横スクロールする", () => {
    const columns = document.createElement("div");
    columns.className = "board-row-columns";
    columns.getBoundingClientRect = () =>
      ({ left: 0, right: 400, top: 0, bottom: 200 }) as DOMRect;
    document.body.appendChild(columns);
    setup();

    pointer("pointerdown", { clientX: 390 });
    vi.advanceTimersByTime(160);
    vi.advanceTimersToNextFrame();

    expect(columns.scrollLeft).toBeGreaterThan(0);
    pointer("pointerup");
  });

  it.each([
    ["マウス操作", { pointerType: "mouse" }],
    ["2 本目の指", { isPrimary: false }],
  ])("%s では始めない", (_label, init) => {
    const { api } = setup();

    pointer("pointerdown", init);

    expect(api.tryGetLock).not.toHaveBeenCalled();
  });

  it("ドラッグ対象の外では始めない", () => {
    const { api } = setup({ draggableId: null });

    pointer("pointerdown");

    expect(api.tryGetLock).not.toHaveBeenCalled();
  });

  it("ポインターを捕捉できなければ取りやめる", () => {
    root.setPointerCapture = vi.fn(() => {
      throw new Error("capture failed");
    });
    const { preDrag } = setup();

    pointer("pointerdown");
    vi.advanceTimersByTime(200);

    expect(preDrag.abort).toHaveBeenCalledTimes(1);
    expect(preDrag.fluidLift).not.toHaveBeenCalled();
  });
});
