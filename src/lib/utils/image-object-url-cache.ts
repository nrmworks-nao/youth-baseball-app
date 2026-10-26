/**
 * 画像を 1 回だけ取得して、タブのメモリに blob URL（URL.createObjectURL）で持っておくキャッシュ（ADR-0114）。
 *
 * avatars のサムネイルの署名URLは、Supabase の応答に Cache-Control がなく（Expires だけ）、実機では表示し直す
 * （画面の移動で img を作り直す）たびに Storage へリクエストが出ていた（2026-10-24 の edge_logs: iPhone の Safari は
 * 毎回 200〔ある端末は 8 分間に 41 回〕、Android は毎回 304）。取得した画像を blob URL にしてタブの中で使い回し、
 * 同じ画像は 2 回目から通信しない。
 *
 * - キーは呼び出し側が決める（サムネイルは「バケット＋パス＋?t=」。署名URLのトークンではないので、
 *   署名URLが作り直されても取り直さない。写真を差し替えると ?t= が変わり、別のキーとして取り直す）
 * - 端末には保存しない（タブを閉じる・再読み込みすると消える）。署名URL自体も保存しない
 * - 同時に同じキーを求められたら 1 回の取得にまとめる
 * - 取得に失敗したキーは覚え、呼び出し側は今までどおり img に署名URLをそのまま渡す（二重に取りに行かない）
 * - 件数の上限を超えたら一番長く使っていないものから捨てる（revokeObjectURL）。ログアウト・別ユーザーでのログインで clear()
 */

export interface ImageObjectUrlCache {
  /** 取得済みなら blob URL、なければ null（通信しない） */
  get(key: string): string | null;
  /** 取得に失敗したキーか */
  hasFailed(key: string): boolean;
  /** url から取得して key で覚え、blob URL を返す（取得済みならそのまま。失敗したら null） */
  load(key: string, url: string): Promise<string | null>;
  /** すべて捨てる（blob URL も解放する） */
  clear(): void;
}

export interface ImageObjectUrlCacheOptions {
  fetchImage?: (url: string) => Promise<Blob>;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (objectUrl: string) => void;
  /** 持っておく画像の数の上限 */
  maxEntries?: number;
}

/** 既定の取得（クッキーを送らない CORS。avatars の署名URLは Access-Control-Allow-Origin: *） */
async function fetchImageBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!res.ok) throw new Error(`画像の取得に失敗しました: ${res.status}`);
  const blob = await res.blob();
  if (!blob.type.startsWith("image/")) throw new Error("画像ではありません");
  return blob;
}

/** サムネイルを持っておく枚数の上限（1 枚数 KB。チームの選手の数より十分多く） */
export const AVATAR_THUMBNAIL_CACHE_MAX_ENTRIES = 300;

export function createImageObjectUrlCache({
  fetchImage = fetchImageBlob,
  createObjectURL = (blob) => URL.createObjectURL(blob),
  revokeObjectURL = (objectUrl) => URL.revokeObjectURL(objectUrl),
  maxEntries = AVATAR_THUMBNAIL_CACHE_MAX_ENTRIES,
}: ImageObjectUrlCacheOptions = {}): ImageObjectUrlCache {
  // キー → blob URL（Map の並び = 使った順。先頭が一番古い）
  const objectUrls = new Map<string, string>();
  const pending = new Map<string, Promise<string | null>>();
  const failed = new Set<string>();
  // clear() の前に始まった取得の結果を入れないための世代
  let generation = 0;

  const touch = (key: string, objectUrl: string) => {
    objectUrls.delete(key);
    objectUrls.set(key, objectUrl);
    while (objectUrls.size > maxEntries) {
      const [oldestKey, oldestObjectUrl] = objectUrls.entries().next()
        .value as [string, string];
      objectUrls.delete(oldestKey);
      revokeObjectURL(oldestObjectUrl);
    }
  };

  return {
    get(key) {
      const objectUrl = objectUrls.get(key);
      if (objectUrl === undefined) return null;
      touch(key, objectUrl);
      return objectUrl;
    },
    hasFailed(key) {
      return failed.has(key);
    },
    load(key, url) {
      const cached = objectUrls.get(key);
      if (cached !== undefined) return Promise.resolve(cached);
      if (failed.has(key)) return Promise.resolve(null);
      const inFlight = pending.get(key);
      if (inFlight) return inFlight;

      const startedGeneration = generation;
      const promise = fetchImage(url)
        .then((blob) => {
          if (startedGeneration !== generation) return null;
          const objectUrl = createObjectURL(blob);
          touch(key, objectUrl);
          return objectUrl;
        })
        .catch(() => {
          if (startedGeneration === generation) failed.add(key);
          return null;
        })
        .finally(() => {
          if (pending.get(key) === promise) pending.delete(key);
        });
      pending.set(key, promise);
      return promise;
    },
    clear() {
      generation += 1;
      for (const objectUrl of objectUrls.values()) revokeObjectURL(objectUrl);
      objectUrls.clear();
      pending.clear();
      failed.clear();
    },
  };
}

/** 一覧の写真のサムネイル用（ブラウザでだけ使う。AvatarThumbnail） */
export const avatarThumbnailCache = createImageObjectUrlCache();
