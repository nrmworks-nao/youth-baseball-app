import { type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  requireMemberManager,
} from "@/lib/supabase/api-auth";

/** avatars バケットで選手顔写真に使われる拡張子（uploadPlayerPhoto 参照） */
const AVATAR_EXTENSIONS = ["jpg", "png"] as const;

/**
 * 選手に残っている保護者紐づけ数を取得する。
 * 温存判定・orphan（保護者0名）判定の両方で使うため、ここに集約する
 * （個人を特定できる情報は含まない件数のみを返す）。
 */
async function countRemainingGuardianLinks(
  supabaseAdmin: SupabaseClient,
  playerId: string
): Promise<{ count: number; error: null } | { count: null; error: unknown }> {
  const { count, error } = await supabaseAdmin
    .from("user_children")
    .select("id", { count: "exact", head: true })
    .eq("player_id", playerId);
  if (error) return { count: null, error };
  return { count: count ?? 0, error: null };
}

/**
 * claim（申請行の削除）後に紐づけ整理でエラーが起きた場合の部分成功レスポンス。
 * 申請自体は既に取り消し済みのため 500 にはせず、要フォローとして案内する。
 */
function cleanupFailedAfterClaimResponse() {
  return NextResponse.json({
    success: true,
    cleanupFailed: true,
    unlinked: 0,
    deletedPlayers: 0,
    keptPlayers: 0,
    failedPlayers: 0,
    orphanedPlayers: 0,
    removedPhotos: 0,
  });
}

/**
 * 承認待ちメンバーの拒否API
 *
 * なぜ service_role API に一本化するか:
 *   - クライアント側の実装は user_children を player_id のみで削除しており、
 *     同じ子を紐づけている他の保護者の紐づけまで巻き込んで消してしまう
 *   - players 本体も無条件に削除しており、複数の保護者に共有されている子や、
 *     招待前から在籍している既存選手まで消えてしまう
 *   - 削除件数の検証（0件時の404判定）もクライアント側にはない
 *   本APIは「申請者本人の紐づけ」と「その申請で新規作成された選手のみ」に
 *   削除範囲を限定し、各段階で件数を検証する。
 *
 * 退団済みメンバーの除外:
 *   team_members.is_active = false は「承認待ち」と「退団済み」（退会処理による
 *   論理削除）の両方を意味する。left_at（退団日時）が設定されている行は退団済みと
 *   みなし、拒否の対象外にする。これがないと、退団済みの児童（is_active = false、
 *   created_at が退団者の入会日時以降）が「申請時に新規作成された選手」判定を
 *   誤って通過し、拒否操作で成績データごと物理削除されてしまう。
 *
 * claim-first（先に申請行を削除する）順序にしている理由:
 *   子データの削除を先に行い、最後に team_members を削除する順序だと、処理の
 *   途中で別の管理者が同じ申請を承認した場合に、既に承認された選手のデータだけ
 *   削除された上で team_members の削除が0件になり 404 を返してしまう競合が起きる。
 *   先に team_members 行を「承認待ちのまま」条件で削除して申請を確保（claim）し、
 *   以降はその時点で確定した user_id / created_at を使って子データを処理する。
 *
 * 新規作成選手の物理削除ガード（player_has_records）:
 *   出欠・成績・キッズ記録など players を参照する記録が1件でもある選手は、
 *   「退団時の成績データは匿名化して保持」の方針に従い物理削除せず温存する。
 *
 * 他の保護者の紐づけが残る選手は温存する:
 *   新規作成選手は /api/teams/join の shareChildWithRelatedGuardians で、
 *   申請者以外の在籍中の保護者や、他の承認待ち申請者にも自動的に紐づけられる
 *   場合がある。申請者本人の紐づけを外した後に user_children の残存紐づけが
 *   1件以上あれば、削除すると他家庭・他申請の子を巻き込んでしまうため、
 *   物理削除せず keptPlayers に計上する。
 *
 * 顔写真の削除:
 *   選手を物理削除する場合、avatars/{teamId}/{playerId}.{ext} の顔写真も
 *   合わせて削除する（残存させると孤児ファイルとして残る）。
 *
 * 失敗と温存の区別:
 *   count/fetch/delete/rpc のエラーは温存（業務判断で残す keptPlayers）ではなく
 *   failedPlayers に計上する。呼び出し側はこれを優先的にエラー表示する。
 *
 * claim 後の失敗は部分成功として返す:
 *   team_members の DELETE（claim）が成功した時点で申請は既に取り消し済みのため、
 *   その後の user_children の取得・削除でエラーが起きても 500 にはせず、
 *   success: true・cleanupFailed: true の部分成功として返す。呼び出し側は
 *   「申請は取り消されたが紐づけ整理は要フォロー」として案内する。
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { teamId, memberId } = body as { teamId?: string; memberId?: string };

    if (!teamId) return jsonError("チームIDが必要です", 400);
    if (!memberId) return jsonError("メンバーIDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireMemberManager(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    // 対象の申請を取得（claim 前の状態チェック用）
    const { data: member, error: memberError } = await supabaseAdmin
      .from("team_members")
      .select("id, user_id, team_id, is_active, left_at, created_at")
      .eq("id", memberId)
      .eq("team_id", teamId)
      .maybeSingle();

    if (memberError) {
      console.error("拒否対象メンバー取得エラー:", memberError);
      return jsonError("処理に失敗しました", 500);
    }
    if (!member) return jsonError("申請が見つかりません", 404);
    if (member.left_at) {
      return jsonError("退団済みのメンバーは拒否の対象外です", 400);
    }
    if (member.is_active) {
      return jsonError(
        "在籍中のメンバーは退会処理を使用してください",
        400
      );
    }

    // 先に申請行を削除して確保する（claim）。承認待ちのまま
    // （is_active = false かつ left_at IS NULL）である場合のみ成立する
    const { data: claimedRows, error: claimError } = await supabaseAdmin
      .from("team_members")
      .delete()
      .eq("id", memberId)
      .eq("team_id", teamId)
      .eq("is_active", false)
      .is("left_at", null)
      .select("id, user_id, created_at");

    if (claimError) {
      console.error("申請削除エラー:", claimError);
      return jsonError("処理に失敗しました", 500);
    }
    if (!claimedRows || claimedRows.length === 0) {
      return jsonError(
        "申請が見つかりません（承認済み・退団済みの可能性があります）",
        404
      );
    }
    const claimedMember = claimedRows[0];

    // 申請者が紐づけていた選手を洗い出す
    const { data: childRows, error: childError } = await supabaseAdmin
      .from("user_children")
      .select("player_id")
      .eq("user_id", claimedMember.user_id)
      .eq("team_id", teamId);

    if (childError) {
      console.error("拒否後の紐づけ整理エラー:", {
        teamId,
        memberId,
        userId: claimedMember.user_id,
        error: childError,
      });
      return cleanupFailedAfterClaimResponse();
    }
    const playerIds = [
      ...new Set((childRows ?? []).map((c: { player_id: string }) => c.player_id)),
    ];

    // 申請者本人の紐づけのみ削除する（他の保護者の紐づけには触れない）
    const { data: unlinkedRows, error: unlinkError } = await supabaseAdmin
      .from("user_children")
      .delete()
      .eq("user_id", claimedMember.user_id)
      .eq("team_id", teamId)
      .select("id");

    if (unlinkError) {
      console.error("拒否後の紐づけ整理エラー:", {
        teamId,
        memberId,
        userId: claimedMember.user_id,
        error: unlinkError,
      });
      return cleanupFailedAfterClaimResponse();
    }
    const unlinked = unlinkedRows?.length ?? 0;

    let deletedPlayers = 0;
    let keptPlayers = 0;
    let failedPlayers = 0;
    let orphanedPlayers = 0;
    let removedPhotos = 0;

    for (const playerId of playerIds) {
      const { data: playerRow, error: playerFetchError } = await supabaseAdmin
        .from("players")
        .select("id, is_active, created_at")
        .eq("id", playerId)
        .eq("team_id", teamId)
        .maybeSingle();

      if (playerFetchError) {
        console.error("選手情報取得エラー:", playerFetchError);
        failedPlayers += 1;
        continue;
      }
      if (!playerRow) {
        // 既に何らかの理由で存在しない（エラーではない）ため温存扱いにする
        keptPlayers += 1;
        continue;
      }

      // この申請で新規作成された選手（未承認のまま = is_active false かつ
      // 申請日時以降に作成）に限って物理削除を検討する。既存選手・在籍中選手は温存する。
      // /api/teams/join が team_members → players の順で INSERT することに依存している
      // （順序が変わると新規選手の created_at が member.created_at を下回り、
      //   本来削除すべき新規選手が「既存選手」と誤判定されて削除されなくなる）。
      // なお、自動共有（shareChildWithRelatedGuardians）で他の申請者・保護者にも
      // 紐づいた選手も申請者にリンクされ得るため、この判定だけで削除を確定せず、
      // 必ず残存紐づけの有無（下記）を併用すること。
      const isNewlyCreatedByThisRequest =
        !playerRow.is_active &&
        new Date(playerRow.created_at).getTime() >=
          new Date(claimedMember.created_at).getTime();

      if (!isNewlyCreatedByThisRequest) {
        keptPlayers += 1;
        // 拒否によって保護者がいなくなった選手がいないか確認する
        // （個人を特定できる情報はログに出さない）
        const { count: remainingLinks, error: countError } =
          await countRemainingGuardianLinks(supabaseAdmin, playerId);
        if (countError) {
          console.error("紐づけ残存確認エラー:", countError);
        } else if (!remainingLinks || remainingLinks === 0) {
          orphanedPlayers += 1;
          console.warn("拒否により保護者が0名になった選手:", { teamId, playerId });
        }
        continue;
      }

      // 自動共有で他の保護者・他の承認待ち申請者にも紐づけられている場合、
      // 削除すると他家庭・他申請の子を巻き込んでしまうため温存する
      // （申請者本人の紐づけは既に削除済みなので、ここでの残存件数は他者の紐づけ）
      const { count: remainingLinksForNew, error: remainingCountError } =
        await countRemainingGuardianLinks(supabaseAdmin, playerId);
      if (remainingCountError) {
        console.error("紐づけ残存確認エラー:", remainingCountError);
        failedPlayers += 1;
        continue;
      }
      if (remainingLinksForNew !== null && remainingLinksForNew > 0) {
        // 他の保護者に紐づいているため orphan ではない
        keptPlayers += 1;
        continue;
      }

      // 出欠・成績・キッズ記録などが1件でもある選手は物理削除しない
      // （「退団時の成績データは匿名化して保持」方針。エラー時も温存側に倒さず失敗計上する）
      const { data: hasRecords, error: hasRecordsError } = await supabaseAdmin.rpc(
        "player_has_records",
        { p_player_id: playerId }
      );
      if (hasRecordsError) {
        console.error("選手の記録有無確認エラー:", hasRecordsError);
        failedPlayers += 1;
        continue;
      }
      if (hasRecords === true) {
        keptPlayers += 1;
        // 直前の残存紐づけ確認で 0 件（他の保護者もいない）と分かっているため orphan
        orphanedPlayers += 1;
        console.warn("拒否により保護者が0名になった選手:", { teamId, playerId });
        continue;
      }

      const { data: deletedRows, error: deleteError } = await supabaseAdmin
        .from("players")
        .delete()
        .eq("id", playerId)
        .eq("team_id", teamId)
        .select("id");

      if (deleteError) {
        console.error("選手削除エラー:", deleteError);
        failedPlayers += 1;
        continue;
      }
      if (!deletedRows || deletedRows.length === 0) {
        failedPlayers += 1;
        continue;
      }
      deletedPlayers += 1;

      // 顔写真を削除する（残存しても致命的ではないため、失敗してもログのみで続行）
      const photoPaths = AVATAR_EXTENSIONS.map((ext) => `${teamId}/${playerId}.${ext}`);
      const { data: removedFiles, error: removePhotoError } = await supabaseAdmin.storage
        .from("avatars")
        .remove(photoPaths);
      if (removePhotoError) {
        console.error("選手顔写真の削除エラー:", removePhotoError);
      } else {
        removedPhotos += removedFiles?.length ?? 0;
      }
    }

    return NextResponse.json({
      success: true,
      unlinked,
      deletedPlayers,
      keptPlayers,
      failedPlayers,
      orphanedPlayers,
      removedPhotos,
    });
  } catch (err) {
    console.error("メンバー拒否APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
