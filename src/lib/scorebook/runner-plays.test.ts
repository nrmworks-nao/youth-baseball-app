import { describe, expect, it } from "vitest";
import {
  createInitialState,
  isAtBatContinuing,
  isRunnerScoredOnPlay,
  recordOpponentRunnerPlay,
  recordOpponentStolenBase,
  recordPickoff,
  recordPitchAdvances,
  recordStolenBases,
  undoLastPlay,
} from "./game-engine";
import {
  aggregateAllStats,
  calculateBattingStats,
  calculateFieldingStats,
  calculatePitchingStats,
} from "./stats-calculator";
import { isAtBatContinuingResult, isPitchAdvanceResult, isRunnerPlayResult } from "./play-kinds";
import { getRunnerPlayDisplayLabel, PLAY_RESULTS } from "@/lib/constants/baseball";
import type { LineupEntry, LiveGameState, PlayByPlay } from "@/types/scorebook";

// 先攻（表が自チームの攻撃）の試合。P=投手、C=捕手、1B=一塁手
const LINEUP: LineupEntry[] = [
  { player_id: "p", player_name: "投手", player_number: 1, position: "P", batting_order: 1, is_active: true },
  { player_id: "c", player_name: "捕手", player_number: 2, position: "C", batting_order: 2, is_active: true },
  { player_id: "f", player_name: "一塁", player_number: 3, position: "1B", batting_order: 3, is_active: true },
  { player_id: "s", player_name: "遊撃", player_number: 6, position: "SS", batting_order: 4, is_active: true },
];

function attackState(overrides: Partial<LiveGameState> = {}): LiveGameState {
  return { ...createInitialState("g1", "t1", LINEUP, 6, false), ...overrides };
}

function defenseState(overrides: Partial<LiveGameState> = {}): LiveGameState {
  return { ...createInitialState("g1", "t1", LINEUP, 6, false), currentHalf: "bottom", ...overrides };
}

/** 保存済みのプレーとして扱う（id を付ける） */
function saved(play: Omit<PlayByPlay, "id" | "created_at">, id: string): PlayByPlay {
  return { ...play, id };
}

describe("play-kinds", () => {
  it("暴投・捕逸・牽制死は走者のプレーで打席継続中（旧形式の暴投も同じ扱い）", () => {
    for (const result of ["wild_pitch", "passed_ball", "picked_off", "wild_pitch_advance"]) {
      expect(isRunnerPlayResult(result)).toBe(true);
      expect(isAtBatContinuingResult(result)).toBe(true);
    }
    expect(isAtBatContinuing("picked_off")).toBe(true);
    expect(isPitchAdvanceResult("wild_pitch")).toBe(true);
    expect(isPitchAdvanceResult("passed_ball")).toBe(true);
    expect(isPitchAdvanceResult("picked_off")).toBe(false);
    expect(isAtBatContinuingResult("single")).toBe(false);
  });

  it("スコアシートの記号は WP・PB・牽", () => {
    expect(PLAY_RESULTS.wild_pitch.short).toBe("WP");
    expect(PLAY_RESULTS.passed_ball.short).toBe("PB");
    expect(PLAY_RESULTS.picked_off.short).toBe("牽");
  });

  it("生還時は「暴投で生還」「捕逸で生還」、それ以外は通常のラベル", () => {
    expect(getRunnerPlayDisplayLabel("wild_pitch", true)).toBe("暴投で生還");
    expect(getRunnerPlayDisplayLabel("wild_pitch_advance", true)).toBe("暴投で生還");
    expect(getRunnerPlayDisplayLabel("passed_ball", true)).toBe("捕逸で生還");
    expect(getRunnerPlayDisplayLabel("passed_ball", false)).toBe("捕逸で進塁");
    expect(getRunnerPlayDisplayLabel("picked_off", false)).toBe("牽制死");
  });
});

describe("recordPitchAdvances（自チームの攻撃中の暴投・捕逸）", () => {
  it("捕逸で3塁走者が生還すると得点 +1・打点 0、アウト・打者・カウントは変わらない", () => {
    const state = attackState({
      runners: { first: null, second: "s", third: "f" },
      balls: 2,
      strikes: 1,
      outs: 1,
      currentBatterIndex: 0,
    });
    const { newState, steps } = recordPitchAdvances(state, "passed_ball", [
      { runnerId: "f", toBase: 4 },
      { runnerId: "s", toBase: 3 },
    ]);
    expect(steps).toHaveLength(2);
    expect(steps.map((s) => s.play.play_result)).toEqual(["passed_ball", "passed_ball"]);
    expect(steps.map((s) => s.play.batter_id)).toEqual(["f", "s"]);
    expect(steps.every((s) => s.play.rbis === 0)).toBe(true);
    expect(newState.scoreTeam).toBe(1);
    expect(newState.outs).toBe(1);
    expect(newState.balls).toBe(2);
    expect(newState.strikes).toBe(1);
    expect(newState.currentBatterIndex).toBe(0);
    expect(newState.runners).toEqual({ first: null, second: null, third: "s" });
    expect(isRunnerScoredOnPlay(steps[0].play)).toBe(true);
    expect(isRunnerScoredOnPlay(steps[1].play)).toBe(false);
  });

  it("暴投は play_result が wild_pitch で記録される", () => {
    const state = attackState({ runners: { first: "s", second: null, third: null } });
    const { steps } = recordPitchAdvances(state, "wild_pitch", [{ runnerId: "s", toBase: 2 }]);
    expect(steps[0].play.play_result).toBe("wild_pitch");
  });

  it("守備時は記録しない", () => {
    const state = defenseState({ runners: { first: "s", second: null, third: null } });
    expect(recordPitchAdvances(state, "passed_ball", [{ runnerId: "s", toBase: 2 }]).steps).toEqual(
      []
    );
  });

  it("捕逸の生還を取り消すと得点が戻る", () => {
    const state = attackState({ runners: { first: null, second: null, third: "f" }, scoreTeam: 2 });
    const { newState, steps } = recordPitchAdvances(state, "passed_ball", [
      { runnerId: "f", toBase: 4 },
    ]);
    const undone = undoLastPlay(newState, saved(steps[0].play, "x"));
    expect(undone.scoreTeam).toBe(2);
    expect(undone.runners).toEqual({ first: null, second: null, third: "f" });
  });
});

describe("recordPickoff（自チームの走者の牽制死）", () => {
  it("走者を除いてアウト +1、得点・打点なし、打者とカウントはそのまま", () => {
    const state = attackState({
      runners: { first: "s", second: null, third: null },
      outs: 1,
      balls: 1,
      currentBatterIndex: 2,
    });
    const recorded = recordPickoff(state, "s", "1-3");
    expect(recorded).not.toBeNull();
    const { newState, play } = recorded!;
    expect(play.play_result).toBe("picked_off");
    expect(play.batter_id).toBe("s");
    expect(play.fielding_sequence).toBe("1-3");
    expect(play.outs_before).toBe(1);
    expect(play.outs_after).toBe(2);
    expect(play.rbis).toBe(0);
    expect(newState.runners).toEqual({ first: null, second: null, third: null });
    expect(newState.outs).toBe(2);
    expect(newState.balls).toBe(1);
    expect(newState.currentBatterIndex).toBe(2);
    expect(isRunnerScoredOnPlay(play)).toBe(false);
  });

  it("塁にいない走者・守備時は記録しない", () => {
    expect(recordPickoff(attackState(), "s")).toBeNull();
    expect(
      recordPickoff(defenseState({ runners: { first: "s", second: null, third: null } }), "s")
    ).toBeNull();
  });

  it("取り消すと走者とアウトが戻り、得点は動かない", () => {
    const state = attackState({
      runners: { first: null, second: "s", third: null },
      outs: 0,
      scoreTeam: 3,
    });
    const { newState, play } = recordPickoff(state, "s")!;
    const undone = undoLastPlay(newState, saved(play, "x"));
    expect(undone.outs).toBe(0);
    expect(undone.runners).toEqual({ first: null, second: "s", third: null });
    expect(undone.scoreTeam).toBe(3);
  });
});

describe("recordOpponentRunnerPlay（相手走者の簡易記録）", () => {
  it("牽制死はアウト +1、守備経過と塁を残す", () => {
    const { newState, play } = recordOpponentRunnerPlay(
      defenseState({ outs: 0, currentPitcherId: "p" }),
      1,
      "picked_off",
      "1-3"
    );
    expect(play.play_result).toBe("picked_off");
    expect(play.is_opponent_play).toBe(true);
    expect(play.fielding_sequence).toBe("1-3");
    expect(play.notes).toBe("1塁");
    expect(play.outs_after).toBe(1);
    expect(newState.outs).toBe(1);
  });

  it("暴投・捕逸はアウトにならず、守備経過も残さない", () => {
    for (const result of ["wild_pitch", "passed_ball"] as const) {
      const { newState, play } = recordOpponentRunnerPlay(
        defenseState({ outs: 2 }),
        2,
        result,
        "1-3"
      );
      expect(play.play_result).toBe(result);
      expect(play.outs_after).toBe(2);
      expect(play.fielding_sequence).toBeUndefined();
      expect(newState.outs).toBe(2);
    }
  });

  it("相手の盗塁・盗塁阻止の記録は従来どおり", () => {
    const stolen = recordOpponentStolenBase(defenseState({ outs: 1 }), 2, true);
    expect(stolen.play.play_result).toBe("stolen_base");
    expect(stolen.newState.outs).toBe(1);
    const caught = recordOpponentStolenBase(defenseState({ outs: 1 }), 2, false);
    expect(caught.play.play_result).toBe("caught_stealing");
    expect(caught.newState.outs).toBe(2);
    expect(caught.play.notes).toBe("2塁");
  });
});

describe("成績集計での扱い", () => {
  // 自チームの攻撃: 遊撃手 s が安打で出塁 → 暴投で2塁 → 捕逸で3塁 → 捕逸で生還、
  // 一塁手 f が四球で出塁 → 盗塁 → 牽制死
  function ownPlays(): PlayByPlay[] {
    let state = attackState({ currentBatterIndex: 3 });
    const plays: PlayByPlay[] = [];
    const push = (play: Omit<PlayByPlay, "id" | "created_at">) =>
      plays.push(saved(play, `id-${plays.length}`));

    // s の安打（打席結果。打点 0）
    const hitPlay: Omit<PlayByPlay, "id" | "created_at"> = {
      game_id: "g1",
      team_id: "t1",
      inning: 1,
      inning_half: "top",
      play_number: state.playNumber,
      batter_id: "s",
      pitcher_id: "p",
      batting_order: 4,
      play_result: "single",
      balls_before: 0,
      strikes_before: 0,
      outs_before: 0,
      runners_before: { first: null, second: null, third: null },
      runners_after: { first: "s", second: null, third: null },
      outs_after: 0,
      score_team_after: 0,
      score_opponent_after: 0,
      rbis: 0,
      pitch_count: 1,
    };
    push(hitPlay);
    state = { ...state, runners: { first: "s", second: null, third: null }, playNumber: 2 };

    let r = recordPitchAdvances(state, "wild_pitch", [{ runnerId: "s", toBase: 2 }]);
    r.steps.forEach((s) => push(s.play));
    state = r.newState;
    r = recordPitchAdvances(state, "passed_ball", [{ runnerId: "s", toBase: 3 }]);
    r.steps.forEach((s) => push(s.play));
    state = r.newState;
    r = recordPitchAdvances(state, "passed_ball", [{ runnerId: "s", toBase: 4 }]);
    r.steps.forEach((s) => push(s.play));
    state = r.newState;

    // f が出塁（1塁）→ 盗塁 → 牽制死
    state = { ...state, runners: { first: "f", second: null, third: null } };
    const steal = recordStolenBases(state, [{ runnerId: "f", result: "stolen" }]);
    steal.plays.forEach(push);
    state = steal.newState;
    const pickoff = recordPickoff(state, "f", "2-6")!;
    push(pickoff.play);
    return plays;
  }

  it("打撃成績: 暴投・捕逸・牽制死は打数・安打・打点・盗塁に数えない（盗塁は従来どおり数える）", () => {
    const plays = ownPlays();
    const s = calculateBattingStats(plays, "s");
    expect(s.at_bats).toBe(1);
    expect(s.hits).toBe(1);
    expect(s.rbis).toBe(0);
    expect(s.stolen_bases).toBe(0);
    const f = calculateBattingStats(plays, "f");
    expect(f.at_bats).toBe(0);
    expect(f.stolen_bases).toBe(1);
    // 生還による得点はプレー記録の自チーム得点に入っている（打点ではない）
    expect(plays[plays.length - 1].score_team_after).toBe(1);
  });

  it("守備成績: 自チーム攻撃時の牽制死の守備経過（相手野手）は自チーム選手に付けない", () => {
    const plays = ownPlays();
    for (const entry of LINEUP) {
      const fielding = calculateFieldingStats(plays, entry.player_id, LINEUP);
      expect(fielding.putouts).toBe(0);
      expect(fielding.assists).toBe(0);
    }
  });

  it("投手成績・守備成績: 相手走者の牽制死はアウト数と刺殺・補殺に、捕逸の失点は自責点に含めない", () => {
    let state = defenseState({ currentPitcherId: "p" });
    const plays: PlayByPlay[] = [];
    const add = (r: { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> }) => {
      plays.push(saved(r.play, `o-${plays.length}`));
      state = r.newState;
    };
    add(recordOpponentRunnerPlay(state, 1, "picked_off", "1-3"));
    add(recordOpponentRunnerPlay(state, 3, "wild_pitch"));
    // 暴投で生還した相手の得点（「+1点」でこのプレーに紐づく）
    plays[plays.length - 1] = { ...plays[plays.length - 1], rbis: 1 };
    add(recordOpponentRunnerPlay(state, 3, "passed_ball"));
    plays[plays.length - 1] = { ...plays[plays.length - 1], rbis: 1 };
    add(recordOpponentStolenBase(state, 2, false));

    const pitching = calculatePitchingStats(plays, "p");
    expect(pitching.outs_pitched).toBe(2); // 牽制死 + 盗塁阻止
    expect(pitching.earned_runs).toBe(1); // 暴投の1点のみ（捕逸の1点は含めない）
    expect(pitching.hits_allowed).toBe(0);
    expect(pitching.walks_allowed).toBe(0);
    expect(pitching.pitches_thrown).toBe(0);

    expect(calculateFieldingStats(plays, "p", LINEUP)).toEqual({ putouts: 0, assists: 1, errors: 0 });
    expect(calculateFieldingStats(plays, "f", LINEUP)).toEqual({ putouts: 1, assists: 0, errors: 0 });

    // 相手のプレーは打撃成績に入らない
    const all = aggregateAllStats(plays, LINEUP);
    expect(all.every((a) => a.at_bats === 0 && a.stolen_bases === 0)).toBe(true);
  });
});
