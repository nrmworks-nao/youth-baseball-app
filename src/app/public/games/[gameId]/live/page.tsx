import type { Metadata } from "next";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import LiveGameContent from "./live-game-content";
import { getPublicGameData } from "@/lib/supabase/public-game";

/**
 * 公開試合のデータを取得する（generateMetadata とページ本体で1リクエストにつき1回だけ取得する）
 * 自分の API を HTTP で呼ばず、同じ取得処理（/api/public/games/[gameId] と共通。service role）を直接呼ぶ
 */
const fetchGameData = cache(async (gameId: string) => {
  try {
    return await getPublicGameData(gameId);
  } catch {
    return null;
  }
});

// ============================================================
// OGP メタデータ（Server Component から export）
// ============================================================

export async function generateMetadata({
  params,
}: {
  params: Promise<{ gameId: string }>;
}): Promise<Metadata> {
  const { gameId } = await params;
  const data = await fetchGameData(gameId);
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

  // 公開の条件（チームの公開ページが有効・試合が一般公開・進行中または終了）を満たさなければ 404。
  // 以前はクライアント側の取得で「試合データが見つかりません」と出すだけで、ページ自体は 200 だった
  const data = await fetchGameData(gameId);
  if (!data) notFound();
  // 終了した試合は結果ページへ（クライアント側の定期取得でも終了を検知すると結果ページへ移動する）
  if (data.game.status === "completed") redirect(`/public/games/${gameId}`);

  // 30 秒ごとの更新はクライアントから公開試合 API（/api/public/games/[gameId]）を呼んで取得する
  return <LiveGameContent gameId={gameId} />;
}
