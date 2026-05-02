import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ teamId: string }> }
) {
  const { teamId } = await params;

  // UUID バリデーション
  if (!UUID_REGEX.test(teamId)) {
    return NextResponse.json({ error: "Invalid team ID" }, { status: 400 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // チーム情報（public_page_enabled の確認）
  const { data: team, error: teamError } = await supabase
    .from("teams")
    .select(
      "id, name, region, logo_url, public_page_enabled, show_player_names, show_player_stats"
    )
    .eq("id", teamId)
    .single();

  if (teamError || !team) {
    return NextResponse.json(
      { error: "チームが見つかりません" },
      { status: 404 }
    );
  }

  // public_page_enabled が false の場合は 404
  if (team.public_page_enabled === false) {
    return NextResponse.json(
      { error: "このページは公開されていません" },
      { status: 404 }
    );
  }

  // 公開試合一覧（completed のみ）
  const { data: games } = await supabase
    .from("games")
    .select(
      "id, game_date, opponent_name, result, score_team, score_opponent, game_type"
    )
    .eq("team_id", teamId)
    .eq("is_public", true)
    .eq("status", "completed")
    .order("game_date", { ascending: false })
    .limit(20);

  return NextResponse.json({
    team,
    games: games ?? [],
  });
}
