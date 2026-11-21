"use client";

import { useState } from "react";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { useSignedImageUrl } from "@/hooks/useSignedImageUrl";
import type { LedgerEntry } from "@/types";

/** 収支台帳 1 件の詳細（明細とレシート画像）。一覧の行を開いたときに表示する */
export function LedgerEntryDetail({ entry }: { entry: LedgerEntry }) {
  const items = entry.ledger_entry_items ?? [];
  // receipts バケットは private のため、表示のたびに署名URLへ解決する
  const receiptUrl = useSignedImageUrl(entry.receipt_url);
  const [showLightbox, setShowLightbox] = useState(false);
  const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div className="space-y-3 bg-gray-50 px-4 py-3">
      {items.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-gray-500">明細</p>
          <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
              >
                <span className="min-w-0 break-words text-gray-900">
                  {item.name}
                </span>
                <span
                  className={`shrink-0 tabular-nums ${item.amount < 0 ? "text-red-600" : "text-gray-900"}`}
                >
                  {item.amount < 0 ? "-" : ""}¥
                  {Math.abs(item.amount).toLocaleString()}
                </span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 px-3 py-2 text-sm font-medium">
              <span className="text-gray-500">明細の合計</span>
              <span className="tabular-nums text-gray-900">
                {itemsTotal < 0 ? "-" : ""}¥
                {Math.abs(itemsTotal).toLocaleString()}
              </span>
            </li>
          </ul>
        </div>
      )}

      {entry.receipt_url && (
        <div>
          <p className="mb-1 text-xs font-medium text-gray-500">領収書画像</p>
          {receiptUrl ? (
            <button
              type="button"
              onClick={() => setShowLightbox(true)}
              className="block overflow-hidden rounded-lg border border-gray-200 bg-white"
              aria-label="領収書画像を拡大表示"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={receiptUrl} alt="領収書" className="max-h-64 w-auto" />
            </button>
          ) : (
            <p className="text-xs text-gray-400">画像を読み込んでいます…</p>
          )}
        </div>
      )}

      {showLightbox && receiptUrl && (
        <ImageLightbox
          images={[receiptUrl]}
          alt="領収書"
          onClose={() => setShowLightbox(false)}
        />
      )}
    </div>
  );
}
