import { describe, expect, it } from "vitest";
import { canManagePlayerTasksRole, canViewPlayerTasksRole } from "./roles";

describe("canViewPlayerTasksRole", () => {
  it("在籍中なら役割を問わず閲覧できる", () => {
    for (const role of [
      "director",
      "president",
      "vice_president",
      "captain",
      "coach",
      "treasurer",
      "publicity",
      "parent",
    ]) {
      expect(canViewPlayerTasksRole(role)).toBe(true);
    }
  });

  it("在籍していなければ閲覧できない", () => {
    expect(canViewPlayerTasksRole(null)).toBe(false);
  });
});

describe("canManagePlayerTasksRole", () => {
  it("閲覧を広げても、登録・コメント・クリアは監督・コーチ・サイト管理者だけ", () => {
    expect(canManagePlayerTasksRole("director")).toBe(true);
    expect(canManagePlayerTasksRole("coach")).toBe(true);
    expect(canManagePlayerTasksRole("parent")).toBe(false);
    expect(canManagePlayerTasksRole("president")).toBe(false);
    expect(canManagePlayerTasksRole("parent", true)).toBe(true);
    expect(canManagePlayerTasksRole(null, true)).toBe(false);
  });
});
