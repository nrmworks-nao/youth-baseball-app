import { describe, expect, it } from "vitest";
import {
  ONE_TEAM_LIMIT_ERROR_MESSAGE,
  ONE_TEAM_LIMIT_SIBLING_NOTE,
  ONE_TEAM_LIMIT_TRANSFER_NOTE,
} from "./team-membership";

describe("1ユーザー1チーム制限の案内文", () => {
  it("移籍の手順（先に退会してから申し込む）を案内する", () => {
    expect(ONE_TEAM_LIMIT_TRANSFER_NOTE).toContain("退会");
    expect(ONE_TEAM_LIMIT_TRANSFER_NOTE).toContain("お申し込みください");
  });

  it("きょうだいが別チームの場合は別のアカウントでの登録を案内する", () => {
    expect(ONE_TEAM_LIMIT_SIBLING_NOTE).toContain("別のアカウント");
  });

  it("参加 API のエラー文は両方の案内を含む", () => {
    expect(ONE_TEAM_LIMIT_ERROR_MESSAGE).toContain(ONE_TEAM_LIMIT_TRANSFER_NOTE);
    expect(ONE_TEAM_LIMIT_ERROR_MESSAGE).toContain(ONE_TEAM_LIMIT_SIBLING_NOTE);
  });
});
