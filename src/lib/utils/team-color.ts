/**
 * チームカラー（teams.team_color）のユーティリティ。
 *
 * - すべて副作用のない純関数（DOM への適用は components/team-theme.tsx が担当）
 * - 入力値は必ず normalizeTeamColor() を通し、不正値はデフォルト色へフォールバックする
 *   （CSS カスタムプロパティへ流し込むため、DB の CHECK 制約
 *    teams_team_color_format と同じ形式のみを許可する）
 */

/** 既定のチームカラー（Tailwind green-600 相当）。DB の teams.team_color DEFAULT と一致させること */
export const DEFAULT_TEAM_COLOR = "#16a34a";

/** チームカラーとして許可する形式（6 桁 HEX）。DB の CHECK 制約と同一 */
const TEAM_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** 明るい版を作るときに混ぜる白の比率 */
const LIGHTEN_RATIO = 0.25;

/** 暗い版を作るときに混ぜる黒の比率 */
const DARKEN_RATIO = 0.15;

/** チームカラー上に載せる明るい文字色 */
export const LIGHT_TEXT_COLOR = "#ffffff";

/** チームカラー上に載せる暗い文字色（globals.css の --foreground と同値） */
export const DARK_TEXT_COLOR = "#171717";

/**
 * UI として最低限確保したいコントラスト比。
 * WCAG 2.1 の「大きな文字・UI コンポーネント」基準である 3:1 を採用する。
 * 白文字がこれを下回る場合のみ暗い文字へ切り替える
 * （既定の緑 #16a34a は白文字で 3.30:1 のため従来どおり白文字を維持し、
 *   淡いカスタムカラーを選んだときだけ暗い文字になる）。
 */
export const MIN_UI_CONTRAST_RATIO = 3;

/** プリセットカラー1件 */
export interface TeamColorPreset {
  /** #rrggbb 形式のカラーコード */
  value: string;
  /** 画面表示・スクリーンリーダー用の色名 */
  label: string;
}

/** チームカラーのプリセット（10 色） */
export const TEAM_COLOR_PRESETS: readonly TeamColorPreset[] = [
  { value: "#16a34a", label: "緑" },
  { value: "#2563eb", label: "青" },
  { value: "#dc2626", label: "赤" },
  { value: "#1e3a5f", label: "紺" },
  { value: "#ea580c", label: "オレンジ" },
  { value: "#7c3aed", label: "紫" },
  { value: "#db2777", label: "ピンク" },
  // 黄色は yellow-600(#ca8a04) だと白文字が 2.6:1 で 3:1 を満たさないため
  // yellow-700(#a16207/ 白文字 4.92:1) を採用する
  { value: "#a16207", label: "黄色" },
  { value: "#1f2937", label: "黒" },
  { value: "#0891b2", label: "水色" },
] as const;

/** チームカラーとして有効な文字列か（#rrggbb の 6 桁 HEX のみ） */
export function isValidTeamColor(value: string): boolean {
  return TEAM_COLOR_PATTERN.test(value);
}

/** 不正値・未設定をデフォルト色へフォールバックし、小文字に正規化する */
export function normalizeTeamColor(value: string | null | undefined): string {
  if (typeof value !== "string" || !isValidTeamColor(value)) {
    return DEFAULT_TEAM_COLOR;
  }
  return value.toLowerCase();
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 正規化済みの HEX を RGB(0-255) へ分解する */
function parseHex(color: string): Rgb {
  return {
    r: Number.parseInt(color.slice(1, 3), 16),
    g: Number.parseInt(color.slice(3, 5), 16),
    b: Number.parseInt(color.slice(5, 7), 16),
  };
}

/** 0-255 に丸めた値を 2 桁 HEX へ変換する */
function toHexChannel(value: number): string {
  const clamped = Math.min(255, Math.max(0, Math.round(value)));
  return clamped.toString(16).padStart(2, "0");
}

/** 各チャンネルを target（0=黒 / 255=白）へ ratio 分だけ寄せる */
function mixToward(color: string, target: number, ratio: number): string {
  const clampedRatio = Math.min(1, Math.max(0, ratio));
  const { r, g, b } = parseHex(normalizeTeamColor(color));
  const mix = (channel: number) => channel + (target - channel) * clampedRatio;
  return `#${toHexChannel(mix(r))}${toHexChannel(mix(g))}${toHexChannel(mix(b))}`;
}

/** 明るい版（白と混合）。バナーのグラデーション等に使う */
export function lightenColor(color: string, ratio: number = LIGHTEN_RATIO): string {
  return mixToward(color, 255, ratio);
}

/** 暗い版（黒と混合）。ボタンの hover 等に使う */
export function darkenColor(color: string, ratio: number = DARKEN_RATIO): string {
  return mixToward(color, 0, ratio);
}

/** 1 チャンネル分の相対輝度成分（WCAG 2.1） */
function channelLuminance(value8bit: number): number {
  const channel = value8bit / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** WCAG 2.1 の相対輝度（0=黒 〜 1=白） */
export function getRelativeLuminance(color: string): number {
  const { r, g, b } = parseHex(normalizeTeamColor(color));
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

/** WCAG 2.1 のコントラスト比（1〜21） */
export function getContrastRatio(colorA: string, colorB: string): number {
  const luminanceA = getRelativeLuminance(colorA);
  const luminanceB = getRelativeLuminance(colorB);
  const lighter = Math.max(luminanceA, luminanceB);
  const darker = Math.min(luminanceA, luminanceB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 指定色の上に載せる文字色を返す。
 * 白文字が 3:1 を確保できる場合は白（既存デザインを踏襲）、
 * 確保できない場合はコントラストの高い方を選ぶ。
 */
export function getContrastTextColor(color: string): string {
  const normalized = normalizeTeamColor(color);
  const whiteContrast = getContrastRatio(normalized, LIGHT_TEXT_COLOR);
  if (whiteContrast >= MIN_UI_CONTRAST_RATIO) return LIGHT_TEXT_COLOR;
  const darkContrast = getContrastRatio(normalized, DARK_TEXT_COLOR);
  return darkContrast > whiteContrast ? DARK_TEXT_COLOR : LIGHT_TEXT_COLOR;
}

/**
 * 白背景に置いたときに文字色として読みづらい色か（3:1 未満）。
 * 設定画面で淡い色を選んだ際の注意喚起に使う。
 */
export function isLowContrastOnWhite(color: string): boolean {
  return getContrastRatio(color, LIGHT_TEXT_COLOR) < MIN_UI_CONTRAST_RATIO;
}

/**
 * チームカラーから生成する CSS カスタムプロパティ名。
 * globals.css の :root に同名のデフォルト値を定義してあり、
 * 未ログイン時やチーム未取得時はそちらが使われる。
 */
export const TEAM_COLOR_CSS_VARIABLES = [
  "--team-color",
  "--team-color-light",
  "--team-color-dark",
  "--team-color-foreground",
  // 既存デザイントークンの上書き（Tailwind の primary / ring 系ユーティリティが連動する）
  "--primary",
  "--primary-foreground",
  "--ring",
] as const;

export type TeamColorCssVariable = (typeof TEAM_COLOR_CSS_VARIABLES)[number];

/** チームカラーから CSS カスタムプロパティ値の組を生成する */
export function getTeamColorVariables(
  color: string | null | undefined
): Record<TeamColorCssVariable, string> {
  const base = normalizeTeamColor(color);
  const foreground = getContrastTextColor(base);
  return {
    "--team-color": base,
    "--team-color-light": lightenColor(base),
    "--team-color-dark": darkenColor(base),
    "--team-color-foreground": foreground,
    "--primary": base,
    "--primary-foreground": foreground,
    "--ring": base,
  };
}
