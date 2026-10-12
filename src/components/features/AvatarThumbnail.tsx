"use client";

import { useState } from "react";
import Image from "next/image";
import type { AvatarImageSources } from "@/hooks/useAvatarImageUrls";

interface AvatarThumbnailProps {
  sources: AvatarImageSources;
  alt: string;
  /** 表示サイズ（CSS px）。width / height 属性に入れ、読み込み前後でレイアウトがずれないようにする */
  size: number;
  className?: string;
  /**
   * true のとき遅延読み込みにしない（一覧の最初に見える範囲の写真）。
   * 遅延読み込みは画面の配置が決まるまで読み込みを始めないため、最初に見える写真が遅れる
   */
  eager?: boolean;
}

/**
 * 一覧表示用の写真（サムネイル）。
 * - サムネイルがあるときは next/image の最適化を通さずにそのまま読み込む（数 KB のため最適化は不要）
 * - サムネイルがない（既存写真で未作成・作成に失敗）・読み込めないときは、元の写真を next/image の
 *   画像最適化で表示サイズに縮小して読み込む（元の写真は 10〜300KB あり、そのまま読み込むと遅いため）。
 *   署名URLは有効期限の手前まで同じ URL を使う（useSignedImageUrl のキャッシュ）ため、その間は
 *   ブラウザと画像最適化のキャッシュが効き、Storage へ取りに行かない
 * - サムネイルの有無は署名URLの一括作成（createSignedUrls）の結果で分かるため、
 *   ないサムネイルを読み込んで失敗させてから切り替えることはない
 * - 最初に見える範囲（eager）以外は loading="lazy" で、画面外の写真の読み込みを後回しにする
 */
export function AvatarThumbnail({ sources, alt, size, className, eager = false }: AvatarThumbnailProps) {
  // 読み込みに失敗したサムネイルの URL（署名の更新で URL が変わったら、もう一度サムネイルを試す）
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  const loading = eager ? "eager" : "lazy";
  const thumbnail =
    sources.thumbnail !== null && sources.thumbnail !== failedThumbnail ? sources.thumbnail : null;

  if (thumbnail) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={thumbnail}
        alt={alt}
        width={size}
        height={size}
        loading={loading}
        decoding="async"
        className={className}
        onError={() => setFailedThumbnail(thumbnail)}
      />
    );
  }

  if (!sources.original) return null;
  return (
    <Image
      src={sources.original}
      alt={alt}
      width={size}
      height={size}
      loading={loading}
      className={className}
    />
  );
}
