"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { useSiteAdmin } from "@/hooks/useSiteAdmin";
import {
  getAllShopProducts,
  getShopCategories,
  createShopProduct,
  updateShopProduct,
  deleteShopProduct,
  createShopCategory,
  updateShopCategory,
  deleteShopCategory,
  getProductLinks,
  upsertProductLinks,
  getProductImages,
  uploadProductImage,
  deleteProductImage,
} from "@/lib/supabase/queries/shop";
import {
  getProductRequests,
  updateProductRequestStatus,
} from "@/lib/supabase/queries/product-requests";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { isHtmlLink } from "@/lib/utils/affiliate-html";
import { isHttpsUrl } from "@/lib/utils/url";
import { formatJstDateLong, formatJstTime } from "@/lib/utils/datetime";
import { AffiliateHtmlBlock } from "@/components/features/shop/affiliate-html-block";
import type {
  ProductRequest,
  ProductRequestStatus,
  ShopCategory,
  ShopProduct,
  ShopProductImage,
} from "@/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Tab = "products" | "categories" | "requests";
type LinkMode = "url" | "html";
type ProductLinkForm = { store_name: string; url: string; mode: LinkMode };

const EC_SITE_OPTIONS = ["Amazon", "楽天市場", "Yahoo!ショッピング", "その他"] as const;

/** 商品リクエストのステータス表示 */
const REQUEST_STATUS_CONFIG: Record<
  ProductRequestStatus,
  { label: string; variant: "warning" | "primary" | "default" }
> = {
  pending: { label: "未対応", variant: "warning" },
  approved: { label: "承認", variant: "primary" },
  rejected: { label: "却下", variant: "default" },
};

function formatRequestedAt(value: string) {
  return `${formatJstDateLong(value)} ${formatJstTime(value)}`;
}

/** 商品画像として受け付ける形式（next/image で表示するため HEIC は不可） */
const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function AdminShopPage() {
  const router = useRouter();
  // currentTeam は商品リクエスト（チーム単位）の取得にだけ使う。商品管理の可否はチームに依存しない
  const { currentTeam, isLoading: teamLoading } = useCurrentTeam();
  // 商品管理はサイト管理者（platform_admins）のみ。チーム管理者（team_members.is_admin）ではない
  const { isSiteAdmin, isLoading: siteAdminLoading } = useSiteAdmin();

  const [tab, setTab] = useState<Tab>("products");
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [categories, setCategories] = useState<ShopCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 商品リクエスト（チーム単位）
  const [requests, setRequests] = useState<ProductRequest[]>([]);
  // リクエスト一覧の取得失敗（商品・カテゴリタブを巻き込まないよう、リクエストタブ内だけに表示）
  const [requestsLoadError, setRequestsLoadError] = useState<string | null>(null);
  // 承認・却下の処理中 ID（連打防止）
  const [updatingRequestId, setUpdatingRequestId] = useState<string | null>(null);
  const [requestActionError, setRequestActionError] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  // 商品フォーム
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productName, setProductName] = useState("");
  const [productBrand, setProductBrand] = useState("");
  const [productCategory, setProductCategory] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [productLinkForms, setProductLinkForms] = useState<ProductLinkForm[]>([]);
  const [isTeamSupply, setIsTeamSupply] = useState(false);
  const [existingImages, setExistingImages] = useState<ShopProductImage[]>([]);
  const [newImageFiles, setNewImageFiles] = useState<File[]>([]);
  // 画像選択時の形式エラー（error はページ全体の表示を差し替えるため別管理）
  const [imageSelectError, setImageSelectError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // 商品の保存失敗（フォーム内に表示。全画面エラーにすると入力内容が失われる）
  const [saveError, setSaveError] = useState<string | null>(null);

  // 編集中の商品IDを追跡（非同期fetch結果が古い場合に上書きを防ぐ）
  const editSessionRef = useRef<string | null>(null);

  // カテゴリフォーム
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [categorySlug, setCategorySlug] = useState("");

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setRequestsLoadError(null);
    // リクエスト一覧の取得は失敗しても reject しない（product_requests 未作成の環境などで
    // 商品・カテゴリの管理まで使えなくならないよう、エラーはリクエストタブ内に閉じ込める）
    const requestsPromise: Promise<{ data: ProductRequest[]; error: string | null }> =
      currentTeam
        ? getProductRequests(currentTeam.id).then(
            (data) => ({ data, error: null }),
            (err: unknown) => ({ data: [], error: getErrorMessage(err) })
          )
        : Promise.resolve({ data: [], error: null });
    try {
      const [prods, cats, reqResult] = await Promise.all([
        getAllShopProducts(),
        getShopCategories(),
        requestsPromise,
      ]);
      setProducts(prods);
      setCategories(cats);
      setRequests(reqResult.data);
      setRequestsLoadError(reqResult.error);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  const handleUpdateRequestStatus = async (
    requestId: string,
    status: Exclude<ProductRequestStatus, "pending">
  ) => {
    if (updatingRequestId) return;
    setUpdatingRequestId(requestId);
    setRequestActionError(null);
    try {
      await updateProductRequestStatus(requestId, status);
      setRequests((prev) => prev.map((r) => (r.id === requestId ? { ...r, status } : r)));
    } catch (err) {
      setRequestActionError(getErrorMessage(err));
    } finally {
      setUpdatingRequestId(null);
    }
  };

  useEffect(() => {
    // 判定中はリダイレクトもデータ取得もしない
    if (siteAdminLoading) return;
    if (!isSiteAdmin) {
      router.replace("/shop");
      return;
    }
    // 商品リクエストがチーム単位のため、所属チームの確定を待ってから取得する
    // （サイト管理者かどうかの判定には使わない。所属なしでも isLoading は false になる）
    if (teamLoading) return;
    fetchData();
  }, [siteAdminLoading, isSiteAdmin, teamLoading, fetchData, router]);

  const resetProductForm = () => {
    setProductName("");
    setProductBrand("");
    setProductCategory("");
    setProductDescription("");
    setPriceMin("");
    setPriceMax("");
    setProductLinkForms([]);
    setIsTeamSupply(false);
    setExistingImages([]);
    setNewImageFiles([]);
    setImageSelectError(null);
    setSaveError(null);
    setEditingProductId(null);
    editSessionRef.current = null;
  };

  const handleSaveProduct = async () => {
    if (!productName.trim()) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const data = {
        name: productName.trim(),
        brand: productBrand.trim() || undefined,
        category_id: productCategory || undefined,
        description: productDescription.trim() || undefined,
        price_min: priceMin ? Number(priceMin) : undefined,
        price_max: priceMax ? Number(priceMax) : undefined,
        is_team_supply: isTeamSupply,
      };

      const validLinks = productLinkForms
        .filter((l: ProductLinkForm) => l.mode === "html" ? l.url.trim() : l.store_name && l.url.trim())
        .map((l) => ({
          store_name: l.mode === "html" ? "楽天市場（HTML）" : l.store_name,
          url: l.url.trim(),
        }));

      let productId: string;
      if (editingProductId) {
        await updateShopProduct(editingProductId, data);
        await upsertProductLinks(editingProductId, validLinks);
        productId = editingProductId;
      } else {
        const newProduct = await createShopProduct(data);
        if (validLinks.length > 0) {
          await upsertProductLinks(newProduct.id, validLinks);
        }
        productId = newProduct.id;
      }

      // 新規画像をアップロード
      if (newImageFiles.length > 0) {
        const totalImages = existingImages.length + newImageFiles.length;
        if (totalImages > 5) {
          throw new Error("画像は最大5枚までです");
        }
        for (const file of newImageFiles) {
          await uploadProductImage(productId, file);
        }
      }

      resetProductForm();
      setShowProductForm(false);
      await fetchData();
    } catch (err) {
      // 保存に失敗してもフォームは開いたまま、入力内容を保持してエラーを表示する
      setSaveError(getErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteProduct = (id: string) => {
    setConfirmDialog({
      open: true,
      message: "この商品を削除しますか？",
      onConfirm: async () => {
        try {
          await deleteShopProduct(id);
          await fetchData();
        } catch (err) {
          setError(getErrorMessage(err));
        }
      },
    });
  };

  const handleEditProduct = async (product: ShopProduct) => {
    resetProductForm();
    const sessionId = product.id;
    editSessionRef.current = sessionId;
    setEditingProductId(product.id);
    setProductName(product.name);
    setProductBrand(product.brand ?? "");
    setProductCategory(product.category_id ?? "");
    setProductDescription(product.description ?? "");
    setPriceMin(product.price_min?.toString() ?? "");
    setPriceMax(product.price_max?.toString() ?? "");
    setIsTeamSupply(product.is_team_supply ?? false);
    setShowProductForm(true);
    try {
      const [links, images] = await Promise.all([
        getProductLinks(product.id),
        getProductImages(product.id),
      ]);
      // 非同期fetch中に別の商品の編集が開始された場合、古い結果を無視
      if (editSessionRef.current !== sessionId) return;
      setProductLinkForms(links.map((l) => ({
        store_name: l.store_name,
        url: l.url,
        mode: (isHtmlLink(l.url) ? "html" : "url") as LinkMode,
      })));
      setExistingImages(images);
    } catch {
      if (editSessionRef.current !== sessionId) return;
      setProductLinkForms([]);
      setExistingImages([]);
    }
  };

  const handleDeleteImage = async (image: ShopProductImage) => {
    try {
      await deleteProductImage(image.id, image.image_url);
      setExistingImages((prev) => prev.filter((img) => img.id !== image.id));
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const selectedFiles = Array.from(files);
    // カメラ起動のため accept="image/*" としており対応外の形式も選択され得る
    const validFiles = selectedFiles.filter((f) =>
      PRODUCT_IMAGE_TYPES.includes(f.type)
    );
    setImageSelectError(
      validFiles.length < selectedFiles.length
        ? "JPEG / PNG / WebP形式の画像を選択してください"
        : null
    );
    const totalAllowed = 5 - existingImages.length;
    const selected = validFiles.slice(0, totalAllowed);
    setNewImageFiles(selected);
  };

  const handleToggleActive = async (product: ShopProduct) => {
    try {
      await updateShopProduct(product.id, { is_active: !product.is_active });
      await fetchData();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleSaveCategory = async () => {
    if (!categoryName.trim() || !categorySlug.trim()) return;
    setIsSaving(true);
    try {
      if (editingCategoryId) {
        await updateShopCategory(editingCategoryId, { name: categoryName.trim() });
      } else {
        await createShopCategory({ name: categoryName.trim(), slug: categorySlug.trim() });
      }
      setCategoryName("");
      setCategorySlug("");
      setEditingCategoryId(null);
      setShowCategoryForm(false);
      await fetchData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCategory = (id: string) => {
    setConfirmDialog({
      open: true,
      message: "このカテゴリを削除しますか？",
      onConfirm: async () => {
        try {
          await deleteShopCategory(id);
          await fetchData();
        } catch (err) {
          setError(getErrorMessage(err));
        }
      },
    });
  };

  const pendingRequestCount = requests.filter((r) => r.status === "pending").length;

  // 非サイト管理者はリダイレクトされるまで何も表示しない（fetchData も呼ばれないため isLoading は true のまま）
  if (siteAdminLoading || !isSiteAdmin || teamLoading || isLoading) {
    return <Loading text="商品管理を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  return (
    <div className="flex flex-col w-full max-w-full overflow-hidden">
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link href="/shop" className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2 -ml-2 text-gray-400">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        </Link>
        <h2 className="text-base font-bold text-gray-900">商品管理</h2>
      </div>

      {/* タブ */}
      <div className="flex border-b border-gray-200 bg-white" role="tablist">
        <button
          role="tab"
          aria-selected={tab === "products"}
          onClick={() => setTab("products")}
          className={`flex-1 py-3 text-sm font-medium ${
            tab === "products"
              ? "border-b-2 border-green-600 text-green-600"
              : "text-gray-500"
          }`}
        >
          商品
        </button>
        <button
          role="tab"
          aria-selected={tab === "categories"}
          onClick={() => setTab("categories")}
          className={`flex-1 py-3 text-sm font-medium ${
            tab === "categories"
              ? "border-b-2 border-green-600 text-green-600"
              : "text-gray-500"
          }`}
        >
          カテゴリ
        </button>
        <button
          role="tab"
          aria-selected={tab === "requests"}
          onClick={() => setTab("requests")}
          className={`flex-1 py-3 text-sm font-medium ${
            tab === "requests"
              ? "border-b-2 border-green-600 text-green-600"
              : "text-gray-500"
          }`}
        >
          リクエスト
          {pendingRequestCount > 0 && (
            <span className="ml-1 rounded-full bg-yellow-100 px-1.5 py-0.5 text-[10px] font-medium text-yellow-800">
              {pendingRequestCount}
            </span>
          )}
        </button>
      </div>

      <div className="space-y-4 p-4">
        {tab === "products" ? (
          <>
            <Button size="sm" onClick={() => { resetProductForm(); setShowProductForm(!showProductForm); }}>
              {showProductForm ? "閉じる" : "+ 商品を追加"}
            </Button>

            {showProductForm && (
              <Card className="p-4 max-w-full">
                <h3 className="mb-3 text-sm font-medium text-gray-900">
                  {editingProductId ? "商品編集" : "商品登録"}
                </h3>
                <div className="space-y-3 max-w-full">
                  <Input label="商品名" value={productName} onChange={(e) => setProductName(e.target.value)} />
                  <Input label="ブランド" value={productBrand} onChange={(e) => setProductBrand(e.target.value)} />
                  <Select label="カテゴリ" value={productCategory} onChange={(e) => setProductCategory(e.target.value)}>
                    <option value="">選択...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                  <Textarea label="説明" value={productDescription} onChange={(e) => setProductDescription(e.target.value)} />
                  <div className="grid grid-cols-2 gap-2">
                    <Input label="最低価格" type="number" value={priceMin} onChange={(e) => setPriceMin(e.target.value)} />
                    <Input label="最高価格" type="number" value={priceMax} onChange={(e) => setPriceMax(e.target.value)} />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="is-team-supply"
                      type="checkbox"
                      checked={isTeamSupply}
                      onChange={(e) => setIsTeamSupply(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                    />
                    <label htmlFor="is-team-supply" className="text-sm text-gray-700">
                      チーム備品（定期購入おすすめ）
                    </label>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      商品画像（最大5枚）
                    </label>
                    {/* 既存画像サムネイル */}
                    {existingImages.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2 max-w-full">
                        {existingImages.map((img) => (
                          <div key={img.id} className="relative h-16 w-16 overflow-hidden rounded-lg border">
                            <Image src={img.image_url} alt="" width={64} height={64} className="h-full w-full object-cover" />
                            <button
                              type="button"
                              onClick={() => handleDeleteImage(img)}
                              className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white shadow"
                            >
                              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {/* 新規ファイル選択 */}
                    {existingImages.length < 5 && (
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleImageFileChange}
                        className="text-sm text-gray-500"
                      />
                    )}
                    {imageSelectError && (
                      <p className="mt-1 text-xs text-red-600" role="alert">
                        {imageSelectError}
                      </p>
                    )}
                    {newImageFiles.length > 0 && (
                      <p className="mt-1 text-xs text-gray-500">
                        {newImageFiles.length}件の画像を選択中（保存時にアップロード）
                      </p>
                    )}
                  </div>
                  <div>
                    <h4 className="mb-2 text-xs font-medium text-gray-700">購入リンク</h4>
                    <div className="space-y-3">
                      {productLinkForms.map((link, index) => (
                        <div key={index} className="rounded-lg border border-gray-200 p-3">
                          <div className="mb-2 flex items-center justify-between">
                            {/* モード切替タブ */}
                            <div className="flex rounded-md border border-gray-300 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = [...productLinkForms];
                                  updated[index] = { ...updated[index], mode: "url", url: "" };
                                  setProductLinkForms(updated);
                                }}
                                className={`rounded-l-md px-3 py-1 ${link.mode === "url" ? "bg-green-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}
                              >
                                URLリンク
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = [...productLinkForms];
                                  updated[index] = { ...updated[index], mode: "html", store_name: "楽天市場（HTML）", url: "" };
                                  setProductLinkForms(updated);
                                }}
                                className={`rounded-r-md px-3 py-1 ${link.mode === "html" ? "bg-green-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}
                              >
                                HTMLソース
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => setProductLinkForms(productLinkForms.filter((_, i) => i !== index))}
                              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-500"
                            >
                              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>

                          {link.mode === "url" ? (
                            <div className="space-y-1">
                              <Select
                                label=""
                                value={link.store_name}
                                onChange={(e) => {
                                  const updated = [...productLinkForms];
                                  updated[index] = { ...updated[index], store_name: e.target.value };
                                  setProductLinkForms(updated);
                                }}
                              >
                                <option value="">ECサイトを選択...</option>
                                {EC_SITE_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>{opt}</option>
                                ))}
                              </Select>
                              <Input
                                label=""
                                placeholder="https://..."
                                value={link.url}
                                onChange={(e) => {
                                  const updated = [...productLinkForms];
                                  updated[index] = { ...updated[index], url: e.target.value };
                                  setProductLinkForms(updated);
                                }}
                              />
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <Textarea
                                label=""
                                placeholder="楽天アフィリエイトのHTMLソースを貼り付け..."
                                value={link.url}
                                onChange={(e) => {
                                  const updated = [...productLinkForms];
                                  updated[index] = { ...updated[index], url: e.target.value };
                                  setProductLinkForms(updated);
                                }}
                                rows={5}
                              />
                              {link.url.trim() && (
                                <div>
                                  <p className="mb-1 text-xs font-medium text-gray-500">プレビュー:</p>
                                  <AffiliateHtmlBlock
                                    html={link.url}
                                    className="rounded border border-gray-200 bg-white p-2"
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setProductLinkForms([...productLinkForms, { store_name: "", url: "", mode: "url" }])}
                      >
                        + リンク追加
                      </Button>
                    </div>
                  </div>
                  {saveError && (
                    <p role="alert" className="text-sm text-red-600">
                      {saveError}
                    </p>
                  )}
                  <Button className="w-full" onClick={handleSaveProduct} disabled={isSaving || !productName.trim()}>
                    {isSaving ? "保存中..." : editingProductId ? "更新" : "登録"}
                  </Button>
                </div>
              </Card>
            )}

            {/* 商品一覧（フォーム表示中は非表示） */}
            {!showProductForm && <div className="space-y-2">
              {products.map((product) => {
                const catName = product.shop_categories?.name;
                const thumbUrl = product.images?.[0]?.image_url;
                return (
                  <Card key={product.id} className="p-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                        {thumbUrl ? (
                          <Image src={thumbUrl} alt="" width={48} height={48} className="h-full w-full object-cover" />
                        ) : (
                          <svg className="h-6 w-6 text-gray-300" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Z" />
                          </svg>
                        )}
                      </div>
                      <div className="flex flex-1 items-center justify-between min-w-0 overflow-hidden">
                        <div className="min-w-0 overflow-hidden">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="truncate text-sm font-medium text-gray-900">{product.name}</h4>
                            <Badge variant={product.is_active ? "primary" : "default"}>
                              {product.is_active ? "公開" : "非公開"}
                            </Badge>
                            {product.is_team_supply && (
                              <span className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium bg-orange-50 text-orange-600 border border-orange-200">
                                <span aria-hidden="true">🔄</span> チーム備品
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-gray-500">
                            {product.brand}{catName ? ` · ${catName}` : ""}{product.price_min != null ? ` · ¥${product.price_min.toLocaleString()}〜` : ""}
                          </p>
                        </div>
                        <div className="flex flex-shrink-0 gap-1">
                          <Button size="sm" variant="outline" onClick={() => handleToggleActive(product)}>
                            {product.is_active ? "非公開" : "公開"}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleEditProduct(product)}>
                            編集
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => handleDeleteProduct(product.id)}>
                            削除
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>}
          </>
        ) : tab === "categories" ? (
          <>
            <Button size="sm" onClick={() => { setEditingCategoryId(null); setCategoryName(""); setCategorySlug(""); setShowCategoryForm(!showCategoryForm); }}>
              {showCategoryForm ? "閉じる" : "+ カテゴリを追加"}
            </Button>

            {showCategoryForm && (
              <Card className="p-4">
                <div className="space-y-3">
                  <Input label="カテゴリ名" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} />
                  <Input label="スラッグ" value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)} placeholder="例: bat, glove" disabled={!!editingCategoryId} />
                  <Button className="w-full" onClick={handleSaveCategory} disabled={isSaving || !categoryName.trim()}>
                    {isSaving ? "保存中..." : editingCategoryId ? "更新" : "追加"}
                  </Button>
                </div>
              </Card>
            )}

            <div className="space-y-2">
              {categories.map((cat) => (
                <Card key={cat.id} className="p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-900">{cat.name}</p>
                      <p className="text-xs text-gray-400">slug: {cat.slug}</p>
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => {
                        setEditingCategoryId(cat.id);
                        setCategoryName(cat.name);
                        setCategorySlug(cat.slug);
                        setShowCategoryForm(true);
                      }}>
                        編集
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDeleteCategory(cat.id)}>
                        削除
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </>
        ) : (
          <>
            {/* 商品リクエスト一覧（承認後の商品登録は商品タブから手動で行う） */}
            <p className="text-xs text-gray-500">
              メンバーからの商品追加リクエストです。承認した商品は「商品」タブから登録してください。
            </p>
            {requestActionError && (
              <p role="alert" className="text-sm text-red-600">
                {requestActionError}
              </p>
            )}
            {requestsLoadError ? (
              <div className="py-8 text-center">
                <p role="alert" className="text-sm text-red-600">
                  リクエストを読み込めませんでした。{requestsLoadError}
                </p>
                <Button size="sm" variant="outline" className="mt-3" onClick={fetchData}>
                  再読み込み
                </Button>
              </div>
            ) : requests.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-400">リクエストはありません</p>
            ) : (
              <div className="space-y-2">
                {requests.map((request) => {
                  const statusConfig = REQUEST_STATUS_CONFIG[request.status] ?? REQUEST_STATUS_CONFIG.pending;
                  // https 以外はリンク化しない（DB の CHECK と二重で防御）
                  const linkable = isHttpsUrl(request.product_url);
                  return (
                    <Card key={request.id} className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium text-gray-900">
                            {request.product_name}
                          </p>
                          <p className="text-xs text-gray-500">
                            {request.users?.display_name ?? "不明"} · {formatRequestedAt(request.created_at)}
                          </p>
                        </div>
                        <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
                      </div>
                      {linkable ? (
                        <a
                          href={request.product_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 block break-all text-xs text-blue-600 underline"
                        >
                          {request.product_url}
                        </a>
                      ) : (
                        <p className="mt-1 break-all text-xs text-gray-500">{request.product_url}</p>
                      )}
                      {request.status === "pending" && (
                        <div className="mt-2 flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleUpdateRequestStatus(request.id, "rejected")}
                            disabled={updatingRequestId !== null}
                          >
                            {updatingRequestId === request.id ? "更新中..." : "却下"}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => handleUpdateRequestStatus(request.id, "approved")}
                            disabled={updatingRequestId !== null}
                          >
                            {updatingRequestId === request.id ? "更新中..." : "承認"}
                          </Button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {confirmDialog && (
        <AlertDialog open={confirmDialog.open} onOpenChange={(open) => { if (!open) setConfirmDialog(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>確認</AlertDialogTitle>
              <AlertDialogDescription>{confirmDialog.message}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>キャンセル</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  confirmDialog.onConfirm();
                  setConfirmDialog(null);
                }}
                className="bg-red-600 hover:bg-red-700"
              >
                削除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
