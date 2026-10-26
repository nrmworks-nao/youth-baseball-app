/**
 * avatars の署名URLを全員で共有する仕組み（/api/storage/avatar-urls）の、サーバー・ブラウザ共通の決まりと純粋関数。
 *
 * - 署名URLはサーバー（service_role）が画像ごとに 1 つだけ発行し、avatar_signed_urls テーブルに保存して全員に返す
 *   （20261025000001_avatar_signed_urls.sql。以前は 20261020000002 の shared_signed_urls）。同じ画像には常に同じ URL が
 *   返るため、Vercel の画像最適化・ブラウザのキャッシュが利用者をまたいで効く。バケットは非公開のまま
 * - 保存は「バケット内のパス」ごとに 1 行で、保存済み URL の ?t=（版）も持つ。写真を差し替えると ?t= が新しくなり、
 *   署名し直した新しい URL で同じ行を上書きする（行が増えないため、古い行の削除は要らない）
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

/** 保存済み URL（avatars の public URL 形式 + ?t=）から、署名するパスと版（?t= の値。なければ空文字）を求める。avatars 以外は null */
export function toAvatarCacheKey(
  storedUrl: string
): { path: string; version: string } | null {
  const match = storedUrl.match(AVATARS_PUBLIC_PATH_PATTERN);
  if (!match) return null;
  const [, path, query] = match;
  // {teamId}/{ファイル名} の形のものだけ（storage の RLS がパスの先頭のチーム ID で判定するため）
  if (!path.includes("/") || path.startsWith("/") || path.endsWith("/"))
    return null;
  const t = query ? new URLSearchParams(query).get("t") : null;
  return { path, version: t ?? "" };
}

/**
 * 版 candidate が current より新しいか（candidate の写真で署名し直すべきか）。
 * ?t= は登録時刻のミリ秒（storage.ts）なので数値で比べる。数値でないものは、異なれば新しいとみなす
 */
export function isNewerVersion(candidate: string, current: string): boolean {
  if (candidate === current) return false;
  if (/^\d+$/.test(candidate) && /^\d+$/.test(current))
    return BigInt(candidate) > BigInt(current);
  return true;
}

/** 2 つの版のうち新しい方 */
export function newerVersion(a: string, b: string): string {
  return isNewerVersion(b, a) ? b : a;
}

/**
 * get_avatar_signed_urls が返す 1 行。見てはいけないパス（パスのチームの在籍中のメンバーでない）の行は返らない
 */
export interface SharedSignedUrlRow {
  path: string;
  version: string | null;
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

/**
 * 保存済みの行・求められた版・現在時刻から、パスごとに「そのまま返す / ない / 署名し直す」を決める。
 * row が undefined = 関数が行を返さなかった（見てはいけないパス）。
 * 保存済みの版の方が新しいときは、そのパスの今のファイル（新しい写真）の URL なのでそのまま使う
 */
export function decideSharedSignedUrl(
  row: SharedSignedUrlRow | undefined,
  requestedVersion: string,
  nowMs: number
): SharedSignedUrlDecision {
  if (!row) return { kind: "missing", reuseForMs: MISSING_REUSE_MS };
  if (!row.has_entry || !row.expires_at) return { kind: "sign" };
  if (isNewerVersion(requestedVersion, row.version ?? ""))
    return { kind: "sign" };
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
