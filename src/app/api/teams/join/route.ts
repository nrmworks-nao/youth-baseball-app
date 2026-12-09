import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { findTeamByValidInviteCode, fetchVerifiedUserId } from "@/lib/supabase/api-auth";
import { normalizePosition } from "@/lib/utils/player-options";
import { ONE_TEAM_LIMIT_ERROR_MESSAGE } from "@/lib/constants/team-membership";
import type { RejoinedTeamMember, TeamMemberRejoinSnapshot } from "@/types";

/**
 * rejoin_team_member の戻り値（team_members 行）の型ガード。
 * 再参加後の判定・巻き戻しに使う列だけを確認する
 */
function isRejoinedMember(
  value: unknown
): value is RejoinedTeamMember {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.is_active === "boolean" &&
    typeof row.created_at === "string" &&
    (row.left_at === null || typeof row.left_at === "string")
  );
}

/**
 * 再参加の途中で失敗したとき、再利用した team_members 行を退団済みの状態に戻す。
 * 行を削除すると退団の履歴が消えるため、再参加前に取得した値をそのまま書き戻す。
 * 承認待ち → 退団済み（left_at の再設定）は left_at 正規化トリガの service_role の枝でのみ許可される。
 * 対象は今回の再参加で更新した行（created_at が再参加時に DB が設定した値のまま）に限定し、
 * その後に別リクエストで再参加し直された行は上書きしない
 */
async function restoreRetiredMembership(
  supabaseAdmin: SupabaseClient,
  snapshot: TeamMemberRejoinSnapshot,
  rejoinedCreatedAt: string
) {
  const { error } = await supabaseAdmin
    .from("team_members")
    .update({
      is_active: false,
      left_at: snapshot.left_at,
      // 承認待ちの行でのみ意味を持つ値（再参加の申請の目印）のため、退団済みに戻すときは消す
      previous_left_at: null,
      permission_group: snapshot.permission_group,
      // is_admin は DB トリガ（sync_is_admin_team_members）が自動計算するため書かない。
      // is_admin を直接書くとトリガの互換の読み替えで is_admin_manual が上書きされるため、
      // 再参加（rejoin_team_member）でリセットした個別付与フラグを明示的に書き戻す
      is_admin_manual: snapshot.is_admin_manual,
      display_title: snapshot.display_title,
      experience: snapshot.experience,
      motivation: snapshot.motivation,
      joined_at: snapshot.joined_at,
      created_at: snapshot.created_at,
    })
    .eq("id", snapshot.id)
    .eq("created_at", rejoinedCreatedAt);
  if (error) {
    console.error("team_members再参加の巻き戻しエラー:", {
      memberId: snapshot.id,
      error,
    });
  }
}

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
    const authUserId = await fetchVerifiedUserId(supabaseAdmin, token);
    if (!authUserId) {
      return NextResponse.json(
        { error: "認証に失敗しました" },
        { status: 401 }
      );
    }
    // userId はセッション由来に一本化。旧クライアントが body で userId を
    // 送ってきた場合は、セッションと一致することを確認する
    if (bodyUserId && bodyUserId !== authUserId) {
      return NextResponse.json({ error: "権限がありません" }, { status: 403 });
    }
    const userId = authUserId;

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

    // 本人の所属状況を在籍状態を問わず取得する。
    // team_members は (team_id, user_id) が UNIQUE で、退会は論理削除（is_active = false・left_at 設定）のため、
    // 招待先チームの行が既にあるかどうかで INSERT（新規参加）と既存行の再利用（再参加）を切り替える。
    // 退団済み行の巻き戻し用に、再参加で書き換える列を含めて取得する
    const { data: existingMemberships, error: membershipsError } = await supabaseAdmin
      .from("team_members")
      .select(
        "id, team_id, is_active, left_at, permission_group, is_admin_manual, display_title, experience, motivation, joined_at, created_at"
      )
      .eq("user_id", userId);

    if (membershipsError) {
      console.error("team_members取得エラー:", membershipsError);
      return NextResponse.json(
        { error: "チームへの参加に失敗しました" },
        { status: 500 }
      );
    }

    const memberships: TeamMemberRejoinSnapshot[] = existingMemberships ?? [];
    const ownMembership = memberships.find((m) => m.team_id === teamId);

    if (ownMembership?.is_active) {
      return NextResponse.json(
        { error: "既にこのチームに参加しています" },
        { status: 409 }
      );
    }

    // 1ユーザー1チーム制限（別チームに在籍中なら参加不可）
    if (memberships.some((m) => m.team_id !== teamId && m.is_active)) {
      return NextResponse.json(
        { error: ONE_TEAM_LIMIT_ERROR_MESSAGE },
        { status: 409 }
      );
    }

    // 承認待ち（is_active = false かつ left_at IS NULL）の二重申請は受け付けない
    if (ownMembership && !ownMembership.left_at) {
      return NextResponse.json(
        { error: "既にこのチームへの参加を申請中です。承認をお待ちください。" },
        { status: 409 }
      );
    }

    // ここで ownMembership があれば退団済み（is_active = false かつ left_at あり）の行
    const retiredMembership = ownMembership ?? null;
    const isActive = !team.require_approval;

    // ユーザーの電話番号・表示名更新
    const userUpdate: Record<string, string> = { display_name: displayName };
    if (phone) userUpdate.phone = phone;
    await supabaseAdmin
      .from("users")
      .update(userUpdate)
      .eq("id", userId);

    let member: { id: string };
    // 再参加で更新した行の created_at（巻き戻しの対象特定に使う）
    let rejoinedCreatedAt: string | null = null;
    if (retiredMembership) {
      // 再参加: 新しい行は作らず退団済みの行を再利用する。
      // 以前のロール・管理者権限・役職由来の情報はリセットし、joined_at / created_at は DB の now() で
      // 再参加日時にする（承認・拒否 API が created_at を申請日時として使うため）。
      // 条件付き UPDATE（退団済みの行のみ）は rejoin_team_member に集約している
      const { data: rejoinedRows, error: rejoinError } = await supabaseAdmin.rpc(
        "rejoin_team_member",
        { p_team_id: teamId, p_user_id: userId, p_is_active: isActive }
      );

      if (rejoinError) {
        console.error("team_members再参加エラー:", rejoinError);
        return NextResponse.json(
          { error: "チームへの参加に失敗しました" },
          { status: 500 }
        );
      }
      const rejoined = Array.isArray(rejoinedRows) ? rejoinedRows[0] : undefined;
      if (!isRejoinedMember(rejoined)) {
        // 取得後に別リクエストで再参加済み・状態が変わった等で、退団済みの行ではなくなっている
        return NextResponse.json(
          { error: "参加状況が変わりました。ページを再読み込みしてください。" },
          { status: 409 }
        );
      }
      if (rejoined.left_at) {
        // left_at が解除されていない（トリガが旧定義のまま等）と、承認待ち一覧に載らない申請になる
        console.error("team_members再参加エラー: left_at が解除されていません", {
          memberId: rejoined.id,
        });
        await restoreRetiredMembership(
          supabaseAdmin,
          retiredMembership,
          rejoined.created_at
        );
        return NextResponse.json(
          { error: "チームへの参加に失敗しました" },
          { status: 500 }
        );
      }
      member = rejoined;
      rejoinedCreatedAt = rejoined.created_at;
    } else {
      // 新規参加
      const { data: inserted, error: memberError } = await supabaseAdmin
        .from("team_members")
        .insert({
          team_id: teamId,
          user_id: userId,
          permission_group: "parent",
          is_admin: false,
          display_title: null,
          is_active: isActive,
        })
        .select("id")
        .single();

      if (memberError) {
        // 所属状況の確認後に同じユーザーの行が作られた（二重送信など）場合は一意制約違反になる
        if (memberError.code === "23505") {
          return NextResponse.json(
            { error: "既にこのチームへの参加を受け付けています。ページを再読み込みしてください。" },
            { status: 409 }
          );
        }
        console.error("team_members追加エラー:", memberError);
        return NextResponse.json(
          { error: "チームへの参加に失敗しました" },
          { status: 500 }
        );
      }
      member = inserted;
    }

    // この申請で紐づけた選手（リクエストの順序どおり）。
    // 再参加では以前の在籍時の紐づけが user_children に残っているため、user_children 全件ではなく
    // この申請の分だけを返す（呼び出し側は新規選手の写真アップロード先の対応付けに使う）
    const linkedPlayerIds: string[] = [];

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
          // ロールバック: 新規参加なら作成したメンバー行を削除、再参加なら退団済みの状態に戻す
          if (retiredMembership) {
            if (rejoinedCreatedAt) {
              await restoreRetiredMembership(
                supabaseAdmin,
                retiredMembership,
                rejoinedCreatedAt
              );
            }
          } else {
            await supabaseAdmin
              .from("team_members")
              .delete()
              .eq("id", member.id);
          }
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
      // 紐づけに失敗しても、呼び出し側の「新規選手 ↔ 写真」の対応がずれないよう選手は一覧に含める
      if (!linkedPlayerIds.includes(playerId)) {
        linkedPlayerIds.push(playerId);
      }

      // 保護者間の子供情報共有
      await shareChildWithRelatedGuardians(
        supabaseAdmin,
        userId,
        playerId,
        teamId
      );
    }

    // この申請で紐づけた選手一覧を返す（写真アップロード用）
    return NextResponse.json({
      success: true,
      isActive,
      memberId: member.id,
      playerIds: linkedPlayerIds,
    });
  } catch (err) {
    console.error("チーム参加APIエラー:", err);
    return NextResponse.json(
      { error: "処理に失敗しました" },
      { status: 500 }
    );
  }
}
