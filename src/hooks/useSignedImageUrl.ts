"use client";

import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/lib/supabase/client";
import {
  parseStorageUrl,
  resolveImageUrls,
  SIGNED_URL_EXPIRES_IN,
} from "@/lib/supabase/storage";
import { createBatchedImageUrlsResolver } from "@/lib/supabase/signed-url-batch";

/**
 * 署名URLを失効前に再署名するまでの時間（ミリ秒）。
 * 有効期限の 0.9 倍経過時点で再解決し、長時間開いたままのページで
 * 画像が 403 になるのを防ぐ。再解決中も直前の署名URLを表示し続ける。
 */
const SIGNED_URL_REFRESH_MS = SIGNED_URL_EXPIRES_IN * 1000 * 0.9;

/**
 * 署名URLの解決（同じ描画で発生した要求を 1 回の createSignedUrls にまとめる）。
 * 行ごとのコンポーネント（参加者リストの PlayerAvatar など）が人数分の問い合わせをしないようにする
 */
const resolveImageUrlsBatched = createBatchedImageUrlsResolver((urls) =>
  resolveImageUrls(supabase, urls)
);

/**
 * 保存済みの画像 URL 文字列を表示用 URL に解決するフック。
 * - 対象バケット（albums / avatars / scorebooks）の URL は署名URLへ非同期解決
 *   （同じ描画の他の要求とまとめて 1 回の createSignedUrls で解決する）
 * - 対象外バケット・外部URLは同期的にそのまま返す（パススルー。タイマー不要）
 * - 解決中・解決失敗時は null を返す（呼び出し側でプレースホルダー表示）
 * - 失効前（0.9×期限）に自動で再署名し、タブ復帰時にも経過時間を確認して再解決する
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastResolvedAt = 0;

    const resolve = () => {
      resolveImageUrlsBatched([url])
        .then((map) => {
          if (cancelled) return;
          const signed = map[url];
          if (signed) {
            lastResolvedAt = Date.now();
            // 再解決時は直前の署名URLを新しいものへ差し替えるだけ
            // （null に戻さないためスケルトンには戻らない）
            setSignedState({ url, signed });
            // 失効前に自動で再署名する
            timer = setTimeout(resolve, SIGNED_URL_REFRESH_MS);
          }
        })
        .catch(() => {
          // 失敗時は現在の表示を維持（タブ復帰時に再解決を試みる）
        });
    };

    // バックグラウンドタブでは setTimeout が遅延・停止することがあるため、
    // タブ復帰時に前回解決からの経過時間を確認し、失効間際なら即再解決する
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastResolvedAt > SIGNED_URL_REFRESH_MS) {
        if (timer) clearTimeout(timer);
        resolve();
      }
    };

    resolve();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [url]);

  if (!url) return null;
  if (!parseStorageUrl(url)) return url; // パススルー（同期）
  return signedState && signedState.url === url ? signedState.signed : null;
}

/**
 * 複数の保存済み画像 URL を表示用 URL に一括解決するフック。
 * 戻り値は 元URL → 表示用URL のマップ（未解決・解決失敗分はキーなし）。
 * - パススルー対象（対象外バケット・外部URL）は同期的にマップへ含める（タイマー不要）
 * - 署名対象はバケットごとにバッチ署名（createSignedUrls）で解決（同じ描画の他の要求ともまとめる）
 * - urls は JSON.stringify で内容比較し、配列の参照が変わっても再解決しない
 * - 失効前（0.9×期限）に自動で再署名し、タブ復帰時にも経過時間を確認して再解決する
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastResolvedAt = 0;

    const resolve = () => {
      resolveImageUrlsBatched(signable)
        .then((map) => {
          if (cancelled) return;
          lastResolvedAt = Date.now();
          // 既存キーを新しい署名URLで上書きマージする
          // （キーを消さないため再解決中もスケルトンには戻らない）
          setResolved((prev) => ({ ...prev, ...map }));
          // 失効前に自動で再署名する
          timer = setTimeout(resolve, SIGNED_URL_REFRESH_MS);
        })
        .catch(() => {
          // 失敗時は現在の表示を維持（タブ復帰時に再解決を試みる）
        });
    };

    // バックグラウンドタブでは setTimeout が遅延・停止することがあるため、
    // タブ復帰時に前回解決からの経過時間を確認し、失効間際なら即再解決する
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastResolvedAt > SIGNED_URL_REFRESH_MS) {
        if (timer) clearTimeout(timer);
        resolve();
      }
    };

    resolve();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [stableUrls]);

  return useMemo(
    () => ({ ...passthrough, ...resolved }),
    [passthrough, resolved]
  );
}
