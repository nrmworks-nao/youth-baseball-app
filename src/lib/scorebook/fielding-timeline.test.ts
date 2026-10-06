import { describe, expect, it } from "vitest";
import {
  buildPositionHistory,
  fieldingNumberOf,
  formatPositionHistory,
  isSubstitutionBeforePlay,
  resolveFieldersByPlay,
} from "./fielding-timeline";
import { aggregateAllStats, calculateFieldingStats } from "./stats-calculator";
import { buildPositionChangeSubstitutions } from "./position-change";
import type { LineupEntry, PlayByPlay, PlayResult, Substitution } from "@/types/scorebook";

const POSITION_ORDER = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"] as const;

// 9人のスタメン（player_id は守備位置の小文字）
const LINEUP: LineupEntry[] = POSITION_ORDER.map((position, i) => ({
  player_id: position.toLowerCase(),
  player_name: `選手${position}`,
  player_number: i + 1,
  position,
  batting_order: i + 1,
  is_active: true,
}));

let playNumber = 0;
/** 相手の打席（自チーム守備時）のプレー。分（minute）で記録時刻を決める */
function opponentPlay(
  minute: number,
  result: PlayResult,
  fieldingSequence?: string,
  overrides: Partial<PlayByPlay> = {}
): PlayByPlay {
  playNumber += 1;
  return {
    id: `play${playNumber}`,
    game_id: "g1",
    team_id: "t1",
    inning: 1,
    inning_half: "bottom",
    play_number: playNumber,
    batter_id: "p",
    pitcher_id: "p",
    batting_order: 0,
    play_result: result,
    balls_before: 0,
    strikes_before: 0,
    outs_before: 0,
    runners_before: { first: null, second: null, third: null },
    runners_after: { first: null, second: null, third: null },
    outs_after: 1,
    score_team_after: 0,
    score_opponent_after: 0,
    rbis: 0,
    pitch_count: 1,
    fielding_sequence: fieldingSequence,
    is_opponent_play: true,
    created_at: at(minute),
    ...overrides,
  };
}

function at(minute: number): string {
  return `2026-10-06T01:${String(minute).padStart(2, "0")}:00.000000+00:00`;
}

const BASE = { game_id: "g1", team_id: "t1", inning: 1, inning_half: "bottom" as const };

function positionChange(minute: number, rows: Array<[string, string]>): Substitution[] {
  return buildPositionChangeSubstitutions(
    BASE,
    rows.map(([playerId, newPosition]) => ({ playerId, newPosition }))
  ).map((s, i) => ({ ...s, id: `sub${minute}-${i}`, created_at: at(minute) }));
}

function fieldingOf(plays: PlayByPlay[], subs: Substitution[], lineup: LineupEntry[], playerId: string) {
  const fielders = resolveFieldersByPlay(LINEUP, subs, plays);
  return calculateFieldingStats(plays, playerId, lineup, fielders);
}

describe("resolveFieldersByPlay（プレー時点の守備位置）", () => {
  it("守備位置の変更の前後で、同じ守備番号に別の選手が割り当たる", () => {
    const plays = [opponentPlay(1, "flyout", "8"), opponentPlay(3, "flyout", "8")];
    // 2分: 投手→中堅、中堅→右翼、右翼→投手
    const subs = positionChange(2, [
      ["p", "CF"],
      ["cf", "RF"],
      ["rf", "P"],
    ]);
    const fielders = resolveFieldersByPlay(LINEUP, subs, plays);
    expect(fielders[0].get(8)).toBe("cf");
    expect(fielders[1].get(8)).toBe("p");
    expect(fieldingNumberOf(fielders[1], "rf")).toBe(1);
  });

  it("控えの選手との守備交代も反映し、退いた選手は守備に就いていない", () => {
    const plays = [opponentPlay(1, "flyout", "8"), opponentPlay(3, "flyout", "8")];
    const subs: Substitution[] = [
      {
        ...BASE,
        id: "def",
        substitution_type: "defensive",
        player_out_id: "cf",
        player_in_id: "bench",
        batting_order: 8,
        position: "CF",
        created_at: at(2),
      },
    ];
    const fielders = resolveFieldersByPlay(LINEUP, subs, plays);
    expect(fielders[0].get(8)).toBe("cf");
    expect(fielders[1].get(8)).toBe("bench");
    expect(fieldingNumberOf(fielders[1], "cf")).toBeNull();
  });

  it("記録時刻がなければイニング・表裏で比べ、同じ半イニングの交代はプレーより前とみなす", () => {
    const sub = { inning: 3, inning_half: "top" as const, created_at: undefined };
    expect(isSubstitutionBeforePlay(sub, { inning: 3, inning_half: "top", created_at: at(1) })).toBe(true);
    expect(isSubstitutionBeforePlay(sub, { inning: 2, inning_half: "bottom", created_at: undefined })).toBe(false);
    expect(isSubstitutionBeforePlay(sub, { inning: 4, inning_half: "top", created_at: undefined })).toBe(true);
  });
});

describe("守備成績をプレー時点の守備位置で付ける（stats-calculator）", () => {
  // 1分〜5分: 入れ替え前のプレー、6分: 投手⇔捕手・一塁⇔三塁、遊撃→二塁・二塁→遊撃、7分〜: 入れ替え後のプレー
  const subs = positionChange(6, [
    ["p", "C"],
    ["c", "P"],
    ["1b", "3B"],
    ["3b", "1B"],
    ["ss", "2B"],
  ]).concat(positionChange(6, [["2b", "SS"]]));
  // 入れ替え後の最終の守備位置: p=C, c=P, 1b=3B, 3b=1B, ss=2B, 2b=SS
  const finalLineup = LINEUP.map((e) => {
    const moved: Record<string, string> = { p: "C", c: "P", "1b": "3B", "3b": "1B", ss: "2B", "2b": "SS" };
    return { ...e, position: moved[e.player_id] ?? e.position };
  });

  const plays = [
    opponentPlay(1, "groundout", "6-3"), // 遊撃 ss の補殺、一塁 1b の刺殺
    opponentPlay(2, "flyout", "8"), // 中堅 cf の刺殺
    opponentPlay(3, "strikeout_swinging"), // 捕手 c の刺殺
    opponentPlay(4, "error", "4-3E"), // 二塁 2b の補殺、一塁 1b の失策
    opponentPlay(5, "picked_off", "1-3"), // 投手 p の補殺、一塁 1b の刺殺
    opponentPlay(7, "groundout", "6-3"), // 遊撃 2b の補殺、一塁 3b の刺殺
    opponentPlay(8, "strikeout_looking"), // 捕手 p の刺殺
    opponentPlay(9, "error", "4-3E"), // 二塁 ss の補殺、一塁 3b の失策
    opponentPlay(10, "picked_off", "1-3"), // 投手 c の補殺、一塁 3b の刺殺
    opponentPlay(11, "pickoff_error", "1E-3"), // 投手 c の失策（刺殺・補殺なし）
    // 自チームの攻撃中のプレー（守備経過は相手野手）は集計しない
    opponentPlay(12, "groundout", "6-3", { is_opponent_play: false, batter_id: "1b" }),
  ];

  const expected: Record<string, { putouts: number; assists: number; errors: number }> = {
    p: { putouts: 1, assists: 1, errors: 0 },
    c: { putouts: 1, assists: 1, errors: 1 },
    "1b": { putouts: 2, assists: 0, errors: 1 },
    "2b": { putouts: 0, assists: 2, errors: 0 },
    "3b": { putouts: 2, assists: 0, errors: 1 },
    ss: { putouts: 0, assists: 2, errors: 0 },
    lf: { putouts: 0, assists: 0, errors: 0 },
    cf: { putouts: 1, assists: 0, errors: 0 },
    rf: { putouts: 0, assists: 0, errors: 0 },
  };

  it("刺殺・補殺・失策が、プレー時点でその守備位置にいた選手に付く", () => {
    for (const [playerId, stats] of Object.entries(expected)) {
      expect({ playerId, ...fieldingOf(plays, subs, finalLineup, playerId) }).toEqual({ playerId, ...stats });
    }
  });

  it("aggregateAllStats も同じ割り当てを使う", () => {
    const fielders = resolveFieldersByPlay(LINEUP, subs, plays);
    const all = aggregateAllStats(plays, finalLineup, fielders);
    for (const acc of all) {
      const stats = expected[acc.player_id];
      expect({ id: acc.player_id, po: acc.putouts, a: acc.assists, e: acc.errors }).toEqual({
        id: acc.player_id,
        po: stats.putouts,
        a: stats.assists,
        e: stats.errors,
      });
    }
  });

  it("プレー時点の守備位置を渡さない場合は、打順表の守備位置で割り当てる（従来どおり）", () => {
    const onlyBefore = plays.slice(0, 5);
    expect(calculateFieldingStats(onlyBefore, "1b", LINEUP)).toEqual({ putouts: 2, assists: 0, errors: 1 });
    expect(calculateFieldingStats(onlyBefore, "c", LINEUP)).toEqual({ putouts: 1, assists: 0, errors: 0 });
  });
});

describe("buildPositionHistory（守備位置の変遷）", () => {
  const lineups = LINEUP.map((e) => ({
    player_id: e.player_id,
    batting_order: e.batting_order,
    position: e.position,
    is_starter: true,
  }));

  it("守備位置の変更（1回の操作）と控えとの交代を、交代のイニングで追加する", () => {
    const rotation = positionChange(2, [
      ["p", "CF"],
      ["cf", "RF"],
      ["rf", "P"],
    ]).map((s) => ({ ...s, inning: 4 }));
    const defensive: Substitution = {
      ...BASE,
      inning: 5,
      id: "def",
      substitution_type: "defensive",
      player_out_id: "p",
      player_in_id: "bench",
      batting_order: 1,
      position: "CF",
      created_at: at(3),
    };
    // 旧形式の2人の交換（6回: 一塁⇔三塁）
    const legacy: Substitution = {
      ...BASE,
      inning: 6,
      id: "legacy",
      substitution_type: "position_swap",
      player_out_id: "1b",
      player_in_id: "3b",
      position: "1B",
      created_at: at(4),
    };
    const history = buildPositionHistory(lineups, [...rotation, defensive, legacy]);
    expect(history.get("p")).toEqual([
      { position: "P", inning: null },
      { position: "CF", inning: 4 },
    ]);
    expect(history.get("rf")).toEqual([
      { position: "RF", inning: null },
      { position: "P", inning: 4 },
    ]);
    expect(history.get("bench")).toEqual([{ position: "CF", inning: 5 }]);
    expect(history.get("1b")).toEqual([
      { position: "1B", inning: null },
      { position: "3B", inning: 6 },
    ]);
    expect(history.get("c")).toEqual([{ position: "C", inning: null }]);

    expect(formatPositionHistory(history.get("p") ?? [], "short")).toBe("1投→8中(4回)");
    expect(formatPositionHistory(history.get("rf") ?? [])).toBe("9 右翼 → 1 投手（4回）");
  });
});
