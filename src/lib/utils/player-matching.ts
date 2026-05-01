import type { Player } from "@/types";
import type {
  AnalyzedPlayerStats,
  AtBatResult,
  MatchedPlayerStats,
  PlayerAtBat,
} from "@/types/scorebook-analysis";

// 打数にカウントしない打席結果
const NON_AT_BAT_RESULTS: AtBatResult[] = [
  "walk",
  "hit_by_pitch",
  "sacrifice",
  "sacrifice_fly",
];

// ヒットとしてカウントする打席結果
const HIT_RESULTS: AtBatResult[] = ["single", "double", "triple", "homerun"];

/**
 * 打席詳細から打撃成績を集計する
 * 四球・死球・犠打・犠飛は打数にカウントしない
 */
export function aggregateAtBats(atBats: PlayerAtBat[]): MatchedPlayerStats["stats"] {
  let atBatCount = 0;
  let hits = 0;
  let doubles = 0;
  let triples = 0;
  let homeRuns = 0;
  let rbis = 0;
  let walks = 0;
  let strikeouts = 0;
  let stolenBases = 0;
  let sacrificeHits = 0;

  for (const ab of atBats) {
    // 打数にカウントしない打席
    if (!NON_AT_BAT_RESULTS.includes(ab.result)) {
      atBatCount++;
    }

    // ヒット種別
    if (HIT_RESULTS.includes(ab.result)) {
      hits++;
    }
    if (ab.result === "double") doubles++;
    if (ab.result === "triple") triples++;
    if (ab.result === "homerun") homeRuns++;

    // その他集計
    if (ab.result === "walk") walks++;
    if (ab.result === "strikeout") strikeouts++;
    if (ab.result === "sacrifice") sacrificeHits++;

    rbis += ab.rbi;
    if (ab.stolen_base) stolenBases++;
  }

  return {
    at_bats: atBatCount,
    hits,
    doubles,
    triples,
    home_runs: homeRuns,
    rbis,
    walks,
    strikeouts,
    stolen_bases: stolenBases,
    sacrifice_hits: sacrificeHits,
    // 守備成績はスコアブック解析では取得しない
    putouts: 0,
    assists: 0,
    errors: 0,
  };
}

/**
 * スコアブック上の選手名とチーム登録選手を照合する
 * 優先順:
 * 1. 完全一致
 * 2. 姓の完全一致（スペースまたは文字列末尾で区切られる姓が一致）
 * 3. 部分一致（含む）
 */
export function matchPlayerByName(
  rawName: string,
  players: Player[]
): Player | null {
  if (!rawName || players.length === 0) return null;

  const normalizedRaw = rawName.trim();

  // 1. 完全一致
  const exactMatch = players.find((p) => p.name === normalizedRaw);
  if (exactMatch) return exactMatch;

  // 2. 姓の完全一致
  // rawName が登録名の姓（スペース前の部分）と完全一致する場合のみマッチ
  // 例: rawName="田中" → 登録名="田中 太郎" の姓部分と一致
  // 過剰マッチを避けるため先頭2文字の部分一致は使用しない
  if (normalizedRaw.length >= 2) {
    const lastNameMatch = players.find((p) => {
      const registeredLastName = p.name.split(/\s/)[0];
      return (
        registeredLastName === normalizedRaw ||
        p.name.startsWith(normalizedRaw + " ") ||
        p.name === normalizedRaw
      );
    });
    if (lastNameMatch) return lastNameMatch;
  }

  // 3. 部分一致（含む）
  const partialMatch = players.find(
    (p) => p.name.includes(normalizedRaw) || normalizedRaw.includes(p.name)
  );
  if (partialMatch) return partialMatch;

  return null;
}

/**
 * AI解析結果の選手リストをチーム登録選手と照合し、MatchedPlayerStats の配列を返す
 * 同姓選手が複数いる場合の重複マッチングを防ぐため、使用済み player_id を追跡する
 */
export function matchAnalyzedPlayers(
  analyzedPlayers: AnalyzedPlayerStats[],
  teamPlayers: Player[]
): MatchedPlayerStats[] {
  const usedPlayerIds = new Set<string>();

  return analyzedPlayers.map((analyzed) => {
    // 未使用の選手のみを対象にマッチング
    const availablePlayers = teamPlayers.filter((p) => !usedPlayerIds.has(p.id));
    const matched = matchPlayerByName(analyzed.raw_name, availablePlayers);
    if (matched) {
      usedPlayerIds.add(matched.id);
    }
    const stats = aggregateAtBats(analyzed.at_bats);

    if (matched) {
      return {
        player_id: matched.id,
        player_name: matched.name,
        raw_name: analyzed.raw_name,
        match_type: "auto",
        batting_order: analyzed.batting_order,
        position: analyzed.position,
        stats,
        pitching: analyzed.pitching,
        at_bat_details: analyzed.at_bats,
      };
    }

    return {
      player_id: "",
      player_name: analyzed.raw_name,
      raw_name: analyzed.raw_name,
      match_type: "unmatched",
      batting_order: analyzed.batting_order,
      position: analyzed.position,
      stats,
      pitching: analyzed.pitching,
      at_bat_details: analyzed.at_bats,
    };
  });
}
