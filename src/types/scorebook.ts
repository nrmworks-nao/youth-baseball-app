// 打席結果コード
export type PlayResult =
  | "single" | "double" | "triple" | "homerun"
  | "groundout" | "flyout" | "lineout" | "popout"
  | "strikeout_swinging" | "strikeout_looking"
  | "walk" | "intentional_walk" | "hit_by_pitch"
  | "sacrifice_bunt" | "sacrifice_fly"
  | "fielders_choice" | "error" | "double_play"
  | "dropped_third" | "stolen_base" | "caught_stealing"
  /**
   * 暴投による進塁（自チーム攻撃中の走者のプレー。盗塁と同じく batter_id に走者を入れ、打席は継続する。
   * 打数・盗塁には数えず、生還しても打点は付かない）
   */
  | "wild_pitch_advance"
  /** 相手投手の交代（自チーム攻撃中の特殊プレー。打席結果ではなく成績には含めない） */
  | "opponent_pitcher_change";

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
  /** 補足（DB の result_detail。相手投手交代の投手名、相手の盗塁の塁など） */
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
  /**
   * 交代の種類。position_swap は出場中の選手同士の守備位置の入れ替え
   * （player_out_id と player_in_id の守備位置を交換する。打順・出場状態は変わらない。
   *   交換後に投手（P）になった選手がいればその選手が現在の投手になる）
   */
  substitution_type: "pinch_hitter" | "pinch_runner" | "defensive" | "pitcher" | "position_swap";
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
  /** 自チーム投手の投球数（現在の投手が守備時に投げた相手打席の pitch_count の合計。前任投手の分は含まない） */
  pitchCountInGame: number;
  /** 現在の打席で記録した投球数（打席結果の確定時に pitch_count へ反映してリセット） */
  pitchesThisAtBat: number;
  /** 相手投手の識別子（交代ごとに振り直す。未設定は ""） */
  opponentPitcherId: string;
  /** 相手投手名（未入力は ""。表示は「相手投手」） */
  opponentPitcherName: string;
  /** 相手投手の投球数（自チーム攻撃時に確定した打席の pitch_count の合計。交代でリセット） */
  opponentPitchCount: number;
  totalInnings: number;
  isHome: boolean;
  playNumber: number;
}