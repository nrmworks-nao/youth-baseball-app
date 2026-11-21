"use client";

import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/lib/supabase/client";
import {
  parseStorageUrl,
  signImageUrls,
  SIGNED_URL_EXPIRES_IN,
} from "@/lib/supabase/storage";
import { createBatchedImageUrlsResolver } from "@/lib/supabase/signed-url-batch";
import {
  createCachedImageUrlsResolver,
  type SignImageUrlsResult,
} from "@/lib/supabase/signed-url-cache";
import { toAvatarCacheKey } from "@/lib/supabase/shared-signed-urls";
import { signAvatarUrlsViaApi } from "@/lib/supabase/shared-avatar-urls";
import { avatarThumbnailCache } from "@/lib/utils/image-object-url-cache";

/**
 * 署名URLのキャッシュの再利用をやめる、有効期限までの残り時間（ミリ秒）。
 * 残りがこれを切った署名URLは使わず、新しく署名し直す
 */
const SIGNED_URL_REUSE_MARGIN_MS = 10 * 60 * 1000;

/**
 * 表示中の署名URLを確認し直す間隔（ミリ秒。SIGNED_URL_REUSE_MARGIN_MS より短くする）。
 * キャッシュが使える間は問い合わせずに同じ URL が返り、有効期限の手前（残り 10 分未満）になったら
 * 新しい署名URLに差し替わるため、表示中の写真が 403 になる前に必ず更新される
 */
const SIGNED_URL_RECHECK_MS = 5 * 60 * 1000;

/**
 * 保存済み URL を署名する。avatars は全員で共有する署名URL（/api/storage/avatar-urls。サーバーが画像ごとに
 * 1 つだけ発行し、再利用期間も決める。ADR-0107）、albums / scorebooks / receipts はこのブラウザで createSignedUrls
 */
async function signStoredImageUrls(urls: string[]): Promise<SignImageUrlsResult> {
  const avatarUrls = urls.filter((url) => toAvatarCacheKey(url) !== null);
  const otherUrls = urls.filter((url) => toAvatarCacheKey(url) === null);
  const [avatars, others] = await Promise.all([
    avatarUrls.length > 0 ? signAvatarUrlsViaApi(avatarUrls) : null,
    otherUrls.length > 0 ? signImageUrls(supabase, otherUrls) : null,
  ]);
  return {
    resolved: { ...others?.resolved, ...avatars?.resolved },
    missing: [...(others?.missing ?? []), ...(avatars?.missing ?? [])],
    reuseForMs: { ...avatars?.reuseForMs },
  };
}

/**
 * 署名URLのキャッシュ（同じ画像には有効期限の手前まで同じ URL を使い、
 * ブラウザ・画像最適化のキャッシュを効かせて Storage への画像の取得を減らす）。
 * 対象は署名するバケットすべて（avatars は差し替えのたびに ?t= が変わり、albums / scorebooks は
 * アップロードごとに別のパスになるため、同じキーで古い画像を返すことはない）。
 * avatars はサーバーが返した再利用期間（共有の署名URLを作り直す 2 時間前まで）だけ同じ URL を使う
 */
const cachedResolveImageUrls = createCachedImageUrlsResolver(signStoredImageUrls, {
  isCacheable: (url) => parseStorageUrl(url) !== null,
  lifetimeMs: SIGNED_URL_EXPIRES_IN * 1000,
  reuseMarginMs: SIGNED_URL_REUSE_MARGIN_MS,
});

/** ログアウト・別ユーザーでのログインで署名URLとサムネイルの画像のキャッシュを消す（ブラウザで初めて解決するときに購読する） */
let isSubscribedToAuthChanges = false;
function clearCacheOnUserChange() {
  if (isSubscribedToAuthChanges) return;
  isSubscribedToAuthChanges = true;
  let currentUserId: string | null | undefined;
  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null;
    if (currentUserId !== undefined && currentUserId !== userId) {
      cachedResolveImageUrls.clear();
      // 取得済みのサムネイルの画像（blob URL）も捨てる
      avatarThumbnailCache.clear();
    }
    currentUserId = userId;
  });
}

/**
 * 署名URLの解決（同じ描画で発生した要求を 1 回の createSignedUrls にまとめる。キャッシュ済みの分は問い合わせない）。
 * 行ごとのコンポーネント（参加者リストの PlayerAvatar など）が人数分の問い合わせをしないようにする
 */
const batchedResolveImageUrls = createBatchedImageUrlsResolver(cachedResolveImageUrls);
const resolveImageUrlsBatched = (urls: string[]) => {
  clearCacheOnUserChange();
  return batchedResolveImageUrls(urls);
};

/**
 * 保存済みの画像 URL 1 つを表示用 URL に解決する（フックを使わない処理用。カード写真の取り込みなど）。
 * 署名する対象はフックと同じキャッシュ・まとめ方で解決し、対象外はそのまま返す。解決できなければ null
 */
export async function resolveSignedImageUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (!parseStorageUrl(url)) return url;
  const map = await resolveImageUrlsBatched([url]);
  return map[url] ?? null;
}

/**
 * 保存済みの画像 URL 文字列を表示用 URL に解決するフック。
 * - 対象バケット（albums / avatars / scorebooks / receipts）の URL は署名URLへ非同期解決
 *   （同じ描画の他の要求とまとめて 1 回の createSignedUrls で解決する）
 * - 対象外バケット・外部URLは同期的にそのまま返す（パススルー。タイマー不要）
 * - 解決中・解決失敗時は null を返す（呼び出し側でプレースホルダー表示）
 * - SIGNED_URL_RECHECK_MS ごとに解決し直す（キャッシュが使える間は同じ URL。失効の手前で新しい URL になる）。
 *   タブが非表示の間は解決し直さず、タブ復帰時に経過時間を確認して解決し直す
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
            // （null に戻さないためスケルトンには戻らない。同じ URL なら再描画しない）
            setSignedState((prev) =>
              prev && prev.url === url && prev.signed === signed ? prev : { url, signed }
            );
            // 失効の手前で新しい署名URLに差し替わるよう、定期的に解決し直す
            timer = setTimeout(recheck, SIGNED_URL_RECHECK_MS);
          }
        })
        .catch(() => {
          // 失敗時は現在の表示を維持（タブ復帰時に再解決を試みる）
        });
    };

    // タブが非表示の間は解決し直さない（タブ復帰時に解決する）
    const recheck = () => {
      timer = undefined;
      if (document.visibilityState === "hidden") return;
      resolve();
    };

    // バックグラウンドタブでは setTimeout が遅延・停止することがあるため、
    // タブ復帰時に前回解決からの経過時間を確認し、確認の間隔を過ぎていれば即再解決する
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastResolvedAt > SIGNED_URL_RECHECK_MS) {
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
 * - SIGNED_URL_RECHECK_MS ごとに解決し直す（キャッシュが使える間は同じ URL。失効の手前で新しい URL になる）。
 *   タブが非表示の間は解決し直さず、タブ復帰時に経過時間を確認して解決し直す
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
          // （キーを消さないため再解決中もスケルトンには戻らない。すべて同じ URL なら再描画しない）
          setResolved((prev) =>
            Object.entries(map).every(([key, value]) => prev[key] === value) ? prev : { ...prev, ...map }
          );
          // 失効の手前で新しい署名URLに差し替わるよう、定期的に解決し直す
          timer = setTimeout(recheck, SIGNED_URL_RECHECK_MS);
        })
        .catch(() => {
          // 失敗時は現在の表示を維持（タブ復帰時に再解決を試みる）
        });
    };

    // タブが非表示の間は解決し直さない（タブ復帰時に解決する）
    const recheck = () => {
      timer = undefined;
      if (document.visibilityState === "hidden") return;
      resolve();
    };

    // バックグラウンドタブでは setTimeout が遅延・停止することがあるため、
    // タブ復帰時に前回解決からの経過時間を確認し、確認の間隔を過ぎていれば即再解決する
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastResolvedAt > SIGNED_URL_RECHECK_MS) {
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
