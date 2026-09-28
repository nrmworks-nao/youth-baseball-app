"use client";

import type { ReactNode } from "react";

interface RecordHistoryRowProps {
  /** 測定日の表示（例: 2026/4/1） */
  dateLabel: string;
  /** 修正・削除できるか（新規記録できる人と同じ範囲）。false なら押せる見た目にしない */
  canEdit: boolean;
  onEdit: () => void;
  /** 測定日以外の列（td） */
  children: ReactNode;
}

/**
 * 測定履歴の表の1行（身体測定・体力測定で共用）。
 * 修正できる人には、行のどこをタップしても編集フォームを開く。キーボード操作のため、
 * 測定日のセルをボタンにする（クリックは行へ伝わり、onEdit は1回だけ呼ばれる）。
 * 修正できない人には、ボタン・カーソル・ホバーの色を付けない。
 */
export function RecordHistoryRow({
  dateLabel,
  canEdit,
  onEdit,
  children,
}: RecordHistoryRowProps) {
  if (!canEdit) {
    return (
      <tr className="border-b border-gray-50">
        <td className="sticky left-0 bg-white px-2 py-1.5 whitespace-nowrap text-gray-700">
          {dateLabel}
        </td>
        {children}
      </tr>
    );
  }

  return (
    <tr
      className="cursor-pointer border-b border-gray-50 hover:bg-gray-50 active:bg-gray-100"
      onClick={onEdit}
    >
      <td className="sticky left-0 bg-white px-0 py-0 whitespace-nowrap">
        <button
          type="button"
          aria-label={`${dateLabel} の記録を修正・削除`}
          className="flex w-full items-center gap-1 px-2 text-left font-medium text-primary"
        >
          {dateLabel}
          <svg
            className="h-3 w-3 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z"
            />
          </svg>
        </button>
      </td>
      {children}
    </tr>
  );
}
