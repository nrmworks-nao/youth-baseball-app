"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Image from "next/image";
import type { AvatarImageSources } from "@/hooks/useAvatarImageUrls";
import { avatarThumbnailCache } from "@/lib/utils/image-object-url-cache";

/** 取得を待つ間の透明な 1px の画像（読み込み中の img と同じく何も描かない。alt も出さない） */
const PLACEHOLDER_SRC =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** 遅延読み込みのサムネイルを取りに行き始める、画面までの距離 */
const LAZY_ROOT_MARGIN = "600px";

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
 * - サムネイルは 1 回だけ取得してタブのメモリに blob URL で持ち（avatarThumbnailCache。キーはバケット＋パス＋?t=）、
 *   同じサムネイルは画面を移動して表示し直しても、署名URLが作り直されても取り直さない（ADR-0114。実機では
 *   表示し直すたびに Storage へリクエストが出ていた〔iPhone は 200、Android は 304〕）。取得を待つ間は透明な画像を出し、
 *   eager 以外は画面に近づいてから取得する。取得に失敗したら今までどおり img に署名URLをそのまま渡す。
 *   元の写真（画像最適化経由）は対象外
 */
export function AvatarThumbnail({ sources, alt, size, className, eager = false }: AvatarThumbnailProps) {
  // 読み込みに失敗したサムネイルの URL（署名の更新で URL が変わったら、もう一度サムネイルを試す）
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  const loading = eager ? "eager" : "lazy";
  const thumbnail =
    sources.thumbnail !== null && sources.thumbnail !== failedThumbnail ? sources.thumbnail : null;
  // タブのメモリに持つときのキー（バケット＋パス＋?t=。署名URLが作り直されても同じ）
  const cacheKey = thumbnail ? sources.thumbnailKey : null;
  const objectUrl = cacheKey ? avatarThumbnailCache.get(cacheKey) : null;
  const fetchFailed = cacheKey ? avatarThumbnailCache.hasFailed(cacheKey) : true;
  const waiting = thumbnail !== null && objectUrl === null && !fetchFailed;
  // 取得が終わったら描き直す（結果はキャッシュから読む）
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [nearViewport, setNearViewport] = useState(eager);
  const imgRef = useRef<HTMLImageElement>(null);

  // eager 以外は画面に近づくまで取得しない（loading="lazy" と同じ考え方）
  useEffect(() => {
    if (!waiting || eager || nearViewport) return;
    const el = imgRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNearViewport(true);
      },
      { rootMargin: LAZY_ROOT_MARGIN }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [waiting, eager, nearViewport]);

  useEffect(() => {
    if (!waiting || !thumbnail || !cacheKey || !(eager || nearViewport)) return;
    let cancelled = false;
    void avatarThumbnailCache.load(cacheKey, thumbnail).then(() => {
      if (!cancelled) rerender();
    });
    return () => {
      cancelled = true;
    };
  }, [waiting, thumbnail, cacheKey, eager, nearViewport]);

  if (thumbnail) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        ref={imgRef}
        src={objectUrl ?? (waiting ? PLACEHOLDER_SRC : thumbnail)}
        alt={alt}
        width={size}
        height={size}
        loading={loading}
        decoding="async"
        className={className}
        onError={() => {
          if (!waiting) setFailedThumbnail(thumbnail);
        }}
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
