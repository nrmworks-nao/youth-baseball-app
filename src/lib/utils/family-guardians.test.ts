import { describe, expect, it } from "vitest";
import { FAMILY_GUARDIAN_FALLBACK_NAME, pickFamilyGuardians } from "./family-guardians";

const ME = "me";

describe("pickFamilyGuardians", () => {
  const names = new Map([
    [ME, "自分"],
    ["dad", "山田 父"],
    ["mom", "山田 母"],
    ["other", "別の保護者"],
  ]);

  it("同じ選手を共有する他の保護者だけを家族として返す（自分・別の選手の保護者は除く）", () => {
    const result = pickFamilyGuardians({
      userId: ME,
      links: [
        { user_id: ME, player_id: "p1" },
        { user_id: "dad", player_id: "p1" },
        { user_id: "other", player_id: "p2" },
      ],
      activeUserIds: new Set([ME, "dad", "other"]),
      displayNames: names,
    });
    expect(result).toEqual([{ user_id: "dad", display_name: "山田 父" }]);
  });

  it("複数の選手を共有していても1人1件にまとめ、表示名順に並べる", () => {
    const result = pickFamilyGuardians({
      userId: ME,
      links: [
        { user_id: ME, player_id: "p1" },
        { user_id: ME, player_id: "p2" },
        { user_id: "mom", player_id: "p1" },
        { user_id: "mom", player_id: "p2" },
        { user_id: "dad", player_id: "p2" },
      ],
      activeUserIds: new Set([ME, "dad", "mom"]),
      displayNames: names,
    });
    expect(result.map((f) => f.user_id)).toEqual(["dad", "mom"]);
  });

  it("在籍中でない保護者は家族に含めない", () => {
    const result = pickFamilyGuardians({
      userId: ME,
      links: [
        { user_id: ME, player_id: "p1" },
        { user_id: "dad", player_id: "p1" },
      ],
      activeUserIds: new Set([ME]),
      displayNames: names,
    });
    expect(result).toEqual([]);
  });

  it("自分が在籍中でない・選手に紐づいていない場合は家族なし", () => {
    const links = [
      { user_id: ME, player_id: "p1" },
      { user_id: "dad", player_id: "p1" },
    ];
    expect(
      pickFamilyGuardians({ userId: ME, links, activeUserIds: new Set(["dad"]), displayNames: names })
    ).toEqual([]);
    expect(
      pickFamilyGuardians({
        userId: ME,
        links: [{ user_id: "dad", player_id: "p1" }],
        activeUserIds: new Set([ME, "dad"]),
        displayNames: names,
      })
    ).toEqual([]);
  });

  it("player_id が未設定の紐づけは無視し、表示名がなければ代わりの名前を使う", () => {
    const result = pickFamilyGuardians({
      userId: ME,
      links: [
        { user_id: ME, player_id: null },
        { user_id: ME, player_id: "p1" },
        { user_id: "unknown", player_id: null },
        { user_id: "noname", player_id: "p1" },
      ],
      activeUserIds: new Set([ME, "unknown", "noname"]),
      displayNames: names,
    });
    expect(result).toEqual([{ user_id: "noname", display_name: FAMILY_GUARDIAN_FALLBACK_NAME }]);
  });
});
