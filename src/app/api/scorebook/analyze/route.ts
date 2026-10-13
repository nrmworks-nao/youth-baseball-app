import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAccessToken } from "@/lib/supabase/api-auth";
import { callGemini, fetchImageAsBase64 } from "@/lib/gemini/client";
import { buildScorebookPrompt, SCOREBOOK_RESPONSE_SCHEMA } from "@/lib/gemini/scorebook-prompt";
import type { ScorebookAnalysisResult } from "@/types/scorebook-analysis";

function getServiceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

// インメモリレート制限（1ユーザーあたり1時間に10回まで）
// ※ Vercel の複数インスタンスには対応しないが、基本的な保護として機能する
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as {
      gameId: string;
      teamId: string;
      imageUrls: string[];
    };
    const { gameId, teamId, imageUrls } = body;

    if (!gameId || !teamId || !imageUrls?.length) {
      return NextResponse.json({ error: "gameId, teamId, imageUrls は必須です" }, { status: 400 });
    }
    if (imageUrls.length > 20) {
      return NextResponse.json({ error: "画像は最大20枚までです" }, { status: 400 });
    }

    // UUID バリデーション
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(gameId) || !uuidRegex.test(teamId)) {
      return NextResponse.json({ error: "不正なIDです" }, { status: 400 });
    }

    // 認証チェック
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    const token = authHeader.slice(7);

    const userId = await verifyAccessToken(
      createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
      ),
      token
    );
    if (!userId) {
      return NextResponse.json({ error: "認証に失敗しました" }, { status: 401 });
    }

    // レート制限チェック
    const now = Date.now();
    const rateEntry = rateLimitMap.get(userId);
    if (rateEntry && now < rateEntry.resetAt) {
      if (rateEntry.count >= RATE_LIMIT_MAX) {
        return NextResponse.json(
          { error: "AI解析の呼び出し回数が上限に達しました。1時間後に再試行してください。" },
          { status: 429 }
        );
      }
      rateEntry.count++;
    } else {
      rateLimitMap.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    }

    const supabase = getServiceSupabase();

    // 権限チェック: director, coach のいずれか（canManageScorebook と一致）
    const { data: membership } = await supabase
      .from("team_members")
      .select("permission_group")
      .eq("team_id", teamId)
      .eq("user_id", userId)
      .eq("is_active", true)
      .single();

    const allowedGroups = ["director", "coach"];
    if (!membership || !allowedGroups.includes(membership.permission_group)) {
      return NextResponse.json({ error: "スコアブック解析の権限がありません" }, { status: 403 });
    }

    // 選手名一覧取得
    const { data: players } = await supabase
      .from("players")
      .select("id, name, number")
      .eq("team_id", teamId)
      .eq("is_active", true)
      .order("number", { ascending: true });

    const playerNames = (players ?? []).map(
      (p) => `${p.name}${p.number ? `(#${p.number})` : ""}`
    );

    // SSRF 対策: imageUrls を Supabase Storage ホスト名に限定
    const supabaseHostname = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname;
    for (const url of imageUrls) {
      try {
        const parsed = new URL(url);
        if (
          parsed.protocol !== "https:" ||
          parsed.hostname !== supabaseHostname ||
          !parsed.pathname.startsWith("/storage/v1/object/")
        ) {
          return NextResponse.json({ error: "無効な画像URLです" }, { status: 400 });
        }
      } catch {
        return NextResponse.json({ error: "無効な画像URLです" }, { status: 400 });
      }
    }

    // Storage パスを抽出して署名付きURLを並列生成 → base64 変換
    const fetchResults = await Promise.allSettled(
      imageUrls.map(async (url) => {
        const parsed = new URL(url);
        const pathMatch = parsed.pathname.match(
          /^\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)$/
        );
        if (!pathMatch) throw new Error("無効なStorageパスです");
        const [, bucketName, storagePath] = pathMatch;

        // scorebooks バケット以外（albums/avatars等の子供写真）は AI 解析に使用できない
        if (bucketName !== "scorebooks") {
          throw new Error("無効なStorageバケットです");
        }

        // storagePath の先頭セグメントが teamId と一致することを確認（チームをまたいだ画像送信を防止）
        if (!storagePath.startsWith(teamId + "/")) {
          throw new Error("画像URLがチームに属していません");
        }

        const { data: signedData, error: signedError } = await supabase
          .storage.from(bucketName)
          .createSignedUrl(storagePath, 300);
        if (signedError || !signedData?.signedUrl) {
          throw new Error("署名付きURLの生成に失敗しました");
        }
        return fetchImageAsBase64(signedData.signedUrl);
      })
    );

    const imageParts = fetchResults
      .filter(
        (r): r is PromiseFulfilledResult<{ base64: string; mimeType: string }> =>
          r.status === "fulfilled"
      )
      .map(({ value }) => ({
        inline_data: { mime_type: value.mimeType, data: value.base64 },
      }));

    // 失敗した画像はエラーログのみ
    fetchResults.forEach((r, i) => {
      if (r.status === "rejected") {
        console.error(`[Scorebook AI] 画像取得失敗: ${imageUrls[i]}`, r.reason);
      }
    });

    if (imageParts.length === 0) {
      return NextResponse.json({ error: "解析可能な画像がありません" }, { status: 400 });
    }

    // Gemini API 呼び出し
    const prompt = buildScorebookPrompt(playerNames);
    const geminiResponse = await callGemini({
      contents: [{ parts: [...imageParts, { text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: SCOREBOOK_RESPONSE_SCHEMA,
        temperature: 0.1,
        maxOutputTokens: 8192,
      },
    });

    const rawText = geminiResponse.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return NextResponse.json({ error: "AI解析結果が空でした" }, { status: 500 });
    }

    let analysisResult: ScorebookAnalysisResult;
    try {
      analysisResult = JSON.parse(rawText) as ScorebookAnalysisResult;
    } catch {
      // rawText はサーバーログのみに出力し、クライアントには返さない
      console.error("[Scorebook AI] JSON parse error. rawText:", rawText);
      return NextResponse.json(
        { error: "AI解析結果のパースに失敗しました" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, result: analysisResult, players: players ?? [] });
  } catch (err) {
    console.error("[Scorebook AI] Error:", err);
    return NextResponse.json(
      { error: "AI解析中にエラーが発生しました" },
      { status: 500 }
    );
  }
}
