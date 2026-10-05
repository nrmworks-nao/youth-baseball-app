import { NextResponse } from "next/server";
import { getPublicTeamData } from "@/lib/supabase/public-team";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * チーム公開ページのデータ
 * 公開の条件・返す項目は getPublicTeamData を参照
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ teamId: string }> }
) {
  const { teamId } = await params;

  // UUID バリデーション
  if (!UUID_REGEX.test(teamId)) {
    return NextResponse.json({ error: "Invalid team ID" }, { status: 400 });
  }

  try {
    const data = await getPublicTeamData(teamId);
    if (!data) {
      return NextResponse.json({ error: "チームが見つかりません" }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: "チームデータの取得に失敗しました" }, { status: 500 });
  }
}
