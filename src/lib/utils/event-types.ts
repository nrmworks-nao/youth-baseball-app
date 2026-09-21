/**
 * イベント種別の共通定義
 *
 * ラベル・配色・フォームの選択肢を1箇所に集約し、
 * カレンダー月表示 / リスト表示 / イベント詳細 / ホーム画面で表示を揃える。
 */

import type { EventType } from "@/types";

/** 「練習なし」イベントの固定タイトル */
export const DAY_OFF_TITLE = "練習なし";

/** 「練習なし」種別かどうか */
export function isDayOff(eventType: string): boolean {
  return eventType === "day_off";
}

/** 準備手伝い・役割チェック（出欠回答時の担当可能役割）を扱う種別か */
export function isRoleEvent(eventType: string): boolean {
  return eventType === "practice_game" || eventType === "game";
}

/** 審判（球審・塁審）をチーム内で分担する種別か（練習試合） */
export function usesUmpireRoles(eventType: string): boolean {
  return eventType === "practice_game";
}

/** 救護係・投球数カウントを使う種別か（公式戦） */
export function usesSupportRoles(eventType: string): boolean {
  return eventType === "game";
}

export const EVENT_TYPE_LABELS: Record<string, string> = {
  practice: "練習",
  day_off: DAY_OFF_TITLE,
  practice_game: "練習試合",
  game: "公式戦",
  joint_practice: "合同練習",
  meeting: "会議",
  other: "その他",
};

export const EVENT_TYPE_COLORS: Record<
  string,
  { bg: string; text: string; dot: string }
> = {
  practice: { bg: "bg-blue-100", text: "text-blue-700", dot: "bg-blue-500" },
  practice_game: { bg: "bg-green-100", text: "text-green-700", dot: "bg-green-500" },
  game: { bg: "bg-red-100", text: "text-red-700", dot: "bg-red-500" },
  joint_practice: { bg: "bg-purple-100", text: "text-purple-700", dot: "bg-purple-500" },
  other: { bg: "bg-gray-100", text: "text-gray-700", dot: "bg-gray-400" },
  meeting: { bg: "bg-gray-100", text: "text-gray-700", dot: "bg-gray-400" },
  // 練習なしは「予定が入っていない日」と一目で分かるよう、他種別より薄い配色にする
  // （text-gray-500 / bg-gray-50 のコントラスト比は約 4.8:1 で WCAG AA を満たす）
  day_off: { bg: "bg-gray-50", text: "text-gray-500", dot: "bg-gray-300" },
};

/** 作成・編集フォームに並べる種別の選択肢（表示順） */
export const EVENT_TYPE_OPTIONS: { value: EventType; label: string }[] = [
  { value: "practice", label: "練習" },
  { value: "day_off", label: DAY_OFF_TITLE },
  { value: "practice_game", label: "練習試合" },
  { value: "game", label: "公式戦" },
  { value: "joint_practice", label: "合同練習" },
  { value: "other", label: "その他" },
];
