import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import crypto from "crypto";

/**
 * LINE Webhook受信エンドポイント
 *
 * - join（Bot がグループに参加）: 何も保存しない（チームを特定できないため自動では紐づけない。Issue #128）
 * - leave（Bot がグループから退出）: そのグループ ID を持つ行の line_group_id を外す
 * - follow（友だち追加）: users.line_id が一致する本人の line_user_id を記録する
 *
 * 署名は運営者のチャネル 1 つ分（LINE_CHANNEL_SECRET）で検証する
 */
export async function POST(request: NextRequest) {
  const body = await request.text();
  const signature = request.headers.get("x-line-signature");

  // 署名検証
  const channelSecret = process.env.LINE_CHANNEL_SECRET;
  if (!channelSecret) {
    return NextResponse.json({ error: "LINE_CHANNEL_SECRET not configured" }, { status: 500 });
  }
  const hash = crypto
    .createHmac("SHA256", channelSecret)
    .update(body)
    .digest("base64");
  if (!signature || hash !== signature) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const events = JSON.parse(body).events;
  const supabase = createServerClient();

  for (const event of events) {
    switch (event.type) {
      case "join": {
        // Bot がグループに参加した時: 何も保存しない。
        // 以前は line_group_id が未設定の「全チーム」の行にこのグループ ID を書き込んでいた
        // （どのチームのグループかを特定していなかったため、無関係なチームに他チームの
        // グループ ID が入り、通知が別チームのグループへ届く事故につながる。Issue #128、ADR-0123）。
        // join イベントにはチームを特定できる情報がないので、自動では紐づけない。
        // グループ ID の設定は、チームを特定した明示的な手続きに限る（docs/OPERATIONS.md 2.3）
        break;
      }
      case "follow": {
        // ユーザーがBotを友達追加した時
        // LINE UserIDをusersテーブルで照合し紐づけを記録
        const lineUserId = event.source.userId;
        if (lineUserId) {
          // line_idが一致するユーザーを検索してline_user_idを記録
          const { data: user } = await supabase
            .from("users")
            .select("id")
            .eq("line_id", lineUserId)
            .single();

          if (user) {
            await supabase
              .from("users")
              .update({ line_user_id: lineUserId })
              .eq("id", user.id);
          } else {
            // line_idで見つからない場合、line_user_idで直接設定
            // ユーザーが後でLIFFログインした時に紐づけされる
          }
        }
        break;
      }
      case "leave": {
        // Botがグループから退出した時
        // team_line_configのline_group_idをクリア
        if (event.source.type === "group") {
          const groupId = event.source.groupId;
          await supabase
            .from("team_line_config")
            .update({ line_group_id: null })
            .eq("line_group_id", groupId);
        }
        break;
      }
      case "message": {
        // TODO: メッセージ受信（将来拡張用）
        break;
      }
    }
  }

  return NextResponse.json({ status: "ok" });
}
