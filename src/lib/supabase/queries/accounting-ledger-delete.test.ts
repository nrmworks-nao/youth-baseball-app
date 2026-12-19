import { beforeEach, describe, expect, it, vi } from "vitest";

const fromMock = vi.fn();
const deleteMock = vi.fn();
const eqMock = vi.fn();
const isMock = vi.fn();
const selectMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  supabase: { from: (...args: unknown[]) => fromMock(...args) },
}));

import { deleteLedgerEntry } from "./accounting";

/** from("ledger_entries").delete().eq().is().select() の結果を差し替える */
function mockDeleteResult(result: { data: unknown; error: unknown }) {
  selectMock.mockResolvedValue(result);
  isMock.mockReturnValue({ select: selectMock });
  eqMock.mockReturnValue({ is: isMock });
  deleteMock.mockReturnValue({ eq: eqMock });
  fromMock.mockReturnValue({ delete: deleteMock });
}

describe("deleteLedgerEntry", () => {
  beforeEach(() => {
    [fromMock, deleteMock, eqMock, isMock, selectMock].forEach((mock) =>
      mock.mockReset()
    );
  });

  it("指定した id の手入力の行（payment_id が NULL）だけを削除する", async () => {
    mockDeleteResult({ data: [{ id: "entry-1" }], error: null });

    await expect(deleteLedgerEntry("entry-1")).resolves.toBeUndefined();
    expect(fromMock).toHaveBeenCalledWith("ledger_entries");
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(eqMock).toHaveBeenCalledWith("id", "entry-1");
    expect(isMock).toHaveBeenCalledWith("payment_id", null);
    expect(selectMock).toHaveBeenCalledWith("id");
  });

  it("削除件数が 0 件（RLS で消せない・自動計上の行・すでに削除済み）のときはエラーにする", async () => {
    mockDeleteResult({ data: [], error: null });

    await expect(deleteLedgerEntry("entry-1")).rejects.toThrow(
      "収支記録を削除できませんでした"
    );
  });

  it("削除結果が返らない（null）ときもエラーにする", async () => {
    mockDeleteResult({ data: null, error: null });

    await expect(deleteLedgerEntry("entry-1")).rejects.toThrow(
      "収支記録を削除できませんでした"
    );
  });

  it("削除件数が 2 件以上のときもエラーにする", async () => {
    mockDeleteResult({ data: [{ id: "a" }, { id: "b" }], error: null });

    await expect(deleteLedgerEntry("entry-1")).rejects.toThrow(
      "収支記録を削除できませんでした"
    );
  });

  it("DB のエラーはそのまま投げる", async () => {
    const error = { code: "42501", message: "permission denied" };
    mockDeleteResult({ data: null, error });

    await expect(deleteLedgerEntry("entry-1")).rejects.toBe(error);
  });
});
