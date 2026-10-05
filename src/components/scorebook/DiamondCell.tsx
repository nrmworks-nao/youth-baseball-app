import type { PlayResult } from "@/types/scorebook";
import { PLAY_RESULTS } from "@/lib/constants/baseball";

/**
 * 出塁した後の牽制悪送球による進塁（早稲田式の「KE」）
 * toBase: 進んだ塁（2・3、本塁に生還なら 4）。走者状況が記録されておらず分からなければ null（左上に表示する）
 */
export interface PickoffErrorMark {
  toBase: 2 | 3 | 4 | null;
  /** 守備経過（"1E-3" など） */
  fieldingSequence?: string;
}

interface DiamondCellProps {
  result?: PlayResult;
  fieldingSequence?: string;
  basesReached?: number;
  scored?: boolean;
  rbi?: number;
  balls?: number;
  strikes?: number;
  isError?: boolean;
  isWalk?: boolean;
  /** この打席で出塁した後、暴投で進塁した回数（生還を含む） */
  wildPitchAdvances?: number;
  /** この打席で出塁した後、捕逸で進塁した回数（生還を含む） */
  passedBallAdvances?: number;
  /** この打席で出塁した後の牽制悪送球による進塁（進んだ塁の位置に「KE」と守備経過を表示する） */
  pickoffErrors?: readonly PickoffErrorMark[];
  /**
   * この打席で出塁した後の牽制死（守備経過と、そのイニングの何アウト目か。outNumber が 1〜3 以外なら表示しない）
   */
  pickedOff?: { fieldingSequence?: string; outNumber: number };
  size?: number;
}

/** 早稲田式のアウトカウント表記（Ⅰ・Ⅱ・Ⅲ）。範囲外は空文字 */
const OUT_NUMERALS: Record<number, string> = { 1: "Ⅰ", 2: "Ⅱ", 3: "Ⅲ" };

/** 進塁の記号（「WP」、2回以上は「WP×2」） */
function advanceMark(symbol: string, count: number): string {
  if (count <= 0) return "";
  return count > 1 ? `${symbol}×${count}` : symbol;
}

export default function DiamondCell({
  result,
  fieldingSequence,
  basesReached = 0,
  scored = false,
  rbi = 0,
  balls = 0,
  strikes = 0,
  isError = false,
  isWalk = false,
  wildPitchAdvances = 0,
  passedBallAdvances = 0,
  pickoffErrors = [],
  pickedOff,
  size = 52,
}: DiamondCellProps) {
  const h = size * 1.2;
  const cx = size / 2;
  const cy = h / 2;
  const r = size * 0.38;

  // 4頂点座標
  const home = { x: cx, y: cy + r }; // 下
  const first = { x: cx + r, y: cy }; // 右
  const second = { x: cx, y: cy - r }; // 上
  const third = { x: cx - r, y: cy }; // 左

  // 塁線の色
  let lineColor = "";
  if (basesReached > 0 || scored) {
    if (isWalk) {
      lineColor = "#2563EB"; // 青
    } else if (isError) {
      lineColor = "#16A34A"; // 緑
    } else {
      lineColor = "#DC2626"; // 赤
    }
  }

  // 出塁した後の暴投・捕逸による進塁（左上に「WP」「PB」を1行ずつ。右上の牽制死と重ならないよう横に並べない）。
  // 進んだ塁の分からない牽制悪送球（走者状況の記録がない行）も左上に「KE」で並べる
  const advanceLines = [
    advanceMark("WP", wildPitchAdvances),
    advanceMark("PB", passedBallAdvances),
    ...pickoffErrors
      .filter((ke) => ke.toBase === null)
      .map((ke) => `KE${ke.fieldingSequence ?? ""}`),
  ].filter(Boolean);

  // 牽制悪送球で進んだ塁の位置に「KE」＋守備経過（早稲田式）。
  // 3塁はダイヤの左の頂点の下、2塁・本塁はダイヤの内側（中央の結果テキスト・下のカウントと重ならない位置）に置く。
  // 1塁は進塁先にならない
  const pickoffErrorLabels: Array<{
    key: string;
    text: string;
    x: number;
    y: number;
    anchor: "start" | "middle";
  }> = [];
  for (const ke of pickoffErrors) {
    if (ke.toBase === null) continue;
    const text = `KE${ke.fieldingSequence ?? ""}`;
    const key = `${ke.toBase}-${text}-${pickoffErrorLabels.length}`;
    if (ke.toBase === 2) {
      pickoffErrorLabels.push({ key, text, x: second.x, y: second.y + 8, anchor: "middle" });
    } else if (ke.toBase === 3) {
      pickoffErrorLabels.push({ key, text, x: 1, y: third.y + 9, anchor: "start" });
    } else {
      pickoffErrorLabels.push({ key, text, x: home.x, y: home.y - 4, anchor: "middle" });
    }
  }
  // 出塁した後の牽制死（右上に「牽」＋守備経過、その下にアウトカウント）
  const pickedOffText = pickedOff ? `牽${pickedOff.fieldingSequence ?? ""}` : "";
  const pickedOffOut = pickedOff ? (OUT_NUMERALS[pickedOff.outNumber] ?? "") : "";

  // ダイヤモンド外枠の fill
  const diamondFill = scored ? "#FEE2E2" : "transparent";

  // 結果テキスト
  let resultText = "";
  if (result) {
    const resultInfo = PLAY_RESULTS[result as keyof typeof PLAY_RESULTS];
    if (resultInfo) {
      const isGroundFlyLine =
        result === "groundout" ||
        result === "flyout" ||
        result === "lineout";
      if (isGroundFlyLine && fieldingSequence) {
        resultText = fieldingSequence;
      } else {
        resultText = resultInfo.short;
      }
    } else {
      resultText = result;
    }
  }

  return (
    <svg
      width={size}
      height={h}
      viewBox={`0 0 ${size} ${h}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* ダイヤモンド外枠 */}
      <polygon
        points={`${home.x},${home.y} ${first.x},${first.y} ${second.x},${second.y} ${third.x},${third.y}`}
        fill={diamondFill}
        stroke="#D1D5DB"
        strokeWidth={0.5}
      />

      {/* 塁線（到達塁まで） */}
      {lineColor && basesReached >= 1 && (
        <line
          x1={home.x} y1={home.y}
          x2={first.x} y2={first.y}
          stroke={lineColor}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      )}
      {lineColor && basesReached >= 2 && (
        <line
          x1={first.x} y1={first.y}
          x2={second.x} y2={second.y}
          stroke={lineColor}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      )}
      {lineColor && basesReached >= 3 && (
        <line
          x1={second.x} y1={second.y}
          x2={third.x} y2={third.y}
          stroke={lineColor}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      )}
      {lineColor && (basesReached >= 4 || scored) && (
        <line
          x1={third.x} y1={third.y}
          x2={home.x} y2={home.y}
          stroke={lineColor}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      )}

      {/* 結果テキスト（ダイヤモンド中央） */}
      {resultText && (
        <text
          x={cx}
          y={cy + 3.5}
          textAnchor="middle"
          fontSize={10}
          fontWeight="bold"
          fill="#1F2937"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {resultText}
        </text>
      )}

      {/* 得点マーク（HP位置に赤丸） */}
      {scored && (
        <circle
          cx={home.x}
          cy={home.y}
          r={3}
          fill="#DC2626"
        />
      )}

      {/* 打点（右下） */}
      {rbi > 0 && (
        <text
          x={size - 2}
          y={h - 2}
          textAnchor="end"
          fontSize={7}
          fill="#DC2626"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {rbi}
        </text>
      )}

      {/* 暴投・捕逸による進塁（左上。2回以上は「WP×2」、両方あれば WP の下に PB） */}
      {advanceLines.map((line, i) => (
        <text
          key={line}
          x={2}
          y={8 + i * 8}
          textAnchor="start"
          fontSize={7}
          fill="#DC2626"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {line}
        </text>
      ))}

      {/* 牽制悪送球（進んだ塁の位置に「KE」＋守備経過。塁線と重なっても読めるよう白い縁取りを付ける） */}
      {pickoffErrorLabels.map((label) => (
        <text
          key={label.key}
          x={label.x}
          y={label.y}
          textAnchor={label.anchor}
          fontSize={6}
          fontWeight="bold"
          fill="#16A34A"
          stroke="#FFFFFF"
          strokeWidth={2}
          paintOrder="stroke"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {label.text}
        </text>
      ))}

      {/* 牽制死（右上に「牽」＋守備経過、その下にアウトカウント Ⅰ・Ⅱ・Ⅲ） */}
      {pickedOffText && (
        <text
          x={size - 2}
          y={8}
          textAnchor="end"
          fontSize={7}
          fill="#1F2937"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {pickedOffText}
        </text>
      )}
      {pickedOffOut && (
        <text
          x={size - 2}
          y={16}
          textAnchor="end"
          fontSize={7}
          fontWeight="bold"
          fill="#1F2937"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {pickedOffOut}
        </text>
      )}

      {/* カウント（下部中央） */}
      {(balls > 0 || strikes > 0) && (
        <text
          x={cx}
          y={h - 2}
          textAnchor="middle"
          fontSize={6}
          fill="#9CA3AF"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {balls}-{strikes}
        </text>
      )}

    </svg>
  );
}
