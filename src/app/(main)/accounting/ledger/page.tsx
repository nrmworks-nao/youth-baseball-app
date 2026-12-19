"use client";

import { useState, useEffect, useCallback, useMemo, useRef, type ChangeEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ChevronDown, ImagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { LedgerEntryDetail } from "@/components/features/accounting/ledger-entry-detail";
import type { ReceiptScanResult } from "@/components/features/accounting/receipt-scanner";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  getAccountingPeriods,
  getLedgerEntries,
  createLedgerEntryWithItems,
  deleteLedgerEntry,
  getMonthlySummary,
  updateLedgerEntryWithItems,
} from "@/lib/supabase/queries/accounting";
import {
  findPeriodInstance,
  formatPeriodRange,
  listPeriodInstances,
  type AccountingPeriodDef,
} from "@/lib/utils/accounting-period";
import { removeReceiptImage, uploadReceiptImage } from "@/lib/supabase/storage";
import { formatJstDateInput } from "@/lib/utils/datetime";
import {
  buildLedgerItems,
  describeLedgerDeleteExtras,
  isLedgerEntryEditable,
  LEDGER_ITEM_MAX_ROWS,
  parseLedgerAmount,
  sumLedgerItemRows,
  toLedgerItemRows,
  withExistingCategory,
  type LedgerItemRow,
} from "@/lib/utils/ledger-items";
import { RECEIPT_TEXT_MAX_LENGTH } from "@/lib/utils/receipt-parse";
import type { LedgerEntry, LedgerEntryType } from "@/types";

// レシート読取り画面は使うときだけ読み込む（OCR を含むため、通常の表示を重くしない）
const ReceiptScanner = dynamic(
  () => import("@/components/features/accounting/receipt-scanner").then((mod) => mod.ReceiptScanner),
  { ssr: false }
);

const INCOME_CATEGORIES = ["月会費", "大会参加費", "遠征費", "寄付", "その他"];
const EXPENSE_CATEGORIES = ["グラウンド使用料", "備品購入", "大会登録費", "交通費", "保険料", "その他"];

type ViewMode = "list" | "monthly" | "period";

export default function LedgerPage() {
  const router = useRouter();
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canViewLedger, canEditLedgerEntries } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  // 登録済みの収支の修正・削除は、会計と個別付与のチーム管理者だけ（監督・会長・副会長は閲覧と新規記入のみ）
  const canEditEntries = canEditLedgerEntries();

  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [filterCategory, setFilterCategory] = useState("すべて");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  // 会計期間（期）。設定があるときだけ「期別」を出す
  const [periodDefs, setPeriodDefs] = useState<AccountingPeriodDef[]>([]);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [monthlySummaryData, setMonthlySummaryData] = useState({ income: 0, expense: 0, balance: 0 });

  // フォーム
  const [entryType, setEntryType] = useState<LedgerEntryType>("income");
  const [category, setCategory] = useState("月会費");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [entryDate, setEntryDate] = useState(() => formatJstDateInput(new Date()));
  const [itemRows, setItemRows] = useState<LedgerItemRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  // 修正中の収支（null のときは新規記入）。修正できるのは手入力の収支だけ
  const [editingEntry, setEditingEntry] = useState<LedgerEntry | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  // 削除（修正フォームの中から行う。確認ダイアログを出してから削除する）
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // レシート（読取り・画像添付）
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const nextItemKeyRef = useRef(1);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [receiptImage, setReceiptImage] = useState<Blob | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);

  // 修正中は、登録済みのカテゴリが選択肢になくても選べるようにする（開いただけでカテゴリを変えない）
  const categories = withExistingCategory(
    entryType === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES,
    editingEntry && editingEntry.entry_type === entryType ? editingEntry.category : null
  );
  const allCategories = ["すべて", ...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES.filter((c) => !INCOME_CATEGORIES.includes(c))];

  // 期の選択肢（今日を含む期を中心に、次の期と過去 3 年分）
  const periodOptions = useMemo(
    () =>
      listPeriodInstances(periodDefs, formatJstDateInput(new Date()), {
        past: Math.max(periodDefs.length, 1) * 3,
        future: 1,
      }),
    [periodDefs]
  );
  const selectedPeriod = useMemo(
    () =>
      periodOptions.find((period) => period.key === selectedPeriodKey) ??
      findPeriodInstance(periodDefs, formatJstDateInput(new Date())),
    [periodOptions, periodDefs, selectedPeriodKey]
  );
  const selectedPeriodStart = selectedPeriod?.startDate;
  const selectedPeriodEnd = selectedPeriod?.endExclusive;

  const loadEntries = useCallback(async () => {
    if (!currentTeam) return;
    try {
      if (viewMode === "period" && selectedPeriodStart && selectedPeriodEnd) {
        const data = await getLedgerEntries(currentTeam.id, {
          startDate: selectedPeriodStart,
          endExclusive: selectedPeriodEnd,
        });
        setEntries(data);
      } else if (viewMode === "monthly") {
        const [data, summary] = await Promise.all([
          getLedgerEntries(currentTeam.id, { year: selectedYear, month: selectedMonth }),
          getMonthlySummary(currentTeam.id, selectedYear, selectedMonth),
        ]);
        setEntries(data);
        setMonthlySummaryData(summary);
      } else {
        const data = await getLedgerEntries(currentTeam.id);
        setEntries(data);
      }
    } catch {
      setError("収支データの取得に失敗しました");
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam, viewMode, selectedYear, selectedMonth, selectedPeriodStart, selectedPeriodEnd]);

  // 会計期間（期）の設定を読み込む（失敗しても台帳は表示する。「期別」が出ないだけ）
  useEffect(() => {
    if (!currentTeam) return;
    let cancelled = false;
    getAccountingPeriods(currentTeam.id)
      .then((periods) => {
        if (!cancelled) setPeriodDefs(periods);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentTeam]);

  useEffect(() => {
    if (teamLoading) return;
    if (!currentMembership || !canViewLedger()) {
      router.replace("/");
      return;
    }
    if (!currentTeam) return;
    setIsLoading(true);
    loadEntries();
  }, [currentTeam, currentMembership, teamLoading, canViewLedger, router, loadEntries]);

  // 添付するレシート画像のプレビュー（object URL は差し替え・画面を離れるときに解放する）
  useEffect(() => {
    if (!receiptImage) {
      setReceiptPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(receiptImage);
    setReceiptPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [receiptImage]);

  // 修正を始めたら、フォームが見える位置まで戻す（一覧の下のほうの行から始めることがあるため）
  const editingEntryId = editingEntry?.id ?? null;
  useEffect(() => {
    if (editingEntryId) formRef.current?.scrollIntoView({ block: "start" });
  }, [editingEntryId]);

  const newItemKey = () => `item-${nextItemKeyRef.current++}`;

  /** 収支の区分を切り替える。修正中に元の区分へ戻したときは、カテゴリも登録済みの値に戻す */
  const selectEntryType = (type: LedgerEntryType) => {
    if (type === entryType) return;
    setEntryType(type);
    if (editingEntry && editingEntry.entry_type === type) {
      setCategory(editingEntry.category);
    } else {
      setCategory((type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES)[0]);
    }
  };

  /** カメラ・画像選択で選ばれた画像を読取り画面に渡す */
  const handleReceiptFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 同じ画像を続けて選べるように入力を空に戻す
    e.target.value = "";
    if (!file) return;
    setFormError(null);
    setScanFile(file);
  };

  /** 読取り結果を登録フォームに反映する（読み取れた項目だけ上書きする） */
  const handleScanComplete = ({ image, parsed }: ReceiptScanResult) => {
    setScanFile(null);
    setReceiptImage(image);
    setFormError(null);
    if (!parsed) {
      setScanNotice(null);
      return;
    }

    // レシートは支出として扱う
    if (entryType !== "expense") {
      setEntryType("expense");
      setCategory(EXPENSE_CATEGORIES[0]);
    }
    if (parsed.storeName) setDescription(parsed.storeName.slice(0, RECEIPT_TEXT_MAX_LENGTH));
    if (parsed.date) setEntryDate(parsed.date);
    const rows = parsed.items
      .slice(0, LEDGER_ITEM_MAX_ROWS)
      .map((item) => ({ key: newItemKey(), name: item.name, amount: String(item.amount) }));
    setItemRows(rows);
    const itemsTotal = sumLedgerItemRows(rows);
    // 合計が読み取れなかったときは、明細の合計を金額の初期値にする
    const total = parsed.total ?? (itemsTotal > 0 ? itemsTotal : null);
    if (total !== null) setAmount(String(total));

    const missing = [
      parsed.storeName ? null : "店名",
      parsed.date ? null : "日付",
      parsed.total !== null ? null : "合計",
      parsed.items.length > 0 ? null : "明細",
    ].filter((label): label is string => label !== null);
    setScanNotice(
      missing.length > 0
        ? `読み取れなかった項目があります（${missing.join("・")}）。内容を確認して入力してください`
        : "読み取った内容を反映しました。誤りがないか確認してから記入してください"
    );
  };

  const clearReceipt = () => {
    setReceiptImage(null);
    setScanNotice(null);
  };

  const updateItemRow = (key: string, patch: Partial<Pick<LedgerItemRow, "name" | "amount">>) => {
    setItemRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const resetForm = () => {
    setEditingEntry(null);
    setEntryType("income");
    setCategory("月会費");
    setDescription("");
    setAmount("");
    setEntryDate(formatJstDateInput(new Date()));
    setItemRows([]);
    setReceiptImage(null);
    setScanNotice(null);
    setFormError(null);
  };

  /** 登録済みの収支の修正を始める（記入フォームに既存の値を入れて開く） */
  const startEdit = (entry: LedgerEntry) => {
    if (!canEditEntries || !isLedgerEntryEditable(entry)) return;
    setEditingEntry(entry);
    setEntryType(entry.entry_type);
    setCategory(entry.category);
    setDescription(entry.description);
    setAmount(String(entry.amount));
    setEntryDate(entry.entry_date);
    setItemRows(toLedgerItemRows(entry.ledger_entry_items, newItemKey));
    // レシート画像は修正の対象外（登録済みの画像はそのまま残す）
    setReceiptImage(null);
    setScanNotice(null);
    setFormError(null);
    setShowForm(true);
  };

  /**
   * 修正中の収支を削除する（確認ダイアログで「削除する」を押したときに呼ぶ）。
   * 物理削除で元に戻せない。明細は台帳と一緒に消える
   */
  const handleDelete = async () => {
    // 削除できるのは手入力の収支だけ（修正と同じ条件）。処理中は二重に実行しない
    if (!canEditEntries || !editingEntry || !isLedgerEntryEditable(editingEntry) || submitting) return;
    const target = editingEntry;

    setSubmitting(true);
    setDeleting(true);
    setFormError(null);
    try {
      await deleteLedgerEntry(target.id);
    } catch (err) {
      // 失敗したときはフォームと入力内容を残す
      setFormError(`収支記録の削除に失敗しました（${getErrorMessage(err)}）`);
      setSubmitting(false);
      setDeleting(false);
      return;
    }

    try {
      // レシート画像の後始末（削除できるのはアップロードした本人だけ。失敗しても削除は成功として扱う）
      if (target.receipt_url) await removeReceiptImage(target.receipt_url);
    } catch {
      // 画像が残っても台帳の削除は済んでいるため、何もしない
    }

    resetForm();
    setShowForm(false);
    if (expandedEntryId === target.id) setExpandedEntryId(null);
    try {
      await loadEntries();
    } finally {
      setSubmitting(false);
      setDeleting(false);
    }
  };

  const handleSubmit = async () => {
    if (!currentTeam || !amount || !description) return;
    const parsedAmount = parseLedgerAmount(amount);
    if (parsedAmount === null || parsedAmount <= 0) {
      setFormError("金額は 1 円以上の整数で入力してください");
      return;
    }
    if (description.trim().length > RECEIPT_TEXT_MAX_LENGTH) {
      setFormError(`説明は ${RECEIPT_TEXT_MAX_LENGTH} 文字以内で入力してください`);
      return;
    }
    const built = buildLedgerItems(itemRows);
    if (built.error !== null) {
      setFormError(built.error);
      return;
    }

    setSubmitting(true);
    setFormError(null);

    // 修正（台帳本体の更新と明細の置き換えを 1 回の更新で行う。レシート画像は変更しない）
    if (editingEntry) {
      try {
        await updateLedgerEntryWithItems({
          entry_id: editingEntry.id,
          entry_type: entryType,
          category,
          description: description.trim(),
          amount: parsedAmount,
          entry_date: entryDate,
          items: built.items,
        });

        resetForm();
        setShowForm(false);

        await loadEntries();
      } catch (err) {
        // 失敗したときはフォームと入力内容を残す
        setFormError(`収支記録の更新に失敗しました（${getErrorMessage(err)}）`);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    let receiptUrl: string | null = null;
    try {
      // 画像を先に保存し、台帳と明細は 1 回の登録（1 トランザクション）で作る
      if (receiptImage) receiptUrl = await uploadReceiptImage(receiptImage, currentTeam.id);

      await createLedgerEntryWithItems({
        team_id: currentTeam.id,
        entry_type: entryType,
        category,
        description: description.trim(),
        amount: parsedAmount,
        entry_date: entryDate,
        receipt_url: receiptUrl,
        items: built.items,
      });

      resetForm();
      setShowForm(false);

      await loadEntries();
    } catch (err) {
      // 台帳の登録に失敗したときは、保存済みの画像を残さない
      if (receiptUrl) await removeReceiptImage(receiptUrl);
      setFormError(`収支記録の作成に失敗しました（${getErrorMessage(err)}）`);
    } finally {
      setSubmitting(false);
    }
  };

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;

  const filtered =
    filterCategory === "すべて"
      ? entries
      : entries.filter((e) => e.category === filterCategory);

  const totalIncome = filtered
    .filter((e) => e.entry_type === "income")
    .reduce((sum, e) => sum + e.amount, 0);
  const totalExpense = filtered
    .filter((e) => e.entry_type === "expense")
    .reduce((sum, e) => sum + e.amount, 0);

  const itemRowsTotal = sumLedgerItemRows(itemRows);
  const hasItemRows = itemRows.some((row) => row.name.trim() !== "" || row.amount.trim() !== "");
  const itemsMismatch = hasItemRows && amount !== "" && itemRowsTotal !== parseLedgerAmount(amount);

  const displayIncome = viewMode === "monthly" && filterCategory === "すべて" ? monthlySummaryData.income : totalIncome;
  const displayExpense = viewMode === "monthly" && filterCategory === "すべて" ? monthlySummaryData.expense : totalExpense;

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <Link href="/accounting" className="text-gray-400">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </Link>
          <h2 className="text-base font-bold text-gray-900">収支台帳</h2>
        </div>
        <Button
          size="sm"
          disabled={submitting}
          onClick={() => {
            // 修正中に閉じたときは、修正をやめて入力を新規記入の状態に戻す
            if (showForm && editingEntry) resetForm();
            setShowForm(!showForm);
          }}
        >
          {showForm ? "閉じる" : "+ 記入"}
        </Button>
      </div>

      <div className="space-y-4 p-4">
        {/* 記入フォーム（新規記入と、登録済みの収支の修正で共用する） */}
        {showForm && (
          <div ref={formRef} className="scroll-mt-4">
          <Card className={`p-4 ${editingEntry ? "border-amber-300 bg-amber-50/40" : ""}`}>
            <h3 className="mb-3 text-sm font-medium text-gray-900">
              {editingEntry ? "収支の修正" : "収支記入"}
            </h3>
            <div className="space-y-3">
              {editingEntry && (
                <p className="rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-800" role="status">
                  登録済みの収支を修正しています。「更新」を押すまで保存されません。
                  {editingEntry.receipt_url && "領収書画像は修正しても変わりません（そのまま残ります）。"}
                </p>
              )}
              {/* レシートの読取り（スマホでは背面カメラが起動する）。修正中は出さない（画像は修正の対象外） */}
              {!editingEntry && (
              <div className="rounded-lg border border-dashed border-gray-300 p-3">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={submitting}
                  >
                    <Camera className="h-4 w-4" />
                    レシートを撮影
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={() => galleryInputRef.current?.click()}
                    disabled={submitting}
                  >
                    <ImagePlus className="h-4 w-4" />
                    画像を選ぶ
                  </Button>
                </div>
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleReceiptFileChange}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  onChange={handleReceiptFileChange}
                />
                <p className="mt-2 text-xs text-gray-500">
                  撮影すると、店名・日付・明細・合計を読み取って下の入力欄に反映します。画像は領収書として保存されます。
                </p>
                {receiptPreviewUrl && (
                  <div className="mt-3 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={receiptPreviewUrl}
                      alt="添付するレシート"
                      className="h-16 w-16 rounded border border-gray-200 object-cover"
                    />
                    <span className="flex-1 text-xs text-gray-600">領収書画像を添付します</span>
                    <Button type="button" variant="ghost" size="sm" onClick={clearReceipt} disabled={submitting}>
                      取り消す
                    </Button>
                  </div>
                )}
                {scanNotice && (
                  <p className="mt-2 rounded bg-blue-50 px-2 py-1.5 text-xs text-blue-800" role="status">
                    {scanNotice}
                  </p>
                )}
              </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => selectEntryType("income")}
                  className={`flex-1 rounded-lg py-2 text-sm font-medium ${
                    entryType === "income" ? "bg-green-600 text-white" : "bg-gray-100 text-gray-600"
                  }`}
                >
                  収入
                </button>
                <button
                  type="button"
                  onClick={() => selectEntryType("expense")}
                  className={`flex-1 rounded-lg py-2 text-sm font-medium ${
                    entryType === "expense" ? "bg-red-600 text-white" : "bg-gray-100 text-gray-600"
                  }`}
                >
                  支出
                </button>
              </div>
              <Select label="カテゴリ" value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
              <Textarea label="説明" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="取引の説明..." />
              <Input label="金額（円）" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <Input label="日付" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              {/* 明細（任意。レシートの読取り結果が入る。手入力もできる） */}
              <div>
                <p className="mb-1 text-sm font-medium text-gray-700">明細（任意）</p>
                {itemRows.length > 0 && (
                  <ul className="mb-2 space-y-2">
                    {itemRows.map((row, index) => (
                      <li key={row.key} className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <Input
                            aria-label={`明細 ${index + 1} 行目の品名`}
                            placeholder="品名"
                            value={row.name}
                            maxLength={RECEIPT_TEXT_MAX_LENGTH}
                            onChange={(e) => updateItemRow(row.key, { name: e.target.value })}
                          />
                        </div>
                        <div className="w-24 shrink-0">
                          <Input
                            aria-label={`明細 ${index + 1} 行目の金額`}
                            placeholder="金額"
                            inputMode="numeric"
                            className="text-right"
                            value={row.amount}
                            onChange={(e) => updateItemRow(row.key, { amount: e.target.value })}
                          />
                        </div>
                        <button
                          type="button"
                          aria-label={`明細 ${index + 1} 行目を削除`}
                          className="shrink-0 rounded p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                          onClick={() => setItemRows((prev) => prev.filter((r) => r.key !== row.key))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={itemRows.length >= LEDGER_ITEM_MAX_ROWS}
                    onClick={() => setItemRows((prev) => [...prev, { key: newItemKey(), name: "", amount: "" }])}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    明細を追加
                  </Button>
                  {hasItemRows && (
                    <span className="text-xs text-gray-500">
                      明細の合計 {itemRowsTotal < 0 ? "-" : ""}¥{Math.abs(itemRowsTotal).toLocaleString()}
                    </span>
                  )}
                </div>
                {itemsMismatch && (
                  <p className="mt-2 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-800" role="status">
                    明細の合計と金額が一致していません。このままでも{editingEntry ? "更新" : "記入"}できます。
                  </p>
                )}
              </div>
              {formError && (
                <p className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-700" role="alert">
                  {formError}
                </p>
              )}
              {editingEntry ? (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={resetForm}
                    disabled={submitting}
                  >
                    キャンセル
                  </Button>
                  <Button className="flex-1" onClick={handleSubmit} disabled={submitting || !amount || !description}>
                    {submitting && !deleting ? "更新中..." : "更新"}
                  </Button>
                </div>
              ) : (
                <Button className="w-full" onClick={handleSubmit} disabled={submitting || !amount || !description}>
                  {submitting ? "記入中..." : "記入"}
                </Button>
              )}
              {/* 削除は修正フォームの中だけに置く（一覧の行には置かない。誤タップ防止） */}
              {editingEntry && canEditEntries && isLedgerEntryEditable(editingEntry) && (
                <div className="border-t border-amber-200 pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => setDeleteConfirmOpen(true)}
                    disabled={submitting}
                  >
                    <Trash2 className="h-4 w-4" />
                    {deleting ? "削除中..." : "この収支を削除"}
                  </Button>
                </div>
              )}
            </div>
          </Card>
          </div>
        )}

        {/* 表示切替 */}
        <div className="flex gap-2">
          {(periodDefs.length > 0 ? (["list", "monthly", "period"] as const) : (["list", "monthly"] as const)).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                viewMode === mode ? "bg-green-600 text-white" : "bg-gray-100 text-gray-600"
              }`}
            >
              {mode === "list" ? "一覧" : mode === "monthly" ? "月別" : "期別"}
            </button>
          ))}
        </div>

        {/* 月選択（月別ビュー） */}
        {viewMode === "monthly" && (
          <div className="flex items-center gap-2">
            <Select value={String(selectedYear)} onChange={(e) => setSelectedYear(parseInt(e.target.value))}>
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={String(y)}>{y}年</option>
              ))}
            </Select>
            <Select value={String(selectedMonth)} onChange={(e) => setSelectedMonth(parseInt(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={String(m)}>{m}月</option>
              ))}
            </Select>
          </div>
        )}

        {/* 期の選択（期別ビュー） */}
        {viewMode === "period" && selectedPeriod && (
          <div>
            <Select
              aria-label="期の選択"
              value={selectedPeriod.key}
              onChange={(e) => setSelectedPeriodKey(e.target.value)}
            >
              {periodOptions.map((period) => (
                <option key={period.key} value={period.key}>{period.label}</option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-gray-500">{formatPeriodRange(selectedPeriod)}</p>
          </div>
        )}

        {/* カテゴリフィルター */}
        <Select
          aria-label="カテゴリフィルター"
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
        >
          {allCategories.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </Select>

        {/* サマリー */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-green-50 p-2 text-center">
            <p className="text-[10px] text-gray-500">収入</p>
            <p className="text-sm font-bold text-green-700">¥{displayIncome.toLocaleString()}</p>
          </div>
          <div className="rounded-lg bg-red-50 p-2 text-center">
            <p className="text-[10px] text-gray-500">支出</p>
            <p className="text-sm font-bold text-red-700">¥{displayExpense.toLocaleString()}</p>
          </div>
          <div className="rounded-lg bg-blue-50 p-2 text-center">
            <p className="text-[10px] text-gray-500">差引</p>
            <p className="text-sm font-bold text-blue-700">¥{(displayIncome - displayExpense).toLocaleString()}</p>
          </div>
        </div>

        {/* エントリ一覧 */}
        <Card>
          <CardContent className="p-0">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-400">取引データがありません</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {filtered.map((entry) => {
                  const itemCount = entry.ledger_entry_items?.length ?? 0;
                  const hasDetail = itemCount > 0 || Boolean(entry.receipt_url);
                  const isExpanded = expandedEntryId === entry.id;
                  // 修正できるのは手入力の収支だけ（入金記録からの自動計上は修正不可）。
                  // 修正ボタンは、修正・削除ができる人（会計・個別付与のチーム管理者）にだけ出す
                  const manualEntry = isLedgerEntryEditable(entry);
                  const editable = manualEntry && canEditEntries;
                  const isEditing = editingEntry?.id === entry.id;
                  const summary = (
                    <>
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            entry.entry_type === "income" ? "bg-green-500" : "bg-red-500"
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="break-words text-sm text-gray-900">{entry.description}</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                            <span>{entry.entry_date}</span>
                            <span className="rounded bg-gray-100 px-1.5 py-0.5">{entry.category}</span>
                            {!manualEntry && (
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">
                                入金から自動計上
                              </span>
                            )}
                            {isEditing && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">修正中</span>
                            )}
                            {entry.receipt_url && <span className="text-green-600">領収書あり</span>}
                            {itemCount > 0 && <span className="text-green-600">明細{itemCount}件</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className={`text-sm font-medium ${
                            entry.entry_type === "income" ? "text-green-600" : "text-red-600"
                          }`}
                        >
                          {entry.entry_type === "income" ? "+" : "-"}¥{entry.amount.toLocaleString()}
                        </span>
                        {hasDetail && (
                          <ChevronDown
                            className={`h-4 w-4 text-gray-400 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                          />
                        )}
                      </div>
                    </>
                  );
                  return (
                    <div key={entry.id} className={isEditing ? "bg-amber-50/60" : undefined}>
                      {/* 行の開閉と修正ボタンは別のボタンとして横に並べる（ボタンの入れ子にしない） */}
                      <div className="flex items-stretch">
                        {hasDetail ? (
                          <button
                            type="button"
                            className={`flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pl-4 text-left ${
                              editable ? "pr-1" : "pr-4"
                            }`}
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                          >
                            {summary}
                          </button>
                        ) : (
                          <div
                            className={`flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pl-4 ${
                              editable ? "pr-1" : "pr-4"
                            }`}
                          >
                            {summary}
                          </div>
                        )}
                        {editable && (
                          <button
                            type="button"
                            aria-label={`${entry.entry_date} ${entry.description} を修正`}
                            title="修正"
                            className="flex w-11 shrink-0 items-center justify-center text-gray-400 hover:bg-gray-50 hover:text-green-700 disabled:opacity-40"
                            disabled={submitting}
                            onClick={() => startEdit(entry)}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {hasDetail && isExpanded && <LedgerEntryDetail entry={entry} />}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 削除の確認（登録済みの内容を表示する。フォームで入力中の値ではない） */}
      <AlertDialog open={deleteConfirmOpen && editingEntry !== null} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>収支を削除する</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-left text-sm text-gray-600">
                <p>この収支を削除しますか？削除すると元に戻せません。</p>
                {editingEntry && (
                  <dl className="space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-3 text-gray-900">
                    <div className="flex gap-3">
                      <dt className="w-10 shrink-0 text-gray-500">日付</dt>
                      <dd>{editingEntry.entry_date}</dd>
                    </div>
                    <div className="flex gap-3">
                      <dt className="w-10 shrink-0 text-gray-500">説明</dt>
                      <dd className="min-w-0 break-words">{editingEntry.description}</dd>
                    </div>
                    <div className="flex gap-3">
                      <dt className="w-10 shrink-0 text-gray-500">金額</dt>
                      <dd>
                        {editingEntry.entry_type === "income" ? "収入 +" : "支出 -"}¥
                        {editingEntry.amount.toLocaleString()}
                      </dd>
                    </div>
                  </dl>
                )}
                <p>
                  {describeLedgerDeleteExtras(
                    editingEntry?.ledger_entry_items?.length ?? 0,
                    Boolean(editingEntry?.receipt_url)
                  )}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px]">キャンセル</AlertDialogCancel>
            <AlertDialogAction
              className={`${buttonVariants({ variant: "destructive" })} min-h-[44px]`}
              onClick={() => {
                void handleDelete();
              }}
            >
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {scanFile && (
        <ReceiptScanner file={scanFile} onComplete={handleScanComplete} onCancel={() => setScanFile(null)} />
      )}
    </div>
  );
}
