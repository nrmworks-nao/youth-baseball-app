import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { sendGroupNotification } from "@/lib/line/notify";
import { METRIC_CONFIG, getVisibleMetrics } from "@/lib/utils/ranking-metrics";
import {
  calcBattingAverage,
  calcOnBasePercentage,
  calcSluggingPercentage,
  calcOPS,
} from "@/lib/utils/baseball";
import type { RankingMetric, RankingConfig } from "@/types";

/**
 * 週次ランキング通知 API（F-RANK-002）
 * 毎週月曜に実行され、直近7日間の試合成績から各チームのランキング上位を
 * LINEグループ + アプリ内通知で配信する（vercel.json の crons で登録）
 * GET /api/cron/weekly-ranking（Vercel Cron は GET で起動）
 */

// ランキングページ（ranking/page.tsx）と同じ足切りライン
const MIN_AT_BATS = 10;

// 週次通知の対象は試合成績ベースの指標のみ（体力測定系は週次の変動がないため除外）
const GAME_METRICS: RankingMetric[] = [
  "batting_avg",
  "home_runs",
  "rbis",
  "stolen_bases",
  "ops",
];

const MEDALS = ["🥇", "🥈", "🥉"];

interface PlayerAgg {
  name: string;
  at_bats: number;
  hits: number;
  doubles: number;
  triples: number;
  home_runs: number;
  rbis: number;
  walks: number;
  stolen_bases: number;
}

/** 指標ごとの上位3名を算出（ランキングページと同じ計算式・足切りロジック） */
function buildTopEntries(
  metric: RankingMetric,
  players: PlayerAgg[]
): { name: string; value: number }[] {
  const entries: { name: string; value: number; at_bats: number }[] = [];

  for (const p of players) {
    let value: number;
    switch (metric) {
      case "batting_avg":
        if (p.at_bats === 0) continue;
        value = calcBattingAverage(p.hits, p.at_bats) ?? 0;
        break;
      case "home_runs":
        value = p.home_runs;
        break;
      case "rbis":
        value = p.rbis;
        break;
      case "stolen_bases":
        value = p.stolen_bases;
        break;
      case "ops": {
        if (p.at_bats === 0) continue;
        const obp = calcOnBasePercentage(p.hits, p.walks, 0, p.at_bats, 0) ?? 0;
        const slg =
          calcSluggingPercentage(
            p.hits,
            p.doubles,
            p.triples,
            p.home_runs,
            p.at_bats
          ) ?? 0;
        value = calcOPS(obp, slg);
        break;
      }
      default:
        continue;
    }
    entries.push({ name: p.name, value, at_bats: p.at_bats });
  }

  const isBattingRate = metric === "batting_avg" || metric === "ops";
  const filtered = entries.filter((e) =>
    isBattingRate ? e.at_bats >= MIN_AT_BATS : e.value > 0
  );

  filtered.sort((a, b) => b.value - a.value);
  return filtered.slice(0, 3).map((e) => ({ name: e.name, value: e.value }));
}

/** "YYYY-MM-DD" → "M/D" */
function formatShortDate(dateStr: string): string {
  const [, month, day] = dateStr.split("-");
  return `${parseInt(month)}/${parseInt(day)}`;
}

async function handler(request: Request) {
  try {
    // 認証チェック（CRONシークレット、未設定時は fail-closed で拒否）
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const supabase = createServerClient();

    // 直近7日間の期間（YYYY-MM-DD）
    const now = new Date();
    const endDate = now.toISOString().slice(0, 10);
    const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startDate = start.toISOString().slice(0, 10);

    // 全チーム取得
    const { data: teams, error: teamsError } = await supabase
      .from("teams")
      .select("id, name, ranking_config");
    if (teamsError) throw teamsError;

    const results: { team_id: string; status: string }[] = [];

    for (const team of teams ?? []) {
      // 1チームの失敗が他チームに波及しないようチーム単位で try-catch
      try {
        // 直近7日間の試合を取得
        const { data: games } = await supabase
          .from("games")
          .select("id")
          .eq("team_id", team.id)
          .gte("game_date", startDate)
          .lte("game_date", endDate);
        if (!games || games.length === 0) {
          results.push({ team_id: team.id, status: "skipped_no_games" });
          continue;
        }

        // 対象試合の全選手成績を取得
        const gameIds = games.map((g: { id: string }) => g.id);
        const { data: stats } = await supabase
          .from("player_game_stats")
          .select("*")
          .in("game_id", gameIds);
        if (!stats || stats.length === 0) {
          results.push({ team_id: team.id, status: "skipped_no_stats" });
          continue;
        }

        // 選手名を取得（分割クエリパターン）
        const playerIds = [...new Set(stats.map((s: { player_id: string }) => s.player_id))];
        const { data: playerRows } = await supabase
          .from("players")
          .select("id, name")
          .in("id", playerIds);
        const nameMap = new Map<string, string>();
        for (const p of (playerRows ?? []) as { id: string; name: string }[]) {
          nameMap.set(p.id, p.name);
        }

        // 選手ごとに集計
        const aggMap = new Map<string, PlayerAgg>();
        for (const s of stats as {
          player_id: string;
          at_bats: number;
          hits: number;
          doubles: number;
          triples: number;
          home_runs: number;
          rbis: number;
          walks: number;
          stolen_bases: number;
        }[]) {
          const existing = aggMap.get(s.player_id);
          if (existing) {
            existing.at_bats += s.at_bats;
            existing.hits += s.hits;
            existing.doubles += s.doubles;
            existing.triples += s.triples;
            existing.home_runs += s.home_runs;
            existing.rbis += s.rbis;
            existing.walks += s.walks;
            existing.stolen_bases += s.stolen_bases;
          } else {
            aggMap.set(s.player_id, {
              name: nameMap.get(s.player_id) ?? "不明",
              at_bats: s.at_bats,
              hits: s.hits,
              doubles: s.doubles,
              triples: s.triples,
              home_runs: s.home_runs,
              rbis: s.rbis,
              walks: s.walks,
              stolen_bases: s.stolen_bases,
            });
          }
        }
        const players = [...aggMap.values()];

        // 非表示設定を除外した表示対象の指標
        const visibleMetrics = getVisibleMetrics(
          team.ranking_config as RankingConfig | null
        ).filter((m) => GAME_METRICS.includes(m));

        // 指標ごとの上位3名でメッセージを組み立て
        const sections: string[] = [];
        for (const metric of visibleMetrics) {
          const top = buildTopEntries(metric, players);
          if (top.length === 0) continue;
          const cfg = METRIC_CONFIG[metric];
          const lines = top.map(
            (e, i) => `${MEDALS[i]} ${e.name} ${cfg.format(e.value)}${cfg.unit}`
          );
          sections.push(`⚾ ${cfg.label}\n${lines.join("\n")}`);
        }
        if (sections.length === 0) {
          results.push({ team_id: team.id, status: "skipped_no_rankings" });
          continue;
        }

        const message = [
          `📊 今週のランキング（${formatShortDate(startDate)}〜${formatShortDate(endDate)}）`,
          ...sections,
          "今週もみんなよく頑張りました！⚾ 来週も一緒に楽しく野球しよう！",
        ].join("\n\n");

        // LINEグループ通知（失敗してもアプリ内通知は継続）
        let sentLine = false;
        try {
          const { data: lineConfig } = await supabase
            .from("team_line_config")
            .select("is_active, line_group_id, line_channel_access_token")
            .eq("team_id", team.id)
            .single();
          if (
            lineConfig?.is_active &&
            lineConfig.line_group_id &&
            lineConfig.line_channel_access_token
          ) {
            await sendGroupNotification(lineConfig.line_group_id, message, {
              channelAccessToken: lineConfig.line_channel_access_token,
            });
            sentLine = true;
          }
        } catch (lineError) {
          console.error(`LINE通知送信エラー (team: ${team.id}):`, lineError);
        }

        // アプリ内通知（notification_settings.ranking が false のユーザーは除外）
        const { data: members } = await supabase
          .from("team_members")
          .select("user_id")
          .eq("team_id", team.id)
          .eq("is_active", true);
        let userIds = (members ?? []).map(
          (m: { user_id: string }) => m.user_id
        );

        if (userIds.length > 0) {
          const { data: userSettings } = await supabase
            .from("users")
            .select("id, notification_settings")
            .in("id", userIds);
          const disabled = new Set(
            (
              (userSettings ?? []) as {
                id: string;
                notification_settings: Record<string, boolean> | null;
              }[]
            )
              .filter((u) => u.notification_settings?.ranking === false)
              .map((u) => u.id)
          );
          userIds = userIds.filter((id) => !disabled.has(id));
        }

        if (userIds.length > 0) {
          const { error: insertError } = await supabase
            .from("notifications")
            .insert(
              userIds.map((userId) => ({
                team_id: team.id,
                user_id: userId,
                title: "📊 今週のランキング",
                body: message,
                notification_type: "ranking",
                link: "/ranking",
                is_sent_line: sentLine,
              }))
            );
          if (insertError) {
            console.error(
              `通知レコード作成エラー (team: ${team.id}):`,
              insertError
            );
          }
        }

        results.push({ team_id: team.id, status: "sent" });
      } catch (teamError) {
        console.error(`週次ランキング処理エラー (team: ${team.id}):`, teamError);
        results.push({ team_id: team.id, status: "error" });
      }
    }

    return NextResponse.json({ success: true, results });
  } catch (err) {
    console.error("週次ランキングCRONエラー:", err);
    return NextResponse.json(
      { error: "週次ランキング通知に失敗しました" },
      { status: 500 }
    );
  }
}

// Vercel Cron は GET で起動するため両方エクスポート
export { handler as GET, handler as POST };
