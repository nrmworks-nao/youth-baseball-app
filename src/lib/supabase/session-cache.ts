/**
 * ログイン中に何度も使う「自分のデータ」（プロフィール・子供など）を、画面の移動や部品の mount のたびに
 * 取り直さず、1 回の取得結果を共有するためのキャッシュ（ブラウザのタブ内のメモリだけに持つ）。
 *
 * - 同じキーの取得が進行中なら、その結果を待つ（同時に mount した部品の問い合わせを 1 回にまとめる）
 * - 取得に失敗した結果は残さない（次に呼んだときに取り直す）
 * - 取得から ttlMs 以上たった結果は使わず取り直す（ほかの人による変更を長く残さないための保険）
 * - 自分で変更したあと（子供の追加・プロフィール編集など）は invalidate() で捨てる
 * - キーにはユーザー ID を含める（ログアウト・別ユーザーでのログインで前のユーザーの結果を返さない）。
 *   加えて、ユーザーが変わったときは呼び出し側（my-data.ts）が invalidate() で全部捨てる
 */

export interface SessionCache<T> {
  /** キャッシュがあればそれを、なければ load() の結果を返す */
  get(key: string, load: () => Promise<T>): Promise<T>;
  /** すべて捨てる（次の get で取り直す） */
  invalidate(): void;
}

export function createSessionCache<T>(options: {
  ttlMs: number;
  now?: () => number;
}): SessionCache<T> {
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, { promise: Promise<T>; at: number }>();

  return {
    get(key, load) {
      const cached = entries.get(key);
      if (cached && now() - cached.at < options.ttlMs) return cached.promise;

      const promise = load();
      const entry = { promise, at: now() };
      entries.set(key, entry);
      promise.catch(() => {
        // invalidate 後に入った新しい取得は消さない
        if (entries.get(key) === entry) entries.delete(key);
      });
      return promise;
    },
    invalidate() {
      // 進行中の取得は待っている呼び出し元にだけ返り、キャッシュには残らない
      entries.clear();
    },
  };
}
