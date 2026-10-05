"use client";

import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { buildLineShareUrl } from "@/lib/line/share";

/**
 * LINE 共有ダイアログ
 *
 * 連絡・イベントの追加／修正後に表示し、投稿者本人の LINE からグループなどへ
 * 手動で共有してもらう（LINE Bot は使わない）。PC で LINE アプリが開かない場合に
 * 備えて、本文のコピーも用意する。閉じた後の動作（画面遷移など）は呼び出し側が onClose で行う。
 */
export function LineShareDialog({
  title,
  text,
  onClose,
}: {
  /** ダイアログの見出し（例: 「連絡を投稿しました」） */
  title: string;
  /** 共有する本文 */
  text: string;
  onClose: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setCopyStatus("idle"), 2000);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="line-share-dialog-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-6 sm:rounded-2xl"
      >
        <h2 id="line-share-dialog-title" className="text-lg font-bold text-gray-900">
          {title}
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          LINEのグループなどにも共有できます。
        </p>

        <pre className="mt-4 max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-sm text-gray-900">
          {text}
        </pre>

        <div className="mt-4 space-y-3">
          <a
            href={buildLineShareUrl(text)}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: "line" }), "w-full")}
          >
            LINEで共有
          </a>
          <Button variant="outline" className="w-full" onClick={() => void handleCopy()}>
            {copyStatus === "copied" ? "コピーしました" : "本文をコピー"}
          </Button>
          {copyStatus === "failed" && (
            <p role="alert" className="text-sm text-red-600">
              コピーできませんでした。本文を選択してコピーしてください。
            </p>
          )}
          <Button variant="ghost" className="w-full" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </div>
    </div>
  );
}
