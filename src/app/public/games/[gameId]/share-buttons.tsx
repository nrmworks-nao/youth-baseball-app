"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Copy, Check } from "lucide-react";

interface ShareButtonsProps {
  gameId: string;
  title: string;
}

export default function ShareButtons({ gameId, title }: ShareButtonsProps) {
  const [copied, setCopied] = useState(false);

  const pageUrl =
    typeof window !== "undefined"
      ? window.location.href
      : `/public/games/${gameId}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard API が使えない場合は何もしない
    }
  };

  const lineShareUrl = `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(pageUrl)}&text=${encodeURIComponent(title)}`;

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5 text-xs"
        onClick={() => void handleCopy()}
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-green-600" />
            コピーしました
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            リンクをコピー
          </>
        )}
      </Button>
      <a
        href={lineShareUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-md border border-green-500 bg-green-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-600"
      >
        LINE送信
      </a>
    </div>
  );
}
