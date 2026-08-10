"use client";

import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/lib/supabase/client";
import {
  parseStorageUrl,
  resolveImageUrl,
  resolveImageUrls,
} from "@/lib/supabase/storage";

/**
 * 保存済みの画像 URL 文字列を表示用 URL に解決するフック。
 * - 対象バケット（albums / avatars / scorebooks）の URL は署名URLへ非同期解決
 * - 対象外バケット・外部URLは同期的にそのまま返す（パススルー）
 * - 解決中・解決失敗時は null を返す（呼び出し側でプレースホルダー表示）
 */
export function useSignedImageUrl(url: string | null | undefined): string | null {
  // 解決対象の url とペアで保持し、url 変更時に古い署名URLを返さないようにする
  const [signedState, setSignedState] = useState<{
    url: string;
    signed: string;
  } | null>(null);

  useEffect(() => {
    if (!url || !parseStorageUrl(url)) return;
    let cancelled = false;
    resolveImageUrl(supabase, url).then((signed) => {
      if (!cancelled && signed) {
        setSignedState({ url, signed });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (!url) return null;
  if (!parseStorageUrl(url)) return url; // パススルー（同期）
  return signedState && signedState.url === url ? signedState.signed : null;
}

/**
 * 複数の保存済み画像 URL を表示用 URL に一括解決するフック。
 * 戻り値は 元URL → 表示用URL のマップ（未解決・解決失敗分はキーなし）。
 * - パススルー対象（対象外バケット・外部URL）は同期的にマップへ含める
 * - 署名対象はバケットごとにバッチ署名（createSignedUrls）で解決
 * - urls は JSON.stringify で内容比較し、配列の参照が変わっても再解決しない
 */
export function useSignedImageUrls(urls: string[]): Record<string, string> {
  const [resolved, setResolved] = useState<Record<string, string>>({});

  // 呼び出し側で配列リテラルを渡しても無限ループしないよう、内容で依存を安定化
  const urlsKey = JSON.stringify(urls);
  const stableUrls = useMemo(() => JSON.parse(urlsKey) as string[], [urlsKey]);

  // パススルー分は同期的に解決（レンダリング初回から表示できる）
  const passthrough = useMemo(() => {
    const map: Record<string, string> = {};
    for (const url of stableUrls) {
      if (!parseStorageUrl(url)) map[url] = url;
    }
    return map;
  }, [stableUrls]);

  useEffect(() => {
    const signable = stableUrls.filter((url) => parseStorageUrl(url) !== null);
    if (signable.length === 0) return;
    let cancelled = false;
    resolveImageUrls(supabase, signable).then((map) => {
      if (!cancelled) {
        setResolved((prev) => ({ ...prev, ...map }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [stableUrls]);

  return useMemo(
    () => ({ ...passthrough, ...resolved }),
    [passthrough, resolved]
  );
}
