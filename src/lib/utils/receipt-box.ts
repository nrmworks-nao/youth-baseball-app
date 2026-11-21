import type { ReceiptBox } from "./receipt-parse";

/** 枠のリサイズに使うつまみ（四隅と四辺） */
export type ReceiptBoxHandle =
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w";

export const RECEIPT_BOX_HANDLES: readonly ReceiptBoxHandle[] = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** 枠を画像の範囲に収める（大きさは minSize 以上、画像の大きさ以下にする） */
export function clampReceiptBox(
  box: ReceiptBox,
  imageWidth: number,
  imageHeight: number,
  minSize: number
): ReceiptBox {
  const width = clamp(box.width, Math.min(minSize, imageWidth), imageWidth);
  const height = clamp(box.height, Math.min(minSize, imageHeight), imageHeight);
  return {
    x: clamp(box.x, 0, imageWidth - width),
    y: clamp(box.y, 0, imageHeight - height),
    width,
    height,
  };
}

/** 枠を大きさを変えずに移動する（画像の外には出さない） */
export function moveReceiptBox(
  box: ReceiptBox,
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number
): ReceiptBox {
  return {
    ...box,
    x: clamp(box.x + dx, 0, Math.max(0, imageWidth - box.width)),
    y: clamp(box.y + dy, 0, Math.max(0, imageHeight - box.height)),
  };
}

/**
 * つまみを動かして枠の大きさを変える。
 * 動かしていない側の辺は固定し、minSize より小さくならず、画像の外にも出ないようにする
 */
export function resizeReceiptBox(
  box: ReceiptBox,
  handle: ReceiptBoxHandle,
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number,
  minSize: number
): ReceiptBox {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.width;
  let bottom = box.y + box.height;
  const minWidth = Math.min(minSize, imageWidth);
  const minHeight = Math.min(minSize, imageHeight);

  if (handle.includes("w")) left = clamp(left + dx, 0, right - minWidth);
  if (handle.includes("e"))
    right = clamp(right + dx, left + minWidth, imageWidth);
  if (handle.includes("n")) top = clamp(top + dy, 0, bottom - minHeight);
  if (handle.includes("s"))
    bottom = clamp(bottom + dy, top + minHeight, imageHeight);

  return { x: left, y: top, width: right - left, height: bottom - top };
}
