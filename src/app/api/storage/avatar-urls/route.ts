import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  resolveRequester,
} from "@/lib/supabase/api-auth";
import {
  FRESH_SIGNED_URL_REUSE_MS,
  MISSING_REUSE_MS,
  SHARED_SIGNED_URL_BUCKET,
  SHARED_SIGNED_URL_EXPIRES_IN,
  SHARED_SIGNED_URL_MAX_URLS,
  decideSharedSignedUrl,
  toAvatarCacheKey,
  type SharedAvatarUrlsResponse,
  type SharedSignedUrlRow,
} from "@/lib/supabase/shared-signed-urls";

/**
 * avatars（選手の写真・サムネイル）の署名URLを返す API（全員で同じ URL を共有する。ADR-0107）
 *
 * POST { urls: string[] }（保存済み URL = avatars の public URL 形式 + ?t=。avatars 以外は無視する）
 *   → { signed: { 保存済み URL: { url, reuseForMs } }, missing: { 保存済み URL: reuseForMs } }
 *
 * - 本人確認: shared_signed_urls に書き込むため getUser（resolveRequester）で確かめる。無効・ログアウト済みは 401
 * - 認可: avatars の storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）を
 *   get_shared_avatar_urls で確かめ、満たさないパスの URL は返さない（ファイルがないものと同じく missing）
 * - 保存済みで有効期限が十分（2 時間超）残っている URL はそのまま返し、ないもの・期限が近いものは
 *   service_role で新しく署名（有効期限 1 日）して保存してから返す
 *
 * Supabase へのリクエストは、保存済みの URL だけで済むとき 2 回（getUser・get_shared_avatar_urls）、
 * 署名し直すものがあるときは createSignedUrls・保存・期限切れの行の削除が加わる。
 */

/** 期限が切れてからこの時間を過ぎた行は削除する（差し替え前の写真のキーが溜まらないように） */
const STALE_ROW_RETENTION_MS = 24 * 60 * 60 * 1000;

function parseUrls(body: unknown): string[] | null {
  if (typeof body !== "object" || body === null) return null;
  const urls = (body as { urls?: unknown }).urls;
  if (
    !Array.isArray(urls) ||
    urls.length === 0 ||
    urls.length > SHARED_SIGNED_URL_MAX_URLS
  )
    return null;
  if (
    !urls.every(
      (u): u is string =>
        typeof u === "string" && u.length > 0 && u.length <= 2048
    )
  )
    return null;
  return urls;
}

export async function POST(req: Request) {
  const supabaseAdmin = createAdminClient();
  const userId = await resolveRequester(supabaseAdmin, req);
  if (!userId) return jsonError("認証が必要です", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("リクエストの形式が正しくありません", 400);
  }
  const urls = parseUrls(body);
  if (!urls) return jsonError("リクエストの形式が正しくありません", 400);

  // 保存のキー → 署名するパスと、そのキーになる保存済み URL（同じ写真の URL が複数あってもまとめる）
  const targets = new Map<string, { path: string; urls: string[] }>();
  for (const url of new Set(urls)) {
    const key = toAvatarCacheKey(url);
    if (!key) continue;
    const target = targets.get(key.cacheKey) ?? { path: key.path, urls: [] };
    target.urls.push(url);
    targets.set(key.cacheKey, target);
  }

  const response: SharedAvatarUrlsResponse = { signed: {}, missing: {} };
  if (targets.size === 0) return NextResponse.json(response);

  const { data, error } = await supabaseAdmin.rpc("get_shared_avatar_urls", {
    p_user_id: userId,
    p_cache_keys: [...targets.keys()],
  });
  if (error) {
    console.error("署名URLの照会に失敗しました:", error);
    return jsonError("写真の読み込みに失敗しました", 500);
  }

  const nowMs = Date.now();
  const toSign: string[] = [];
  for (const row of (data ?? []) as SharedSignedUrlRow[]) {
    const target = targets.get(row.cache_key);
    if (!target) continue;
    const decision = decideSharedSignedUrl(row, nowMs);
    if (decision.kind === "sign") {
      toSign.push(row.cache_key);
    } else if (decision.kind === "signed") {
      for (const url of target.urls)
        response.signed[url] = {
          url: decision.signedUrl,
          reuseForMs: decision.reuseForMs,
        };
    } else {
      for (const url of target.urls)
        response.missing[url] = decision.reuseForMs;
    }
  }

  if (toSign.length > 0) {
    const paths = [...new Set(toSign.map((key) => targets.get(key)!.path))];
    const { data: signedItems, error: signError } = await supabaseAdmin.storage
      .from(SHARED_SIGNED_URL_BUCKET)
      .createSignedUrls(paths, SHARED_SIGNED_URL_EXPIRES_IN);
    if (signError || !signedItems) {
      // 署名できなかった分は返さない（ブラウザは覚えずに次の表示で問い合わせ直す）
      console.error("署名URLの作成に失敗しました:", signError);
    } else {
      const signedByPath = new Map<string, string>();
      for (const item of signedItems) {
        if (!item.error && item.path && item.signedUrl)
          signedByPath.set(item.path, item.signedUrl);
      }
      const rows = toSign.map((cacheKey) => {
        const { path, urls: targetUrls } = targets.get(cacheKey)!;
        const signedUrl = signedByPath.get(path) ?? null;
        if (signedUrl) {
          for (const url of targetUrls)
            response.signed[url] = {
              url: signedUrl,
              reuseForMs: FRESH_SIGNED_URL_REUSE_MS,
            };
        } else {
          for (const url of targetUrls)
            response.missing[url] = MISSING_REUSE_MS;
        }
        // 有効期限は署名を頼む前の時刻から数え、実際より短めに見積もる
        const lifetimeMs = signedUrl
          ? SHARED_SIGNED_URL_EXPIRES_IN * 1000
          : MISSING_REUSE_MS;
        return {
          bucket: SHARED_SIGNED_URL_BUCKET,
          cache_key: cacheKey,
          path,
          signed_url: signedUrl,
          expires_at: new Date(nowMs + lifetimeMs).toISOString(),
        };
      });
      const [{ error: saveError }, { error: cleanupError }] = await Promise.all(
        [
          supabaseAdmin
            .from("shared_signed_urls")
            .upsert(rows, { onConflict: "bucket,cache_key" }),
          supabaseAdmin
            .from("shared_signed_urls")
            .delete()
            .lt(
              "expires_at",
              new Date(nowMs - STALE_ROW_RETENTION_MS).toISOString()
            ),
        ]
      );
      // 保存に失敗しても、この人には署名した URL を返す（次の人がもう一度署名する）
      if (saveError) console.error("署名URLの保存に失敗しました:", saveError);
      if (cleanupError)
        console.error("期限切れの署名URLの削除に失敗しました:", cleanupError);
    }
  }

  return NextResponse.json(response);
}
