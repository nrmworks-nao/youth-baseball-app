import type { CardRank } from "@/types";

/**
 * 選手カードのランク別の見た目（枠色・背景・文字色・光沢）。
 * 図鑑・一覧の PlayerCard と、マイ選手カードの TradingPlayerCard で共用する。
 */
export const RANK_CONFIG: Record<
  CardRank,
  { label: string; border: string; bg: string; text: string; shine: string }
> = {
  bronze: {
    label: "ブロンズ",
    border: "border-amber-600",
    bg: "bg-gradient-to-br from-amber-50 to-amber-100",
    text: "text-amber-700",
    shine: "from-amber-200/50 to-transparent",
  },
  silver: {
    label: "シルバー",
    border: "border-gray-400",
    bg: "bg-gradient-to-br from-gray-50 to-gray-200",
    text: "text-gray-600",
    shine: "from-gray-200/50 to-transparent",
  },
  gold: {
    label: "ゴールド",
    border: "border-yellow-500",
    bg: "bg-gradient-to-br from-yellow-50 to-yellow-200",
    text: "text-yellow-700",
    shine: "from-yellow-200/60 to-transparent",
  },
  platinum: {
    label: "プラチナ",
    border: "border-purple-400",
    bg: "bg-gradient-to-br from-purple-50 via-blue-50 to-purple-100",
    text: "text-purple-700",
    shine: "from-purple-200/50 via-blue-100/30 to-transparent",
  },
};

/** ランク表示のチップの背景色（PlayerCard のフルサイズ表示と同じ色づかい） */
export const RANK_CHIP_BG: Record<CardRank, string> = {
  bronze: "bg-amber-100",
  silver: "bg-gray-100",
  gold: "bg-yellow-100",
  platinum: "bg-purple-100",
};
