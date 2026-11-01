import { describe, expect, it } from "vitest";
import {
  advanceInning,
  createInitialState,
  getTiebreakRunners,
  isGameOver,
  needsExtraInningDecision,
  rebuildStateFromPlays,
  recordAtBatResult,
  recordSubstitution,
  undoLastPlay,
  type LiveGameSource,
} from "./game-engine";
import { calculateBattingStats } from "./stats-calculator";
import { buildLiveScoreboard } from "./live-scoreboard";
import type { GameLineup } from "@/types";
import type {
  LineupEntry,
  LiveGameState,
  PlayByPlay,
  RunnerState,
} from "@/types/scorebook";

// 9人の打順（b1〜b9）。規定イニングは7回
const LINEUP: LineupEntry[] = Array.from({ length: 9 }, (_, i) => ({
  player_id: `b${i + 1}`,
  player_name: `選手${i + 1}`,
  player_number: i + 1,
  position: i === 0 ? "P" : "",
  batting_order: i + 1,
  is_active: true,
}));

const EMPTY: RunnerState = { first: null, second: null, third: null };

function stateOf(
  isHome: boolean,
  overrides: Partial<LiveGameState> = {}
): LiveGameState {
  return { ...createInitialState("g1", "t1", LINEUP, 7, isHome), ...overrides };
}

const LINEUP_ROWS = LINEUP.map((e) => ({
  player_id: e.player_id,
  position: e.position,
  batting_order: e.batting_order,
  is_starter: true,
  game_number: e.player_number,
  players: { name: e.player_name, number: e.player_number },
})) as unknown as GameLineup[];

function gameOf(overrides: Partial<LiveGameSource> = {}): LiveGameSource {
  return {
    id: "g1",
    team_id: "t1",
    total_innings: 7,
    is_home: false,
    inning_scores: [],
    live_inning: null,
    live_half: null,
    live_balls: 0,
    live_strikes: 0,
    tiebreak_mode: null,
    ...overrides,
  };
}

function playOf(overrides: Partial<PlayByPlay>): PlayByPlay {
  return {
    id: `play-${overrides.play_number ?? 1}`,
    game_id: "g1",
    team_id: "t1",
    inning: 1,
    inning_half: "top",
    play_number: 1,
    batter_id: "b1",
    pitcher_id: "b1",
    batting_order: 1,
    play_result: "groundout",
    balls_before: 0,
    strikes_before: 0,
    outs_before: 0,
    runners_before: { ...EMPTY },
    runners_after: { ...EMPTY },
    outs_after: 1,
    score_team_after: 0,
    score_opponent_after: 0,
    rbis: 0,
    pitch_count: 1,
    ...overrides,
  };
}

describe("needsExtraInningDecision（規定最終回の同点）", () => {
  it("規定最終回裏が3アウト・同点なら true（isGameOver は false）", () => {
    const state = stateOf(true, {
      currentInning: 7,
      currentHalf: "bottom",
      outs: 3,
      scoreTeam: 2,
      scoreOpponent: 2,
    });
    expect(needsExtraInningDecision(state)).toBe(true);
    expect(isGameOver(state)).toBe(false);
  });

  it("規定最終回表が3アウト・同点なら false（裏へ進む）", () => {
    const state = stateOf(false, {
      currentInning: 7,
      currentHalf: "top",
      outs: 3,
      scoreTeam: 1,
      scoreOpponent: 1,
    });
    expect(needsExtraInningDecision(state)).toBe(false);
    expect(isGameOver(state)).toBe(false);
  });

  it("延長回が3アウト・同点でも false（判定は規定最終回だけ）", () => {
    const state = stateOf(true, {
      currentInning: 8,
      currentHalf: "bottom",
      outs: 3,
      scoreTeam: 3,
      scoreOpponent: 3,
      tiebreakMode: "first_second",
    });
    expect(needsExtraInningDecision(state)).toBe(false);
    expect(isGameOver(state)).toBe(false);
  });

  it("3アウト前・同点でない場合は false", () => {
    const base = { currentInning: 7, currentHalf: "bottom" as const };
    expect(needsExtraInningDecision(stateOf(true, { ...base, outs: 2 }))).toBe(
      false
    );
    expect(
      needsExtraInningDecision(
        stateOf(true, { ...base, outs: 3, scoreTeam: 1, scoreOpponent: 0 })
      )
    ).toBe(false);
  });
});

describe("advanceInning（タイブレークの走者）", () => {
  // 先攻: 7回裏（相手）の終了から8回表（自チーム）へ
  const endOfRegulation = (overrides: Partial<LiveGameState>) =>
    stateOf(false, {
      currentInning: 7,
      currentHalf: "bottom",
      outs: 3,
      scoreTeam: 2,
      scoreOpponent: 2,
      ...overrides,
    });

  it("first_second: 1塁＝1つ前・2塁＝2つ前の打者", () => {
    const advanced = advanceInning(
      endOfRegulation({ currentBatterIndex: 4, tiebreakMode: "first_second" })
    );
    expect(advanced.currentInning).toBe(8);
    expect(advanced.currentHalf).toBe("top");
    expect(advanced.outs).toBe(0);
    // 先頭打者は5番（b5）。1塁は4番、2塁は3番
    expect(advanced.runners).toEqual({
      first: "b4",
      second: "b3",
      third: null,
    });
    expect(advanced.currentBatterIndex).toBe(4);
  });

  it("打順の一巡をまたぐ（先頭が1番なら1塁＝9番・2塁＝8番、先頭が2番なら2塁＝9番）", () => {
    expect(
      advanceInning(
        endOfRegulation({ currentBatterIndex: 0, tiebreakMode: "first_second" })
      ).runners
    ).toEqual({ first: "b9", second: "b8", third: null });
    expect(
      advanceInning(
        endOfRegulation({ currentBatterIndex: 1, tiebreakMode: "first_second" })
      ).runners
    ).toEqual({ first: "b1", second: "b9", third: null });
  });

  it("first: 1塁＝1つ前の打者だけ", () => {
    expect(
      advanceInning(
        endOfRegulation({ currentBatterIndex: 0, tiebreakMode: "first" })
      ).runners
    ).toEqual({ first: "b9", second: null, third: null });
  });

  it("タイブレークなし（null）なら走者を置かない", () => {
    expect(
      advanceInning(endOfRegulation({ currentBatterIndex: 3 })).runners
    ).toEqual(EMPTY);
  });

  it("規定イニング内の自チームの攻撃には走者を置かない", () => {
    const state = stateOf(false, {
      currentInning: 6,
      currentHalf: "bottom",
      outs: 3,
      tiebreakMode: "first_second",
    });
    expect(advanceInning(state).runners).toEqual(EMPTY);
  });

  it("相手の攻撃の延長回では走者を置かない（後攻の自チームは裏で置く）", () => {
    // 後攻: 7回裏（自チーム）→ 8回表（相手）は走者なし
    const home = stateOf(true, {
      currentInning: 7,
      currentHalf: "bottom",
      outs: 3,
      scoreTeam: 1,
      scoreOpponent: 1,
      currentBatterIndex: 2,
      tiebreakMode: "first_second",
    });
    const top8 = advanceInning(home);
    expect(top8.currentInning).toBe(8);
    expect(top8.currentHalf).toBe("top");
    expect(top8.runners).toEqual(EMPTY);
    // 8回表（相手）→ 8回裏（自チーム）は走者を置く
    const bottom8 = advanceInning({ ...top8, outs: 3 });
    expect(bottom8.runners).toEqual({ first: "b2", second: "b1", third: null });

    // 先攻: 8回表（自チーム）→ 8回裏（相手）は走者なし
    const away = stateOf(false, {
      currentInning: 8,
      currentHalf: "top",
      outs: 3,
      tiebreakMode: "first_second",
    });
    expect(advanceInning(away).runners).toEqual(EMPTY);
  });

  it("選手交代後の打順表（is_active）で数える", () => {
    // 9番（b9）に代打 x が入った後の打順表
    const substituted = recordSubstitution(
      endOfRegulation({ tiebreakMode: "first_second" }),
      {
        game_id: "g1",
        team_id: "t1",
        inning: 7,
        inning_half: "top",
        substitution_type: "pinch_hitter",
        player_out_id: "b9",
        player_in_id: "x",
      }
    );
    expect(
      getTiebreakRunners(
        { ...substituted, currentBatterIndex: 0 },
        "first_second"
      )
    ).toEqual({
      first: "x",
      second: "b8",
      third: null,
    });
  });
});

describe("タイブレークの走者のプレー・取消・成績", () => {
  // 先攻の8回表（先頭は1番）。1・2塁から開始
  const start = advanceInning(
    stateOf(false, {
      currentInning: 7,
      currentHalf: "bottom",
      outs: 3,
      scoreTeam: 2,
      scoreOpponent: 2,
      currentBatterIndex: 0,
      tiebreakMode: "first_second",
    })
  );

  it("1つ目のプレーの runners_before にタイブレークの走者が入る", () => {
    const { play } = recordAtBatResult(start, "groundout");
    expect(play.inning).toBe(8);
    expect(play.runners_before).toEqual({
      first: "b9",
      second: "b8",
      third: null,
    });
  });

  it("タイブレークの走者の生還は得点・打者の打点になる", () => {
    const { newState, play } = recordAtBatResult(start, "single", {
      runner_advances: [
        { runnerId: "b8", fromBase: 2, toBase: 4 },
        { runnerId: "b9", fromBase: 1, toBase: 2 },
        { runnerId: "b1", fromBase: "batter", toBase: 1 },
      ],
    });
    expect(play.rbis).toBe(1);
    expect(newState.scoreTeam).toBe(3);
    expect(newState.runners).toEqual({
      first: "b1",
      second: "b9",
      third: null,
    });
    const stats = calculateBattingStats([{ ...play, id: "p1" }], "b1");
    expect(stats.rbis).toBe(1);
    expect(stats.hits).toBe(1);
  });

  it("その回の1つ目のプレーを取り消すと、走者が置かれた状態に戻る", () => {
    const { newState, play } = recordAtBatResult(start, "groundout");
    const undone = undoLastPlay(newState, { ...play, id: "p1" });
    expect(undone.currentInning).toBe(8);
    expect(undone.currentHalf).toBe("top");
    expect(undone.outs).toBe(0);
    expect(undone.runners).toEqual({ first: "b9", second: "b8", third: null });
    expect(undone.currentBatterIndex).toBe(0);
  });
});

describe("rebuildStateFromPlays（延長・引き分けの選択と再開）", () => {
  it("規定最終回裏の3アウト・同点（自チームが後攻）を3アウトのまま復元する", () => {
    const plays = [
      playOf({
        inning: 7,
        inning_half: "bottom",
        play_number: 30,
        batter_id: "b3",
        batting_order: 3,
        outs_before: 2,
        outs_after: 3,
        score_team_after: 2,
        score_opponent_after: 2,
      }),
    ];
    const state = rebuildStateFromPlays(
      gameOf({
        is_home: true,
        live_inning: 7,
        live_half: "bottom",
        inning_scores: [{ inning: 1, score_team: 0, score_opponent: 2 }],
      }),
      LINEUP_ROWS,
      plays,
      []
    );
    expect(state.currentInning).toBe(7);
    expect(state.currentHalf).toBe("bottom");
    expect(state.outs).toBe(3);
    expect(needsExtraInningDecision(state)).toBe(true);
  });

  it("規定最終回裏の3アウト・同点（相手の攻撃）も3アウトのまま復元する", () => {
    const plays = [
      playOf({
        inning: 7,
        inning_half: "bottom",
        play_number: 30,
        is_opponent_play: true,
        outs_before: 2,
        outs_after: 3,
        score_team_after: 1,
        score_opponent_after: 1,
      }),
    ];
    const state = rebuildStateFromPlays(
      gameOf({
        live_inning: 7,
        live_half: "bottom",
        inning_scores: [{ inning: 3, score_team: 1, score_opponent: 1 }],
      }),
      LINEUP_ROWS,
      plays,
      []
    );
    expect(state.outs).toBe(3);
    expect(needsExtraInningDecision(state)).toBe(true);
  });

  it("live_inning が延長回へ進んでいれば、その回の先頭から再開しタイブレークの走者を置く", () => {
    const plays = [
      // 7回表: 自チーム最後の打者は4番（次の回の先頭は5番）
      playOf({
        inning: 7,
        inning_half: "top",
        play_number: 28,
        batter_id: "b4",
        batting_order: 4,
        outs_before: 2,
        outs_after: 3,
        score_team_after: 1,
        score_opponent_after: 1,
      }),
      playOf({
        inning: 7,
        inning_half: "bottom",
        play_number: 29,
        is_opponent_play: true,
        outs_before: 2,
        outs_after: 3,
        score_team_after: 1,
        score_opponent_after: 1,
      }),
    ];
    const game = gameOf({
      live_inning: 8,
      live_half: "top",
      tiebreak_mode: "first_second",
      inning_scores: [{ inning: 3, score_team: 1, score_opponent: 1 }],
    });
    const state = rebuildStateFromPlays(game, LINEUP_ROWS, plays, []);
    expect(state.currentInning).toBe(8);
    expect(state.currentHalf).toBe("top");
    expect(state.outs).toBe(0);
    expect(state.tiebreakMode).toBe("first_second");
    expect(state.currentBatterIndex).toBe(4);
    expect(state.runners).toEqual({ first: "b4", second: "b3", third: null });
    expect(needsExtraInningDecision(state)).toBe(false);

    // ホームのライブスコアボードも同じ復元を通る（延長回を表示し、得点表は8回まで）
    const board = buildLiveScoreboard(game, LINEUP_ROWS, plays, []);
    expect(board.inning).toBe(8);
    expect(board.half).toBe("top");
    expect(board.teamBatting).toBe(true);
    expect(board.batter?.battingOrder).toBe(5);
    expect(board.inningScores.map((s) => s.inning)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
  });

  it("タイブレークなしで延長を選んだ後は走者なしで再開する", () => {
    const plays = [
      playOf({
        inning: 7,
        inning_half: "bottom",
        play_number: 29,
        is_opponent_play: true,
        outs_after: 3,
        score_team_after: 0,
        score_opponent_after: 0,
      }),
    ];
    const state = rebuildStateFromPlays(
      gameOf({ live_inning: 8, live_half: "top", tiebreak_mode: null }),
      LINEUP_ROWS,
      plays,
      []
    );
    expect(state.currentInning).toBe(8);
    expect(state.runners).toEqual(EMPTY);
  });

  it("延長回の途中ではプレー記録の走者を使う", () => {
    const plays = [
      playOf({
        inning: 7,
        inning_half: "bottom",
        play_number: 29,
        is_opponent_play: true,
        outs_after: 3,
        score_team_after: 1,
        score_opponent_after: 1,
      }),
      // 8回表の1つ目のプレー: 1・2塁（タイブレーク）から送りバントで2・3塁
      playOf({
        inning: 8,
        inning_half: "top",
        play_number: 30,
        batter_id: "b5",
        batting_order: 5,
        play_result: "sacrifice_bunt",
        runners_before: { first: "b4", second: "b3", third: null },
        runners_after: { first: null, second: "b4", third: "b3" },
        outs_before: 0,
        outs_after: 1,
        score_team_after: 1,
        score_opponent_after: 1,
      }),
    ];
    const state = rebuildStateFromPlays(
      gameOf({
        live_inning: 8,
        live_half: "top",
        tiebreak_mode: "first_second",
        inning_scores: [{ inning: 3, score_team: 1, score_opponent: 1 }],
      }),
      LINEUP_ROWS,
      plays,
      []
    );
    expect(state.currentInning).toBe(8);
    expect(state.outs).toBe(1);
    expect(state.runners).toEqual({ first: null, second: "b4", third: "b3" });
    expect(state.currentBatterIndex).toBe(5);
  });
});
