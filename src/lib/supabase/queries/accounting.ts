import { supabase } from "@/lib/supabase/client";
import type { AccountingPeriodDef } from "@/lib/utils/accounting-period";
import type { BillingPlayer, GradeAmount, PeriodInvoiceDraft } from "@/lib/utils/period-billing";
import type {
  AccountingPeriod,
  FeeSetting,
  Invoice,
  InvoiceStatus,
  Payment,
  LedgerEntry,
  LedgerEntryType,
} from "@/types";

// === 会費設定 ===

/** 会費設定一覧取得 */
export async function getFeeSettings(teamId: string) {
  const { data, error } = await supabase
    .from("fee_settings")
    .select("*, fee_setting_grade_amounts(grade, amount)")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .order("grade", { referencedTable: "fee_setting_grade_amounts", ascending: true });
  if (error) throw error;
  return data as FeeSetting[];
}

/** 関数が意図的に投げた業務エラー（P0001）は、画面にそのまま出せる日本語のメッセージの Error にする */
function toRpcError(error: { code?: string; message: string }): unknown {
  return error.code === "P0001" ? new Error(error.message) : error;
}

/**
 * 会費設定と学年別の金額を保存する（1 トランザクション。id を省略すると新規作成）。
 * 作成者はサーバー側でログイン中のユーザーに固定される。頻度は作成時だけ指定できる
 */
export async function saveFeeSetting(data: {
  id?: string;
  team_id: string;
  name: string;
  amount: number;
  frequency: string;
  description?: string;
  grade_amounts: GradeAmount[];
}) {
  const { data: setting, error } = await supabase.rpc("save_fee_setting", {
    p_id: data.id ?? null,
    p_team_id: data.team_id,
    p_name: data.name,
    p_amount: data.amount,
    p_frequency: data.frequency,
    p_description: data.description ?? null,
    p_grade_amounts: data.grade_amounts,
  });
  if (error) throw toRpcError(error);
  return setting as FeeSetting;
}

// === 会計期間（期） ===

/** 会計期間（期）の定義を年度内の順番で取得する */
export async function getAccountingPeriods(teamId: string) {
  const { data, error } = await supabase
    .from("accounting_periods")
    .select("*")
    .eq("team_id", teamId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return data as AccountingPeriod[];
}

/** 会計期間（期）の定義をまとめて置き換える（配列の順番が年度内の順番。空の配列なら設定なしに戻す） */
export async function setAccountingPeriods(teamId: string, periods: AccountingPeriodDef[]) {
  const { data, error } = await supabase.rpc("set_accounting_periods", {
    p_team_id: teamId,
    p_periods: periods.map((period) => ({ name: period.name, start_month: period.start_month })),
  });
  if (error) throw toRpcError(error);
  return data as AccountingPeriod[];
}

/** 会費設定更新 */
export async function updateFeeSetting(
  id: string,
  data: { name?: string; amount?: number; is_active?: boolean; description?: string }
) {
  const { data: setting, error } = await supabase
    .from("fee_settings")
    .update(data)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return setting as FeeSetting;
}

// === 請求 ===

/** 請求一覧取得 */
export async function getInvoices(teamId: string, status?: InvoiceStatus) {
  let query = supabase
    .from("invoices")
    .select("*, users!invoices_target_user_id_fkey(display_name)")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (status) {
    query = query.eq("status", status);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data as Invoice[];
}

/** 自分宛ての請求一覧 */
export async function getMyInvoices(userId: string) {
  const { data, error } = await supabase
    .from("invoices")
    .select("*, invoice_items(*)")
    .eq("target_user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as Invoice[];
}

/** 請求詳細取得 */
export async function getInvoice(invoiceId: string) {
  const { data, error } = await supabase
    .from("invoices")
    .select("*, invoice_items(*), users!invoices_target_user_id_fkey(display_name)")
    .eq("id", invoiceId)
    .single();
  if (error) throw error;
  return data as Invoice;
}

/** 請求作成 */
export async function createInvoice(data: {
  team_id: string;
  target_user_id: string;
  title: string;
  total_amount: number;
  due_date?: string;
  notes?: string;
  created_by: string;
  items: { description: string; amount: number; quantity: number }[];
}) {
  const { items, ...invoiceData } = data;
  const { data: invoice, error } = await supabase
    .from("invoices")
    .insert(invoiceData)
    .select()
    .single();
  if (error) throw error;

  if (items.length > 0) {
    const itemsData = items.map((item) => ({
      ...item,
      invoice_id: invoice.id,
      team_id: data.team_id,
    }));
    const { error: itemsError } = await supabase
      .from("invoice_items")
      .insert(itemsData);
    if (itemsError) throw itemsError;
  }

  return invoice as Invoice;
}

/**
 * 請求更新
 * 請求本体の更新と明細の置き換え（既存明細の削除 → 再作成）を DB 関数 update_invoice_with_items
 * （20260923000005）で 1 トランザクションとして実行する。途中で失敗した場合は全体がロールバックされる。
 * items を省略すると明細は変更しない。
 */
export async function updateInvoice(
  invoiceId: string,
  data: {
    title: string;
    total_amount: number;
    due_date: string | null;
    notes: string | null;
    /** fee_setting_id / player_id は、期の会費の請求の明細を引き継ぐために渡す（省略すると NULL になる） */
    items?: {
      description: string;
      amount: number;
      quantity: number;
      fee_setting_id?: string | null;
      player_id?: string | null;
    }[];
  }
) {
  const { data: invoice, error } = await supabase.rpc("update_invoice_with_items", {
    p_invoice_id: invoiceId,
    p_title: data.title,
    p_total_amount: data.total_amount,
    p_due_date: data.due_date,
    p_notes: data.notes,
    p_items: data.items ?? null,
  });
  if (error) {
    // 関数が意図的に投げた業務エラー（P0001）はメッセージが画面にそのまま出せる日本語のため、
    // Error にして getErrorMessage でそのまま表示させる
    if (error.code === "P0001") throw new Error(error.message);
    throw error;
  }
  return invoice as Invoice;
}

// === 期の会費の請求 ===

/**
 * 期の会費の請求の対象になる選手（在籍中）を、請求先の候補の保護者つきで取得する。
 * 保護者は、選手に紐づいていて、いまチームに在籍しているメンバーだけを返す
 */
export async function getPeriodBillingPlayers(teamId: string): Promise<BillingPlayer[]> {
  const [playersResult, membersResult] = await Promise.all([
    supabase
      .from("players")
      .select("id, name, grade, number, user_children(user_id, created_at, users:user_id(display_name))")
      .eq("team_id", teamId)
      .eq("is_active", true)
      .order("grade", { ascending: false, nullsFirst: false })
      .order("number", { ascending: true, nullsFirst: false })
      .order("name", { ascending: true }),
    supabase.from("team_members").select("user_id").eq("team_id", teamId).eq("is_active", true),
  ]);
  if (playersResult.error) throw playersResult.error;
  if (membersResult.error) throw membersResult.error;

  const activeUserIds = new Set((membersResult.data ?? []).map((member) => member.user_id as string));
  const rows = (playersResult.data ?? []) as unknown as {
    id: string;
    name: string;
    grade: number | null;
    user_children: { user_id: string; created_at: string; users: { display_name: string | null } | null }[];
  }[];

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    grade: row.grade,
    guardians: (row.user_children ?? [])
      .filter((link) => activeUserIds.has(link.user_id))
      .map((link) => ({
        userId: link.user_id,
        displayName: link.users?.display_name ?? "不明",
        linkedAt: link.created_at,
      })),
  }));
}

/** 指定した期・会費設定で、すでに請求を作成済み（キャンセル済みを除く）の選手の ID を取得する */
export async function getPeriodBilledPlayerIds(
  teamId: string,
  feeSettingId: string,
  periodStart: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from("invoice_items")
    .select("player_id, invoices!inner(team_id, period_start, status)")
    .eq("team_id", teamId)
    .eq("fee_setting_id", feeSettingId)
    .not("player_id", "is", null)
    .eq("invoices.period_start", periodStart)
    .neq("invoices.status", "cancelled");
  if (error) throw error;
  return [...new Set((data ?? []).map((row) => row.player_id as string))];
}

/**
 * 期の会費の請求をまとめて作る（1 トランザクション。1 件でも検証に失敗したら何も作らない）。
 * 請求 1 通 = 保護者 1 人あてで、明細は選手ごとの会費。作成者はサーバー側でログイン中のユーザーに固定される
 */
export async function createPeriodInvoices(data: {
  team_id: string;
  fee_setting_id: string;
  title: string;
  due_date: string | null;
  notes: string | null;
  period_label: string;
  period_start: string;
  period_end: string;
  invoices: PeriodInvoiceDraft[];
}) {
  const { data: invoices, error } = await supabase.rpc("create_period_invoices", {
    p_team_id: data.team_id,
    p_fee_setting_id: data.fee_setting_id,
    p_title: data.title,
    p_due_date: data.due_date,
    p_notes: data.notes,
    p_period_label: data.period_label,
    p_period_start: data.period_start,
    p_period_end: data.period_end,
    p_invoices: data.invoices.map((invoice) => ({
      target_user_id: invoice.targetUserId,
      items: invoice.items.map((item) => ({
        player_id: item.playerId,
        description: item.description,
        amount: item.amount,
      })),
    })),
  });
  if (error) throw toRpcError(error);
  return (invoices ?? []) as Invoice[];
}

/** 請求キャンセル */
export async function cancelInvoice(invoiceId: string) {
  const { data, error } = await supabase
    .from("invoices")
    .update({ status: "cancelled" })
    .eq("id", invoiceId)
    .select()
    .single();
  if (error) throw error;
  return data as Invoice;
}

/** 請求に紐づく入金履歴取得 */
export async function getInvoicePayments(invoiceId: string) {
  const { data, error } = await supabase
    .from("payments")
    .select("*, users!payments_payer_user_id_fkey(display_name)")
    .eq("invoice_id", invoiceId)
    .order("paid_at", { ascending: false });
  if (error) throw error;
  return data as Payment[];
}

/** 請求ステータス更新 */
export async function updateInvoiceStatus(invoiceId: string, status: InvoiceStatus) {
  const updateData: Record<string, unknown> = { status };
  if (status === "paid") {
    updateData.paid_at = new Date().toISOString();
  }
  const { data, error } = await supabase
    .from("invoices")
    .update(updateData)
    .eq("id", invoiceId)
    .select()
    .single();
  if (error) throw error;
  return data as Invoice;
}

/** 未納件数取得 */
export async function getOverdueCount(teamId: string) {
  const { count, error } = await supabase
    .from("invoices")
    .select("id", { count: "exact", head: true })
    .eq("team_id", teamId)
    .in("status", ["pending", "overdue"]);
  if (error) throw error;
  return count ?? 0;
}

// === 入金 ===

/** 入金一覧取得 */
export async function getPayments(teamId: string) {
  const { data, error } = await supabase
    .from("payments")
    .select("*, users!payments_payer_user_id_fkey(display_name)")
    .eq("team_id", teamId)
    .order("paid_at", { ascending: false });
  if (error) throw error;
  return data as Payment[];
}

/** 自分の入金履歴 */
export async function getMyPayments(userId: string) {
  const { data, error } = await supabase
    .from("payments")
    .select("*, invoices(title, total_amount)")
    .eq("payer_user_id", userId)
    .order("paid_at", { ascending: false });
  if (error) throw error;
  return data as Payment[];
}

/** 入金記録作成 */
export async function createPayment(data: {
  team_id: string;
  invoice_id?: string;
  payer_user_id: string;
  amount: number;
  payment_method?: string;
  paid_at?: string;
  confirmed_by?: string;
  notes?: string;
}) {
  const { data: payment, error } = await supabase
    .from("payments")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return payment as Payment;
}

// === 収支台帳 ===

/** 収支台帳一覧取得 */
export async function getLedgerEntries(
  teamId: string,
  options?: {
    entryType?: LedgerEntryType;
    category?: string;
    year?: number;
    month?: number;
    /** 期間で絞り込む（startDate 以上、endExclusive 未満。日付は YYYY-MM-DD） */
    startDate?: string;
    endExclusive?: string;
  }
) {
  let query = supabase
    .from("ledger_entries")
    .select("*, ledger_entry_items(id, ledger_entry_id, team_id, name, amount, sort_order, created_at)")
    .eq("team_id", teamId)
    .order("entry_date", { ascending: false })
    .order("sort_order", { referencedTable: "ledger_entry_items", ascending: true });

  if (options?.entryType) {
    query = query.eq("entry_type", options.entryType);
  }
  if (options?.category) {
    query = query.eq("category", options.category);
  }
  if (options?.year && options?.month) {
    const startDate = `${options.year}-${String(options.month).padStart(2, "0")}-01`;
    const endMonth = options.month === 12 ? 1 : options.month + 1;
    const endYear = options.month === 12 ? options.year + 1 : options.year;
    const endDate = `${endYear}-${String(endMonth).padStart(2, "0")}-01`;
    query = query.gte("entry_date", startDate).lt("entry_date", endDate);
  }
  if (options?.startDate && options?.endExclusive) {
    query = query.gte("entry_date", options.startDate).lt("entry_date", options.endExclusive);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data as LedgerEntry[];
}

/** 収支台帳エントリ作成 */
export async function createLedgerEntry(data: {
  team_id: string;
  entry_type: LedgerEntryType;
  category: string;
  description: string;
  amount: number;
  entry_date: string;
  payment_id?: string;
  receipt_url?: string;
  recorded_by: string;
}) {
  const { data: entry, error } = await supabase
    .from("ledger_entries")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return entry as LedgerEntry;
}

/**
 * 収支台帳エントリを明細・レシート画像つきで作成する（台帳 1 件と明細を 1 トランザクションで登録する）。
 * 記録者はサーバー側でログイン中のユーザーに固定される
 */
export async function createLedgerEntryWithItems(data: {
  team_id: string;
  entry_type: LedgerEntryType;
  category: string;
  description: string;
  amount: number;
  entry_date: string;
  receipt_url?: string | null;
  items?: { name: string; amount: number }[];
}) {
  const { data: entry, error } = await supabase.rpc("create_ledger_entry_with_items", {
    p_team_id: data.team_id,
    p_entry_type: data.entry_type,
    p_category: data.category,
    p_description: data.description,
    p_amount: data.amount,
    p_entry_date: data.entry_date,
    p_receipt_url: data.receipt_url ?? null,
    p_items: data.items ?? [],
  });
  if (error) {
    // 関数が意図的に投げた業務エラー（P0001）はメッセージが画面にそのまま出せる日本語のため、
    // Error にして呼び出し側でそのまま表示させる
    if (error.code === "P0001") throw new Error(error.message);
    throw error;
  }
  return entry as LedgerEntry;
}

/**
 * 登録済みの収支台帳エントリを修正する（台帳本体の更新と明細の置き換えを 1 トランザクションで行う）。
 * 修正できるのは手入力の収支だけで、入金記録から自動計上された行はサーバー側で拒否される。
 * レシート画像（receipt_url）・記録者などは変更しない。items は既存の明細をすべて置き換える（空なら明細なし）
 */
export async function updateLedgerEntryWithItems(data: {
  entry_id: string;
  entry_type: LedgerEntryType;
  category: string;
  description: string;
  amount: number;
  entry_date: string;
  items: { name: string; amount: number }[];
}) {
  const { data: entry, error } = await supabase.rpc("update_ledger_entry_with_items", {
    p_entry_id: data.entry_id,
    p_entry_type: data.entry_type,
    p_category: data.category,
    p_description: data.description,
    p_amount: data.amount,
    p_entry_date: data.entry_date,
    p_items: data.items,
  });
  if (error) {
    // 関数が意図的に投げた業務エラー（P0001）はメッセージが画面にそのまま出せる日本語のため、
    // Error にして呼び出し側でそのまま表示させる（createLedgerEntryWithItems と同じ扱い）
    if (error.code === "P0001") throw new Error(error.message);
    throw error;
  }
  return entry as LedgerEntry;
}

/**
 * 登録済みの収支台帳エントリを削除する（物理削除。元に戻せない）。
 * 削除できるのは手入力の収支だけで、入金記録から自動計上された行（payment_id あり）は RLS でも削除できない。
 * 明細は外部キーの CASCADE で一緒に消える。レシート画像は消えないため、呼び出し側で後始末する。
 * RLS で削除できない行があっても DELETE はエラーにならず 0 行で終わるため、削除件数が 1 件でなければエラーにする
 */
export async function deleteLedgerEntry(entryId: string): Promise<void> {
  const { data, error } = await supabase
    .from("ledger_entries")
    .delete()
    .eq("id", entryId)
    .is("payment_id", null)
    .select("id");
  if (error) throw error;
  if ((data?.length ?? 0) !== 1) {
    throw new Error(
      "収支記録を削除できませんでした（すでに削除されているか、権限がない可能性があります）"
    );
  }
}

/** 月別サマリー取得 */
export async function getMonthlySummary(teamId: string, year: number, month: number) {
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const endMonth = month === 12 ? 1 : month + 1;
  const endYear = month === 12 ? year + 1 : year;
  const endDate = `${endYear}-${String(endMonth).padStart(2, "0")}-01`;

  return getLedgerSummary(teamId, startDate, endDate);
}

/**
 * 期間の収支を取得する（startDate 以上、endExclusive 未満の取引。日付は YYYY-MM-DD）。
 * balance は収入 − 支出
 */
export async function getLedgerSummary(teamId: string, startDate: string, endDate: string) {
  const { data, error } = await supabase
    .from("ledger_entries")
    .select("entry_type, amount")
    .eq("team_id", teamId)
    .gte("entry_date", startDate)
    .lt("entry_date", endDate);

  if (error) throw error;

  let income = 0;
  let expense = 0;
  (data ?? []).forEach((entry: { entry_type: string; amount: number }) => {
    if (entry.entry_type === "income") income += entry.amount;
    else expense += entry.amount;
  });

  return { income, expense, balance: income - expense };
}
