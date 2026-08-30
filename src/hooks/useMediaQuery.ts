"use client";
import { useEffect, useState } from "react";

/**
 * メディアクエリの一致状態を返す（SSR / 初回レンダーでは false）
 * レイアウト分岐に使うため、初回は必ずモバイル側（false）で描画し、
 * マウント後に matchMedia の結果で更新する。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** Tailwind v4 のブレークポイントと同じ rem 単位で定義する（px にすると root font-size 変更時に CSS とズレる） */
export const LG_MEDIA_QUERY = "(min-width: 64rem)";
export const XL_MEDIA_QUERY = "(min-width: 80rem)";

/** Tailwind の lg ブレークポイント（64rem = 1024px）以上かどうか */
export function useIsDesktop(): boolean {
  return useMediaQuery(LG_MEDIA_QUERY);
}

/** Tailwind の xl ブレークポイント（80rem = 1280px）以上かどうか */
export function useIsWideDesktop(): boolean {
  return useMediaQuery(XL_MEDIA_QUERY);
}
