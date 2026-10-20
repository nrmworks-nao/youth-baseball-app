/**
 * avatars の署名URLを全員で共有する仕組み（/api/storage/avatar-urls）の、サーバー・ブラウザ共通の決まりと純粋関数。
 *
 * - 署名URLはサーバー（service_role）が画像ごとに 1 つだけ発行し、shared_signed_urls テーブルに保存して全員に返す
 *   （20261020000002_shared_signed_urls.sql）。同じ画像には常に同じ URL が返るため、Vercel の画像最適化・
 *   ブラウザのキャッシュが利用者をまたいで効く。バケットは非公開のまま
 * - 保存のキーは「バケット内のパス＋保存済み URL の ?t=」。写真を差し替えると ?t= が変わり、別のキー（新しい URL）になる
 * - 署名URLの有効期限は SHARED_SIGNED_URL_EXPIRES_IN 秒（1 日）。残りが SHARED_SIGNED_URL_REFRESH_MARGIN_MS を
 *   切ったら作り直す。ブラウザはそれまでの間（reuseForMs）だけ同じ URL を使う
 * - ファイルがない（サムネイル未作成など）・見てはいけないパスは「ない」として返し、MISSING_REUSE_MS の間は問い合わせない
 */

/** 共有する署名URLの有効期限（秒）= 1 日 */
export const SHARED_SIGNED_URL_EXPIRES_IN = 24 * 60 * 60;

/** 有効期限までの残りがこれを切った署名URLは作り直す（ミリ秒）= 2 時間 */
export const SHARED_SIGNED_URL_REFRESH_MARGIN_MS = 2 * 60 * 60 * 1000;

/** ファイルがない・見てはいけないと分かったパスを、問い合わせずに「ない」とする期間（ミリ秒）= 1 時間 */
export const MISSING_REUSE_MS = 60 * 60 * 1000;

/** 1 回の API 呼び出しで受け付ける URL の数 */
export const SHARED_SIGNED_URL_MAX_URLS = 200;

/** 共有の対象のバケット */
export const SHARED_SIGNED_URL_BUCKET = "avatars";

const AVATARS_PUBLIC_PATH_PATTERN =
  /\/storage\/v1\/object\/public\/avatars\/([^?#]+)(?:\?([^#]*))?/;

/** 保存済み URL（avatars の public URL 形式 + ?t=）から、署名するパスと保存のキーを求める。avatars 以外は null */
export function toAvatarCacheKey(
  storedUrl: string
): { path: string; cacheKey: string } | null {
  const match = storedUrl.match(AVATARS_PUBLIC_PATH_PATTERN);
  if (!match) return null;
  const [, path, query] = match;
  // {teamId}/{ファイル名} の形のものだけ（storage の RLS がパスの先頭のチーム ID で判定するため）
  if (!path.includes("/") || path.startsWith("/") || path.endsWith("/"))
    return null;
  const t = query ? new URLSearchParams(query).get("t") : null;
  return { path, cacheKey: t ? `${path}?t=${t}` : path };
}

/** get_shared_avatar_urls が返す 1 行 */
export interface SharedSignedUrlRow {
  cache_key: string;
  allowed: boolean;
  signed_url: string | null;
  expires_at: string | null;
  has_entry: boolean;
}

/** キーごとの扱い */
export type SharedSignedUrlDecision =
  /** 保存済みの署名URLをそのまま返す */
  | { kind: "signed"; signedUrl: string; reuseForMs: number }
  /** ファイルがない（保存済み）・見てはいけない */
  | { kind: "missing"; reuseForMs: number }
  /** 新しく署名して保存する */
  | { kind: "sign" };

/** 保存済みの行と現在時刻から、キーごとに「そのまま返す / ない / 署名し直す」を決める */
export function decideSharedSignedUrl(
  row: SharedSignedUrlRow,
  nowMs: number
): SharedSignedUrlDecision {
  if (!row.allowed) return { kind: "missing", reuseForMs: MISSING_REUSE_MS };
  if (!row.has_entry || !row.expires_at) return { kind: "sign" };
  const remaining = new Date(row.expires_at).getTime() - nowMs;
  if (row.signed_url === null) {
    return remaining > 0
      ? { kind: "missing", reuseForMs: remaining }
      : { kind: "sign" };
  }
  const reuseForMs = remaining - SHARED_SIGNED_URL_REFRESH_MARGIN_MS;
  return reuseForMs > 0
    ? { kind: "signed", signedUrl: row.signed_url, reuseForMs }
    : { kind: "sign" };
}

/** 新しく署名したときにブラウザが同じ URL を使ってよい期間（ミリ秒） */
export const FRESH_SIGNED_URL_REUSE_MS =
  SHARED_SIGNED_URL_EXPIRES_IN * 1000 - SHARED_SIGNED_URL_REFRESH_MARGIN_MS;

/** /api/storage/avatar-urls の応答 */
export interface SharedAvatarUrlsResponse {
  /** 保存済み URL → 署名URLと、それを使ってよい残り時間（ミリ秒） */
  signed: Record<string, { url: string; reuseForMs: number }>;
  /** ファイルがない・見てはいけない保存済み URL → 問い合わせずに「ない」とする残り時間（ミリ秒） */
  missing: Record<string, number>;
}
