/**
 * アフィリエイト HTML（楽天の商品リンクなど）の判定とサニタイズ
 *
 * 購入リンク（shop_product_links.url）には URL のほかに、楽天アフィリエイトが生成する
 * HTML ソース（<table> / <a> / <img> で組まれた商品ウィジェット）をそのまま保存している。
 * 表示時は必ず本モジュールでサニタイズしてから dangerouslySetInnerHTML に渡す（XSS 対策）。
 */

import DOMPurify from "dompurify";

/** 購入リンクの値が HTML ソースか（URL ではなくタグで始まる） */
export function isHtmlLink(value: string): boolean {
  return value.trimStart().startsWith("<");
}

/**
 * アフィリエイト HTML をサニタイズして返す（ブラウザ専用。SSR では空文字）
 *
 * - script / iframe / イベント属性などは DOMPurify の既定で除去される
 * - リンクは必ず別タブで開く（PWA ではアプリ内の画面遷移になって戻れなくなるため）。
 *   DOMPurify は既定で target 属性を落とすので許可したうえで、全リンクに
 *   target="_blank" と rel="noopener noreferrer" を付与する（既存の nofollow / sponsored は残す）
 */
export function sanitizeAffiliateHtml(html: string): string {
  if (typeof window === "undefined") return "";

  const fragment = DOMPurify.sanitize(html, {
    ADD_ATTR: ["target"],
    RETURN_DOM_FRAGMENT: true,
  });

  fragment.querySelectorAll("a").forEach((anchor) => {
    anchor.setAttribute("target", "_blank");
    const rel = new Set(
      (anchor.getAttribute("rel") ?? "")
        .split(/\s+/)
        .filter((token) => token.length > 0)
    );
    rel.add("noopener");
    rel.add("noreferrer");
    anchor.setAttribute("rel", Array.from(rel).join(" "));
  });

  const container = document.createElement("div");
  container.appendChild(fragment);
  return container.innerHTML;
}
