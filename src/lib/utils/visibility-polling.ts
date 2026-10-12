/**
 * タブが表示されている間だけ定期取得するポーリング。
 *
 * - document.visibilityState が hidden の間はタイマーを止め、取得しない（Supabase への定期的な問い合わせを減らす）
 * - visible に戻ったら、すぐに 1 回取得してからポーリングを再開する
 * - 開始時にタブが非表示のときは、表示されるまで取得しない
 */

/** ポーリングが参照する document の機能（テストで差し替えられるよう最小限） */
export interface VisibilityDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface VisibilityPollingOptions {
  /**
   * 開始時（タブが表示されているとき）にすぐ 1 回取得するか（既定 true）。
   * 呼び出し側で取得済みのときは false にする。表示に戻ったときは常にすぐ取得する
   */
  immediate?: boolean;
  /** 既定は document */
  doc?: VisibilityDocument;
}

/** ポーリングを始める。戻り値の関数で止める（タイマーとイベントの購読を解除する） */
export function startVisibilityAwarePolling(
  fetchFn: () => void,
  intervalMs: number,
  { immediate = true, doc = document }: VisibilityPollingOptions = {}
): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;

  const start = (fetchNow: boolean) => {
    if (timer !== null) return;
    if (fetchNow) fetchFn();
    timer = setInterval(fetchFn, intervalMs);
  };
  const stop = () => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };
  const handleVisibilityChange = () => {
    if (doc.visibilityState === "hidden") stop();
    else start(true);
  };

  if (doc.visibilityState !== "hidden") start(immediate);
  doc.addEventListener("visibilitychange", handleVisibilityChange);
  return () => {
    stop();
    doc.removeEventListener("visibilitychange", handleVisibilityChange);
  };
}
