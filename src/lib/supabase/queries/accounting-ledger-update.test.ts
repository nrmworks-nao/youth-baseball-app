import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));

import { updateLedgerEntryWithItems } from "./accounting";

const input = {
  entry_id: "entry-1",
  entry_type: "expense" as const,
  category: "備品購入",
  description: "軟式ボール",
  amount: 6180,
  entry_date: "2026-12-19",
  items: [
    { name: "軟式ボール", amount: 6380 },
    { name: "値引", amount: -200 },
  ],
};

describe("updateLedgerEntryWithItems", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("update_ledger_entry_with_items を呼び、更新後の行を返す", async () => {
    const updated = { id: "entry-1", amount: 6180 };
    rpcMock.mockResolvedValue({ data: updated, error: null });

    await expect(updateLedgerEntryWithItems(input)).resolves.toEqual(updated);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("update_ledger_entry_with_items", {
      p_entry_id: "entry-1",
      p_entry_type: "expense",
      p_category: "備品購入",
      p_description: "軟式ボール",
      p_amount: 6180,
      p_entry_date: "2026-12-19",
      p_items: [
        { name: "軟式ボール", amount: 6380 },
        { name: "値引", amount: -200 },
      ],
    });
  });

  it("レシート画像・チーム・記録者・入金の紐づけは引数に渡さない（編集で変更しない）", async () => {
    rpcMock.mockResolvedValue({ data: {}, error: null });

    await updateLedgerEntryWithItems(input);
    const args = rpcMock.mock.calls[0][1] as Record<string, unknown>;
    expect(Object.keys(args).sort()).toEqual([
      "p_amount",
      "p_category",
      "p_description",
      "p_entry_date",
      "p_entry_id",
      "p_entry_type",
      "p_items",
    ]);
  });

  it("明細なしへの変更は空の配列を渡す", async () => {
    rpcMock.mockResolvedValue({ data: {}, error: null });

    await updateLedgerEntryWithItems({ ...input, items: [] });
    expect(rpcMock.mock.calls[0][1]).toMatchObject({ p_items: [] });
  });

  it("関数が投げた業務エラー（P0001）は、メッセージをそのまま持つ Error にする", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        message: "入金記録から自動計上された収支は編集できません",
      },
    });

    const promise = updateLedgerEntryWithItems(input);
    await expect(promise).rejects.toBeInstanceOf(Error);
    await expect(promise).rejects.toThrow(
      "入金記録から自動計上された収支は編集できません"
    );
  });

  it("それ以外のエラー（関数が未作成など）は、そのまま投げる", async () => {
    const error = {
      code: "PGRST202",
      message: "Could not find the function",
    };
    rpcMock.mockResolvedValue({ data: null, error });

    await expect(updateLedgerEntryWithItems(input)).rejects.toBe(error);
  });
});
