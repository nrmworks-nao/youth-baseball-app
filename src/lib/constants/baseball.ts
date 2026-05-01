export const POSITIONS = [
  { value: "P", label: "ピッチャー", short: "投" },
  { value: "C", label: "キャッチャー", short: "捕" },
  { value: "1B", label: "ファースト", short: "一" },
  { value: "2B", label: "セカンド", short: "二" },
  { value: "3B", label: "サード", short: "三" },
  { value: "SS", label: "ショート", short: "遊" },
  { value: "LF", label: "レフト", short: "左" },
  { value: "CF", label: "センター", short: "中" },
  { value: "RF", label: "ライト", short: "右" },
  { value: "DH", label: "DH", short: "DH" },
] as const;

export type PositionCode = (typeof POSITIONS)[number]["value"];

export const POSITION_LABEL_MAP: Record<string, string> = Object.fromEntries(
  POSITIONS.map((p) => [p.value, p.label])
);

export const POSITION_SHORT_MAP: Record<string, string> = Object.fromEntries(
  POSITIONS.map((p) => [p.value, p.short])
);
