import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { callGemini, fetchImageAsBase64 } from "@/lib/gemini/client";
import { buildScorebookPrompt, SCOREBOOK_RESPONSE_SCHEMA } from "@/lib/gemini/scorebook-prompt";
import type { ScorebookAnalysisResult } from "@/types/scorebook-analysis";

function getServiceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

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

    // 認証チェック
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    const token = authHeader.slice(7);

    const { data: { user }, error: authError } = await createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ).auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: "認証に失敗しました" }, { status: 401 });
    }

    const supabase = getServiceSupabase();

    // 権限チェック: director, captain, vice_president, coach のいずれか
    const { data: membership } = await supabase
      .from("team_members")
      .select("permission_group")
      .eq("team_id", teamId)
      .eq("user_id", user.id)
      .eq("is_active", true)
      .single();

    const allowedGroups = ["director", "captain", "vice_president", "coach"];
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
      (p: { id: string; name: string; number: number | null }) =>
        `${p.name}${p.number ? `(#${p.number})` : ""}`
    );

    // 画像をbase64に変換
    const imageParts: { inline_data: { mime_type: string; data: string } }[] = [];
    for (const url of imageUrls) {
      try {
        const { base64, mimeType } = await fetchImageAsBase64(url);
        imageParts.push({ inline_data: { mime_type: mimeType, data: base64 } });
      } catch (err) {
        console.error(`[Scorebook AI] 画像取得失敗: ${url}`, err);
      }
    }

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
      return NextResponse.json(
        { error: "AI解析結果のパースに失敗しました", rawText },
        { status: 500 }
      );
    }

    if (geminiResponse.usageMetadata) {
      console.log(
        `[Scorebook AI] gameId=${gameId} tokens: prompt=${geminiResponse.usageMetadata.promptTokenCount}, ` +
        `response=${geminiResponse.usageMetadata.candidatesTokenCount}, ` +
        `total=${geminiResponse.usageMetadata.totalTokenCount}`
      );
    }

    return NextResponse.json({ success: true, result: analysisResult, players: players ?? [] });
  } catch (err) {
    console.error("[Scorebook AI] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI解析中にエラーが発生しました" },
      { status: 500 }
    );
  }
}
