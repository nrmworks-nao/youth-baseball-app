import { callApi } from "@/lib/supabase/api-client";
import type { SignImageUrlsResult } from "@/lib/supabase/signed-url-cache";
import {
  SHARED_SIGNED_URL_MAX_URLS,
  type SharedAvatarUrlsResponse,
} from "@/lib/supabase/shared-signed-urls";

/**
 * avatars の保存済み URL を、全員で共有する署名URL（/api/storage/avatar-urls）に解決する（ブラウザ用）。
 * 署名URLのキャッシュ（signed-url-cache.ts）の問い合わせ役として使い、サーバーが決めた再利用期間（reuseForMs）も返す。
 * 問い合わせ自体が失敗した分は resolved にも missing にも入れない（キャッシュせず、次の表示で問い合わせ直す）。
 */
export async function signAvatarUrlsViaApi(
  urls: string[]
): Promise<SignImageUrlsResult> {
  const result: Required<SignImageUrlsResult> = {
    resolved: {},
    missing: [],
    reuseForMs: {},
  };
  const chunks: string[][] = [];
  for (let i = 0; i < urls.length; i += SHARED_SIGNED_URL_MAX_URLS) {
    chunks.push(urls.slice(i, i + SHARED_SIGNED_URL_MAX_URLS));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      let response: SharedAvatarUrlsResponse;
      try {
        response = (await callApi(
          "/api/storage/avatar-urls",
          "POST",
          { urls: chunk },
          "写真の読み込みに失敗しました"
        )) as SharedAvatarUrlsResponse;
      } catch (err) {
        console.error("署名URLの一括取得に失敗しました:", err);
        return;
      }
      for (const [url, { url: signed, reuseForMs }] of Object.entries(
        response.signed
      )) {
        result.resolved[url] = signed;
        result.reuseForMs[url] = reuseForMs;
      }
      for (const [url, reuseForMs] of Object.entries(response.missing)) {
        result.missing.push(url);
        result.reuseForMs[url] = reuseForMs;
      }
    })
  );

  return result;
}
