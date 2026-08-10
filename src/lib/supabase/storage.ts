import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase/client";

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
const SIGNED_URL_BUCKETS: readonly string[] = ["albums", "avatars", "scorebooks"];

/**
 * Storage の public URL 形式文字列を {bucket, path} にパースする。
 * DB には「バケット+パスの識別子」として public URL 形式
 * （.../storage/v1/object/public/{bucket}/{path}）の文字列を保存し続け、
 * 表示時に本関数でパースして署名URLへ解決する設計。
 * クエリ文字列（?t= キャッシュバスト等）は除去する。
 * 対象3バケット以外・パース不能（外部URL等）は null を返す。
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

/** 単一パスの署名URLを取得する。失敗時は null を返す */
export async function getSignedImageUrl(
  client: SupabaseClient,
  bucket: string,
  path: string,
  expiresIn = SIGNED_URL_EXPIRES_IN
): Promise<string | null> {
  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) {
    console.error("署名URLの取得に失敗しました:", error);
    return null;
  }
  return data.signedUrl;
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
  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrls(paths, expiresIn);
  if (error || !data) {
    console.error("署名URLの一括取得に失敗しました:", error);
    return {};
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
 * 保存済み URL 文字列を表示用 URL に解決する。
 * 対象バケット（albums / avatars / scorebooks）は署名URLへ変換し、
 * 対象外バケット・外部URLはそのままパススルーする。
 * 署名に失敗した場合は null を返す。
 */
export async function resolveImageUrl(
  client: SupabaseClient,
  url: string | null | undefined
): Promise<string | null> {
  if (!url) return null;
  const parsed = parseStorageUrl(url);
  if (!parsed) return url;
  return getSignedImageUrl(client, parsed.bucket, parsed.path);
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
  const result: Record<string, string> = {};
  const byBucket = new Map<string, { url: string; path: string }[]>();

  for (const url of urls) {
    const parsed = parseStorageUrl(url);
    if (!parsed) {
      result[url] = url;
    } else {
      const entries = byBucket.get(parsed.bucket) ?? [];
      entries.push({ url, path: parsed.path });
      byBucket.set(parsed.bucket, entries);
    }
  }

  await Promise.all(
    Array.from(byBucket.entries()).map(async ([bucket, entries]) => {
      const signedMap = await getSignedImageUrls(
        client,
        bucket,
        entries.map((e) => e.path)
      );
      for (const entry of entries) {
        const signed = signedMap[entry.path];
        if (signed) result[entry.url] = signed;
      }
    })
  );

  return result;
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

  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(path, resized, { upsert: true, contentType: `image/${ext === "jpg" ? "jpeg" : ext}` });

  if (error) throw error;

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

  return urlWithCacheBust;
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
