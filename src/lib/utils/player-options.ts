/**
 * 選手（子供）の入力項目の共通選択肢
 *
 * マイページの「お子さまの情報」と、メンバー管理画面の選手登録で
 * 同じ選択肢を使うため 1 箇所に集約する。
 * API 側のバリデーション（src/app/api/teams/players/route.ts）も
 * ここで定義する値を許可値として参照する。
 */

import type { PlayerSex } from "@/types";

export const POSITION_OPTIONS = [
  { value: "", label: "未選択" },
  { value: "投手", label: "投手" },
  { value: "捕手", label: "捕手" },
  { value: "一塁手", label: "一塁手" },
  { value: "二塁手", label: "二塁手" },
  { value: "三塁手", label: "三塁手" },
  { value: "遊撃手", label: "遊撃手" },
  { value: "左翼手", label: "左翼手" },
  { value: "中堅手", label: "中堅手" },
  { value: "右翼手", label: "右翼手" },
];

export const THROWING_OPTIONS = [
  { value: "", label: "未選択" },
  { value: "右投", label: "右投" },
  { value: "左投", label: "左投" },
];

export const BATTING_OPTIONS = [
  { value: "", label: "未選択" },
  { value: "右打", label: "右打" },
  { value: "左打", label: "左打" },
  { value: "両打", label: "両打" },
];

/**
 * 性別の選択肢（任意入力）。新体力テスト得点表の男女別換算（fitness-score.ts）に使う。
 * 値は players.sex の CHECK 制約（'male' / 'female'）と一致させる。
 */
export const SEX_OPTIONS: { value: "" | PlayerSex; label: string }[] = [
  { value: "", label: "未選択" },
  { value: "male", label: "男子" },
  { value: "female", label: "女子" },
];

export const RELATIONSHIP_OPTIONS = [
  { value: "父", label: "父" },
  { value: "母", label: "母" },
  { value: "祖父", label: "祖父" },
  { value: "祖母", label: "祖母" },
  { value: "その他", label: "その他" },
];

/** 学年の選択肢（小学1〜6年） */
export const GRADES = ["1", "2", "3", "4", "5", "6"];

/** 学年の下限・上限（API バリデーションと共通） */
export const GRADE_MIN = 1;
export const GRADE_MAX = 6;

/** 背番号の下限・上限（API バリデーションと共通） */
export const PLAYER_NUMBER_MIN = 0;
export const PLAYER_NUMBER_MAX = 99;

/** 選手名の最大文字数（API バリデーションと共通） */
export const PLAYER_NAME_MAX_LENGTH = 50;

/** 未選択（空文字）を除いた許可値のリスト */
const valuesOf = (options: { value: string }[]) =>
  options.map((o) => o.value).filter((v) => v !== "");

export const POSITION_VALUES = valuesOf(POSITION_OPTIONS);
export const THROWING_VALUES = valuesOf(THROWING_OPTIONS);
export const BATTING_VALUES = valuesOf(BATTING_OPTIONS);
export const RELATIONSHIP_VALUES = valuesOf(RELATIONSHIP_OPTIONS);

/** 性別の許可値（API バリデーションと共通） */
export const SEX_VALUES: readonly PlayerSex[] = ["male", "female"];

export function isPlayerSex(value: unknown): value is PlayerSex {
  return typeof value === "string" && (SEX_VALUES as readonly string[]).includes(value);
}

/**
 * API の入力の性別を検証する（null・undefined・空文字は未登録 = null、許可値以外は不正）。
 * 選手管理 API（/api/teams/players）とお子さまの情報 API（/api/users/children）で共用する。
 */
export function parseOptionalSex(
  value: unknown
): { ok: true; value: PlayerSex | null } | { ok: false } {
  if (value == null || value === "") return { ok: true, value: null };
  if (isPlayerSex(value)) return { ok: true, value };
  return { ok: false };
}

/**
 * 旧表記（招待フロー・選手ダッシュボードで使われているカタカナ表記）→ 現行表記
 *
 * players.position には登録経路によって漢字表記とカタカナ表記が混在している。
 * 既存データを読み込んで保存し直せなくなるのを防ぐため、書き込み時に正規化する。
 */
const LEGACY_POSITION_ALIASES: Record<string, string> = {
  ピッチャー: "投手",
  キャッチャー: "捕手",
  ファースト: "一塁手",
  セカンド: "二塁手",
  サード: "三塁手",
  ショート: "遊撃手",
  レフト: "左翼手",
  センター: "中堅手",
  ライト: "右翼手",
};

/**
 * ポジションを現行表記に正規化する（未知の値は null）
 *
 * 既存のカタカナ表記も受理するため、招待フロー経由で登録された選手を
 * 管理者が編集しても弾かれない。
 */
export function normalizePosition(value: string): string | null {
  if (POSITION_VALUES.includes(value)) return value;
  return LEGACY_POSITION_ALIASES[value] ?? null;
}
