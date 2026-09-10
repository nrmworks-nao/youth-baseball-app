// 打席結果コード
export type PlayResult =
  | "single" | "double" | "triple" | "homerun"
  | "groundout" | "flyout" | "lineout" | "popout"
  | "strikeout_swinging" | "strikeout_looking"
  | "walk" | "intentional_walk" | "hit_by_pitch"
  | "sacrifice_bunt" | "sacrifice_fly"
  | "fielders_choice" | "error" | "double_play"
  | "dropped_third" | "stolen_base" | "caught_stealing";

// 投球結果
export type PitchResult =
  | "ball" | "called_strike" | "swinging_strike"
  | "foul" | "bunt_foul" | "in_play";

// イニング表裏
export type InningHalf = "top" | "bottom";

// 走者状況
export interface RunnerState {
  first: string | null;   // player_id
  second: string | null;
  third: string | null;
}

// 打者の塁上での移動先
export interface RunnerAdvance {
  runnerId: string;
  fromBase: 1 | 2 | 3 | "batter";
  toBase: 1 | 2 | 3 | 4 | "out"; // 4=得点, "out"=アウト
}

// プレー詳細
export interface PlayDetail {
  runners_before?: RunnerState;
  runner_advances?: RunnerAdvance[];
  fielding_sequence?: string;  // "6-4-3" 等
  error_by?: string;           // player_id
  rbis?: number;
  pitch_count?: number;
}

// プレーバイプレー記録（DBの game_play_by_play に対応）
export interface PlayByPlay {
  id?: string;
  game_id: string;
  team_id: string;
  inning: number;
  inning_half: InningHalf;
  play_number: number;
  batter_id: string;
  pitcher_id: string;
  batting_order: number;
  play_result: PlayResult;
  balls_before: number;
  strikes_before: number;
  outs_before: number;
  runners_before: RunnerState;
  runners_after: RunnerState;
  outs_after: number;
  score_team_after: number;
  score_opponent_after: number;
  rbis: number;
  pitch_count: number;
  fielding_sequence?: string;
  error_by?: string;
  notes?: string;
  /**
   * 相手チームの打席（自チーム守備時の記録）。
   * true の行は batter_id に自チーム投手が入る（players FK 制約のためのプレースホルダ）ため、
   * 打撃成績・スコアシートでは除外し、投手成績ではこの行のみを対象にする
   */
  is_opponent_play?: boolean;
  created_at?: string;
  // JOINデータ
  batter?: { id: string; name: string; number: number };
  pitcher?: { id: string; name: string; number: number };
}

// 選手交代記録（DBの game_substitutions に対応）
export interface Substitution {
  id?: string;
  game_id: string;
  team_id: string;
  inning: number;
  inning_half: InningHalf;
  substitution_type: "pinch_hitter" | "pinch_runner" | "defensive" | "pitcher";
  player_out_id: string;
  player_in_id: string;
  batting_order?: number;
  position?: string;
  created_at?: string;
}

// ラインナップエントリ（打順管理用）
export interface LineupEntry {
  player_id: string;
  player_name: string;
  player_number: number;
  position: string;
  batting_order: number;
  is_active: boolean;
}

// イニングスコア（ライブ管理用）
export interface LiveInningScore {
  inning: number;
  half: InningHalf;
  scoreTeam: number;
  scoreOpponent: number;
}

// 試合のライブ状態（React state管理用）
export interface LiveGameState {
  gameId: string;
  teamId: string;
  currentInning: number;
  currentHalf: InningHalf;
  outs: number;
  balls: number;
  strikes: number;
  runners: RunnerState;
  scoreTeam: number;
  scoreOpponent: number;
  inningScores: LiveInningScore[];
  currentBatterIndex: number;
  currentBattingOrder: LineupEntry[];
  currentPitcherId: string;
  /** 自チーム投手の投球数（守備時に記録した相手打席の pitch_count の合計） */
  pitchCountInGame: number;
  /** 現在の打席で記録した投球数（打席結果の確定時に pitch_count へ反映してリセット） */
  pitchesThisAtBat: number;
  totalInnings: number;
  isHome: boolean;
  playNumber: number;
}