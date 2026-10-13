"use client";

import { createContext, useContext } from "react";

/**
 * 連絡（posts）の未読件数。(main) のレイアウトが取得・60 秒ごとに更新し（下部タブのバッジ）、
 * ページ（ホームの「最新の連絡」）は同じ値を使う。ページを開くたびに同じ件数を問い合わせ直さないため。
 */
export const UnreadPostCountContext = createContext(0);

export function useUnreadPostCount(): number {
  return useContext(UnreadPostCountContext);
}
