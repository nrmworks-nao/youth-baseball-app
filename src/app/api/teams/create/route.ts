import {
  createAdminClient,
  jsonError,
  resolveRequester,
} from "@/lib/supabase/api-auth";
import { NextResponse } from "next/server";
import {
  ONBOARDING_PATH,
  isMembershipStateRow,
  resolveMembershipDestination,
} from "@/lib/utils/invite-membership";
import { createInviteCode, getDefaultInviteExpiry } from "@/lib/utils/invite-code";

const VALID_PERMISSION_GROUPS = [
  "director", "president", "vice_president", "captain", "coach", "treasurer", "publicity", "parent",
];

/**
 * チーム新規作成API
 * - teamsテーブルにINSERT（招待コード自動生成付き）
 * - team_membersテーブルに作成者を is_admin=true として登録
 *
 * Authorization ヘッダのトークンのみを認可根拠とし、body の userId は信用しない
 * （なりすまし防止。以前の実装は body の userId をそのまま作成者にしており、
 * 他人のユーザーUUIDを知っていれば無認証でその人名義のチームを作成できた）。
 * 後方互換のため body に userId を含めることは許容するが、セッションの本人と
 * 一致しない場合は拒否する。
 *
 * 1ユーザー1チーム制限（要件定義書 F-AUTH-002）は API 側でも担保する。
 * 在籍中のチームがある・参加申請の承認待ちがある場合は作成しない
 * （/onboarding の振り分け〔resolveMembershipDestination〕と同じ判定）。
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { name, region, league, userId, permissionGroup } = body as {
      name?: string;
      region?: string;
      league?: string;
      userId?: string;
      permissionGroup?: string;
    };

    const supabaseAdmin = createAdminClient();
    const requesterId = await resolveRequester(supabaseAdmin, req);
    if (!requesterId) return jsonError("認証が必要です", 401);
    if (userId && userId !== requesterId) {
      return jsonError("権限がありません", 403);
    }

    const resolvedPermissionGroup =
      permissionGroup && VALID_PERMISSION_GROUPS.includes(permissionGroup)
        ? permissionGroup
        : "director";

    // バリデーション
    if (typeof name !== "string" || name.trim().length === 0 || name.trim().length > 100) {
      return jsonError("チーム名は1〜100文字で入力してください", 400);
    }

    // 1ユーザー1チーム制限: 本人の所属状況を在籍状態を問わず確認する
    const { data: memberships, error: membershipsError } = await supabaseAdmin
      .from("team_members")
      .select("is_active, left_at")
      .eq("user_id", requesterId);

    if (membershipsError) {
      console.error("team_members取得エラー:", membershipsError);
      return jsonError("チームの作成に失敗しました", 500);
    }
    const destination = resolveMembershipDestination(
      (memberships ?? []).filter(isMembershipStateRow)
    );
    if (destination !== ONBOARDING_PATH) {
      return jsonError(
        "既にチームに所属しているか、参加申請の承認待ちのため、新しいチームは作成できません",
        409
      );
    }

    // 招待コード生成（暗号学的乱数。既定で有効期限つき）
    const inviteCode = createInviteCode();
    // チーム作成
    const { data: team, error: teamError } = await supabaseAdmin
      .from("teams")
      .insert({
        name: name.trim(),
        region: region?.trim() || null,
        league: league?.trim() || null,
        created_by: requesterId,
        invite_code: inviteCode,
        invite_expires_at: getDefaultInviteExpiry(),
        // 招待リンクが漏れても第三者が即メンバーにならないよう、新規チームは承認制 ON で始める
        // （DB 既定値は FALSE のまま。既存チームの設定値は変えず、設定画面で切り替えられる）
        require_approval: true,
      })
      .select()
      .single();

    if (teamError) {
      console.error("チーム作成エラー:", teamError);
      return jsonError("チームの作成に失敗しました", 500);
    }

    // 作成者をチーム管理者としてメンバー追加（is_admin=true は DB トリガで
    // 役員以外なら is_admin_manual に読み替えられ、役員なら自動付与になる）
    const memberPayload = {
      team_id: team.id,
      user_id: requesterId,
      permission_group: resolvedPermissionGroup,
      is_admin: true,
      display_title: null,
      is_active: true,
    };

    const { error: memberError } = await supabaseAdmin
      .from("team_members")
      .insert(memberPayload)
      .select()
      .single();

    if (memberError) {
      console.error("メンバー追加エラー:", memberError);
      // ロールバック: チーム削除
      await supabaseAdmin.from("teams").delete().eq("id", team.id);
      return jsonError("チームメンバーの登録に失敗しました", 500);
    }

    return NextResponse.json({ success: true, team });
  } catch (err) {
    console.error("チーム作成APIエラー:", err);
    return jsonError("チーム作成中にエラーが発生しました", 500);
  }
}
