import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startVisibilityAwarePolling, type VisibilityDocument } from "./visibility-polling";

/** visibilityState を切り替えて visibilitychange を発火できる偽物 */
function createFakeDocument(initial: DocumentVisibilityState) {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: initial,
    addEventListener: (_type: "visibilitychange", listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: "visibilitychange", listener: () => void) => listeners.delete(listener),
  };
  const setVisibility = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    listeners.forEach((listener) => listener());
  };
  return { doc: doc as VisibilityDocument, setVisibility, listeners };
}

describe("startVisibilityAwarePolling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("表示中はすぐに 1 回取得し、その後は間隔ごとに取得する", () => {
    const { doc } = createFakeDocument("visible");
    const fetchFn = vi.fn();
    startVisibilityAwarePolling(fetchFn, 1000, { doc });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3000);
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("immediate: false のときは開始時に取得せず、間隔の経過後から取得する", () => {
    const { doc } = createFakeDocument("visible");
    const fetchFn = vi.fn();
    startVisibilityAwarePolling(fetchFn, 1000, { doc, immediate: false });
    expect(fetchFn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("非表示の間は取得せず、表示に戻ったらすぐ取得してポーリングを再開する", () => {
    const { doc, setVisibility } = createFakeDocument("visible");
    const fetchFn = vi.fn();
    startVisibilityAwarePolling(fetchFn, 1000, { doc, immediate: false });

    setVisibility("hidden");
    vi.advanceTimersByTime(5000);
    expect(fetchFn).not.toHaveBeenCalled();

    setVisibility("visible");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("開始時に非表示なら、表示されるまで取得しない", () => {
    const { doc, setVisibility } = createFakeDocument("hidden");
    const fetchFn = vi.fn();
    startVisibilityAwarePolling(fetchFn, 1000, { doc });
    vi.advanceTimersByTime(5000);
    expect(fetchFn).not.toHaveBeenCalled();
    setVisibility("visible");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("visible の通知が重なってもタイマーは 1 本だけ", () => {
    const { doc, setVisibility } = createFakeDocument("visible");
    const fetchFn = vi.fn();
    startVisibilityAwarePolling(fetchFn, 1000, { doc, immediate: false });
    setVisibility("visible");
    setVisibility("visible");
    fetchFn.mockClear();
    vi.advanceTimersByTime(1000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("停止するとタイマーとイベントの購読を解除する", () => {
    const { doc, setVisibility, listeners } = createFakeDocument("visible");
    const fetchFn = vi.fn();
    const stop = startVisibilityAwarePolling(fetchFn, 1000, { doc });
    stop();
    expect(listeners.size).toBe(0);
    setVisibility("visible");
    vi.advanceTimersByTime(5000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
