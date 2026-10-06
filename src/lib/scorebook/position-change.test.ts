import { describe, expect, it } from "vitest";
import {
  buildPositionChangeSubstitutions,
  groupSubstitutions,
  isPositionChangeRow,
  MAX_POSITION_CHANGES,
  validatePositionChanges,
  type PositionChangeInput,
} from "./position-change";
import {
  createInitialState,
  rebuildStateFromPlays,
  recordSubstitution,
  replaySubstitutions,
} from "./game-engine";
import type { LineupEntry, LiveGameState, PlayByPlay, Substitution } from "@/types/scorebook";
import type { GameLineup } from "@/types/index";

const POSITION_ORDER = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"] as const;

// 9人のスタメン（player_id は守備位置の小文字。打順は守備番号順）
const LINEUP: LineupEntry[] = POSITION_ORDER.map((position, i) => ({
  player_id: position.toLowerCase(),
  player_name: `選手${position}`,
  player_number: i + 1,
  position,
  batting_order: i + 1,
  is_active: true,
}));

const BASE = { game_id: "g1", team_id: "t1", inning: 3, inning_half: "bottom" as const };

function initialState(): LiveGameState {
  return createInitialState("g1", "t1", LINEUP, 6, false);
}

function positionsOf(state: LiveGameState): Record<string, string> {
  return Object.fromEntries(
    state.currentBattingOrder.filter((e) => e.is_active).map((e) => [e.player_id, e.position])
  );
}

/** 保存済みの行として扱う（1回の操作の行は created_at が同じ） */
function savedGroup(
  rows: PositionChangeInput[],
  createdAt: string,
  idPrefix: string
): Substitution[] {
  return buildPositionChangeSubstitutions(BASE, rows).map((s, i) => ({
    ...s,
    id: `${idPrefix}${i}`,
    created_at: createdAt,
  }));
}

function apply(state: LiveGameState, subs: Substitution[]): LiveGameState {
  return subs.reduce(recordSubstitution, state);
}

describe("validatePositionChanges（守備位置の変更の検証）", () => {
  it("2人の交換（投手⇔捕手）は正しい", () => {
    const result = validatePositionChanges(LINEUP, [
      { playerId: "p", newPosition: "C" },
      { playerId: "c", newPosition: "P" },
    ]);
    expect(result.isValid).toBe(true);
  });

  it("3人のローテーション（投手→中堅、中堅→右翼、右翼→投手）は正しい", () => {
    const result = validatePositionChanges(LINEUP, [
      { playerId: "p", newPosition: "CF" },
      { playerId: "cf", newPosition: "RF" },
      { playerId: "rf", newPosition: "P" },
    ]);
    expect(result.isValid).toBe(true);
  });

  it("5人のローテーションと、2組の交換の同時登録は正しい", () => {
    expect(
      validatePositionChanges(LINEUP, [
        { playerId: "p", newPosition: "SS" },
        { playerId: "ss", newPosition: "2B" },
        { playerId: "2b", newPosition: "1B" },
        { playerId: "1b", newPosition: "3B" },
        { playerId: "3b", newPosition: "P" },
      ]).isValid
    ).toBe(true);
    expect(
      validatePositionChanges(LINEUP, [
        { playerId: "p", newPosition: "C" },
        { playerId: "c", newPosition: "P" },
        { playerId: "1b", newPosition: "3B" },
        { playerId: "3b", newPosition: "1B" },
      ]).isValid
    ).toBe(true);
  });

  it("同じ選手を2回選ぶと、後の行がエラー", () => {
    const result = validatePositionChanges(LINEUP, [
      { playerId: "p", newPosition: "C" },
      { playerId: "p", newPosition: "1B" },
    ]);
    expect(result.isValid).toBe(false);
    expect(result.rowErrors[1][0]).toContain("1行目と同じ選手");
  });

  it("新しい守備位置が重複すると、後の行がエラー", () => {
    const result = validatePositionChanges(LINEUP, [
      { playerId: "p", newPosition: "C" },
      { playerId: "1b", newPosition: "C" },
      { playerId: "c", newPosition: "P" },
    ]);
    expect(result.isValid).toBe(false);
    expect(result.rowErrors[1][0]).toContain("1行目と新しい守備位置");
  });

  it("今と同じ守備位置への変更はエラー", () => {
    const result = validatePositionChanges(LINEUP, [
      { playerId: "p", newPosition: "P" },
      { playerId: "c", newPosition: "1B" },
    ]);
    expect(result.rowErrors[0][0]).toContain("今と同じ守備位置");
  });

  it("守備位置が空く・重なる変更は、どの行が問題かをエラーにする", () => {
    // 投手→中堅だけ: 中堅の選手と重なり、投手が空く
    const result = validatePositionChanges(LINEUP, [
      { playerId: "p", newPosition: "CF" },
      { playerId: "c", newPosition: "P" },
    ]);
    expect(result.isValid).toBe(false);
    // 1行目: 中堅には選手CF がいる
    expect(result.rowErrors[0].some((m) => m.includes("選手CF"))).toBe(true);
    // 2行目: 捕手が空く
    expect(result.rowErrors[1].some((m) => m.includes("空きます"))).toBe(true);
  });

  it("6人以上は登録できない", () => {
    const rows: PositionChangeInput[] = [
      { playerId: "p", newPosition: "C" },
      { playerId: "c", newPosition: "1B" },
      { playerId: "1b", newPosition: "2B" },
      { playerId: "2b", newPosition: "3B" },
      { playerId: "3b", newPosition: "SS" },
      { playerId: "ss", newPosition: "P" },
    ];
    expect(rows.length).toBe(MAX_POSITION_CHANGES + 1);
    const result = validatePositionChanges(LINEUP, rows);
    expect(result.isValid).toBe(false);
    expect(result.generalErrors[0]).toContain("5人まで");
  });

  it("未選択の行・出場中でない選手はエラー", () => {
    const result = validatePositionChanges(LINEUP, [
      { playerId: "", newPosition: "C" },
      { playerId: "bench", newPosition: "P" },
    ]);
    expect(result.rowErrors[0][0]).toContain("選んでください");
    expect(result.rowErrors[1][0]).toContain("出場中の選手");
  });
});

describe("守備位置の変更の適用（game-engine）", () => {
  it("1人1行の行を順に適用すると、全員が新しい守備位置になり、投手になった選手が現在の投手になる", () => {
    const subs = savedGroup(
      [
        { playerId: "p", newPosition: "CF" },
        { playerId: "cf", newPosition: "RF" },
        { playerId: "rf", newPosition: "P" },
      ],
      "2026-10-06T01:00:00.000000+00:00",
      "a"
    );
    expect(subs.every(isPositionChangeRow)).toBe(true);
    const before = { ...initialState(), pitchCountInGame: 40 };
    const after = apply(before, subs);
    expect(positionsOf(after)).toMatchObject({ p: "CF", cf: "RF", rf: "P", c: "C" });
    expect(after.currentPitcherId).toBe("rf");
    expect(after.pitchCountInGame).toBe(0);
    // 打順（出場中の並び）は変わらない
    expect(after.currentBattingOrder.map((e) => e.player_id)).toEqual(
      before.currentBattingOrder.map((e) => e.player_id)
    );
  });

  it("行の適用順が入れ替わっても結果は同じ", () => {
    const subs = savedGroup(
      [
        { playerId: "p", newPosition: "C" },
        { playerId: "c", newPosition: "P" },
        { playerId: "1b", newPosition: "3B" },
        { playerId: "3b", newPosition: "1B" },
      ],
      "2026-10-06T01:00:00.000000+00:00",
      "a"
    );
    const forward = apply(initialState(), subs);
    const reversed = apply(initialState(), [...subs].reverse());
    expect(positionsOf(forward)).toEqual(positionsOf(reversed));
    expect(forward.currentPitcherId).toBe("c");
    expect(reversed.currentPitcherId).toBe("c");
  });

  it("旧形式の2人の交換（player_out_id ≠ player_in_id）も今までどおり守備位置を交換する", () => {
    const legacy: Substitution = {
      ...BASE,
      id: "legacy",
      substitution_type: "position_swap",
      player_out_id: "p",
      player_in_id: "ss",
      position: "P",
      created_at: "2026-09-12T01:00:00+00:00",
    };
    expect(isPositionChangeRow(legacy)).toBe(false);
    const after = recordSubstitution(initialState(), legacy);
    expect(positionsOf(after)).toMatchObject({ p: "SS", ss: "P" });
    expect(after.currentPitcherId).toBe("ss");
  });

  it("取り消し（replaySubstitutions）で、直前のグループの全員が元の守備位置に戻る", () => {
    const first = savedGroup(
      [
        { playerId: "p", newPosition: "C" },
        { playerId: "c", newPosition: "P" },
      ],
      "2026-10-06T01:00:00.000000+00:00",
      "a"
    );
    const second = savedGroup(
      [
        { playerId: "1b", newPosition: "2B" },
        { playerId: "2b", newPosition: "3B" },
        { playerId: "3b", newPosition: "SS" },
        { playerId: "ss", newPosition: "LF" },
        { playerId: "lf", newPosition: "1B" },
      ],
      "2026-10-06T01:05:00.000000+00:00",
      "b"
    );
    const all = [...first, ...second];
    const current = apply(initialState(), all);
    const groups = groupSubstitutions(all);
    expect(groups.map((g) => g.length)).toEqual([2, 5]);

    const remaining = all.filter((s) => !groups[1].includes(s));
    const undone = replaySubstitutions(current, LINEUP, remaining, LINEUP, []);
    expect(positionsOf(undone)).toEqual(positionsOf(apply(initialState(), first)));
    expect(undone.currentPitcherId).toBe("c");

    // さらに取り消すと、スタメンの守備位置・投手に戻る
    const undoneAll = replaySubstitutions(undone, LINEUP, [], LINEUP, []);
    expect(positionsOf(undoneAll)).toEqual(positionsOf(initialState()));
    expect(undoneAll.currentPitcherId).toBe("p");
  });
});

describe("groupSubstitutions", () => {
  it("連続する created_at が同じ行を1つのグループにする（created_at のない行は1行ずつ）", () => {
    const rows = [
      { id: "1", created_at: "t1" },
      { id: "2", created_at: "t1" },
      { id: "3", created_at: "t2" },
      { id: "4", created_at: undefined },
      { id: "5", created_at: undefined },
    ];
    expect(groupSubstitutions(rows).map((g) => g.map((r) => r.id))).toEqual([
      ["1", "2"],
      ["3"],
      ["4"],
      ["5"],
    ]);
  });
});

describe("rebuildStateFromPlays（再開時の復元）", () => {
  const lineups = LINEUP.map((e) => ({
    player_id: e.player_id,
    position: e.position,
    batting_order: e.batting_order,
    is_starter: true,
    game_number: e.player_number,
    players: { name: e.player_name, number: e.player_number },
  })) as unknown as GameLineup[];
  const game = {
    id: "g1",
    team_id: "t1",
    total_innings: 6,
    is_home: false,
    inning_scores: [],
    live_inning: 1,
    live_half: "top" as const,
    live_balls: 0,
    live_strikes: 0,
  };
  const play = {
    game_id: "g1",
    team_id: "t1",
    inning: 1,
    inning_half: "top",
    play_number: 1,
    batter_id: "p",
    pitcher_id: "p",
    batting_order: 1,
    play_result: "groundout",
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
    created_at: "2026-10-06T00:59:00.000000+00:00",
  } as PlayByPlay;

  it("最後のプレーより後の守備位置の変更で投手が替わっていれば、その投手で再開する", () => {
    const subs = savedGroup(
      [
        { playerId: "p", newPosition: "CF" },
        { playerId: "cf", newPosition: "RF" },
        { playerId: "rf", newPosition: "P" },
      ],
      "2026-10-06T01:00:00.000000+00:00",
      "a"
    );
    const state = rebuildStateFromPlays(game, lineups, [play], subs);
    expect(state.currentPitcherId).toBe("rf");
    expect(positionsOf(state)).toMatchObject({ p: "CF", cf: "RF", rf: "P" });
  });
});
