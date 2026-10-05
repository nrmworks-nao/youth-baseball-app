import type { PlayResult } from "@/types/scorebook";
import { PLAY_RESULTS } from "@/lib/constants/baseball";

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
  size?: number;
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

      {/* 暴投による進塁（左上。2回以上は「WP×2」） */}
      {wildPitchAdvances > 0 && (
        <text
          x={2}
          y={8}
          textAnchor="start"
          fontSize={7}
          fill="#DC2626"
          fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
        >
          {wildPitchAdvances > 1 ? `WP×${wildPitchAdvances}` : "WP"}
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
