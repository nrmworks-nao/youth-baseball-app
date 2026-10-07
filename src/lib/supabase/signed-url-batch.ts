/**
 * 署名URLの一括解決をまとめる（同じタイミングの解決要求を 1 回の問い合わせにする）。
 *
 * 参加者リストの PlayerAvatar のように、行ごとのコンポーネントがそれぞれ署名URLを解決すると
 * 人数分の createSignedUrl(s) の問い合わせになる（Slow 4G では 1 件ごとに往復の待ちが発生する）。
 * 同じ描画で発生した要求（同じタスクの間に呼ばれたもの）を集め、次のタスクで
 * resolveImageUrls（バケットごとに createSignedUrls 1 回）へまとめて渡す。
 */

/** URL の配列を「元URL → 表示用URL」に解決する関数（resolveImageUrls と同じ形） */
export type ImageUrlsResolver = (urls: string[]) => Promise<Record<string, string>>;

interface PendingRequest {
  urls: string[];
  resolve: (map: Record<string, string>) => void;
  reject: (err: unknown) => void;
}

/**
 * 要求をまとめて resolver に渡す関数を作る。
 * 戻り値の関数は、渡した URL のうち解決できた分だけを含むマップを返す。
 */
export function createBatchedImageUrlsResolver(resolver: ImageUrlsResolver): ImageUrlsResolver {
  let pending: PendingRequest[] = [];
  let scheduled = false;

  const flush = () => {
    const requests = pending;
    pending = [];
    scheduled = false;
    const unique = Array.from(new Set(requests.flatMap((r) => r.urls)));
    resolver(unique).then(
      (map) => {
        for (const request of requests) {
          const subset: Record<string, string> = {};
          for (const url of request.urls) {
            if (map[url] !== undefined) subset[url] = map[url];
          }
          request.resolve(subset);
        }
      },
      (err: unknown) => {
        for (const request of requests) request.reject(err);
      }
    );
  };

  return (urls: string[]) => {
    if (urls.length === 0) return Promise.resolve({});
    return new Promise((resolve, reject) => {
      pending.push({ urls, resolve, reject });
      if (!scheduled) {
        scheduled = true;
        // 同じ描画の useEffect（行ごとのコンポーネント）がすべて呼び終わってからまとめて問い合わせる
        setTimeout(flush, 0);
      }
    });
  };
}
