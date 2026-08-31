"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";

/**
 * 画像の拡大表示（ライトボックス）
 *
 * 外部ライブラリを使わない自前モーダル。オーバーレイの任意の場所クリック・
 * ESC キー・「×」ボタンで閉じる。複数画像は左右の矢印（← → キー対応）で切り替え。
 * スマホのピンチズームを妨げないよう touch-action: auto を指定する。
 */
export function ImageLightbox({
  images,
  initialIndex = 0,
  onClose,
}: {
  /** 表示する画像URLの配列 */
  images: string[];
  /** 最初に表示する画像のインデックス */
  initialIndex?: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(images.length - 1, 0))
  );

  const showPrev = useCallback(() => {
    setIndex((i) => (i - 1 + images.length) % images.length);
  }, [images.length]);
  const showNext = useCallback(() => {
    setIndex((i) => (i + 1) % images.length);
  }, [images.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (images.length > 1 && e.key === "ArrowLeft") showPrev();
      if (images.length > 1 && e.key === "ArrowRight") showNext();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, showPrev, showNext, images.length]);

  if (images.length === 0) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="画像の拡大表示"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80"
      style={{ touchAction: "auto" }}
      onClick={onClose}
    >
      {/* 画像本体（画面に収まるサイズで中央表示。クリックでも閉じる） */}
      <div className="relative h-[90vh] w-[90vw]">
        <Image
          src={images[index]}
          alt={`添付画像 ${index + 1}/${images.length}`}
          fill
          unoptimized
          sizes="100vw"
          className="object-contain"
        />
      </div>

      {/* 閉じるボタン */}
      <button
        type="button"
        aria-label="閉じる"
        onClick={onClose}
        className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-2xl leading-none text-white hover:bg-black/70"
      >
        ×
      </button>

      {/* 複数画像の切り替え矢印 */}
      {images.length > 1 && (
        <>
          <button
            type="button"
            aria-label="前の画像"
            onClick={(e) => {
              e.stopPropagation();
              showPrev();
            }}
            className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="次の画像"
            onClick={(e) => {
              e.stopPropagation();
              showNext();
            }}
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
          </button>
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-xs text-white">
            {index + 1} / {images.length}
          </p>
        </>
      )}
    </div>
  );
}
