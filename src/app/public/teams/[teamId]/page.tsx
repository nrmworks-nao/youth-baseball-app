import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

// ============================================================
// 型定義
// ============================================================

interface PublicGame {
  id: string;
  game_date: string;
  opponent_name: string;
  result: string | null;
  score_team: number | null;
  score_opponent: number | null;
  game_type: string;
}

interface PublicTeam {
  id: string;
  name: string;
  region: string | null;
  logo_url: string | null;
  public_page_enabled: boolean | null;
  show_player_names: boolean | null;
  show_player_stats: boolean | null;
}

interface PublicTeamData {
  team: PublicTeam;
  games: PublicGame[];
}

// ============================================================
// ヘルパー
// ============================================================

const RESULT_CONFIG: Record<
  string,
  { label: string; color: string; bgColor: string }
> = {
  win: { label: "○", color: "text-green-700", bgColor: "bg-green-100" },
  lose: { label: "×", color: "text-red-700", bgColor: "bg-red-100" },
  draw: { label: "△", color: "text-gray-700", bgColor: "bg-gray-100" },
};

const GAME_TYPE_LABEL: Record<string, string> = {
  practice: "練習試合",
  tournament: "大会",
  league: "リーグ戦",
};

function formatGameDate(dateStr: string): string {
  const d = new Date(dateStr);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

async function fetchTeamData(teamId: string): Promise<PublicTeamData | null> {
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

  try {
    const res = await fetch(`${baseUrl}/api/public/teams/${teamId}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicTeamData;
  } catch {
    return null;
  }
}

// ============================================================
// OGP メタデータ
// ============================================================

export async function generateMetadata({
  params,
}: {
  params: Promise<{ teamId: string }>;
}): Promise<Metadata> {
  const { teamId } = await params;
  const data = await fetchTeamData(teamId);

  if (!data) return { title: "チーム公開ページ" };

  const { team, games } = data;

  const wins = games.filter((g) => g.result === "win").length;
  const losses = games.filter((g) => g.result === "lose").length;
  const draws = games.filter((g) => g.result === "draw").length;

  return {
    title: `${team.name} - チーム公開ページ`,
    description: `${wins}勝${losses}敗${draws}分 | ${team.region ?? ""}`,
    openGraph: {
      title: `${team.name} - チーム公開ページ`,
      description: `${wins}勝${losses}敗${draws}分 | ${team.region ?? ""}`,
    },
  };
}

// ============================================================
// ページ（Server Component）
// ============================================================

export default async function PublicTeamPage({
  params,
}: {
  params: Promise<{ teamId: string }>;
}) {
  const { teamId } = await params;
  const data = await fetchTeamData(teamId);

  if (!data) notFound();

  const { team, games } = data;

  const wins = games.filter((g) => g.result === "win").length;
  const losses = games.filter((g) => g.result === "lose").length;
  const draws = games.filter((g) => g.result === "draw").length;

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ヘッダー */}
      <div className="bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <div className="flex items-center gap-3">
            {team.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={team.logo_url}
                alt={`${team.name} ロゴ`}
                className="h-12 w-12 rounded-full object-cover"
              />
            )}
            <div>
              <h1 className="text-lg font-bold text-gray-900">{team.name}</h1>
              {team.region && (
                <p className="text-xs text-gray-500">{team.region}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-md space-y-4 p-4">
        {/* シーズン戦績 */}
        <Card>
          <CardContent className="p-4">
            <p className="mb-2 text-xs font-medium text-gray-500">シーズン戦績</p>
            <div className="flex items-center gap-4">
              <div className="text-center">
                <div className="text-2xl font-bold text-green-700">{wins}</div>
                <div className="text-xs text-gray-500">勝</div>
              </div>
              <div className="text-gray-300">-</div>
              <div className="text-center">
                <div className="text-2xl font-bold text-red-700">{losses}</div>
                <div className="text-xs text-gray-500">敗</div>
              </div>
              {draws > 0 && (
                <>
                  <div className="text-gray-300">-</div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-gray-700">{draws}</div>
                    <div className="text-xs text-gray-500">分</div>
                  </div>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 試合結果一覧 */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">試合結果一覧</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-4">
            {games.length === 0 ? (
              <p className="px-4 py-4 text-center text-xs text-gray-400">
                公開されている試合結果がありません
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {games.map((game) => {
                  const resultConfig = game.result
                    ? RESULT_CONFIG[game.result]
                    : null;
                  const scoreStr =
                    game.score_team !== null && game.score_opponent !== null
                      ? `${game.score_team}-${game.score_opponent}`
                      : "-";

                  return (
                    <div
                      key={game.id}
                      className="flex items-center gap-3 px-4 py-3"
                    >
                      {/* 日付 */}
                      <div className="w-20 shrink-0 text-xs text-gray-500">
                        {formatGameDate(game.game_date)}
                      </div>

                      {/* 勝敗 */}
                      {resultConfig ? (
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${resultConfig.bgColor} ${resultConfig.color}`}
                        >
                          {resultConfig.label}
                        </span>
                      ) : (
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs text-gray-400">
                          -
                        </span>
                      )}

                      {/* スコア */}
                      <div className="w-10 shrink-0 text-center text-xs font-medium text-gray-700">
                        {scoreStr}
                      </div>

                      {/* 相手チーム + 種別 */}
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate text-xs text-gray-800">
                          {game.opponent_name}
                        </span>
                        <Badge variant="default" className="shrink-0 text-[10px]">
                          {GAME_TYPE_LABEL[game.game_type] ?? game.game_type}
                        </Badge>
                      </div>

                      {/* 詳細リンク */}
                      <Link
                        href={`/public/games/${game.id}`}
                        className="flex min-h-[44px] shrink-0 items-center px-3 text-[10px] text-blue-600 underline-offset-2 hover:underline"
                      >
                        詳細 →
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
