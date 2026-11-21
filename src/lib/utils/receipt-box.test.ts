import { describe, expect, it } from "vitest";
import {
  clampReceiptBox,
  moveReceiptBox,
  resizeReceiptBox,
} from "./receipt-box";

const BOX = { x: 100, y: 100, width: 200, height: 50 };
const W = 1000;
const H = 2000;
const MIN = 20;

describe("moveReceiptBox", () => {
  it("大きさを変えずに移動する", () => {
    expect(moveReceiptBox(BOX, 30, -40, W, H)).toEqual({
      x: 130,
      y: 60,
      width: 200,
      height: 50,
    });
  });

  it("画像の外には出さない", () => {
    expect(moveReceiptBox(BOX, -500, -500, W, H)).toEqual({
      x: 0,
      y: 0,
      width: 200,
      height: 50,
    });
    expect(moveReceiptBox(BOX, 5000, 5000, W, H)).toEqual({
      x: 800,
      y: 1950,
      width: 200,
      height: 50,
    });
  });
});

describe("resizeReceiptBox", () => {
  it("右下のつまみは左上を固定して大きさを変える", () => {
    expect(resizeReceiptBox(BOX, "se", 50, 30, W, H, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 250,
      height: 80,
    });
  });

  it("左上のつまみは右下を固定して大きさを変える", () => {
    expect(resizeReceiptBox(BOX, "nw", -50, -30, W, H, MIN)).toEqual({
      x: 50,
      y: 70,
      width: 250,
      height: 80,
    });
  });

  it("辺のつまみは 1 方向だけ変える", () => {
    expect(resizeReceiptBox(BOX, "e", 50, 999, W, H, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 250,
      height: 50,
    });
    expect(resizeReceiptBox(BOX, "s", 999, 50, W, H, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 200,
      height: 100,
    });
    expect(resizeReceiptBox(BOX, "w", 50, 999, W, H, MIN)).toEqual({
      x: 150,
      y: 100,
      width: 150,
      height: 50,
    });
    expect(resizeReceiptBox(BOX, "n", 999, 10, W, H, MIN)).toEqual({
      x: 100,
      y: 110,
      width: 200,
      height: 40,
    });
  });

  it("最小の大きさより小さくしない", () => {
    expect(resizeReceiptBox(BOX, "se", -500, -500, W, H, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 20,
      height: 20,
    });
    expect(resizeReceiptBox(BOX, "nw", 500, 500, W, H, MIN)).toEqual({
      x: 280,
      y: 130,
      width: 20,
      height: 20,
    });
  });

  it("画像の外には広げない", () => {
    expect(resizeReceiptBox(BOX, "se", 5000, 5000, W, H, MIN)).toEqual({
      x: 100,
      y: 100,
      width: 900,
      height: 1900,
    });
    expect(resizeReceiptBox(BOX, "nw", -5000, -5000, W, H, MIN)).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 150,
    });
  });
});

describe("clampReceiptBox", () => {
  it("範囲内の枠はそのまま返す", () => {
    expect(clampReceiptBox(BOX, W, H, MIN)).toEqual(BOX);
  });

  it("はみ出した枠は画像の中に戻し、小さすぎる枠は最小の大きさにする", () => {
    expect(
      clampReceiptBox({ x: 950, y: -10, width: 200, height: 5 }, W, H, MIN)
    ).toEqual({
      x: 800,
      y: 0,
      width: 200,
      height: 20,
    });
  });

  it("画像より大きい枠は画像の大きさにする", () => {
    expect(
      clampReceiptBox({ x: 10, y: 10, width: 5000, height: 5000 }, W, H, MIN)
    ).toEqual({
      x: 0,
      y: 0,
      width: W,
      height: H,
    });
  });
});
