import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  resolveRequester,
  resolveRequesterForRead,
} from "@/lib/supabase/api-auth";
import {
  FRESH_SIGNED_URL_REUSE_MS,
  MISSING_REUSE_MS,
  SHARED_SIGNED_URL_BUCKET,
  SHARED_SIGNED_URL_EXPIRES_IN,
  SHARED_SIGNED_URL_MAX_URLS,
  decideSharedSignedUrl,
  newerVersion,
  toAvatarCacheKey,
  type SharedAvatarUrlsResponse,
  type SharedSignedUrlRow,
} from "@/lib/supabase/shared-signed-urls";

/**
 * avatars（選手の写真・サムネイル）の署名URLを返す API（全員で同じ URL を共有する。ADR-0107 / ADR-0111）
 *
 * POST { urls: string[] }（保存済み URL = avatars の public URL 形式 + ?t=。avatars 以外は無視する）
 *   → { signed: { 保存済み URL: { url, reuseForMs } }, missing: { 保存済み URL: reuseForMs } }
 *
 * - 本人確認: まず getClaims（resolveRequesterForRead。署名と有効期限の検証で、通常は Supabase に問い合わせない）。
 *   新しく署名して avatar_signed_urls に書き込むときだけ、getUser（resolveRequester）でセッションが今も有効なことを
 *   確かめる（ログアウト済みのトークンは 401）。どちらも無効なら 401
 * - 認可: avatars の storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）を
 *   get_avatar_signed_urls の中で確かめ、満たすパスの行だけが返る。返らないパスの URL は返さない
 *   （ファイルがないものと同じく missing）。関数に渡すユーザー ID は、検証したトークンから取ったものだけ
 * - 保存済みで有効期限が十分（2 時間超）残っている URL はそのまま返し、ないもの・期限が近いもの・写真が
 *   差し替えられた（?t= が新しい）ものは service_role で新しく署名（有効期限 1 日）し、1 回の upsert で保存してから返す
 *
 * Supabase へのリクエストは、保存済みの URL だけで済むとき 1 回（get_avatar_signed_urls。getClaims の公開鍵は
 * サーバーのメモリに 10 分キャッシュ）、署名し直すものがあるときは getUser・createSignedUrls・upsert が加わる。
 */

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
  const userId = await resolveRequesterForRead(supabaseAdmin, req);
  if (!userId) return jsonError("認証が必要です", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("リクエストの形式が正しくありません", 400);
  }
  const urls = parseUrls(body);
  if (!urls) return jsonError("リクエストの形式が正しくありません", 400);

  // 署名するパス → 求められた版（同じパスの URL が複数あれば新しい方）と、そのパスの保存済み URL
  const targets = new Map<string, { version: string; urls: string[] }>();
  for (const url of new Set(urls)) {
    const key = toAvatarCacheKey(url);
    if (!key) continue;
    const target = targets.get(key.path);
    if (target) {
      target.version = newerVersion(target.version, key.version);
      target.urls.push(url);
    } else {
      targets.set(key.path, { version: key.version, urls: [url] });
    }
  }

  const response: SharedAvatarUrlsResponse = { signed: {}, missing: {} };
  if (targets.size === 0) return NextResponse.json(response);

  const { data, error } = await supabaseAdmin.rpc("get_avatar_signed_urls", {
    p_user_id: userId,
    p_paths: [...targets.keys()],
  });
  if (error) {
    console.error("署名URLの照会に失敗しました:", error);
    return jsonError("写真の読み込みに失敗しました", 500);
  }
  const rows = new Map<string, SharedSignedUrlRow>();
  for (const row of (data ?? []) as SharedSignedUrlRow[])
    rows.set(row.path, row);

  const nowMs = Date.now();
  const toSign: string[] = [];
  for (const [path, target] of targets) {
    const decision = decideSharedSignedUrl(
      rows.get(path),
      target.version,
      nowMs
    );
    if (decision.kind === "sign") {
      toSign.push(path);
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
    // 書き込む前に、セッションが今も有効なこと（ログアウト済み・削除済みでないこと）を確かめる
    const verifiedUserId = await resolveRequester(supabaseAdmin, req);
    if (verifiedUserId !== userId) return jsonError("認証が必要です", 401);

    const { data: signedItems, error: signError } = await supabaseAdmin.storage
      .from(SHARED_SIGNED_URL_BUCKET)
      .createSignedUrls(toSign, SHARED_SIGNED_URL_EXPIRES_IN);
    if (signError || !signedItems) {
      // 署名できなかった分は返さない（ブラウザは覚えずに次の表示で問い合わせ直す）
      console.error("署名URLの作成に失敗しました:", signError);
    } else {
      const signedByPath = new Map<string, string>();
      for (const item of signedItems) {
        if (!item.error && item.path && item.signedUrl)
          signedByPath.set(item.path, item.signedUrl);
      }
      const saveRows = toSign.map((path) => {
        const target = targets.get(path)!;
        const signedUrl = signedByPath.get(path) ?? null;
        if (signedUrl) {
          for (const url of target.urls)
            response.signed[url] = {
              url: signedUrl,
              reuseForMs: FRESH_SIGNED_URL_REUSE_MS,
            };
        } else {
          for (const url of target.urls)
            response.missing[url] = MISSING_REUSE_MS;
        }
        // 有効期限は署名を頼む前の時刻から数え、実際より短めに見積もる
        const lifetimeMs = signedUrl
          ? SHARED_SIGNED_URL_EXPIRES_IN * 1000
          : MISSING_REUSE_MS;
        // 保存済みの版の方が新しい（古い URL で問い合わせた人が署名し直した）ときは、版を戻さない
        const stored = rows.get(path);
        return {
          path,
          version: stored?.has_entry
            ? newerVersion(stored.version ?? "", target.version)
            : target.version,
          signed_url: signedUrl,
          expires_at: new Date(nowMs + lifetimeMs).toISOString(),
          updated_at: new Date(nowMs).toISOString(),
        };
      });
      // パスごとに 1 行なので上書きだけで済む（差し替え前の写真の行は残らない）
      const { error: saveError } = await supabaseAdmin
        .from("avatar_signed_urls")
        .upsert(saveRows, { onConflict: "path" });
      // 保存に失敗しても、この人には署名した URL を返す（次の人がもう一度署名する）
      if (saveError) console.error("署名URLの保存に失敗しました:", saveError);
    }
  }

  return NextResponse.json(response);
}
