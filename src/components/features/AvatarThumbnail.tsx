"use client";

import { useState } from "react";
import type { AvatarImageSources } from "@/hooks/useAvatarImageUrls";

interface AvatarThumbnailProps {
  sources: AvatarImageSources;
  alt: string;
  /** 表示サイズ（CSS px）。width / height 属性に入れ、読み込み前後でレイアウトがずれないようにする */
  size: number;
  className?: string;
}

/**
 * 一覧表示用の写真（サムネイル）。
 * - サムネイルを next/image の最適化を通さずにそのまま読み込む（署名URLが毎回変わり最適化のキャッシュが効かないため）
 * - loading="lazy" / decoding="async" で、画面外の写真の読み込みとデコードを後回しにする
 * - サムネイルがない・読み込めないときは元の写真に切り替える
 */
export function AvatarThumbnail({ sources, alt, size, className }: AvatarThumbnailProps) {
  // 読み込みに失敗したサムネイルの URL（署名の更新で URL が変わったら、もう一度サムネイルを試す）
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  const useThumbnail = sources.thumbnail !== null && sources.thumbnail !== failedThumbnail;
  const src = useThumbnail ? sources.thumbnail : sources.original;
  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (useThumbnail) setFailedThumbnail(sources.thumbnail);
      }}
    />
  );
}
