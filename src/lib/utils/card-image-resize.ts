/** マイ選手カードの写真の縦横比（幅 / 高さ = 2:3 の縦長）。切り抜き画面（ImageCropper）に渡す */
export const CARD_IMAGE_ASPECT_RATIO = 2 / 3;

/** マイ選手カードの写真の長辺の上限（px）。これより小さい画像は拡大しない */
export const CARD_IMAGE_MAX_LONG_SIDE = 1200;

/** 書き出すサイズ */
export interface CardImageSize {
  width: number;
  height: number;
}

/**
 * カード写真を書き出すサイズを求める。
 * 縦横比を保ったまま、長辺を maxLongSide までに縮小する（小さい画像は拡大しない）。
 * 幅・高さは四捨五入し、最低 1px。
 */
export function computeCardImageSize(
  sourceWidth: number,
  sourceHeight: number,
  maxLongSide: number = CARD_IMAGE_MAX_LONG_SIDE
): CardImageSize {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new Error("画像のサイズを読み取れませんでした");
  }

  const scale = Math.min(1, maxLongSide / Math.max(sourceWidth, sourceHeight));
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}
