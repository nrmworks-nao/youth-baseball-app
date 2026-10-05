import { describe, expect, it } from "vitest";
import {
  buildBattingOrder,
  buildPitchingOrder,
  sortByPlayerOrder,
  type StatOrderLineup,
  type StatOrderPlay,
  type StatOrderSubstitution,
} from "./game-stat-order";

function starter(player_id: string, batting_order: number, position?: string): StatOrderLineup {
  return { player_id, batting_order, position: position ?? null, is_starter: true };
}

function bench(player_id: string, batting_order: number | null = null): StatOrderLineup {
  return { player_id, batting_order, position: null, is_starter: false };
}

function sub(
  substitution_type: string,
  player_out_id: string,
  player_in_id: string,
  inning: number,
  inning_half: "top" | "bottom",
  created_at: string,
  batting_order: number | null = null
): StatOrderSubstitution {
  return {
    substitution_type,
    player_out_id,
    player_in_id,
    inning,
    inning_half,
    created_at,
    batting_order,
  };
}

function opponentPlay(play_number: number, inning: number, pitcher_id: string): StatOrderPlay {
  return { play_number, inning, pitcher_id, is_opponent_play: true };
}

function ownPlay(play_number: number, inning: number, pitcher_id: string): StatOrderPlay {
  return { play_number, inning, pitcher_id, is_opponent_play: false };
}

/** 9人のスタメン（s1〜s9。打順 = 番号）を、出場登録の取得順がばらばらな形で作る */
const STARTERS: StatOrderLineup[] = [
  starter("s3", 3),
  starter("s1", 1, "P"),
  starter("s9", 9),
  starter("s2", 2),
  starter("s5", 5),
  starter("s4", 4),
  starter("s7", 7),
  starter("s6", 6),
  starter("s8", 8),
];

describe("buildBattingOrder", () => {
  it("スタメンを打順の順に並べる", () => {
    expect(buildBattingOrder(STARTERS, [])).toEqual([
      "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9",
    ]);
  });

  it("代打・代走は交代した選手の打順の枠で、元の選手のすぐ下に出場した順で並ぶ", () => {
    const lineups = [...STARTERS, bench("b1"), bench("b2"), bench("b3")];
    const subs = [
      sub("pinch_hitter", "s3", "b1", 2, "top", "2026-10-04T01:00:00Z", 3),
      // 代打のさらに代走（同じ打順の枠に続けて並ぶ）
      sub("pinch_runner", "b1", "b2", 2, "top", "2026-10-04T01:05:00Z", 3),
      sub("defensive", "s7", "b3", 4, "bottom", "2026-10-04T02:00:00Z", 7),
    ];
    expect(buildBattingOrder(lineups, subs)).toEqual([
      "s1", "s2", "s3", "b1", "b2", "s4", "s5", "s6", "s7", "b3", "s8", "s9",
    ]);
  });

  it("交代の記録が前後していても、イニング・表裏・記録した時刻の順に並べる", () => {
    const lineups = [...STARTERS, bench("b1"), bench("b2")];
    const subs = [
      sub("defensive", "s5", "b2", 5, "top", "2026-10-04T03:00:00Z"),
      sub("pinch_hitter", "s5", "b1", 3, "bottom", "2026-10-04T02:00:00Z"),
    ];
    // b1（3回裏）が先、b2 は 5回に s5 の枠に入る（退いた選手の枠を使う）
    expect(buildBattingOrder(lineups, subs)).toEqual([
      "s1", "s2", "s3", "s4", "s5", "b1", "b2", "s6", "s7", "s8", "s9",
    ]);
  });

  it("守備位置の入れ替え（position_swap）は打順を変えない", () => {
    const subs = [
      sub("position_swap", "s1", "s6", 4, "top", "2026-10-04T02:00:00Z"),
      sub("position_swap", "s6", "s8", 5, "top", "2026-10-04T03:00:00Z"),
    ];
    expect(buildBattingOrder(STARTERS, subs)).toEqual([
      "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9",
    ]);
  });

  it("再出場した選手は最初の位置のまま（2回並べない）", () => {
    const lineups = [...STARTERS, bench("b1")];
    const subs = [
      sub("pinch_runner", "s2", "b1", 1, "top", "2026-10-04T01:00:00Z", 2),
      sub("defensive", "b1", "s2", 1, "bottom", "2026-10-04T01:10:00Z", 2),
    ];
    expect(buildBattingOrder(lineups, subs)).toEqual([
      "s1", "s2", "b1", "s3", "s4", "s5", "s6", "s7", "s8", "s9",
    ]);
  });

  it("退いた選手が打順にいなければ、記録された打順の枠を使う。それもなければ並べない", () => {
    const lineups = [...STARTERS, bench("b1"), bench("b2"), bench("x")];
    const subs = [
      sub("pinch_hitter", "x", "b1", 3, "top", "2026-10-04T01:00:00Z", 4),
      sub("pitcher", "x", "b2", 4, "top", "2026-10-04T02:00:00Z", null),
    ];
    expect(buildBattingOrder(lineups, subs)).toEqual([
      "s1", "s2", "s3", "s4", "b1", "s5", "s6", "s7", "s8", "s9",
    ]);
  });

  it("交代の記録がない打順つきの登録行（旧データ）は、その打順の枠の末尾に並べる", () => {
    const lineups = [...STARTERS, bench("old", 2)];
    expect(buildBattingOrder(lineups, [])).toEqual([
      "s1", "s2", "old", "s3", "s4", "s5", "s6", "s7", "s8", "s9",
    ]);
  });

  it("打順のないスタメン（打順 0・未設定）は並びに入れない", () => {
    const lineups: StatOrderLineup[] = [
      starter("a", 2),
      { player_id: "p", batting_order: null, position: "P", is_starter: true },
      starter("z", 0),
      starter("b", 1),
    ];
    expect(buildBattingOrder(lineups, [])).toEqual(["b", "a"]);
  });
});

describe("buildPitchingOrder", () => {
  it("相手の打席に初めて投げた順（先発が先頭）に並べ、自チームの攻撃の行は使わない", () => {
    const plays = [
      ownPlay(1, 1, "s1"),
      opponentPlay(2, 1, "s1"),
      opponentPlay(3, 1, "s1"),
      ownPlay(4, 2, "s1"),
      // 自チームの攻撃中に投手が代わっても、投げるまでは並びに入れない
      ownPlay(5, 3, "s6"),
      opponentPlay(6, 3, "s6"),
      opponentPlay(7, 4, "s8"),
      opponentPlay(8, 5, "s6"),
    ];
    expect(buildPitchingOrder(STARTERS, plays)).toEqual(["s1", "s6", "s8"]);
  });

  it("取得順がばらばらでも、イニング → プレー番号 → 記録した時刻の順で決める", () => {
    const plays: StatOrderPlay[] = [
      opponentPlay(9, 4, "s8"),
      { ...opponentPlay(5, 2, "s6"), created_at: "2026-10-04T01:00:01Z" },
      { ...opponentPlay(5, 2, "s1"), created_at: "2026-10-04T01:00:00Z" },
    ];
    expect(buildPitchingOrder(STARTERS, plays)).toEqual(["s1", "s6", "s8"]);
  });

  it("投手が空の行は数えない", () => {
    const plays: StatOrderPlay[] = [
      { play_number: 1, inning: 1, pitcher_id: "", is_opponent_play: true },
      opponentPlay(2, 1, "s4"),
    ];
    expect(buildPitchingOrder(STARTERS, plays)).toEqual(["s4"]);
  });

  it("相手の打席の記録がなければ、スタメンの投手（P）だけを返す", () => {
    expect(buildPitchingOrder(STARTERS, [ownPlay(1, 1, "s1")])).toEqual(["s1"]);
    expect(buildPitchingOrder(STARTERS, [])).toEqual(["s1"]);
  });

  it("相手の打席の記録もスタメンの投手もなければ空", () => {
    expect(buildPitchingOrder([starter("a", 1, "C"), bench("p")], [])).toEqual([]);
  });
});

describe("sortByPlayerOrder", () => {
  const rows = [
    { player_id: "x", label: "手入力1" },
    { player_id: "s3", label: "3番" },
    { player_id: "s1", label: "1番" },
    { player_id: "y", label: "手入力2" },
    { player_id: "b1", label: "代打" },
  ];

  it("並び順にいる選手を先に、いない選手を最後に元の順番のまま並べる", () => {
    const sorted = sortByPlayerOrder(rows, ["s1", "s2", "s3", "b1"]);
    expect(sorted.map((r) => r.label)).toEqual(["1番", "3番", "代打", "手入力1", "手入力2"]);
  });

  it("並び順が空なら元の順番のまま。元の配列は変更しない", () => {
    const copy = [...rows];
    expect(sortByPlayerOrder(rows, [])).toEqual(rows);
    sortByPlayerOrder(rows, ["b1"]);
    expect(rows).toEqual(copy);
  });

  it("並び順に同じ選手が重なっていても最初の位置を使う", () => {
    const sorted = sortByPlayerOrder(rows, ["s3", "s1", "s3"]);
    expect(sorted.map((r) => r.player_id)).toEqual(["s3", "s1", "x", "y", "b1"]);
  });
});
