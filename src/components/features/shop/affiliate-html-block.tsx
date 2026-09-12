"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { sanitizeAffiliateHtml } from "@/lib/utils/affiliate-html";

interface AffiliateHtmlBlockProps {
  /** 楽天アフィリエイトなどの HTML ソース（表示前にサニタイズする） */
  html: string;
  className?: string;
}

/**
 * アフィリエイト HTML を画面幅に収めて表示する
 *
 * 楽天の商品リンクは幅 504px 固定のテーブルで組まれており、スマホ幅ではそのままだと
 * 右側（商品名・価格・「楽天で購入」ボタン）が切れて見えない。max-width で縮めても
 * テーブルの固定幅セルは縮まないため、ウィジェット本来の幅を測って transform: scale で
 * 縮小し、縮小後の高さを外枠に反映する（画像の読み込みや画面回転で再計算する）。
 * 収まる場合は等倍・中央寄せで表示する。
 */
export function AffiliateHtmlBlock({ html, className }: AffiliateHtmlBlockProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ scale: number; offsetX: number; height: number } | null>(
    null
  );
  const sanitized = useMemo(() => sanitizeAffiliateHtml(html), [html]);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const measure = () => {
      const available = outer.clientWidth;
      const natural = inner.offsetWidth;
      const naturalHeight = inner.offsetHeight;
      if (available <= 0 || natural <= 0) return;
      const scale = Math.min(1, available / natural);
      setLayout({
        scale,
        // 収まる場合は中央寄せ
        offsetX: Math.max(0, (available - natural * scale) / 2),
        height: naturalHeight * scale,
      });
    };

    measure();
    // 外枠の幅（画面回転・サイドバー）と中身の高さ（画像の読み込み）の変化に追従する
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [sanitized]);

  return (
    <div
      ref={outerRef}
      className={className}
      style={{ overflow: "hidden", height: layout ? `${layout.height}px` : undefined }}
    >
      <div
        ref={innerRef}
        style={{
          width: "max-content",
          maxWidth: "none",
          transformOrigin: "top left",
          transform: layout
            ? `translateX(${layout.offsetX}px) scale(${layout.scale})`
            : undefined,
        }}
        dangerouslySetInnerHTML={{ __html: sanitized }}
      />
    </div>
  );
}
