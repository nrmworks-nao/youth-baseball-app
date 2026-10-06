/**
 * 守備位置
 * - label: カタカナの呼び名（選手の登録ポジションなどで使う）
 * - short: 1文字の略号
 * - name: 漢字の守備位置名（番号付きの表示で使う）
 * - number: 守備番号（1〜9。DH は番号なし）
 */
export const POSITIONS = [
  { value: "P", label: "ピッチャー", short: "投", name: "投手", number: 1 },
  { value: "C", label: "キャッチャー", short: "捕", name: "捕手", number: 2 },
  { value: "1B", label: "ファースト", short: "一", name: "一塁", number: 3 },
  { value: "2B", label: "セカンド", short: "二", name: "二塁", number: 4 },
  { value: "3B", label: "サード", short: "三", name: "三塁", number: 5 },
  { value: "SS", label: "ショート", short: "遊", name: "遊撃", number: 6 },
  { value: "LF", label: "レフト", short: "左", name: "左翼", number: 7 },
  { value: "CF", label: "センター", short: "中", name: "中堅", number: 8 },
  { value: "RF", label: "ライト", short: "右", name: "右翼", number: 9 },
  { value: "DH", label: "DH", short: "DH", name: "DH", number: null },
] as const;

export type PositionCode = (typeof POSITIONS)[number]["value"];

export const POSITION_LABEL_MAP: Record<string, string> = Object.fromEntries(
  POSITIONS.map((p) => [p.value, p.label])
);

export const POSITION_SHORT_MAP: Record<string, string> = Object.fromEntries(
  POSITIONS.map((p) => [p.value, p.short])
);

const POSITION_BY_CODE: ReadonlyMap<string, (typeof POSITIONS)[number]> = new Map(
  POSITIONS.map((p) => [p.value, p])
);

/**
 * 守備位置の番号付きの表示（"P" → "1 投手"、"CF" → "8 中堅"）
 * 試合の守備位置を選ぶ・表示するすべての画面（ライブ入力・選手交代・スタメン登録・試合詳細・スコアシートなど）で使う。
 * DH など番号のない守備位置は名前のまま（"DH"）。未知のコードはそのまま、未設定は空文字
 */
export function formatPositionLabel(code: string | null | undefined): string {
  if (!code) return "";
  const position = POSITION_BY_CODE.get(code);
  if (!position) return code;
  return position.number === null ? position.name : `${position.number} ${position.name}`;
}

/**
 * 守備位置の番号付きの短い表示（"P" → "1投"、"CF" → "8中"。スコアシートなど幅の狭い所で使う）
 * DH など番号のない守備位置は略号のまま（"DH"）。未知のコードはそのまま、未設定は空文字
 */
export function formatPositionShort(code: string | null | undefined): string {
  if (!code) return "";
  const position = POSITION_BY_CODE.get(code);
  if (!position) return code;
  return position.number === null ? position.short : `${position.number}${position.short}`;
}

// 打席結果のマッピング
export const PLAY_RESULTS = {
  single: { label: "単打", short: "安", category: "hit" as const, bases: 1 },
  double: { label: "二塁打", short: "二", category: "hit" as const, bases: 2 },
  triple: { label: "三塁打", short: "三", category: "hit" as const, bases: 3 },
  homerun: { label: "本塁打", short: "本", category: "hit" as const, bases: 4 },
  groundout: { label: "ゴロ", short: "ゴ", category: "out" as const, bases: 0 },
  flyout: { label: "フライ", short: "飛", category: "out" as const, bases: 0 },
  lineout: { label: "ライナー", short: "ラ", category: "out" as const, bases: 0 },
  popout: { label: "ポップ", short: "P", category: "out" as const, bases: 0 },
  strikeout_swinging: { label: "空振り三振", short: "K", category: "out" as const, bases: 0 },
  strikeout_looking: { label: "見逃し三振", short: "Kc", category: "out" as const, bases: 0 },
  walk: { label: "四球", short: "四", category: "walk" as const, bases: 1 },
  intentional_walk: { label: "敬遠", short: "敬", category: "walk" as const, bases: 1 },
  hit_by_pitch: { label: "死球", short: "死", category: "walk" as const, bases: 1 },
  sacrifice_bunt: { label: "犠打", short: "犠", category: "sacrifice" as const, bases: 0 },
  sacrifice_fly: { label: "犠飛", short: "犠飛", category: "sacrifice" as const, bases: 0 },
  fielders_choice: { label: "野選", short: "FC", category: "out" as const, bases: 1 },
  error: { label: "エラー", short: "E", category: "error" as const, bases: 1 },
  double_play: { label: "併殺打", short: "DP", category: "out" as const, bases: 0 },
  dropped_third: { label: "振り逃げ", short: "VK", category: "out" as const, bases: 1 },
  stolen_base: { label: "盗塁", short: "SB", category: "other" as const, bases: 0 },
  caught_stealing: { label: "盗塁死", short: "CS", category: "out" as const, bases: 0 },
  // 走者のプレー（打席の途中。打撃成績には含めない）。スコアシートでは早稲田式の記号（WP・PB・牽）で出塁した打席のマスに添える
  wild_pitch: { label: "暴投", short: "WP", category: "other" as const, bases: 0 },
  passed_ball: { label: "捕逸", short: "PB", category: "other" as const, bases: 0 },
  picked_off: { label: "牽制死", short: "牽", category: "out" as const, bases: 0 },
  // 牽制悪送球（早稲田式の KE。進塁した塁の位置に守備経過と添える）
  pickoff_error: { label: "牽制悪送球", short: "KE", category: "other" as const, bases: 0 },
  // 旧形式の暴投（2026-10-05 以前の記録。新しい記録は wild_pitch）
  wild_pitch_advance: { label: "暴投進塁", short: "WP", category: "other" as const, bases: 0 },
  // 打席結果ではない特殊プレー（ライブ入力の復元用。成績・スコアシートでは除外する）
  opponent_pitcher_change: { label: "相手投手交代", short: "P交", category: "other" as const, bases: 0 },
} as const;

export type PlayResultKey = keyof typeof PLAY_RESULTS;

/**
 * 打席結果の速報表示用ラベル（PLAY_RESULTS.label より結果が伝わりやすい表現。
 * 公開ライブ速報ページとホーム画面のライブスコアボードで共用する）
 */
export const PLAY_RESULT_DISPLAY_LABELS: Record<PlayResultKey, string> = {
  single: "安打",
  double: "二塁打",
  triple: "三塁打",
  homerun: "本塁打",
  groundout: "ゴロアウト",
  flyout: "フライアウト",
  lineout: "ライナーアウト",
  popout: "ポップアウト",
  strikeout_swinging: "空振り三振",
  strikeout_looking: "見逃し三振",
  walk: "四球",
  intentional_walk: "敬遠",
  hit_by_pitch: "死球",
  sacrifice_bunt: "犠打",
  sacrifice_fly: "犠飛",
  fielders_choice: "野選",
  error: "エラー",
  double_play: "併殺打",
  dropped_third: "振り逃げ",
  stolen_base: "盗塁",
  caught_stealing: "盗塁死",
  wild_pitch: "暴投で進塁",
  passed_ball: "捕逸で進塁",
  picked_off: "牽制死",
  pickoff_error: "牽制悪送球で進塁",
  wild_pitch_advance: "暴投で進塁",
  opponent_pitcher_change: "相手投手交代",
};

/** 暴投・捕逸・牽制悪送球による進塁で走者が本塁に生還したときの速報表示用ラベル（旧形式の暴投を含む） */
const PITCH_ADVANCE_RUN_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  wild_pitch: "暴投で生還",
  wild_pitch_advance: "暴投で生還",
  passed_ball: "捕逸で生還",
  pickoff_error: "牽制悪送球で生還",
};

/** 打席結果コードを速報表示用ラベルにする（未知のコードはそのまま返す） */
export function getPlayResultDisplayLabel(result: string): string {
  return (PLAY_RESULT_DISPLAY_LABELS as Record<string, string | undefined>)[result] ?? result;
}

/**
 * 走者のプレーの速報表示用ラベル
 * 暴投・捕逸・牽制悪送球で本塁に生還した場合は「暴投で生還」「捕逸で生還」「牽制悪送球で生還」、それ以外は getPlayResultDisplayLabel と同じ
 */
export function getRunnerPlayDisplayLabel(result: string, scored: boolean): string {
  const runLabel = scored ? PITCH_ADVANCE_RUN_DISPLAY_LABELS[result] : undefined;
  return runLabel ?? getPlayResultDisplayLabel(result);
}

// 投球ボタン定義
export const PITCH_BUTTONS = [
  { value: "ball" as const, label: "ボール", short: "B", color: "bg-blue-100 text-blue-700" },
  { value: "called_strike" as const, label: "見逃し", short: "S", color: "bg-red-100 text-red-700" },
  { value: "swinging_strike" as const, label: "空振り", short: "S", color: "bg-red-100 text-red-700" },
  { value: "foul" as const, label: "ファウル", short: "F", color: "bg-orange-100 text-orange-700" },
  { value: "bunt_foul" as const, label: "バントファウル", short: "BF", color: "bg-orange-100 text-orange-700" },
] as const;

// 守備位置番号（P: 1 〜 RF: 9。DH は含めない）
export const FIELDING_NUMBERS: Record<string, number> = Object.fromEntries(
  POSITIONS.flatMap((p) => (p.number === null ? [] : [[p.value, p.number]]))
);

/**
 * 投手の1日の投球数制限（球）
 * 学童野球（全日本軟式野球連盟）の規定に合わせたアプリ内定数。将来はチーム設定へ移行する
 */
export const PITCH_COUNT_LIMIT = 70;

/** 投球数制限の警告を出す残り球数（残りがこの値以下で警告色） */
export const PITCH_COUNT_WARNING_THRESHOLD = 10;
