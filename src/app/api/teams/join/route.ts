import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { findTeamByValidInviteCode } from "@/lib/supabase/api-auth";
import { normalizePosition } from "@/lib/utils/player-options";

/**
 * 同じ子供を共有している他の保護者にも新しい子供を自動追加する
 */
async function shareChildWithRelatedGuardians(
  supabaseAdmin: SupabaseClient,
  currentUserId: string,
  newPlayerId: string,
  teamId: string
) {
  const { data: myChildren } = await supabaseAdmin
    .from("user_children")
    .select("player_id")
    .eq("user_id", currentUserId);

  if (!myChildren || myChildren.length === 0) return;

  const myPlayerIds = myChildren
    .map((c: { player_id: string }) => c.player_id)
    .filter((id: string) => id !== newPlayerId);

  if (myPlayerIds.length === 0) return;

  const { data: relatedGuardians } = await supabaseAdmin
    .from("user_children")
    .select("user_id, relationship")
    .in("player_id", myPlayerIds)
    .neq("user_id", currentUserId);

  if (!relatedGuardians || relatedGuardians.length === 0) return;

  const uniqueGuardians = [
    ...new Map(
      relatedGuardians.map((g: { user_id: string; relationship: string }) => [g.user_id, g.relationship])
    ),
  ];

  for (const [guardianUserId, relationship] of uniqueGuardians) {
    await supabaseAdmin.from("user_children").upsert(
      {
        user_id: guardianUserId,
        player_id: newPlayerId,
        relationship: relationship,
        team_id: teamId,
      },
      { onConflict: "user_id,player_id" }
    );
  }
}

interface ChildEntry {
  existingPlayerId?: string;
  newPlayer?: {
    name: string;
    number?: number;
    grade?: number;
    position?: string;
    throwing_hand?: string;
    batting_hand?: string;
  };
  relationship: string;
}

/**
 * チーム参加API（トランザクション処理）
 * - team_members追加
 * - players登録（新規）or 既存選手紐づけ
 * - user_children紐づけ
 * - users.phone更新
 *
 * 多対多対応: 既存選手の選択 + 新規選手の登録 + 子供ごとの関係性
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      inviteCode,
      teamId: bodyTeamId,
      userId: bodyUserId,
      displayName,
      phone,
      children,
      // 後方互換: 旧形式のリクエストもサポート
      relationship: legacyRelationship,
      players: legacyPlayers,
    } = body as {
      inviteCode?: string;
      teamId?: string;
      userId?: string;
      displayName: string;
      phone?: string;
      children?: ChildEntry[];
      // 後方互換
      relationship?: string;
      players?: {
        name: string;
        number?: number;
        grade?: number;
        position?: string;
        throwing_hand?: string;
        batting_hand?: string;
      }[];
    };

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Authorizationヘッダーのトークンでリクエスタを検証（なりすまし防止）
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    const {
      data: { user: authUser },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authUser) {
      return NextResponse.json(
        { error: "認証に失敗しました" },
        { status: 401 }
      );
    }
    // userId はセッション由来に一本化。旧クライアントが body で userId を
    // 送ってきた場合は、セッションと一致することを確認する
    if (bodyUserId && bodyUserId !== authUser.id) {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }
    const userId = authUser.id;

    // 新形式と旧形式を統合
    const childEntries: ChildEntry[] | undefined = children ?? legacyPlayers?.map((p): ChildEntry => ({
      newPlayer: p,
      relationship: legacyRelationship || "父",
    }));

    if (!inviteCode || !displayName || !childEntries?.length) {
      return NextResponse.json(
        { error: "必須項目が不足しています" },
        { status: 400 }
      );
    }

    // 学年バリデーション
    for (const child of childEntries) {
      if (child.newPlayer?.grade != null && (child.newPlayer.grade < 1 || child.newPlayer.grade > 6)) {
        return NextResponse.json(
          { error: "学年は1〜6の範囲で入力してください" },
          { status: 400 }
        );
      }
    }

    // 招待コードからチームをサーバーサイドで解決する。
    // クライアントが送る teamId をそのまま信用すると、招待リンクを持たない
    // 認証ユーザーが任意のチームへ参加し、existingPlayerId 経由で他チームの
    // 子供への自己リンクを作成できてしまう。招待コードの所持をもって
    // 当該チームへの参加権限（既存選手との紐づけを含む）とみなす。
    // 承認制チーム（require_approval）では is_active = FALSE で登録され、
    // 管理者承認までチームデータへのアクセスは制限される
    // コード一致と有効期限の検証は共通ヘルパーに集約している
    // （消費箇所ごとに条件がコピーされて片方だけ欠けるのを防ぐため）
    const team = await findTeamByValidInviteCode(supabaseAdmin, inviteCode);

    if (!team) {
      return NextResponse.json(
        { error: "招待リンクが無効か期限切れです" },
        { status: 404 }
      );
    }

    // 旧クライアントが body で teamId を送ってきた場合は、
    // 招待コードのチームと一致することを確認する
    if (bodyTeamId && bodyTeamId !== team.id) {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }
    const teamId = team.id;

    // 既に別チームに所属しているかチェック（1ユーザー1チーム制限）
    const { data: existingMemberships } = await supabaseAdmin
      .from("team_members")
      .select("id, team_id")
      .eq("user_id", userId)
      .eq("is_active", true);

    if (existingMemberships && existingMemberships.length > 0) {
      const isSameTeam = existingMemberships.some((m) => m.team_id === teamId);
      if (isSameTeam) {
        return NextResponse.json(
          { error: "既にこのチームに参加しています" },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "既に別のチームに所属しています。先に現在のチームを退会してください。" },
        { status: 409 }
      );
    }

    const isActive = !team.require_approval;

    // ユーザーの電話番号・表示名更新
    const userUpdate: Record<string, string> = { display_name: displayName };
    if (phone) userUpdate.phone = phone;
    await supabaseAdmin
      .from("users")
      .update(userUpdate)
      .eq("id", userId);

    // team_members追加
    const { data: member, error: memberError } = await supabaseAdmin
      .from("team_members")
      .insert({
        team_id: teamId,
        user_id: userId,
        permission_group: "parent",
        is_admin: false,
        display_title: null,
        is_active: isActive,
      })
      .select()
      .single();

    if (memberError) {
      console.error("team_members追加エラー:", memberError);
      return NextResponse.json(
        { error: "チームへの参加に失敗しました" },
        { status: 500 }
      );
    }

    // 選手登録 + 紐づけ
    for (const child of childEntries) {
      let playerId: string;

      if (child.existingPlayerId) {
        // 既存選手と紐づけ（選手がチームに属しているか確認）
        const { data: existingPlayer } = await supabaseAdmin
          .from("players")
          .select("id")
          .eq("id", child.existingPlayerId)
          .eq("team_id", teamId)
          .eq("is_active", true)
          .single();

        if (!existingPlayer) {
          console.error("既存選手が見つかりません:", child.existingPlayerId);
          continue;
        }
        playerId = existingPlayer.id;
      } else if (child.newPlayer) {
        // 新規選手を登録
        const { data: newPlayer, error: playerError } = await supabaseAdmin
          .from("players")
          .insert({
            team_id: teamId,
            name: child.newPlayer.name,
            number: child.newPlayer.number || null,
            grade: child.newPlayer.grade || null,
            // 表記ゆれ（旧カタカナ表記）を正規化し、許可値以外は保存しない。
            // 管理者の編集APIはホワイトリスト検証するため、ここで揃えないと
            // 招待経由で登録された選手が後から編集できなくなる
            position: child.newPlayer.position
              ? normalizePosition(child.newPlayer.position)
              : null,
            throwing_hand: child.newPlayer.throwing_hand || null,
            batting_hand: child.newPlayer.batting_hand || null,
            is_active: isActive,
          })
          .select()
          .single();

        if (playerError) {
          console.error("players追加エラー:", playerError);
          // ロールバック: 作成済みのメンバーを削除
          await supabaseAdmin
            .from("team_members")
            .delete()
            .eq("id", member.id);
          return NextResponse.json(
            { error: "選手登録に失敗しました" },
            { status: 500 }
          );
        }
        playerId = newPlayer.id;
      } else {
        continue;
      }

      // user_children紐づけ（upsertで重複防止）
      const { error: linkError } = await supabaseAdmin
        .from("user_children")
        .upsert(
          {
            user_id: userId,
            player_id: playerId,
            team_id: teamId,
            relationship: child.relationship,
          },
          { onConflict: "user_id,player_id" }
        );

      if (linkError) {
        console.error("user_children追加エラー:", linkError);
      }

      // 保護者間の子供情報共有
      await shareChildWithRelatedGuardians(
        supabaseAdmin,
        userId,
        playerId,
        teamId
      );
    }

    // 登録された選手一覧を返す（写真アップロード用）
    const { data: registeredChildren } = await supabaseAdmin
      .from("user_children")
      .select("player_id")
      .eq("user_id", userId)
      .eq("team_id", teamId);

    return NextResponse.json({
      success: true,
      isActive,
      memberId: member.id,
      playerIds: registeredChildren?.map((c) => c.player_id) ?? [],
    });
  } catch (err) {
    console.error("チーム参加APIエラー:", err);
    return NextResponse.json(
      { error: "処理に失敗しました" },
      { status: 500 }
    );
  }
}
