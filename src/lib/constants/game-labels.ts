/**
 * 試合の種別・勝敗の表示ラベル（各画面で共通に使う）
 * 表現ゆれを防ぐため、画面側でローカルに再定義しないこと。
 */

import type { GameType, GameResult } from "@/types";

/** 試合種別の表示名 */
export const GAME_TYPE_LABEL: Record<GameType, string> = {
  practice: "練習試合",
  tournament: "大会",
  league: "リーグ戦",
};

/** 試合種別バッジの variant（Badge コンポーネント） */
export const GAME_TYPE_VARIANT: Record<GameType, "practice" | "game" | "default"> = {
  practice: "practice",
  tournament: "game",
  league: "default",
};

/**
 * 勝敗の表示設定
 * - label: 一覧・ダッシュボード向けの1文字表記
 * - longLabel: 詳細画面向けの表記
 */
export const GAME_RESULT_CONFIG: Record<
  GameResult,
  { label: string; longLabel: string; color: string; bg: string }
> = {
  win: { label: "勝", longLabel: "勝利", color: "text-green-700", bg: "bg-green-100" },
  lose: { label: "敗", longLabel: "敗北", color: "text-red-700", bg: "bg-red-100" },
  draw: { label: "分", longLabel: "引分", color: "text-gray-700", bg: "bg-gray-100" },
};

/**
 * 型定義外の値（SQL 直接登録など）が混入していてもバッジが空にならないよう、
 * 未知の値はそのまま返す
 */
export function getGameTypeLabel(type: string): string {
  return (GAME_TYPE_LABEL as Record<string, string>)[type] ?? type;
}

export function getGameTypeVariant(type: string): "practice" | "game" | "default" {
  return (GAME_TYPE_VARIANT as Record<string, "practice" | "game" | "default">)[type] ?? "default";
}
