import { NextResponse } from "next/server";
import {
  createAdminClient,
  isActiveTeamMember,
  jsonError,
  resolveRequester,
} from "@/lib/supabase/api-auth";
import {
  ensurePushConfigured,
  sendTeamPush,
  PUSH_TYPE_TO_SETTING_KEY,
} from "@/lib/push/server";

const TITLE_MAX_LENGTH = 100;
const BODY_MAX_LENGTH = 200;
const TAG_MAX_LENGTH = 100;

/** 遷移先はアプリ内のパス（"/" 始まり、"//" 始まりは不可）のみ */
function isSafePath(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//");
}

/**
 * Web Push 通知の送信 API
 *
 * body: { teamId, title, body?, url?, tag?, notificationType?, excludeUserId? }
 * teamId の在籍メンバーの購読（push_subscriptions）へ通知を送る。
 * - 通知のタイトルには「チーム名: 」を前置する（複数チームに所属していても発信元がわかるように。
 *   呼び出し側は「📝 新しい連絡」などの汎用タイトルのままでよい）
 * - 送信者（Authorization ヘッダのユーザー）本人と excludeUserId には送らない
 * - notificationType（post / event）を指定すると、個人の通知設定で該当カテゴリを
 *   オフにしているユーザーには送らない（LINE / アプリ内通知と同じ扱い）
 * - push サービスが 404 / 410 を返した購読は削除する
 * - 個々の送信失敗はログに残し、レスポンスは成功として返す（本体の処理を止めない）
 *
 * 認可: 送信者が teamId の在籍メンバーであること（連絡の投稿は全メンバーが可能なため）。
 * 認証チェックは入力検証より前に行う（未認証に入力エラーの有無を返さない）。
 */
export async function POST(req: Request) {
  try {
    const supabaseAdmin = createAdminClient();
    const body = await req.json().catch(() => ({}));
    const {
      teamId,
      title,
      body: message,
      url,
      tag,
      notificationType,
      excludeUserId,
    } = body as {
      teamId?: unknown;
      title?: unknown;
      body?: unknown;
      url?: unknown;
      tag?: unknown;
      notificationType?: unknown;
      excludeUserId?: unknown;
    };

    if (typeof teamId !== "string" || !teamId) {
      return jsonError("チームIDが必要です", 400);
    }

    const userId = await resolveRequester(supabaseAdmin, req);
    if (!userId) return jsonError("認証が必要です", 401);
    if (!(await isActiveTeamMember(supabaseAdmin, userId, teamId))) {
      return jsonError("このチームへのアクセス権限がありません", 403);
    }

    if (typeof title !== "string" || title.trim().length === 0) {
      return jsonError("タイトルが必要です", 400);
    }
    if (message !== undefined && typeof message !== "string") {
      return jsonError("本文の形式が正しくありません", 400);
    }
    if (url !== undefined && (typeof url !== "string" || !isSafePath(url))) {
      return jsonError("遷移先の形式が正しくありません", 400);
    }
    if (tag !== undefined && (typeof tag !== "string" || tag.length > TAG_MAX_LENGTH)) {
      return jsonError("tag の形式が正しくありません", 400);
    }
    if (
      notificationType !== undefined &&
      (typeof notificationType !== "string" || !(notificationType in PUSH_TYPE_TO_SETTING_KEY))
    ) {
      return jsonError("通知タイプの形式が正しくありません", 400);
    }
    if (excludeUserId !== undefined && typeof excludeUserId !== "string") {
      return jsonError("除外ユーザーの形式が正しくありません", 400);
    }

    // VAPID キー未設定の環境ではプッシュ通知を無効にする（呼び出し元の処理は成功扱い）
    if (!ensurePushConfigured()) {
      return NextResponse.json({ success: true, sent: 0, failed: 0, removed: 0, configured: false });
    }

    // どのチームからの通知かわかるように、タイトルにチーム名を前置する
    const { data: team, error: teamError } = await supabaseAdmin
      .from("teams")
      .select("name")
      .eq("id", teamId)
      .maybeSingle();
    if (teamError) {
      console.error("プッシュ通知: チーム名取得エラー:", teamError);
    }
    const teamName = (team?.name ?? "").trim() || "チーム";
    const notificationTitle = `${teamName}: ${title.trim()}`;

    const result = await sendTeamPush(supabaseAdmin, {
      teamId,
      payload: {
        title: notificationTitle.slice(0, TITLE_MAX_LENGTH),
        body: (message ?? "").trim().slice(0, BODY_MAX_LENGTH),
        url: url ?? "/home",
        ...(tag ? { tag } : {}),
      },
      // 送信者本人（＝投稿者・編集者）には送らない
      excludeUserIds: excludeUserId ? [userId, excludeUserId] : [userId],
      settingKey: notificationType ? PUSH_TYPE_TO_SETTING_KEY[notificationType] : undefined,
    });

    return NextResponse.json({ success: true, ...result, configured: true });
  } catch (err) {
    console.error("プッシュ通知送信APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
