import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchVerifiedUserId } from "@/lib/supabase/api-auth";
import {
  sendGroupNotification,
  formatPostNotification,
  formatEventNotification,
  formatPaymentNotification,
  formatProductNotification,
  formatNotificationMessage,
} from "@/lib/line/notify";

/**
 * 通知タイプ → 個人通知設定キー（users.notification_settings）の対応表（F-NOTIF-002）
 * 対応キーがない通知タイプはデフォルトで通知する（安全側に倒す）
 * 注: photo_report（F-ALB-003、管理者宛のモデレーション通知）は個人設定に
 *     連動させず常に通知するため、意図的に対応表へ含めていない
 */
/** reference_id の UUID 形式チェック（不正な値は null として保存する） */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOTIFICATION_TYPE_TO_SETTING_KEY: Record<string, string> = {
  post: "post",
  event: "schedule",
  payment: "accounting",
  shop: "post", // ショップ通知は post カテゴリに含める
  match_request: "schedule", // 練習試合は schedule カテゴリ
  badge: "post", // バッジ通知は post カテゴリ
  ranking: "ranking", // 週次ランキング通知（F-RANK-002）
};

/**
 * LINE通知送信API
 * クライアントから呼び出して、チームのLINEグループに通知を送信する
 * 同時にnotificationsテーブルにレコードを作成する
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      team_id,
      notification_type,
      title,
      message_body,
      link,
      reference_type,
      reference_id,
      // 個別通知用
      target_user_ids,
      // メタデータ
      meta,
    } = body as {
      team_id: string;
      notification_type: string;
      title: string;
      message_body?: string;
      link?: string;
      reference_type?: string;
      reference_id?: string;
      target_user_ids?: string[];
      meta?: {
        author_name?: string;
        event_title?: string;
        amount?: number;
        product_name?: string;
        comment?: string;
        opponent_team?: string;
        player_name?: string;
        badge_category?: string;
      };
    };

    if (!team_id || !notification_type || !title) {
      return NextResponse.json(
        { error: "team_id, notification_type, title are required" },
        { status: 400 }
      );
    }

    const supabase = createServerClient();

    // Authorizationヘッダーからトークンを取得してユーザー検証
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }

    // 認証ユーザーの取得
    const callerUserId = await fetchVerifiedUserId(supabase, token);
    if (!callerUserId) {
      return NextResponse.json({ error: "認証に失敗しました" }, { status: 401 });
    }

    // 呼び出し元がteam_idのメンバーであることを確認
    const { data: membership } = await supabase
      .from("team_members")
      .select("id")
      .eq("team_id", team_id)
      .eq("user_id", callerUserId)
      .eq("is_active", true)
      .single();

    if (!membership) {
      return NextResponse.json({ error: "このチームへのアクセス権限がありません" }, { status: 403 });
    }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

    // LINE設定を取得
    const { data: lineConfig } = await supabase
      .from("team_line_config")
      .select("*")
      .eq("team_id", team_id)
      .single();

    // 通知カテゴリ別のフラグチェック
    const shouldSendLine = lineConfig?.is_active && lineConfig?.line_group_id && (() => {
      switch (notification_type) {
        case "post": return lineConfig.notify_post !== false;
        case "event": return lineConfig.notify_event !== false;
        case "payment": return lineConfig.notify_payment !== false;
        case "shop": return lineConfig.notify_shop !== false;
        // 写真の報告は管理者宛の個別通知のみ（グループLINEに流すと報告の存在が全員に見えるため）
        case "photo_report": return false;
        default: return true;
      }
    })();

    // LINE通知送信（失敗してもメイン処理は継続）
    if (shouldSendLine && lineConfig?.line_channel_access_token) {
      try {
        let lineMessage: string;
        switch (notification_type) {
          case "post":
            lineMessage = formatPostNotification(
              meta?.author_name ?? "",
              title,
              appUrl
            );
            break;
          case "event":
            lineMessage = formatEventNotification(
              meta?.author_name ?? "",
              meta?.event_title ?? title,
              appUrl
            );
            break;
          case "payment":
            lineMessage = formatPaymentNotification(
              title,
              meta?.amount ?? 0,
              appUrl
            );
            break;
          case "shop":
            lineMessage = formatProductNotification(
              meta?.author_name ?? "",
              meta?.product_name ?? title,
              meta?.comment ?? "",
              appUrl
            );
            break;
          case "match_request":
            lineMessage = formatNotificationMessage({
              senderName: meta?.opponent_team ?? "",
              category: "練習試合",
              preview: title,
              deepLink: link ? `${appUrl}${link}` : `${appUrl}/teams/matches`,
            });
            break;
          case "badge":
            lineMessage = formatNotificationMessage({
              senderName: "表彰",
              category: meta?.badge_category ?? "バッジ",
              preview: `${meta?.player_name ?? ""}さんが表彰されました！`,
              deepLink: `${appUrl}/kids`,
            });
            break;
          default:
            lineMessage = formatNotificationMessage({
              senderName: "",
              category: notification_type,
              preview: title,
              deepLink: link ? `${appUrl}${link}` : undefined,
            });
        }

        await sendGroupNotification(
          lineConfig.line_group_id,
          lineMessage,
          { channelAccessToken: lineConfig.line_channel_access_token }
        );
      } catch (lineError) {
        console.error("LINE通知送信エラー:", lineError);
        // LINE通知送信が失敗してもメイン処理は成功として扱う
      }
    }

    // notificationsテーブルにレコード作成
    // target_user_idsが指定されている場合は各ユーザーに通知（チームメンバーであることを検証）
    // 指定されていない場合はチームメンバー全員に通知
    let resolvedUserIds: string[] = [];
    if (target_user_ids && target_user_ids.length > 0) {
      // 指定されたuser_idsが全てteam_idのアクティブメンバーであることを確認
      // チーム外ユーザーIDは自動的に除外される
      const { data: verifiedMembers } = await supabase
        .from("team_members")
        .select("user_id")
        .eq("team_id", team_id)
        .eq("is_active", true)
        .in("user_id", target_user_ids);
      resolvedUserIds = verifiedMembers?.map((m: { user_id: string }) => m.user_id) ?? [];
    } else {
      // チーム全員に通知
      const { data: members } = await supabase
        .from("team_members")
        .select("user_id")
        .eq("team_id", team_id)
        .eq("is_active", true);
      resolvedUserIds = members?.map((m: { user_id: string }) => m.user_id) ?? [];
    }

    // 個人の通知設定（users.notification_settings）でフィルタ（F-NOTIF-002）
    // 対応する設定キーが false のユーザーには通知レコードを作成しない
    const settingKey = NOTIFICATION_TYPE_TO_SETTING_KEY[notification_type];
    if (settingKey && resolvedUserIds.length > 0) {
      const { data: userSettings } = await supabase
        .from("users")
        .select("id, notification_settings")
        .in("id", resolvedUserIds);
      if (userSettings) {
        const disabledUserIds = new Set(
          (userSettings as { id: string; notification_settings: Record<string, boolean> | null }[])
            .filter((u) => u.notification_settings?.[settingKey] === false)
            .map((u) => u.id)
        );
        resolvedUserIds = resolvedUserIds.filter((id) => !disabledUserIds.has(id));
      }
    }

    if (resolvedUserIds.length > 0) {
      const resolvedReferenceType =
        typeof reference_type === "string" && reference_type ? reference_type : null;
      const resolvedReferenceId =
        typeof reference_id === "string" && UUID_PATTERN.test(reference_id) ? reference_id : null;
      const notifications = resolvedUserIds.map((userId: string) => ({
        team_id,
        user_id: userId,
        title,
        body: message_body ?? null,
        notification_type,
        link: link ?? null,
        reference_type: resolvedReferenceType,
        reference_id: resolvedReferenceId,
        is_sent_line: !!shouldSendLine,
      }));

      const { error: insertError } = await supabase
        .from("notifications")
        .insert(notifications);

      if (insertError) {
        console.error("通知レコード作成エラー:", insertError);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("通知送信APIエラー:", err);
    return NextResponse.json(
      { error: "通知送信に失敗しました" },
      { status: 500 }
    );
  }
}
