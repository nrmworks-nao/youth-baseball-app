import type { TeamPinnedProduct, VisibleTeamPinnedProduct } from "@/types";

/**
 * おすすめ欄・ホームのお知らせに表示できるピン留めか
 *
 * - 商品が取得できない（RLS で見えない・削除済み）ものは除外する
 * - 非公開（is_active = false）の商品は、サイト管理者が読める場合でも除外する
 *
 * ピン留めのデータ自体は削除しないため、商品を再公開すれば元どおり表示される。
 */
export function isVisiblePinnedProduct(pin: TeamPinnedProduct): pin is VisibleTeamPinnedProduct {
  return pin.product != null && pin.product.is_active === true;
}

/** 表示できるピン留めだけに絞り込む（並び順は保つ） */
export function filterVisiblePinnedProducts(pins: TeamPinnedProduct[]): VisibleTeamPinnedProduct[] {
  return pins.filter(isVisiblePinnedProduct);
}
