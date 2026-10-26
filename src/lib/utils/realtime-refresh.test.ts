import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VisibilityDocument } from "./visibility-polling";
import {
  REALTIME_CONNECTED_INTERVAL_MS,
  REALTIME_DEBOUNCE_MS,
  REALTIME_DISCONNECTED_INTERVAL_MS,
  startRealtimeAwareRefresh,
  type RealtimeHandlers,
} from "./realtime-refresh";

/** visibilityState を切り替えて visibilitychange を発火できる偽物 */
function createFakeDocument(initial: DocumentVisibilityState) {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: initial,
    addEventListener: (_type: "visibilitychange", listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_type: "visibilitychange", listener: () => void) =>
      listeners.delete(listener),
  };
  const setVisibility = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    listeners.forEach((listener) => listener());
  };
  return { doc: doc as VisibilityDocument, setVisibility, listeners };
}

/** 購読の偽物（最後に購読した受け口と、解除された回数を持つ） */
function createFakeSubscribe() {
  const state = {
    handlers: null as RealtimeHandlers | null,
    subscribeCount: 0,
    unsubscribeCount: 0,
  };
  const subscribe = (handlers: RealtimeHandlers) => {
    state.handlers = handlers;
    state.subscribeCount += 1;
    return () => {
      state.unsubscribeCount += 1;
    };
  };
  return { subscribe, state };
}

describe("startRealtimeAwareRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("表示中は 1 回取得してから購読し、SUBSCRIBED になるまでは 60 秒ごとに取得する", () => {
    const { doc } = createFakeDocument("visible");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(state.subscribeCount).toBe(1);
    vi.advanceTimersByTime(REALTIME_DISCONNECTED_INTERVAL_MS * 2);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("SUBSCRIBED の間は 5 分ごとに 1 回だけ取得する（最初の SUBSCRIBED では取り直さない）", () => {
    const { doc } = createFakeDocument("visible");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    state.handlers!.onStatusChange(true);
    vi.advanceTimersByTime(REALTIME_CONNECTED_INTERVAL_MS - 1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    // 10 分表示したまま: 最初の 1 回 + 5 分ごとの 2 回
    vi.advanceTimersByTime(REALTIME_CONNECTED_INTERVAL_MS);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("変更の通知が続けて来ても、まとめて 1 回だけ取り直す", () => {
    const { doc } = createFakeDocument("visible");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    state.handlers!.onStatusChange(true);
    for (let i = 0; i < 20; i++) state.handlers!.onChange();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REALTIME_DEBOUNCE_MS);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    // まとめた後の通知は次の 1 回になる
    state.handlers!.onChange();
    vi.advanceTimersByTime(REALTIME_DEBOUNCE_MS);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("接続が切れている間は 60 秒ごとに戻し、つながり直したら 1 回取り直して 5 分ごとに戻す", () => {
    const { doc } = createFakeDocument("visible");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    state.handlers!.onStatusChange(true);
    state.handlers!.onStatusChange(false);
    vi.advanceTimersByTime(REALTIME_DISCONNECTED_INTERVAL_MS * 3);
    expect(fetchFn).toHaveBeenCalledTimes(4);
    state.handlers!.onStatusChange(true);
    vi.advanceTimersByTime(REALTIME_DEBOUNCE_MS);
    expect(fetchFn).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(
      REALTIME_CONNECTED_INTERVAL_MS - REALTIME_DEBOUNCE_MS - 1
    );
    expect(fetchFn).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(1);
    expect(fetchFn).toHaveBeenCalledTimes(6);
  });

  it("非表示の間は購読をやめて取得もせず、表示に戻ったら 1 回取得してから購読し直す", () => {
    const { doc, setVisibility } = createFakeDocument("visible");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    const oldHandlers = state.handlers!;
    oldHandlers.onStatusChange(true);
    oldHandlers.onChange();
    setVisibility("hidden");
    expect(state.unsubscribeCount).toBe(1);
    vi.advanceTimersByTime(REALTIME_CONNECTED_INTERVAL_MS * 2);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    // 解除した購読から遅れて届いた通知は無視する
    oldHandlers.onChange();
    vi.advanceTimersByTime(REALTIME_DEBOUNCE_MS);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(state.subscribeCount).toBe(2);
    // 表示に戻った直後は、SUBSCRIBED になるまで 60 秒ごと
    vi.advanceTimersByTime(REALTIME_DISCONNECTED_INTERVAL_MS);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("開始時にタブが非表示なら、表示されるまで取得も購読もしない", () => {
    const { doc, setVisibility } = createFakeDocument("hidden");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    vi.advanceTimersByTime(REALTIME_DISCONNECTED_INTERVAL_MS * 5);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(state.subscribeCount).toBe(0);
    setVisibility("visible");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(state.subscribeCount).toBe(1);
  });

  it("止めたら購読・タイマー・visibilitychange の購読をすべて解除する", () => {
    const { doc, listeners } = createFakeDocument("visible");
    const { subscribe, state } = createFakeSubscribe();
    const fetchFn = vi.fn();
    const stop = startRealtimeAwareRefresh(fetchFn, subscribe, { doc });
    state.handlers!.onChange();
    stop();
    expect(state.unsubscribeCount).toBe(1);
    expect(listeners.size).toBe(0);
    vi.advanceTimersByTime(REALTIME_CONNECTED_INTERVAL_MS * 2);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
