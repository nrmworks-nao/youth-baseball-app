import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ gameId: string }> }
) {
  const { gameId } = await params;

  // anon key で公開データのみ取得（RLS で is_public=true のみアクセス可能）
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const { data: game, error: gameError } = await supabase
    .from("games")
    .select("*")
    .eq("id", gameId)
    .eq("is_public", true)
    .single();

  if (gameError || !game) {
    return NextResponse.json({ error: "試合が見つかりません" }, { status: 404 });
  }

  const [lineupRes, statsRes, playsRes, teamRes] = await Promise.all([
    supabase
      .from("game_lineups")
      .select("*, players!player_id(id, name, number, position)")
      .eq("game_id", gameId)
      .order("batting_order"),
    supabase
      .from("player_game_stats")
      .select("*, players!player_id(id, name, number)")
      .eq("game_id", gameId),
    supabase
      .from("game_play_by_play")
      .select("*")
      .eq("game_id", gameId)
      .order("inning")
      .order("inning_half")
      .order("play_number"),
    supabase
      .from("teams")
      .select("id, name, region, logo_url")
      .eq("id", game.team_id)
      .single(),
  ]);

  return NextResponse.json({
    game,
    team: teamRes.data,
    lineups: lineupRes.data ?? [],
    stats: statsRes.data ?? [],
    plays: playsRes.data ?? [],
  });
}
