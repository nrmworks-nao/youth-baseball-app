"use client";

interface TeamNamesWarningProps {
  /** チーム名だけを再取得する */
  onReload: () => void;
  /** 再取得中 */
  isReloading: boolean;
}

/**
 * 相手チーム名の一部を読み込めなかったときに、一覧の上に出す小さなお知らせと再読み込みボタン
 * （メッセージ一覧・練習試合一覧。一覧そのものは表示したまま、チーム名だけを取り直す）
 */
export function TeamNamesWarning({ onReload, isReloading }: TeamNamesWarningProps) {
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-2 rounded-md bg-amber-50 px-3 py-1 text-xs text-amber-800"
    >
      <span>一部のチーム名を読み込めませんでした</span>
      <button
        type="button"
        onClick={onReload}
        disabled={isReloading}
        className="shrink-0 rounded px-2 font-medium text-amber-900 underline disabled:opacity-50"
      >
        {isReloading ? "読み込み中..." : "再読み込み"}
      </button>
    </div>
  );
}
