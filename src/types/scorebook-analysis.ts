export type AtBatResult =
  | "single"
  | "double"
  | "triple"
  | "homerun"
  | "strikeout"
  | "walk"
  | "hit_by_pitch"
  | "sacrifice"
  | "sacrifice_fly"
  | "fielders_choice"
  | "error"
  | "groundout"
  | "flyout"
  | "lineout"
  | "double_play"
  | "unknown";

export interface PlayerAtBat {
  inning: number;
  result: AtBatResult;
  rbi: number;
  run: boolean;
  stolen_base: boolean;
}

export interface AnalyzedPlayerStats {
  raw_name: string;
  batting_order: number;
  position: string;
  at_bats: PlayerAtBat[];
  pitching?: {
    innings_pitched: number;
    hits_allowed: number;
    earned_runs: number;
    walks_allowed: number;
    strikeouts_pitched: number;
  };
}

export interface ScorebookAnalysisResult {
  confidence: number;
  notes: string;
  players: AnalyzedPlayerStats[];
}

export interface MatchedPlayerStats {
  player_id: string;
  player_name: string;
  raw_name: string;
  match_type: "auto" | "manual" | "unmatched";
  batting_order: number;
  position: string;
  stats: {
    at_bats: number;
    hits: number;
    doubles: number;
    triples: number;
    home_runs: number;
    rbis: number;
    walks: number;
    strikeouts: number;
    stolen_bases: number;
    sacrifice_hits: number;
    putouts: number;
    assists: number;
    errors: number;
  };
  pitching?: {
    innings_pitched: number;
    hits_allowed: number;
    earned_runs: number;
    walks_allowed: number;
    strikeouts_pitched: number;
  };
  at_bat_details: PlayerAtBat[];
}
