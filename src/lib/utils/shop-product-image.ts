/**
 * 商品の代表画像の決定（商品一覧のサムネイル・商品詳細のメイン画像で共通）
 */

import type { ShopProduct } from "@/types";
import { extractFirstImageUrl, isHtmlLink } from "@/lib/utils/affiliate-html";

export interface ProductImageSource {
  url: string;
  /**
   * 購入リンクの HTML から抽出した外部サイトの画像か。
   * 外部サイトは next.config の remotePatterns に含まれないため、next/image では unoptimized で表示する
   */
  isExternal: boolean;
}

/**
 * 商品の代表画像を決める
 *
 * 優先順位:
 * 1. アップロード画像（shop_product_images の先頭）
 * 2. 購入リンクの HTML（楽天アフィリエイト等）に含まれる最初の <img>
 * 3. なし（呼び出し側でプレースホルダーを表示）
 */
export function resolveProductImage(
  product: Pick<ShopProduct, "images" | "links"> | null | undefined
): ProductImageSource | null {
  if (!product) return null;

  const uploaded = product.images?.[0]?.image_url;
  if (uploaded) return { url: uploaded, isExternal: false };

  for (const link of product.links ?? []) {
    if (!isHtmlLink(link.url)) continue;
    const extracted = extractFirstImageUrl(link.url);
    if (extracted) return { url: extracted, isExternal: true };
  }

  return null;
}
