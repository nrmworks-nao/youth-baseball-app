"use client";

import Image from "next/image";
import type { PendingEventImage } from "@/types";

/**
 * 予定の作成モーダルの添付画像欄（選んだ画像を手元に保持してプレビューする）
 *
 * アップロードは予定の作成に成功してから呼び出し側が行う。
 * プレビュー URL（objectURL）の作成・解放は呼び出し側が items と一緒に管理する。
 * 枚数・サイズの上限は編集モーダルの添付欄と同じく設けない。
 */
export function PendingAttachmentPicker({
  items,
  onAdd,
  onRemove,
  disabled = false,
}: {
  items: PendingEventImage[];
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // e.target.files はライブな FileList のため、value をリセットする前に配列へコピーする
    const files = Array.from(e.target.files ?? []);
    // 同じファイルを再選択しても onChange が発火するよう値をリセットする
    e.target.value = "";
    if (files.length > 0) onAdd(files);
  };

  return (
    <div>
      <p className="mb-1 block text-sm font-medium text-gray-700">添付画像（任意）</p>
      {items.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {items.map((item, i) => (
            <div key={item.id} className="relative">
              {/* blob: URL は next/image の最適化対象外のため unoptimized */}
              <Image
                src={item.previewUrl}
                alt={`添付画像${i + 1}`}
                width={80}
                height={80}
                unoptimized
                className="h-20 w-20 rounded-lg object-cover"
              />
              <button
                type="button"
                aria-label={`添付画像${i + 1}を取り消す`}
                className="absolute -right-2 -top-2 flex h-11 w-11 items-center justify-center disabled:opacity-50"
                onClick={() => onRemove(item.id)}
                disabled={disabled}
              >
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs text-white shadow"
                >
                  ×
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
      <label className="flex w-full min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 py-3 text-sm text-gray-400 transition-colors hover:border-gray-400 hover:text-gray-500">
        <input
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleChange}
          disabled={disabled}
        />
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
        画像を追加
      </label>
      <p className="mt-1 text-xs text-gray-500">画像は予定を作成したあとにアップロードされます</p>
    </div>
  );
}
