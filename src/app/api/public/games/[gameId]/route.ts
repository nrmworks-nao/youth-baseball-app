import { NextResponse } from "next/server";
import { getPublicGameData } from "@/lib/supabase/public-game";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 公開試合（結果ページ・ライブ速報ページ）のデータ
 * 公開の条件・選手名の扱いは getPublicGameData を参照
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ gameId: string }> }
) {
  const { gameId } = await params;

  // UUID バリデーション
  if (!UUID_REGEX.test(gameId)) {
    return NextResponse.json({ error: "Invalid game ID" }, { status: 400 });
  }

  try {
    const data = await getPublicGameData(gameId);
    if (!data) {
      return NextResponse.json({ error: "試合が見つかりません" }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: "試合データの取得に失敗しました" }, { status: 500 });
  }
}
