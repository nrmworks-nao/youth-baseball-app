import type { LedgerEntry, LedgerEntryItem } from "@/types";

/** 登録フォームの明細 1 行（入力中の値。金額は文字列のまま持つ） */
export interface LedgerItemRow {
  /** 行を区別するためのキー（画面の描画用） */
  key: string;
  name: string;
  amount: string;
}

/** 明細の最大行数（DB の登録関数の上限に合わせる） */
export const LEDGER_ITEM_MAX_ROWS = 100;
/** 品名の最大文字数（DB の制約に合わせる） */
export const LEDGER_ITEM_NAME_MAX_LENGTH = 200;

/** 金額の入力値を整数にする（整数として読めなければ null）。値引き用に負の値も受け付ける */
export function parseLedgerAmount(value: string): number | null {
  const trimmed = value.normalize("NFKC").replace(/[,\s¥円]/g, "");
  if (!/^-?\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return Number.isSafeInteger(amount) ? amount : null;
}

/**
 * 入力中の明細を登録用の値に変換する。
 * 品名も金額も空の行は無視する。入力に誤りがあれば error にメッセージを入れて返す
 */
export function buildLedgerItems(
  rows: LedgerItemRow[]
):
  | { items: { name: string; amount: number }[]; error: null }
  | { items: null; error: string } {
  const items: { name: string; amount: number }[] = [];

  for (const row of rows) {
    const name = row.name.trim();
    const amountText = row.amount.trim();
    if (name === "" && amountText === "") continue;

    const position = items.length + 1;
    if (name === "")
      return {
        items: null,
        error: `明細 ${position} 行目の品名を入力してください`,
      };
    if (name.length > LEDGER_ITEM_NAME_MAX_LENGTH) {
      return {
        items: null,
        error: `明細 ${position} 行目の品名は ${LEDGER_ITEM_NAME_MAX_LENGTH} 文字以内で入力してください`,
      };
    }
    const amount = parseLedgerAmount(amountText);
    if (amount === null || amount === 0) {
      return {
        items: null,
        error: `明細 ${position} 行目の金額を整数で入力してください（値引きはマイナス）`,
      };
    }
    items.push({ name, amount });
  }

  if (items.length > LEDGER_ITEM_MAX_ROWS) {
    return { items: null, error: `明細は ${LEDGER_ITEM_MAX_ROWS} 行までです` };
  }
  return { items, error: null };
}

/** 入力中の明細の合計（金額が読めない行は 0 として数える） */
export function sumLedgerItemRows(rows: LedgerItemRow[]): number {
  return rows.reduce(
    (sum, row) => sum + (parseLedgerAmount(row.amount) ?? 0),
    0
  );
}

/**
 * 収支を画面から修正できるか。
 * 入金記録から自動計上された行（payment_id あり）は、入金記録・請求の消込と食い違うため修正できない
 * （DB 関数 update_ledger_entry_with_items も同じ条件で拒否する）
 */
export function isLedgerEntryEditable(
  entry: Pick<LedgerEntry, "payment_id">
): boolean {
  return !entry.payment_id;
}

/** 登録済みの明細を、編集フォームの入力行にする（sort_order の順に並べる） */
export function toLedgerItemRows(
  items: Pick<LedgerEntryItem, "name" | "amount" | "sort_order">[] | undefined,
  newKey: () => string
): LedgerItemRow[] {
  return [...(items ?? [])]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((item) => ({
      key: newKey(),
      name: item.name,
      amount: String(item.amount),
    }));
}

/**
 * カテゴリの選択肢に、登録済みの値を含める。
 * 選択肢にないカテゴリの行（過去の選択肢で登録した行など）を編集するとき、
 * 開いただけでカテゴリが別の値に変わらないようにする
 */
export function withExistingCategory(
  options: readonly string[],
  existing: string | null | undefined
): string[] {
  if (!existing || options.includes(existing)) return [...options];
  return [existing, ...options];
}

/**
 * 収支の削除の確認に出す、一緒に消えるもの（明細・領収書画像）の説明。
 * 入力中の値ではなく、登録済みの明細の件数と領収書画像の有無から作る
 */
export function describeLedgerDeleteExtras(
  itemCount: number,
  hasReceipt: boolean
): string {
  const extras = [
    itemCount > 0 ? `明細 ${itemCount} 件` : null,
    hasReceipt ? "領収書画像" : null,
  ].filter((label): label is string => label !== null);
  if (extras.length === 0) return "この収支には明細・領収書画像はありません。";
  return `${extras.join("と")}も一緒に削除されます。`;
}
