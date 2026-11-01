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
   * 暴投・捕逸による進塁（走者のプレー。盗塁と同じく打席は継続する）。
   * 自チームの攻撃中は進塁した走者1人につき1行（batter_id は走者）。守備時は相手走者の簡易記録
   * （is_opponent_play、result_detail に走者のいた塁）。
   * 打数・打席・安打・盗塁には数えず、アウトにならない。生還は得点になるが打点は付かない
   */
  | "wild_pitch" | "passed_ball"
  /**
   * 牽制死（走者のプレー。打席は継続する）。アウト +1。守備経過（"1-3" など）は任意。
   * 自チームの攻撃中は batter_id に走者が入る。守備時は相手走者の簡易記録で、守備経過は刺殺・補殺に反映する。
   * 打撃成績・盗塁死には数えない
   */
  | "picked_off"
  /**
   * 牽制悪送球（牽制の送球の失策で走者が進塁した。走者のプレーで打席は継続する）。アウトにならない。
   * 守備経過は必須で、失策した野手に E を付ける（"1E-3" は投手の悪送球、"1-3E" は一塁手の捕球ミス）。
   * 自チームの攻撃中は進塁した走者1人につき1行（batter_id は走者）。守備時は相手走者の簡易記録で、
   * E の付いた自チーム野手に失策を付ける（刺殺・補殺は付けない）。
   * 打数・打席・安打・打点・盗塁・盗塁死には数えない。生還は得点になるが打点は付かず、相手の得点は投手の自責点に含めない
   */
  | "pickoff_error"
  /**
   * 旧形式の暴投による進塁（2026-10-05 以前の記録。新しい記録は wild_pitch を使う。読み取りは wild_pitch と同じ扱い）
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
   * 交代の種類。position_swap は出場中の選手同士の守備位置の変更（打順・出場状態は変わらない。
   * 投手（P）になった選手がいればその選手が現在の投手になる）。
   * - 新形式（2026-10-06〜）: 1人1行。player_out_id = player_in_id = 動く選手、position = 新しい守備位置。
   *   1回の操作（最大5人）の行は created_at が同じ（src/lib/scorebook/position-change.ts）
   * - 旧形式: player_out_id と player_in_id（≠）の2人の守備位置を交換する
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
/**
 * 延長のタイブレーク（走者を置いた状態から始める）の設定（games.tiebreak_mode。20261101000001 で追加）
 * - first: 1塁に走者を置く
 * - first_second: 1塁・2塁に走者を置く
 * null はタイブレークなし
 */
export type TiebreakMode = "first" | "first_second";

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
  /** 延長のタイブレーク設定（null はタイブレークなし。延長回の自チームの攻撃の開始時に走者を置く） */
  tiebreakMode: TiebreakMode | null;
}