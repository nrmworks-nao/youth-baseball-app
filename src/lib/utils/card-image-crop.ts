/** マイ選手カードの写真の縦横比（幅 / 高さ = 2:3 の縦長） */
export const CARD_IMAGE_ASPECT_WIDTH = 2;
export const CARD_IMAGE_ASPECT_HEIGHT = 3;

/** マイ選手カードの写真の長辺（高さ）の上限（px）。これより小さい画像は拡大しない */
export const CARD_IMAGE_MAX_LONG_SIDE = 1200;

/** 元画像から切り抜く範囲（source）と、書き出すサイズ（output） */
export interface CardImageCrop {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
  outWidth: number;
  outHeight: number;
}

/**
 * 元画像の中央を 2:3（縦長）で切り抜く範囲と、書き出すサイズを求める。
 *
 * - 元画像が 2:3 より横長なら左右を、縦長なら上下を均等に切り落とす
 * - 書き出しは長辺（高さ）を maxLongSide までに縮小する。切り抜いた範囲の方が小さければ拡大しない
 * - 書き出しの幅は高さの 2/3（四捨五入、最低 1px）
 */
export function computeCardImageCrop(
  sourceWidth: number,
  sourceHeight: number,
  maxLongSide: number = CARD_IMAGE_MAX_LONG_SIDE
): CardImageCrop {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new Error("画像のサイズを読み取れませんでした");
  }

  const ratio = CARD_IMAGE_ASPECT_WIDTH / CARD_IMAGE_ASPECT_HEIGHT;
  let sWidth: number;
  let sHeight: number;
  if (sourceWidth / sourceHeight > ratio) {
    // 横長 → 高さはそのまま、幅を 2/3 に
    sHeight = sourceHeight;
    sWidth = Math.max(1, Math.round(sourceHeight * ratio));
  } else {
    // 縦長（または 2:3 ちょうど） → 幅はそのまま、高さを 3/2 に
    sWidth = sourceWidth;
    sHeight = Math.max(1, Math.round(sourceWidth / ratio));
  }
  const sx = Math.round((sourceWidth - sWidth) / 2);
  const sy = Math.round((sourceHeight - sHeight) / 2);

  const outHeight = Math.max(1, Math.min(sHeight, Math.round(maxLongSide)));
  const outWidth = Math.max(1, Math.round(outHeight * ratio));

  return { sx, sy, sWidth, sHeight, outWidth, outHeight };
}
