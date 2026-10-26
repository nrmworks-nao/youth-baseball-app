/**
 * Supabase Realtime の変更通知で取り直し、つながっていない間だけポーリングで補う仕組み（ヘッダーの未読件数用。ADR-0113）。
 *
 * - タブが表示されている間だけ購読する。非表示になったら購読をやめてタイマーも止め、表示に戻ったら
 *   1 回取得してから購読し直す（startVisibilityAwarePolling と同じ考え方）
 * - 変更の通知が来たら、debounceMs の間まとめてから 1 回だけ取り直す（短い間に何件来ても 1 回）
 * - 購読が SUBSCRIBED の間は connectedIntervalMs（5 分）ごとに念のため取得する。SUBSCRIBED でない間
 *   （接続中・切断・エラー）は disconnectedIntervalMs（60 秒）ごとに取得する
 * - いったん SUBSCRIBED になったあとで切れて、つながり直したときは、切れていた間の変更を取りこぼさないよう 1 回取り直す
 */

import type { VisibilityDocument } from "@/lib/utils/visibility-polling";

/** 購読が SUBSCRIBED の間の念のための取得の間隔（ミリ秒）= 5 分 */
export const REALTIME_CONNECTED_INTERVAL_MS = 5 * 60 * 1000;
/** 購読が SUBSCRIBED でない間の取得の間隔（ミリ秒）= 60 秒（以前のポーリングと同じ） */
export const REALTIME_DISCONNECTED_INTERVAL_MS = 60 * 1000;
/** 変更の通知をまとめる時間（ミリ秒） */
export const REALTIME_DEBOUNCE_MS = 3 * 1000;

/** 購読する側に渡す受け口 */
export interface RealtimeHandlers {
  /** 変更があった */
  onChange(): void;
  /** 購読の状態が変わった（true = SUBSCRIBED） */
  onStatusChange(subscribed: boolean): void;
}

/** 購読を始める。戻り値の関数で購読をやめる */
export type RealtimeSubscribe = (handlers: RealtimeHandlers) => () => void;

export interface RealtimeRefreshOptions {
  connectedIntervalMs?: number;
  disconnectedIntervalMs?: number;
  debounceMs?: number;
  /** 既定は document */
  doc?: VisibilityDocument;
}

/** 取り直しを始める。戻り値の関数で止める（購読・タイマー・イベントをすべて解除する） */
export function startRealtimeAwareRefresh(
  fetchFn: () => void,
  subscribe: RealtimeSubscribe,
  {
    connectedIntervalMs = REALTIME_CONNECTED_INTERVAL_MS,
    disconnectedIntervalMs = REALTIME_DISCONNECTED_INTERVAL_MS,
    debounceMs = REALTIME_DEBOUNCE_MS,
    doc = document,
  }: RealtimeRefreshOptions = {}
): () => void {
  let active = false;
  let subscribed = false;
  let hasBeenSubscribed = false;
  let unsubscribe: (() => void) | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  // 表示のたびに増やし、止めた後に届いた古い購読の通知を無視する
  let session = 0;

  const setPollInterval = (ms: number) => {
    if (interval !== null) clearInterval(interval);
    interval = setInterval(fetchFn, ms);
  };
  const scheduleFetch = () => {
    if (debounce !== null) return;
    debounce = setTimeout(() => {
      debounce = null;
      fetchFn();
    }, debounceMs);
  };

  const start = () => {
    if (active) return;
    active = true;
    session += 1;
    const current = session;
    subscribed = false;
    hasBeenSubscribed = false;
    fetchFn();
    setPollInterval(disconnectedIntervalMs);
    unsubscribe = subscribe({
      onChange: () => {
        if (current === session && active) scheduleFetch();
      },
      onStatusChange: (isSubscribed) => {
        if (current !== session || !active || isSubscribed === subscribed)
          return;
        subscribed = isSubscribed;
        if (isSubscribed) {
          // つながり直したときは、切れていた間の変更を取り直す
          if (hasBeenSubscribed) scheduleFetch();
          hasBeenSubscribed = true;
          setPollInterval(connectedIntervalMs);
        } else {
          setPollInterval(disconnectedIntervalMs);
        }
      },
    });
  };

  const stop = () => {
    if (!active) return;
    active = false;
    subscribed = false;
    if (interval !== null) clearInterval(interval);
    interval = null;
    if (debounce !== null) clearTimeout(debounce);
    debounce = null;
    unsubscribe?.();
    unsubscribe = null;
  };

  const handleVisibilityChange = () => {
    if (doc.visibilityState === "hidden") stop();
    else start();
  };

  if (doc.visibilityState !== "hidden") start();
  doc.addEventListener("visibilitychange", handleVisibilityChange);
  return () => {
    stop();
    doc.removeEventListener("visibilitychange", handleVisibilityChange);
  };
}
