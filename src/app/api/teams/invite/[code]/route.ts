import { NextResponse } from "next/server";
import {
  createAdminClient,
  findTeamByValidInviteCode,
  jsonError,
} from "@/lib/supabase/api-auth";
import type { InviteTeamInfo } from "@/types";

/** 招待コードの形式（generateInviteCode / チーム作成 API が発行する英数字。前後の余計な値は弾く） */
const INVITE_CODE_PATTERN = /^[A-Za-z0-9]{4,64}$/;

/** 該当なし・期限切れ・形式不正で同じ応答にする（どれに当たったかを外から区別させない） */
const INVALID_INVITE_MESSAGE = "招待リンクが無効か期限切れです";

/**
 * 招待コードからチームを検索する（招待ページのチーム名表示用、ログイン不要）
 *
 * 未ログインでも teams を読めるポリシー（teams_select_by_invite_code）は誰でも全チームの全列
 * （招待コードを含む）を読めてしまうため削除し、検索はサーバー側（service role）で行う。
 * 返すのは招待ページが使う id・name だけ。該当なし・期限切れは 404 で、他の情報は返さない。
 * service role キーはサーバー側でのみ使い、応答に含めない
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;

  if (!INVITE_CODE_PATTERN.test(code)) {
    return jsonError(INVALID_INVITE_MESSAGE, 404);
  }

  try {
    const team = await findTeamByValidInviteCode(createAdminClient(), code);
    if (!team) {
      return jsonError(INVALID_INVITE_MESSAGE, 404);
    }
    const body: { team: InviteTeamInfo } = {
      team: { id: team.id, name: team.name },
    };
    return NextResponse.json(body, {
      // 招待コードごとの応答を共有キャッシュに残さない
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("招待コードのチーム検索エラー:", err);
    return jsonError("チーム情報の取得に失敗しました", 500);
  }
}
