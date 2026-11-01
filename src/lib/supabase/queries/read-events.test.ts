import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** update / upsert の後に .eq() などが続く問い合わせを、最後に { error, count } を返すものとして差し替える */
let result: { error: unknown; count: number | null } = {
  error: null,
  count: null,
};
const writeOptions: unknown[] = [];

function builder() {
  const b: Record<string, unknown> = {};
  for (const m of ["eq", "or"]) b[m] = () => b;
  b.then = (
    resolve: (v: unknown) => unknown,
    reject: (e: unknown) => unknown
  ) => Promise.resolve(result).then(resolve, reject);
  return b;
}

vi.mock("@/lib/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: (_values: unknown, options: unknown) => {
        writeOptions.push(options);
        return builder();
      },
      upsert: (_values: unknown, options: unknown) => {
        writeOptions.push(options);
        return builder();
      },
    }),
  },
}));

import {
  markAllNotificationsAsRead,
  markPostNotificationsAsRead,
  NOTIFICATIONS_UPDATED_EVENT,
} from "./notifications";
import { markAsRead, POSTS_READ_UPDATED_EVENT } from "./posts";

let target: EventTarget;
const events: string[] = [];

beforeEach(() => {
  target = new EventTarget();
  events.length = 0;
  writeOptions.length = 0;
  for (const name of [NOTIFICATIONS_UPDATED_EVENT, POSTS_READ_UPDATED_EVENT]) {
    target.addEventListener(name, () => events.push(name));
  }
  vi.stubGlobal("window", target);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("既読にした後の件数の取り直しのイベント", () => {
  it("通知: 既読にした行があれば 1 回だけ送る", async () => {
    result = { error: null, count: 2 };
    await markAllNotificationsAsRead("u1");
    expect(events).toEqual([NOTIFICATIONS_UPDATED_EVENT]);
    expect(writeOptions).toEqual([{ count: "exact" }]);
  });

  it("通知: 既読にした行がなければ送らない（連絡を開いたが未読の通知がない場合など）", async () => {
    result = { error: null, count: 0 };
    await markPostNotificationsAsRead("u1", "p1");
    await markAllNotificationsAsRead("u1");
    expect(events).toEqual([]);
  });

  it("通知: 行数が分からなければ送る", async () => {
    result = { error: null, count: null };
    await markPostNotificationsAsRead("u1", "p1");
    expect(events).toEqual([NOTIFICATIONS_UPDATED_EVENT]);
  });

  it("連絡: 初めて読んだときだけ送る（既読済みの連絡を開き直したときは送らない）", async () => {
    result = { error: null, count: 1 };
    await markAsRead("p1", "u1");
    result = { error: null, count: 0 };
    await markAsRead("p1", "u1");
    expect(events).toEqual([POSTS_READ_UPDATED_EVENT]);
    expect(writeOptions[0]).toMatchObject({
      ignoreDuplicates: true,
      count: "exact",
    });
  });

  it("失敗したときは送らずに投げる", async () => {
    const error = { message: "boom" };
    result = { error, count: null };
    await expect(markAsRead("p1", "u1")).rejects.toBe(error);
    await expect(markAllNotificationsAsRead("u1")).rejects.toBe(error);
    expect(events).toEqual([]);
  });
});
