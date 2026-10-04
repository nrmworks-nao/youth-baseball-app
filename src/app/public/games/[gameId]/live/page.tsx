import type { Metadata } from "next";
import LiveGameContent from "./live-game-content";
import { getPublicGameData } from "@/lib/supabase/public-game";

// ============================================================
// OGP メタデータ（Server Component から export）
// ============================================================

export async function generateMetadata({
  params,
}: {
  params: Promise<{ gameId: string }>;
}): Promise<Metadata> {
  const { gameId } = await params;

  try {
    // 自分の API を HTTP で呼ばず、同じ取得処理（/api/public/games/[gameId] と共通）を直接呼ぶ
    const data = await getPublicGameData(gameId);
    if (!data) return { title: "試合速報" };

    const { game, team } = data;
    const teamName = team.name;
    const opponentName = game.opponent_name;
    const scoreTeam = game.score_team ?? 0;
    const scoreOpponent = game.score_opponent ?? 0;

    return {
      title: `${teamName} vs ${opponentName} - 試合速報`,
      description: `${scoreTeam} - ${scoreOpponent} (試合中)`,
      openGraph: {
        title: `${teamName} vs ${opponentName} - 試合速報`,
        description: `${scoreTeam} - ${scoreOpponent} (試合中)`,
      },
    };
  } catch {
    return { title: "試合速報" };
  }
}

// ============================================================
// ページ（Server Component）
// ============================================================

export default async function LiveGamePage({
  params,
}: {
  params: Promise<{ gameId: string }>;
}) {
  const { gameId } = await params;

  return <LiveGameContent gameId={gameId} />;
}
