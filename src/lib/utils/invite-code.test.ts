import { describe, expect, it } from "vitest";
import {
  INVITE_CODE_CHARS,
  INVITE_CODE_LENGTH,
  INVITE_EXPIRY_DAYS,
  createInviteCode,
  getDefaultInviteExpiry,
} from "./invite-code";

describe("createInviteCode", () => {
  it("10文字のコードを返す", () => {
    expect(INVITE_CODE_LENGTH).toBe(10);
    for (let i = 0; i < 100; i++) {
      expect(createInviteCode()).toHaveLength(INVITE_CODE_LENGTH);
    }
  });

  it("決められた文字セットだけを使う（紛らわしい文字を含まない）", () => {
    const joined = Array.from({ length: 200 }, () => createInviteCode()).join("");
    for (const ch of joined) {
      expect(INVITE_CODE_CHARS).toContain(ch);
    }
    expect(joined).not.toMatch(/[01IOilo]/);
  });

  it("招待確認 API が受け付ける形式（英数字）に収まる", () => {
    expect(createInviteCode()).toMatch(/^[A-Za-z0-9]{4,64}$/);
  });

  it("続けて生成しても重複しない", () => {
    const codes = new Set(Array.from({ length: 5000 }, () => createInviteCode()));
    expect(codes.size).toBe(5000);
  });

  it("文字セットの全文字が出現する（特定の文字に偏らない）", () => {
    const counts = new Map<string, number>();
    const total = 5000 * INVITE_CODE_LENGTH;
    for (let i = 0; i < 5000; i++) {
      for (const ch of createInviteCode()) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
    }
    expect(counts.size).toBe(INVITE_CODE_CHARS.length);
    const expected = total / INVITE_CODE_CHARS.length;
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(expected * 0.7);
      expect(count).toBeLessThan(expected * 1.3);
    }
  });
});

describe("getDefaultInviteExpiry", () => {
  it("発行時刻から30日後を返す", () => {
    expect(INVITE_EXPIRY_DAYS).toBe(30);
    const now = new Date("2026-12-09T00:00:00.000Z");
    expect(getDefaultInviteExpiry(now)).toBe("2027-01-08T00:00:00.000Z");
  });

  it("既定では現在より未来の日時を返す", () => {
    expect(new Date(getDefaultInviteExpiry()).getTime()).toBeGreaterThan(Date.now());
  });
});
