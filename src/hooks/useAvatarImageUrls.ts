"use client";

import { useCallback, useMemo } from "react";
import { useSignedImageUrls } from "@/hooks/useSignedImageUrl";
import { getAvatarThumbnailUrl } from "@/lib/utils/avatar-thumbnail";
import { toAvatarCacheKey } from "@/lib/supabase/shared-signed-urls";

/** 一覧に出す写真の表示用 URL（どちらも署名URLへ解決済み） */
export interface AvatarImageSources {
  /** サムネイル（ない・作成に失敗している写真は null） */
  thumbnail: string | null;
  /**
   * サムネイルの画像をタブのメモリに持つときのキー（バケット＋パス＋?t=。thumbnail が null なら null）。
   * 署名URLのトークンを含まないので、署名URLが作り直されても同じキーになる。写真を差し替えると ?t= が変わる
   */
  thumbnailKey: string | null;
  /** 元の写真（サムネイルが読み込めないときに切り替える） */
  original: string | null;
}

/**
 * 保存済みの写真 URL（players.card_photo_url など）を、一覧表示用のサムネイルと元の写真の署名URLへ一括解決する。
 * 戻り値は「元の URL → 表示用 URL」を引く関数。解決中は null を返す（呼び出し側でプレースホルダー表示）。
 *
 * - 元の写真とサムネイルは同じ一括署名（createSignedUrls）で解決するため、元の写真が解決済みで
 *   サムネイルがないときは「サムネイルがない（作成に失敗した・既存写真で未作成）」と判断して元の写真を使う
 * - avatars バケット以外（旧 team-assets の写真・外部 URL）はサムネイルを探さず元の URL をそのまま使う
 */
export function useAvatarImageUrls(
  urls: (string | null | undefined)[]
): (url: string | null | undefined) => AvatarImageSources | null {
  const targets = useMemo(() => {
    const list: string[] = [];
    for (const url of urls) {
      if (!url) continue;
      list.push(url);
      const thumb = getAvatarThumbnailUrl(url);
      if (thumb) list.push(thumb);
    }
    return Array.from(new Set(list));
  }, [urls]);

  const signed = useSignedImageUrls(targets);

  return useCallback(
    (url: string | null | undefined) => {
      if (!url) return null;
      const original = signed[url] ?? null;
      const thumbUrl = getAvatarThumbnailUrl(url);
      const thumbnail = thumbUrl ? (signed[thumbUrl] ?? null) : null;
      // 元の写真もサムネイルも未解決 = 署名の解決中
      if (!original && !thumbnail) return null;
      return { thumbnail, thumbnailKey: thumbnail ? toThumbnailCacheKey(thumbUrl) : null, original };
    },
    [signed]
  );
}

/** サムネイルの保存済み URL から、タブのメモリに持つときのキー（バケット＋パス＋?t=）を作る */
function toThumbnailCacheKey(storedThumbnailUrl: string | null): string | null {
  const key = storedThumbnailUrl ? toAvatarCacheKey(storedThumbnailUrl) : null;
  return key ? `avatars/${key.path}?t=${key.version}` : null;
}

/** 1枚分の useAvatarImageUrls */
export function useAvatarImageUrl(url: string | null | undefined): AvatarImageSources | null {
  const urls = useMemo(() => [url], [url]);
  return useAvatarImageUrls(urls)(url);
}
