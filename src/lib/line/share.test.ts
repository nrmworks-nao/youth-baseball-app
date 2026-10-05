import { describe, expect, it } from "vitest";
import {
  buildLineShareUrl,
  formatEventShareText,
  formatPostShareText,
  getEventShareChanges,
  type EventShareFields,
} from "./share";

const ORIGIN = "https://example.com";

describe("buildLineShareUrl", () => {
  it("本文を URL エンコードして LINE の共有 URL にする", () => {
    expect(buildLineShareUrl("こんにちは\n& ?#=/ test")).toBe(
      "https://line.me/R/share?text=%E3%81%93%E3%82%93%E3%81%AB%E3%81%A1%E3%81%AF%0A%26%20%3F%23%3D%2F%20test"
    );
  });

  it("エンコード結果をデコードすると元の本文に戻る", () => {
    const text = "【予定】練習\n場所：〇〇グラウンド\nhttps://example.com/calendar/1?a=1&b=2";
    const url = buildLineShareUrl(text);
    expect(decodeURIComponent(url.replace("https://line.me/R/share?text=", ""))).toBe(text);
  });
});

describe("formatPostShareText", () => {
  it("チーム名・タイトル・本文・投稿者名・詳細 URL を改行区切りで並べる", () => {
    expect(
      formatPostShareText({
        teamName: "テストチーム",
        title: "練習時間の変更",
        body: "  明日の練習は9時からです。  ",
        authorName: "山田",
        postId: "post-1",
        origin: ORIGIN,
      })
    ).toBe(
      [
        "テストチーム",
        "【連絡】練習時間の変更",
        "明日の練習は9時からです。",
        "投稿者：山田",
        "https://example.com/posts/post-1",
      ].join("\n")
    );
  });

  it("本文が100文字ちょうどなら省略しない", () => {
    const body = "あ".repeat(100);
    const text = formatPostShareText({
      teamName: "T",
      title: "t",
      body,
      authorName: "A",
      postId: "p",
      origin: ORIGIN,
    });
    expect(text.split("\n")[2]).toBe(body);
  });

  it("本文が100文字を超えたら先頭100文字＋「…」にする", () => {
    const body = "い".repeat(100) + "う".repeat(5);
    const text = formatPostShareText({
      teamName: "T",
      title: "t",
      body,
      authorName: "A",
      postId: "p",
      origin: ORIGIN,
    });
    expect(text.split("\n")[2]).toBe("い".repeat(100) + "…");
  });

  it("絵文字（サロゲートペア）を途中で分割しない", () => {
    const body = "⚾".repeat(99) + "😀😀";
    const text = formatPostShareText({
      teamName: "T",
      title: "t",
      body,
      authorName: "A",
      postId: "p",
      origin: ORIGIN,
    });
    expect(text.split("\n")[2]).toBe("⚾".repeat(99) + "😀…");
  });

  it("投稿者名が空なら投稿者の行を省く", () => {
    const text = formatPostShareText({
      teamName: "T",
      title: "t",
      body: "b",
      authorName: " ",
      postId: "p",
      origin: ORIGIN,
    });
    expect(text).toBe(["T", "【連絡】t", "b", "https://example.com/posts/p"].join("\n"));
  });
});

/** 2026-10-11（日）09:00〜12:00 JST の練習 */
const baseEvent: EventShareFields = {
  start_at: "2026-10-11T00:00:00+00:00",
  end_at: "2026-10-11T03:00:00+00:00",
  is_all_day: false,
  event_type: "practice",
  meeting_time: "2026-10-10T23:30:00+00:00",
  location: "〇〇グラウンド",
};

describe("formatEventShareText（追加時）", () => {
  it("日時・集合時間・場所・詳細 URL を並べる", () => {
    expect(
      formatEventShareText({
        mode: "create",
        teamName: "テストチーム",
        eventId: "ev-1",
        title: "通常練習",
        event: baseEvent,
        origin: ORIGIN,
      })
    ).toBe(
      [
        "テストチーム",
        "【予定】通常練習",
        "日時：2026年10月11日（日）09:00〜12:00",
        "集合時間：08:30",
        "場所：〇〇グラウンド",
        "https://example.com/calendar/ev-1",
      ].join("\n")
    );
  });

  it("集合時間・場所がなければその行を省く", () => {
    expect(
      formatEventShareText({
        mode: "create",
        teamName: "T",
        eventId: "ev-2",
        title: "練習",
        event: { ...baseEvent, meeting_time: null, location: "" },
        origin: ORIGIN,
      })
    ).toBe(
      ["T", "【予定】練習", "日時：2026年10月11日（日）09:00〜12:00", "https://example.com/calendar/ev-2"].join(
        "\n"
      )
    );
  });

  it("終日・練習なし・終了未定は詳細ページと同じ表記にする", () => {
    const dateLine = (event: EventShareFields) =>
      formatEventShareText({
        mode: "create",
        teamName: "T",
        eventId: "e",
        title: "x",
        event,
        origin: ORIGIN,
      }).split("\n")[2];

    expect(
      dateLine({ ...baseEvent, is_all_day: true, start_at: "2026-10-10T15:00:00+00:00", end_at: "2026-10-10T15:00:00+00:00" })
    ).toBe("日時：2026年10月11日（日）（終日）");
    expect(
      dateLine({
        ...baseEvent,
        event_type: "day_off",
        is_all_day: true,
        start_at: "2026-10-10T15:00:00+00:00",
        end_at: "2026-10-10T15:00:00+00:00",
      })
    ).toBe("日時：2026年10月11日（日）");
    expect(dateLine({ ...baseEvent, end_at: null })).toBe("日時：2026年10月11日（日）09:00〜未定");
  });
});

describe("getEventShareChanges（修正時の変更判定）", () => {
  it("日時・集合時間・場所が変わっていなければ空（タイトルなど他の項目の変更は対象外）", () => {
    const after = {
      ...baseEvent,
      // DB からの返却と更新時の送信でタイムゾーン表記が違っても同じ時刻なら変更なし
      start_at: "2026-10-11T09:00:00+09:00",
      end_at: "2026-10-11T12:00:00+09:00",
      meeting_time: "2026-10-11T08:30:00+09:00",
      location: " 〇〇グラウンド ",
    };
    expect(getEventShareChanges(baseEvent, after)).toEqual([]);
  });

  it("開始日時が変わったら日時の変更として返す", () => {
    expect(
      getEventShareChanges(baseEvent, { ...baseEvent, start_at: "2026-10-11T01:00:00+00:00" })
    ).toEqual([
      {
        label: "日時",
        before: "2026年10月11日（日）09:00〜12:00",
        after: "2026年10月11日（日）10:00〜12:00",
      },
    ]);
  });

  it("終了日時だけ変わっても日時の変更として返す（未定への変更を含む）", () => {
    expect(getEventShareChanges(baseEvent, { ...baseEvent, end_at: null })).toEqual([
      {
        label: "日時",
        before: "2026年10月11日（日）09:00〜12:00",
        after: "2026年10月11日（日）09:00〜未定",
      },
    ]);
  });

  it("集合時間の変更・追加・削除を返す", () => {
    expect(
      getEventShareChanges(baseEvent, { ...baseEvent, meeting_time: "2026-10-11T00:00:00+00:00" })
    ).toEqual([{ label: "集合時間", before: "08:30", after: "09:00" }]);
    expect(getEventShareChanges(baseEvent, { ...baseEvent, meeting_time: null })).toEqual([
      { label: "集合時間", before: "08:30", after: "なし" },
    ]);
    expect(
      getEventShareChanges({ ...baseEvent, meeting_time: undefined }, baseEvent)
    ).toEqual([{ label: "集合時間", before: "なし", after: "08:30" }]);
  });

  it("場所の変更・削除を返す", () => {
    expect(getEventShareChanges(baseEvent, { ...baseEvent, location: "△△球場" })).toEqual([
      { label: "場所", before: "〇〇グラウンド", after: "△△球場" },
    ]);
    expect(getEventShareChanges(baseEvent, { ...baseEvent, location: null })).toEqual([
      { label: "場所", before: "〇〇グラウンド", after: "なし" },
    ]);
  });

  it("日付を移すと日時と集合時間（日付付き）の両方を返す", () => {
    const after = {
      ...baseEvent,
      start_at: "2026-10-18T00:00:00+00:00",
      end_at: "2026-10-18T03:00:00+00:00",
      meeting_time: "2026-10-17T23:30:00+00:00",
    };
    expect(getEventShareChanges(baseEvent, after)).toEqual([
      {
        label: "日時",
        before: "2026年10月11日（日）09:00〜12:00",
        after: "2026年10月18日（日）09:00〜12:00",
      },
      { label: "集合時間", before: "10/11（日） 08:30", after: "10/18（日） 08:30" },
    ]);
  });
});

describe("formatEventShareText（修正時）", () => {
  it("変更された項目ごとに「項目名：変更前 → 変更後」の行を並べる", () => {
    const changes = getEventShareChanges(baseEvent, {
      ...baseEvent,
      start_at: "2026-10-11T01:00:00+00:00",
      location: "△△球場",
    });
    expect(
      formatEventShareText({
        mode: "update",
        teamName: "テストチーム",
        eventId: "ev-1",
        title: "通常練習",
        changes,
        origin: ORIGIN,
      })
    ).toBe(
      [
        "テストチーム",
        "【予定変更】通常練習",
        "日時：2026年10月11日（日）09:00〜12:00 → 2026年10月11日（日）10:00〜12:00",
        "場所：〇〇グラウンド → △△球場",
        "https://example.com/calendar/ev-1",
      ].join("\n")
    );
  });
});

describe("場所を空にした場合の変更判定と共有本文", () => {
  it("null・空文字・空白のみのいずれでも「場所：変更前 → なし」になる", () => {
    for (const location of [null, "", "   "]) {
      const changes = getEventShareChanges(baseEvent, { ...baseEvent, location });
      expect(changes).toEqual([{ label: "場所", before: "〇〇グラウンド", after: "なし" }]);
      expect(
        formatEventShareText({
          mode: "update",
          teamName: "T",
          eventId: "ev-1",
          title: "通常練習",
          changes,
          origin: ORIGIN,
        })
      ).toBe(
        ["T", "【予定変更】通常練習", "場所：〇〇グラウンド → なし", "https://example.com/calendar/ev-1"].join("\n")
      );
    }
  });

  it("もともと場所がなく空のままなら変更なし", () => {
    expect(
      getEventShareChanges({ ...baseEvent, location: undefined }, { ...baseEvent, location: null })
    ).toEqual([]);
  });
});

describe("formatPostShareText（修正時）", () => {
  it("【連絡（更新）】・更新者で並べ、本文は100文字で切り詰める", () => {
    expect(
      formatPostShareText({
        mode: "update",
        teamName: "テストチーム",
        title: "練習時間の変更",
        body: "え".repeat(101),
        authorName: "佐藤",
        postId: "post-1",
        origin: ORIGIN,
      })
    ).toBe(
      [
        "テストチーム",
        "【連絡（更新）】練習時間の変更",
        "え".repeat(100) + "…",
        "更新者：佐藤",
        "https://example.com/posts/post-1",
      ].join("\n")
    );
  });

  it("mode を省略すると追加時の形式（【連絡】・投稿者）のまま", () => {
    const text = formatPostShareText({
      teamName: "T",
      title: "t",
      body: "b",
      authorName: "A",
      postId: "p",
      origin: ORIGIN,
    });
    expect(text).toBe(["T", "【連絡】t", "b", "投稿者：A", "https://example.com/posts/p"].join("\n"));
  });
});
