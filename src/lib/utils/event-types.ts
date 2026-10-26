/**
 * イベント種別の共通定義
 *
 * ラベル・配色・フォームの選択肢を1箇所に集約し、
 * カレンダー月表示 / リスト表示 / イベント詳細 / ホーム画面で表示を揃える。
 */

import type { EventType } from "@/types";

/** 「練習なし」イベントの固定タイトル */
export const DAY_OFF_TITLE = "練習なし";

/** 仮予定の既定タイトル */
export const TENTATIVE_TITLE = "仮予定";

/**
 * 仮予定かどうか
 *
 * 仮予定は保護者自身の参加可否（と父の人数）だけを集める予定。子供の出欠・準備手伝い・役割チェックは扱わず、
 * 後から練習・練習試合・大会（公式戦）に確定する（同じ events 行の event_type を更新するため、出欠はそのまま引き継がれる）。
 */
export function isTentative(eventType: string): boolean {
  return eventType === "tentative";
}

/**
 * 仮予定から確定できる種別（詳細画面の確定ボタンの表示順）
 *
 * label は確定ボタンの文言。大会は公式戦（game）として確定する。
 */
export const TENTATIVE_CONFIRM_OPTIONS: { value: EventType; label: string }[] = [
  { value: "practice", label: "練習" },
  { value: "practice_game", label: "練習試合" },
  { value: "game", label: "大会" },
];

/** 仮予定から確定できる種別か */
export function isTentativeConfirmType(eventType: string): boolean {
  return TENTATIVE_CONFIRM_OPTIONS.some((opt) => opt.value === eventType);
}

/** 仮予定の確定先の呼び名（確定ボタンと同じ。確定先でない種別は種別名） */
export function getTentativeConfirmLabel(eventType: string): string {
  return (
    TENTATIVE_CONFIRM_OPTIONS.find((opt) => opt.value === eventType)?.label ??
    EVENT_TYPE_LABELS[eventType] ??
    eventType
  );
}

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
  tentative: TENTATIVE_TITLE,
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
  // 仮予定は確定済みの種別（青・緑・赤・紫・グレー）と区別できるよう琥珀色にする
  tentative: { bg: "bg-amber-50", text: "text-amber-800", dot: "bg-amber-500" },
};

/** 作成・編集フォームに並べる種別の選択肢（表示順。仮予定は一括登録画面から登録するため含めない） */
export const EVENT_TYPE_OPTIONS: { value: EventType; label: string }[] = [
  { value: "practice", label: "練習" },
  { value: "day_off", label: DAY_OFF_TITLE },
  { value: "practice_game", label: "練習試合" },
  { value: "game", label: "公式戦" },
  { value: "joint_practice", label: "合同練習" },
  { value: "other", label: "その他" },
];
