"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getShopProduct, getTeamPinForProduct, pinProduct, unpinProduct } from "@/lib/supabase/queries/shop";
import { sendNotification } from "@/lib/notifications/send";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { isHtmlLink } from "@/lib/utils/affiliate-html";
import { resolveProductImage, type ProductImageSource } from "@/lib/utils/shop-product-image";
import { getAffiliateDescription } from "@/lib/constants/affiliate";
import { AffiliateHtmlBlock } from "@/components/features/shop/affiliate-html-block";
import { supabase } from "@/lib/supabase/client";
import type { ShopProduct, TeamPinnedProduct } from "@/types";

import { Textarea } from "@/components/ui/textarea";
import { ExternalLink, X } from "lucide-react";

const STORE_COLORS: Record<string, string> = {
  Amazon: "bg-orange-500 hover:bg-orange-600",
  "楽天市場": "bg-red-600 hover:bg-red-700",
  "Yahoo!ショッピング": "bg-red-500 hover:bg-red-600",
};

export default function ProductDetailPage() {
  const params = useParams();
  const productId = params.productId as string;
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canPinProduct } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);

  const [product, setProduct] = useState<ShopProduct | null>(null);
  const [pinnedData, setPinnedData] = useState<TeamPinnedProduct | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ライトボックス
  const [lightboxImage, setLightboxImage] = useState<ProductImageSource | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Escキーでライトボックスを閉じる
  useEffect(() => {
    if (!lightboxImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxImage(null);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [lightboxImage]);

  // ライトボックス表示時に閉じるボタンへフォーカス移動
  useEffect(() => {
    if (lightboxImage && closeButtonRef.current) {
      closeButtonRef.current.focus();
    }
  }, [lightboxImage]);

  // おすすめコメント追加フォーム
  const [showPinForm, setShowPinForm] = useState(false);
  const [pinComment, setPinComment] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // 見つからない（削除済み・非公開で見えない）場合は null → 「商品が見つかりません」を表示
      const prod = await getShopProduct(productId);
      setProduct(prod);

      if (currentTeam && prod) {
        const thisPin = await getTeamPinForProduct(currentTeam.id, productId);
        setPinnedData(thisPin);
      } else {
        setPinnedData(null);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [productId, currentTeam]);

  useEffect(() => {
    if (!teamLoading) {
      fetchData();
    }
  }, [teamLoading, fetchData]);

  const handlePin = async () => {
    if (!currentTeam || !pinComment.trim()) return;
    setIsSaving(true);
    const commentText = pinComment.trim();
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await pinProduct({
        team_id: currentTeam.id,
        product_id: productId,
        comment: commentText,
        pinned_by: user.id,
      });
      setPinComment("");
      setShowPinForm(false);
      await fetchData();
      void sendNotification({
        team_id: currentTeam.id,
        notification_type: "shop",
        title: `おすすめ商品: ${product?.name ?? ""}`,
        message_body: commentText.slice(0, 100),
        link: `/shop/${productId}`,
        meta: {
          author_name: user.user_metadata?.display_name ?? "",
          product_name: product?.name ?? "",
          comment: commentText.slice(0, 50),
        },
      });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleUnpin = async () => {
    if (!currentTeam || !pinnedData) return;
    try {
      await unpinProduct(currentTeam.id, productId);
      setPinnedData(null);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  if (teamLoading || isLoading) {
    return <Loading text="商品情報を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  if (!product) {
    return <ErrorDisplay title="商品が見つかりません" message="商品が存在しないか削除された可能性があります。" />;
  }

  const images = product.images ?? [];
  const links = product.links ?? [];
  // メイン画像: アップロード画像 → HTML リンク内の画像 → なし（一覧のサムネイルと同じ優先順位）
  const mainImage = resolveProductImage(product);
  const categoryName = product.shop_categories?.name;
  const pinnerName = pinnedData?.pinner?.display_name ?? "メンバー";

  return (
    <div className="flex flex-col w-full max-w-full overflow-hidden">
      {/* ライトボックス */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="商品画像の拡大表示"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
          onClick={() => setLightboxImage(null)}
        >
          <button
            ref={closeButtonRef}
            onClick={() => setLightboxImage(null)}
            aria-label="閉じる"
            className="absolute top-4 right-4 p-2 text-white"
          >
            <X className="h-8 w-8" />
          </button>
          <Image
            src={lightboxImage.url}
            alt={product.name}
            width={1200}
            height={900}
            unoptimized={lightboxImage.isExternal}
            className="max-w-[90vw] max-h-[80vh] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link href="/shop" className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2 -ml-2 text-gray-400">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        </Link>
        <h2 className="text-base font-bold text-gray-900">商品詳細</h2>
      </div>

      <div className="space-y-4 px-4 py-4">
        {/* メイン画像 */}
        {mainImage && (
          <button
            type="button"
            onClick={() => setLightboxImage(mainImage)}
            aria-label="商品画像を拡大表示"
            className="flex h-56 w-full items-center justify-center overflow-hidden rounded-lg bg-gray-100"
          >
            <Image
              src={mainImage.url}
              alt={product.name}
              width={640}
              height={640}
              unoptimized={mainImage.isExternal}
              className="h-full w-full object-contain"
            />
          </button>
        )}

        {/* 商品情報 */}
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            {categoryName && <Badge variant="default">{categoryName}</Badge>}
            {product.is_team_supply && (
              <span className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium bg-orange-50 text-orange-600 border border-orange-200">
                <span aria-hidden="true">🔄</span> チーム備品
              </span>
            )}
          </div>
          <h1 className="mt-2 text-lg font-bold text-gray-900 break-words">{product.name}</h1>
          <p className="text-sm text-gray-500">{product.brand}</p>
          {product.price_min != null && (
            <p className="mt-1 text-base sm:text-lg font-bold text-green-700">
              ¥{product.price_min.toLocaleString()}
              {product.price_max != null && ` 〜 ¥${product.price_max.toLocaleString()}`}
            </p>
          )}
        </div>

        {/* 説明 */}
        {product.description && (
          <Card>
            <CardContent className="py-3">
              <p className="text-sm text-gray-700 break-words">{product.description}</p>
            </CardContent>
          </Card>
        )}

        {/* チームおすすめコメント */}
        {pinnedData && (
          <Card className="border-l-4 border-l-green-500 bg-green-50">
            <CardContent className="py-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 text-xs font-medium text-green-700">
                  <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                  </svg>
                  チームおすすめ
                </div>
                {canPinProduct() && (
                  <Button onClick={handleUnpin} variant="ghost" size="sm" className="text-red-500 hover:text-red-600 hover:bg-red-50 px-2 py-1 text-xs h-auto">
                    削除
                  </Button>
                )}
              </div>
              <p className="mt-2 text-sm text-gray-700">
                &ldquo;{pinnedData.comment}&rdquo;
              </p>
              <p className="mt-1 text-xs text-gray-500">
                — {pinnerName}
              </p>
            </CardContent>
          </Card>
        )}

        {/* おすすめコメント追加 */}
        {canPinProduct() && !pinnedData && (
          <>
            {!showPinForm ? (
              <Button variant="outline" className="w-full" onClick={() => setShowPinForm(true)}>
                おすすめコメントを追加
              </Button>
            ) : (
              <Card className="p-4">
                <h3 className="mb-2 text-sm font-medium text-gray-900">おすすめコメント</h3>
                <Textarea
                  label=""
                  value={pinComment}
                  onChange={(e) => setPinComment(e.target.value)}
                  placeholder="おすすめポイントを入力..."
                />
                <div className="mt-2 flex gap-2">
                  <Button onClick={handlePin} disabled={!pinComment.trim() || isSaving} className="flex-1">
                    {isSaving ? "保存中..." : "追加"}
                  </Button>
                  <Button variant="outline" onClick={() => setShowPinForm(false)} className="flex-1">
                    キャンセル
                  </Button>
                </div>
              </Card>
            )}
          </>
        )}

        {/* 購入ボタン */}
        {links.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-gray-500 mb-2">
              ※ アフィリエイト広告です。{getAffiliateDescription(currentTeam?.id, "short")}
            </p>
            <h3 className="text-sm font-medium text-gray-900">購入する</h3>
            {links.map((link) =>
              isHtmlLink(link.url) ? (
                // 楽天アフィリエイトなどの HTML ウィジェット（固定幅）を画面幅に収めて表示
                <AffiliateHtmlBlock key={link.id} html={link.url} className="w-full" />
              ) : (
                <a
                  key={link.id}
                  href={/^https?:\/\//i.test(link.url) ? link.url : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block"
                >
                  <Button
                    className={`w-full text-white ${STORE_COLORS[link.store_name] ?? "bg-gray-600 hover:bg-gray-700"}`}
                    size="lg"
                  >
                    <span className="flex items-center justify-between w-full">
                      <span className="flex items-center gap-1.5">
                        {link.store_name}で購入
                        <ExternalLink className="h-4 w-4" />
                      </span>
                      {link.price != null && <span className="font-bold">¥{link.price.toLocaleString()}</span>}
                    </span>
                  </Button>
                </a>
              )
            )}
          </div>
        )}

        {/* 商品画像 */}
        {images.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-gray-900">商品画像</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {images.map((img) => (
                img.image_url && (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setLightboxImage({ url: img.image_url!, isExternal: false })}
                    className="cursor-pointer"
                  >
                    <Image
                      src={img.image_url!}
                      alt={product.name}
                      width={80}
                      height={80}
                      className="h-20 w-20 sm:h-24 sm:w-24 rounded-lg object-cover"
                    />
                  </button>
                )
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
