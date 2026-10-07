import { computeCardImageSize, type CardImageSize } from "@/lib/utils/card-image-resize";

/**
 * avatars バケットの写真（選手のアイコン写真・マイ選手カードの写真）の一覧表示用サムネイル。
 *
 * - 元の写真とは別に、元のファイル名に AVATAR_THUMBNAIL_SUFFIX を付けた名前で同じバケットに保存する
 *   （例: {teamId}/{playerId}.jpg → {teamId}/{playerId}.jpg-thumb.webp）。DB の列は増やさない。
 * - 元のファイル名（拡張子込み）の後ろに付けるのは、avatars の Storage RLS（承認待ちの保護者の枝）が
 *   「2階層目の最初の "." より前 = playerId」で判定しているため。拡張子の前に付けると
 *   （{playerId}-thumb.webp）承認待ちの保護者がサムネイルを書き込めなくなる。
 * - ブラウザが WebP を書き出せないとき（iOS Safari など）は JPEG で書き出すが、ファイル名は同じ
 *   （表示側が形式を知らなくても URL を決められるように）。Content-Type は実際の形式で保存する。
 */

/** サムネイルの長辺（px）。これより小さい写真は拡大しない */
export const AVATAR_THUMBNAIL_MAX_LONG_SIDE = 320;

/** サムネイルのファイル名に付ける接尾辞（元のファイル名の後ろに付ける） */
export const AVATAR_THUMBNAIL_SUFFIX = "-thumb.webp";

/** サムネイルの画質（WebP / JPEG 共通） */
export const AVATAR_THUMBNAIL_QUALITY = 0.8;

/**
 * avatars バケットに新しく保存するファイル（元の写真・サムネイル）の Cache-Control の max-age（秒）。
 * 差し替えのたびに DB の URL（?t=登録時刻）と署名URLが変わるため、長くしても古い写真は出ない。
 */
export const AVATAR_CACHE_CONTROL_SECONDS = "31536000";

/**
 * 一覧で遅延読み込みにしない（最初に見える範囲とみなす）写真の数。
 * 390×844 の画面でメンバー画面は約 5 人、参加者リストは約 11 人が最初に見えるため、
 * 多めに 12 人分を最初から読み込む（サムネイル・縮小済みの写真は 1 枚数 KB）
 */
export const AVATAR_EAGER_COUNT = 12;

const AVATARS_PUBLIC_PATH = "/storage/v1/object/public/avatars/";

/** 元の写真の Storage パスからサムネイルのパスを決める */
export function getAvatarThumbnailPath(originalPath: string): string {
  return `${originalPath}${AVATAR_THUMBNAIL_SUFFIX}`;
}

/** サムネイルのパスかどうか（既存写真のサムネイル作成で、サムネイル自体を対象から外すため） */
export function isAvatarThumbnailPath(path: string): boolean {
  return path.endsWith(AVATAR_THUMBNAIL_SUFFIX);
}

/**
 * DB に保存している元の写真の URL（avatars バケットの public URL 形式 + ?t=登録時刻）から、
 * サムネイルの URL（同じ形式・同じ ?t=）を決める。
 * avatars バケット以外（旧 team-assets の写真・外部 URL など）や、すでにサムネイルの URL のときは null
 * （呼び出し側は元の写真をそのまま使う）。
 */
export function getAvatarThumbnailUrl(storedUrl: string | null | undefined): string | null {
  if (!storedUrl) return null;
  const queryIndex = storedUrl.indexOf("?");
  const base = queryIndex === -1 ? storedUrl : storedUrl.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : storedUrl.slice(queryIndex);
  const pathStart = base.indexOf(AVATARS_PUBLIC_PATH);
  if (pathStart === -1) return null;
  const path = base.slice(pathStart + AVATARS_PUBLIC_PATH.length);
  // {teamId}/{ファイル名} の形でないもの・サムネイル自体は対象外
  if (!path.includes("/") || path.endsWith("/") || isAvatarThumbnailPath(path)) return null;
  return `${base}${AVATAR_THUMBNAIL_SUFFIX}${query}`;
}

/**
 * サムネイルの書き出しサイズを求める。
 * 縦横比を保ったまま長辺を AVATAR_THUMBNAIL_MAX_LONG_SIDE までに縮小する（小さい写真は拡大しない）。
 */
export function computeAvatarThumbnailSize(
  sourceWidth: number,
  sourceHeight: number
): CardImageSize {
  return computeCardImageSize(sourceWidth, sourceHeight, AVATAR_THUMBNAIL_MAX_LONG_SIDE);
}

/** canvas.toBlob を Promise にしたもの（書き出せないときは null） */
export type CanvasEncoder = (type: string, quality: number) => Promise<Blob | null>;

/**
 * サムネイルを WebP で書き出す。ブラウザが WebP を書き出せない
 * （toBlob が null を返す・指定と違う形式〔PNG〕で返す）ときは JPEG で書き出す。
 * どちらもできないときは例外を投げる。
 */
export async function encodeAvatarThumbnail(encode: CanvasEncoder): Promise<Blob> {
  const webp = await encode("image/webp", AVATAR_THUMBNAIL_QUALITY);
  if (webp && webp.type === "image/webp" && webp.size > 0) return webp;
  const jpeg = await encode("image/jpeg", AVATAR_THUMBNAIL_QUALITY);
  if (jpeg && jpeg.type === "image/jpeg" && jpeg.size > 0) return jpeg;
  throw new Error("サムネイルの書き出しに失敗しました");
}
