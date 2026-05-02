import type { Metadata } from "next";
import LiveGameContent from "./live-game-content";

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
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/api/public/games/${gameId}`,
      { cache: "no-store" }
    );
    if (!res.ok) return { title: "試合速報" };

    const data = (await res.json()) as {
      game: {
        opponent_name: string;
        score_team: number | null;
        score_opponent: number | null;
      };
      team: { name: string } | null;
    };

    const teamName = data.team?.name ?? "自チーム";
    const scoreTeam = data.game.score_team ?? 0;
    const scoreOpponent = data.game.score_opponent ?? 0;

    return {
      title: `${teamName} vs ${data.game.opponent_name} - 試合速報`,
      description: `${scoreTeam} - ${scoreOpponent} (試合中)`,
      openGraph: {
        title: `${teamName} vs ${data.game.opponent_name} - 試合速報`,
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
