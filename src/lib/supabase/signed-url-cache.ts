/**
 * 署名URLのメモリキャッシュ（同じ写真には有効期限の手前まで同じ署名URLを使う）。
 *
 * 署名URLを解決するたびに別の URL（トークン）になると、ブラウザのキャッシュも Vercel の画像最適化の
 * キャッシュも効かず、画面を開くたびに Supabase Storage へ画像を取りに行く（Storage のログも増える）。
 * 保存済みの URL（バケット + パス + ?t= 登録時刻）をキーにして署名URLを覚えておき、
 * 有効期限まで REUSE_MARGIN 以上残っている間は同じ URL を返す。
 *
 * - キーに ?t=（写真を差し替えるたびに変わる）を含めるため、差し替え後に古い写真の URL を返すことはない
 * - ファイルがない（サムネイル未作成など）と分かった URL も同じ期間覚えておき、毎回問い合わせない
 * - 問い合わせ自体が失敗した URL は覚えない（次の解決で問い合わせ直す）
 * - ログアウト・別ユーザーでのログインでは clear() で消す（呼び出し側）
 * - signer が URL ごとの再利用期間（reuseForMs。avatars の共有署名URL〔/api/storage/avatar-urls〕はサーバーが決める）を
 *   返したときはそれに従う。返さない URL は lifetimeMs - reuseMarginMs の間だけ再利用する
 */

import type { ImageUrlsResolver } from "@/lib/supabase/signed-url-batch";

/** 保存済み URL を署名した結果（キーは保存済み URL） */
export interface SignImageUrlsResult {
  /** 表示用 URL（署名URL、または署名不要なものは元の URL） */
  resolved: Record<string, string>;
  /** ファイルがなく署名できなかった URL（問い合わせの失敗は含めない） */
  missing: string[];
  /**
   * URL ごとに、署名URL（または「ない」こと）を問い合わせずに使ってよい残り時間（ミリ秒）。
   * 含まれない URL は lifetimeMs - reuseMarginMs
   */
  reuseForMs?: Record<string, number>;
}

export type ImageUrlsSigner = (urls: string[]) => Promise<SignImageUrlsResult>;

export interface CachedImageUrlsResolver extends ImageUrlsResolver {
  /** キャッシュを消す */
  clear(): void;
}

export interface SignedUrlCacheOptions {
  /** キャッシュする URL か（署名するバケットの URL など） */
  isCacheable(url: string): boolean;
  /** 署名URLの有効期間（ミリ秒） */
  lifetimeMs: number;
  /** 有効期限までこれ以上残っている間だけ再利用する（ミリ秒） */
  reuseMarginMs: number;
  now?: () => number;
}

/** reuseUntil: この時刻までは問い合わせずに使う */
type CacheEntry = { kind: "signed"; url: string; reuseUntil: number } | { kind: "missing"; reuseUntil: number };

/** signer の前にキャッシュを置いた resolver を作る */
export function createCachedImageUrlsResolver(
  signer: ImageUrlsSigner,
  { isCacheable, lifetimeMs, reuseMarginMs, now = Date.now }: SignedUrlCacheOptions
): CachedImageUrlsResolver {
  const cache = new Map<string, CacheEntry>();

  const resolver = async (urls: string[]): Promise<Record<string, string>> => {
    const result: Record<string, string> = {};
    const toSign: string[] = [];
    const current = now();

    for (const url of new Set(urls)) {
      const entry = isCacheable(url) ? cache.get(url) : undefined;
      if (entry && entry.reuseUntil > current) {
        if (entry.kind === "signed") result[url] = entry.url;
        continue;
      }
      if (entry) cache.delete(url);
      toSign.push(url);
    }
    if (toSign.length === 0) return result;

    // 問い合わせ前の時刻を起点にして、有効期限を実際より短めに見積もる
    const { resolved, missing, reuseForMs = {} } = await signer(toSign);
    const reuseUntil = (url: string) => current + (reuseForMs[url] ?? lifetimeMs - reuseMarginMs);
    for (const url of toSign) {
      const signed = resolved[url];
      if (signed !== undefined) result[url] = signed;
      if (!isCacheable(url)) continue;
      if (signed !== undefined) cache.set(url, { kind: "signed", url: signed, reuseUntil: reuseUntil(url) });
    }
    for (const url of missing) {
      if (isCacheable(url)) cache.set(url, { kind: "missing", reuseUntil: reuseUntil(url) });
    }
    return result;
  };

  return Object.assign(resolver, { clear: () => cache.clear() });
}
