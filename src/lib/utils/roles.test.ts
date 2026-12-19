import { describe, expect, it } from "vitest";
import {
  ACCOUNTING_MANAGER_GROUPS,
  canEditLedgerEntryRole,
  canManagePlayerTasksRole,
  canViewPlayerTasksRole,
} from "./roles";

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

describe("canEditLedgerEntryRole", () => {
  // is_admin は DB のトリガが「在籍中 かつ (役員 または 個別付与)」に計算する。
  // 役員（監督・会長・副会長）は常に is_admin = true で渡ってくる
  it("会計は、チーム管理者でなくても修正・削除できる", () => {
    expect(canEditLedgerEntryRole("treasurer", false)).toBe(true);
    expect(canEditLedgerEntryRole("treasurer", true)).toBe(true);
  });

  it("個別付与のチーム管理者（役員以外で is_admin）は修正・削除できる", () => {
    for (const role of ["captain", "coach", "publicity", "parent"]) {
      expect(canEditLedgerEntryRole(role, true)).toBe(true);
    }
  });

  it("監督・会長・副会長は、チーム管理者（自動付与）でも修正・削除できない", () => {
    for (const role of ["director", "president", "vice_president"]) {
      expect(canEditLedgerEntryRole(role, true)).toBe(false);
      expect(canEditLedgerEntryRole(role, false)).toBe(false);
    }
  });

  it("会計でもチーム管理者でもない人は修正・削除できない", () => {
    for (const role of ["captain", "coach", "publicity", "parent"]) {
      expect(canEditLedgerEntryRole(role, false)).toBe(false);
    }
  });

  it("在籍していなければ修正・削除できない", () => {
    expect(canEditLedgerEntryRole(null, false)).toBe(false);
    expect(canEditLedgerEntryRole(null, true)).toBe(false);
  });

  it("閲覧・新規記入の集合（会計の5ロール）は変わらず、監督・会長・副会長を含む", () => {
    expect([...ACCOUNTING_MANAGER_GROUPS].sort()).toEqual([
      "director",
      "president",
      "treasurer",
      "vice_president",
    ]);
  });
});
