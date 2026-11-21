import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase/client";
import { invalidateMyChildren } from "@/lib/supabase/my-data";
import { computeCardImageSize } from "@/lib/utils/card-image-resize";
import type { SignImageUrlsResult } from "@/lib/supabase/signed-url-cache";
import {
  AVATAR_CACHE_CONTROL_SECONDS,
  computeAvatarThumbnailSize,
  encodeAvatarThumbnail,
  getAvatarThumbnailPath,
} from "@/lib/utils/avatar-thumbnail";

/** 選手顔写真の保存先バケット（private、パス先頭セグメントは teamId） */
const AVATARS_BUCKET = "avatars";
const MAX_DIMENSION = 800;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/heic", "image/heif"];

/** 署名URLのデフォルト有効期限（秒）。表示側の失効前リフレッシュでも参照する */
export const SIGNED_URL_EXPIRES_IN = 3600;

/**
 * 署名URLで解決する対象バケット（private 運用）。
 * これ以外のバケット（post-images / team-assets 等）は public 継続のため
 * 保存済み URL をそのままパススルーする。
 *
 * TODO: 既存の team-assets/{teamId}/players/* の選手顔写真は
 *       scripts/migrate-player-photos.mjs で avatars バケットへ移設し、
 *       表示確認後に --delete で元ファイルを削除する
 *       （実施までの間、既存の子供の顔写真は public のまま残る）。
 * TODO: post-images（連絡投稿の画像。子供が写る可能性がある）の
 *       private 化は別途検討する。
 */
const SIGNED_URL_BUCKETS: readonly string[] = ["albums", "avatars", "scorebooks", "receipts"];

/**
 * Storage の public URL 形式文字列を {bucket, path} にパースする。
 * DB には「バケット+パスの識別子」として public URL 形式
 * （.../storage/v1/object/public/{bucket}/{path}）の文字列を保存し続け、
 * 表示時に本関数でパースして署名URLへ解決する設計。
 * クエリ文字列（?t= キャッシュバスト等）は除去する。
 * 対象バケット（albums / avatars / scorebooks / receipts）以外・パース不能（外部URL等）は null を返す。
 */
export function parseStorageUrl(
  url: string
): { bucket: string; path: string } | null {
  const match = url.match(/\/storage\/v1\/object\/public\/([^/?]+)\/([^?]+)/);
  if (!match) return null;
  const [, bucket, path] = match;
  if (!SIGNED_URL_BUCKETS.includes(bucket)) return null;
  return { bucket, path };
}

/**
 * 複数パスの署名URLをバッチ取得する（createSignedUrls）。
 * 戻り値は path → signedUrl のマップ（ファイルがないなど署名できなかった分はキーを含めない）。
 * 問い合わせ自体が失敗したときは null。
 */
async function requestSignedImageUrls(
  client: SupabaseClient,
  bucket: string,
  paths: string[],
  expiresIn: number
): Promise<Record<string, string> | null> {
  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrls(paths, expiresIn);
  if (error || !data) {
    console.error("署名URLの一括取得に失敗しました:", error);
    return null;
  }
  const result: Record<string, string> = {};
  for (const item of data) {
    if (!item.error && item.path && item.signedUrl) {
      result[item.path] = item.signedUrl;
    }
  }
  return result;
}

/**
 * 複数パスの署名URLをバッチ取得する（createSignedUrls）。
 * 戻り値は path → signedUrl のマップ。失敗した分はキーを含めない。
 */
export async function getSignedImageUrls(
  client: SupabaseClient,
  bucket: string,
  paths: string[],
  expiresIn = SIGNED_URL_EXPIRES_IN
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  return (await requestSignedImageUrls(client, bucket, paths, expiresIn)) ?? {};
}

/**
 * 複数の保存済み URL 文字列を署名する（署名URLのキャッシュ〔signed-url-cache〕の問い合わせ役）。
 * バケットごとにまとめてバッチ署名する。対象外バケット・外部URLは元URLのまま resolved に含める。
 * ファイルがなく署名できなかった URL は missing に入れる（問い合わせ自体が失敗したバケットの分はどちらにも入れない）。
 */
export async function signImageUrls(
  client: SupabaseClient,
  urls: string[]
): Promise<SignImageUrlsResult> {
  const resolved: Record<string, string> = {};
  const missing: string[] = [];
  const byBucket = new Map<string, { url: string; path: string }[]>();

  for (const url of urls) {
    const parsed = parseStorageUrl(url);
    if (!parsed) {
      resolved[url] = url;
    } else {
      const entries = byBucket.get(parsed.bucket) ?? [];
      entries.push({ url, path: parsed.path });
      byBucket.set(parsed.bucket, entries);
    }
  }

  await Promise.all(
    Array.from(byBucket.entries()).map(async ([bucket, entries]) => {
      const signedMap = await requestSignedImageUrls(
        client,
        bucket,
        entries.map((e) => e.path),
        SIGNED_URL_EXPIRES_IN
      );
      if (!signedMap) return;
      for (const entry of entries) {
        const signed = signedMap[entry.path];
        if (signed) resolved[entry.url] = signed;
        else missing.push(entry.url);
      }
    })
  );

  return { resolved, missing };
}

/**
 * 複数の保存済み URL 文字列を表示用 URL に一括解決する。
 * 戻り値は 元URL → 表示用URL のマップ。
 * バケットごとにまとめてバッチ署名し、署名に失敗した分はキーを含めない。
 * 対象外バケット・外部URLは元URLのままマップに含める。
 */
export async function resolveImageUrls(
  client: SupabaseClient,
  urls: string[]
): Promise<Record<string, string>> {
  return (await signImageUrls(client, urls)).resolved;
}

/** 画像をリサイズ（長辺MAX_DIMENSIONpx） */
async function resizeImage(file: File): Promise<Blob> {
  if (file.type === "image/heic" || file.type === "image/heif") {
    return file;
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const { width, height } = img;
      let newW = width;
      let newH = height;

      if (Math.max(width, height) > MAX_DIMENSION) {
        if (width > height) {
          newW = MAX_DIMENSION;
          newH = Math.round(height * (MAX_DIMENSION / width));
        } else {
          newH = MAX_DIMENSION;
          newW = Math.round(width * (MAX_DIMENSION / height));
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = newW;
      canvas.height = newH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas context not available"));
        return;
      }
      ctx.drawImage(img, 0, 0, newW, newH);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("画像の変換に失敗しました"));
        },
        "image/jpeg",
        0.85
      );
    };
    img.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
    img.src = URL.createObjectURL(file);
  });
}

/**
 * 画像（Blob）から一覧表示用のサムネイルを作る（長辺 320px・WebP、書き出せないときは JPEG）。
 * canvas で描き直すため EXIF（位置情報など）は残らない。デコードできない形式（Safari 以外の HEIC など）は例外。
 */
async function createAvatarThumbnail(source: Blob): Promise<Blob> {
  const objectUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
      image.src = objectUrl;
    });
    const size = computeAvatarThumbnailSize(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context not available");
    // PNG の透明部分が JPEG（WebP 非対応時）で黒くならないよう白で塗ってから描く
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, size.width, size.height);
    return await encodeAvatarThumbnail(
      (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality))
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * avatars バケットの元の写真（originalPath）に対応するサムネイルを作って保存する。
 * 例外は投げない（サムネイルがなくても表示側が元の写真に切り替えるため、元の写真の登録を止めない）。
 * 作成・保存に失敗したときは、差し替え前の写真のサムネイルが残って表示されないよう削除を試みる
 * （Storage の DELETE ポリシーで消せない場合〔前回のアップロード者以外の保護者〕は残るが、その場合も例外にしない）。
 */
async function uploadAvatarThumbnail(originalPath: string, source: Blob): Promise<void> {
  const thumbPath = getAvatarThumbnailPath(originalPath);
  try {
    const thumb = await createAvatarThumbnail(source);
    const { error } = await supabase.storage.from(AVATARS_BUCKET).upload(thumbPath, thumb, {
      upsert: true,
      contentType: thumb.type,
      cacheControl: AVATAR_CACHE_CONTROL_SECONDS,
    });
    if (error) throw error;
  } catch (err) {
    console.error("サムネイルの作成に失敗しました:", err);
    const { error: removeError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .remove([thumbPath]);
    if (removeError) console.error("古いサムネイルの削除に失敗しました:", removeError);
  }
}

/** 選手プロフィール画像をアップロード */
export async function uploadPlayerPhoto(
  file: File,
  teamId: string,
  playerId: string
): Promise<string> {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new Error("JPEG, PNG, HEIC形式の画像を選択してください");
  }

  const resized = await resizeImage(file);
  const ext = file.type === "image/png" ? "png" : "jpg";
  // RLS がパス先頭セグメントの teamId で判定するため {teamId}/{playerId}.{ext} 形式
  const path = `${teamId}/${playerId}.${ext}`;

  // URL に登録時刻（?t=）が付き差し替えのたびに変わるため、キャッシュは長くしてよい
  const { error } = await supabase.storage.from(AVATARS_BUCKET).upload(path, resized, {
    upsert: true,
    contentType: `image/${ext === "jpg" ? "jpeg" : ext}`,
    cacheControl: AVATAR_CACHE_CONTROL_SECONDS,
  });

  if (error) throw error;

  // 一覧表示用のサムネイル（失敗しても元の写真の登録は続ける）。
  // DB の URL を書き換える前に済ませ、一覧に古いサムネイルが出る時間を作らない
  await uploadAvatarThumbnail(path, resized);

  // 注意: avatars バケットは private のため、この public URL 形式の文字列自体では
  // 画像を取得できない。「バケット+パスの識別子」として card_photo_url に保存し、
  // 表示側（useSignedImageUrl / useSignedImageUrls）が署名URLへ解決する。
  const {
    data: { publicUrl },
  } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path);

  // キャッシュバスト用のタイムスタンプ付与
  const urlWithCacheBust = `${publicUrl}?t=${Date.now()}`;

  // players テーブルを更新
  const { error: updateError } = await supabase
    .from("players")
    .update({ card_photo_url: urlWithCacheBust })
    .eq("id", playerId);

  if (updateError) throw updateError;
  // 自分の子供の選手情報（写真）を共有キャッシュから捨てる
  invalidateMyChildren();

  return urlWithCacheBust;
}

/** カード写真の JPEG の品質 */
const CARD_IMAGE_JPEG_QUALITY = 0.85;

/**
 * カード写真の処理で、利用者にそのまま見せてよい日本語メッセージを持つエラー。
 * Storage / DB のエラー（英語の技術的なメッセージ）と区別するために使う。
 */
export class CardImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardImageError";
  }
}

/**
 * 画像ファイルをブラウザでデコードする（HEIC/HEIF も含めて試す）。
 * デコードできない（Safari 以外の HEIC など）ときは日本語のエラーを投げる。
 */
function decodeImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new CardImageError(
          "この画像は読み込めませんでした。JPEG または PNG の画像を選んでください"
        )
      );
    };
    img.src = objectUrl;
  });
}

/**
 * カード写真用に、長辺 CARD_IMAGE_MAX_LONG_SIDE px までに縮小した JPEG を作る（縦横比はそのまま）。
 * 2:3 の切り抜きは呼び出し側の切り抜き画面（ImageCropper）で済ませておく。
 * 切り抜き画面の出力は元画像の実寸・JPEG / PNG のため、ここで縮小と JPEG への描き直しを必ず行う。
 * 形式を問わず canvas で描き直すため、EXIF（位置情報など）は書き出した画像に残らない。
 * 向き（EXIF Orientation）はブラウザがデコード時に反映した状態で描かれる。
 */
async function createCardImageJpeg(file: File): Promise<Blob> {
  const img = await decodeImageFile(file);
  if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    throw new CardImageError("画像のサイズを読み取れませんでした");
  }
  const size = computeCardImageSize(img.naturalWidth, img.naturalHeight);

  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new CardImageError("画像の変換に失敗しました");
  // PNG の透明部分が JPEG で黒くならないよう白で塗ってから描く
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, size.width, size.height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new CardImageError("画像の変換に失敗しました"));
      },
      "image/jpeg",
      CARD_IMAGE_JPEG_QUALITY
    );
  });
}

/**
 * マイ選手カード専用の写真（縦長 2:3。切り抜き画面で切り抜いたもの）をアップロードし、
 * players.card_image_url を更新する。
 * アイコン画像（card_photo_url）とは別のファイル・別の列に保存する。
 * 戻り値は保存した URL（public URL 形式 + ?t= キャッシュバスト）。
 */
export async function uploadPlayerCardImage(
  file: File,
  teamId: string,
  playerId: string
): Promise<string> {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new CardImageError("JPEG, PNG, HEIC形式の画像を選択してください");
  }

  // 形式を問わず JPEG に描き直すため、拡張子・Content-Type は常に jpg / image/jpeg
  const jpeg = await createCardImageJpeg(file);
  // RLS がパス先頭セグメントの teamId で判定するため {teamId}/{playerId}-card.jpg 形式
  const path = `${teamId}/${playerId}-card.jpg`;

  const { error } = await supabase.storage.from(AVATARS_BUCKET).upload(path, jpeg, {
    upsert: true,
    contentType: "image/jpeg",
    cacheControl: AVATAR_CACHE_CONTROL_SECONDS,
  });

  if (error) throw error;

  // 一覧表示用のサムネイル（失敗してもカード写真の登録は続ける）
  await uploadAvatarThumbnail(path, jpeg);

  // card_photo_url と同じく、public URL 形式の文字列を「バケット+パスの識別子」として保存し、
  // 表示側で署名URLへ解決する（avatars バケットは private）
  const {
    data: { publicUrl },
  } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path);

  // 同じパスに上書きするため、キャッシュバスト用のタイムスタンプを付ける
  const urlWithCacheBust = `${publicUrl}?t=${Date.now()}`;

  const { error: updateError } = await supabase
    .from("players")
    .update({ card_image_url: urlWithCacheBust })
    .eq("id", playerId);

  if (updateError) throw updateError;
  // 自分の子供の選手情報（写真）を共有キャッシュから捨てる
  invalidateMyChildren();

  return urlWithCacheBust;
}

/** 画像の取得（fetchImageAsDataUrl）を打ち切るまでの時間（ミリ秒） */
const IMAGE_FETCH_TIMEOUT_MS = 15_000;

/** Blob を data URL にする */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("画像の読み込みに失敗しました"));
    };
    reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
    reader.readAsDataURL(blob);
  });
}

/**
 * 保存済みの画像 URL（resolve で表示用 URL に解決する。avatars は共有の署名URL）から画像を取得し、data URL にして返す。
 * カードの画像化（html-to-image）で写真が欠けないよう、表示の時点で画像をページ内に取り込むために使う
 * （data URL は有効期限がなく、画像化のときにクロスオリジンの取得が起きない）。
 * 取得できないときは null。IMAGE_FETCH_TIMEOUT_MS を過ぎても本文まで返ってこないときは中断して例外を投げる。
 */
export async function fetchImageAsDataUrl(
  resolve: (url: string | null | undefined) => Promise<string | null>,
  url: string | null | undefined
): Promise<string | null> {
  const resolved = await resolve(url);
  if (!resolved) return null;
  // 通信が返ってこないときに読み込み中のまま（ボタンが押せないまま）にならないよう打ち切る
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(resolved, { signal: controller.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) return null;
    return await blobToDataUrl(blob);
  } finally {
    clearTimeout(timer);
  }
}

/** レシート画像の保存先バケット（private、パス先頭セグメントは teamId） */
const RECEIPTS_BUCKET = "receipts";

/**
 * 収支台帳のレシート画像をアップロードし、ledger_entries.receipt_url に保存する文字列を返す。
 * 画像は EXIF を除去済みの JPEG を渡すこと（stripExif の結果）。
 * receipts バケットは private のため、返す public URL 形式の文字列自体では画像を取得できない。
 * 「バケット+パスの識別子」として保存し、表示側（useSignedImageUrl）が署名URLへ解決する
 */
export async function uploadReceiptImage(image: Blob, teamId: string): Promise<string> {
  if (image.type !== "image/jpeg" && image.type !== "image/png") {
    throw new Error("JPEG または PNG 形式の画像を選択してください");
  }
  const ext = image.type === "image/png" ? "png" : "jpg";
  // RLS がパス先頭セグメントの teamId で判定するため {teamId}/{ファイル名} 形式
  const path = `${teamId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(RECEIPTS_BUCKET).upload(path, image, {
    upsert: false,
    contentType: image.type,
  });
  if (error) throw error;

  const {
    data: { publicUrl },
  } = supabase.storage.from(RECEIPTS_BUCKET).getPublicUrl(path);
  return publicUrl;
}

/**
 * アップロード済みのレシート画像を削除する（台帳の登録に失敗したときの後始末用）。
 * 削除できるのは、自分がアップロードした、台帳から参照されていない画像だけ（Storage のポリシー）。
 * 失敗しても例外は投げない（元の登録エラーを優先して表示するため）
 */
export async function removeReceiptImage(receiptUrl: string): Promise<void> {
  const parsed = parseStorageUrl(receiptUrl);
  if (!parsed || parsed.bucket !== RECEIPTS_BUCKET) return;
  const { error } = await supabase.storage.from(RECEIPTS_BUCKET).remove([parsed.path]);
  if (error) console.error("レシート画像の削除に失敗しました:", error);
}

/** 選手画像を一時的にアップロード（招待フロー用、playerId未確定時） */
export async function uploadPlayerPhotoTemp(file: File): Promise<File> {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new Error("JPEG, PNG, HEIC形式の画像を選択してください");
  }
  // バリデーション済みのファイルをそのまま返す（実際のアップロードはplayerId確定後）
  return file;
}

export { ACCEPTED_TYPES };
