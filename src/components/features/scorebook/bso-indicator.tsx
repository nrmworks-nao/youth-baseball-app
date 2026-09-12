"use client";

// ============================================================
// BSO インジケータ（電光掲示板スタイルのドット表示）
// ライブ入力画面とホーム画面のライブスコアボードで共用する
// ============================================================

export interface BSOIndicatorProps {
  balls: number;
  strikes: number;
  outs: number;
  /** 指定するとタップ可能になる（カウント修正モーダルを開く） */
  onClick?: () => void;
  disabled?: boolean;
}

/** B / S / O をランプ（ドット）で表示する。onClick を渡すとボタンとして動作する */
export function BSOIndicator({ balls, strikes, outs, onClick, disabled }: BSOIndicatorProps) {
  const rows: Array<{ label: string; count: number; total: number; onClass: string }> = [
    // 表示は各カウントの最大値まで（4ボール目・3ストライク目・3アウト目は表示前に打席・イニングが終わる）
    { label: "B", count: balls, total: 3, onClass: "bg-green-500" },
    { label: "S", count: strikes, total: 2, onClass: "bg-yellow-400" },
    { label: "O", count: outs, total: 2, onClass: "bg-red-500" },
  ];
  const countLabel = `ボール${balls} ストライク${strikes} アウト${outs}`;
  const content = rows.map((row) => (
    <div key={row.label} className="flex items-center gap-1">
      <span className="w-3 text-xs font-bold leading-none text-gray-400">{row.label}</span>
      {Array.from({ length: row.total }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`inline-block h-3 w-3 rounded-full ${
            i < row.count ? row.onClass : "bg-gray-600"
          }`}
        />
      ))}
    </div>
  ));
  const className = "flex flex-col gap-0.5 rounded-lg bg-gray-900 px-2 py-1.5";

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={`カウントを修正（${countLabel}）`}
        title="タップしてカウントを修正"
        className={`${className} text-left active:bg-gray-800 disabled:opacity-60`}
      >
        {content}
      </button>
    );
  }
  return (
    <div role="status" aria-label={countLabel} className={className}>
      {content}
    </div>
  );
}
