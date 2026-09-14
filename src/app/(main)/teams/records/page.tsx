"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { getGameRecordsByOpponent } from "@/lib/supabase/queries/games";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  GAME_RESULT_CONFIG,
  GAME_TYPE_LABEL,
  getGameTypeLabel,
  getGameTypeVariant,
} from "@/lib/constants/game-labels";
import {
  aggregateGamesByOpponent,
  formatWinRate,
  getPeriodRange,
  summarizeResults,
  type GameRecordRow,
  type RecordPeriod,
  type WinLossSummary,
} from "@/lib/utils/game-records";
import { getJstParts } from "@/lib/utils/datetime";
import type { GameType } from "@/types";

type TypeFilter = "all" | GameType;

const PERIOD_OPTIONS: { key: RecordPeriod; label: string }[] = [
  { key: "all", label: "通算" },
  { key: "season", label: "今シーズン" },
  { key: "month", label: "今月" },
];

/** サマリー見出し（期間フィルターに合わせる） */
const SUMMARY_TITLE: Record<RecordPeriod, string> = {
  all: "通算成績",
  season: "今シーズンの成績",
  month: "今月の成績",
};

/** 種別フィルター（リーグ戦は該当する試合がある場合のみ表示） */
const TYPE_OPTIONS: { key: TypeFilter; label: string }[] = [
  { key: "all", label: "すべて" },
  { key: "tournament", label: GAME_TYPE_LABEL.tournament },
  { key: "practice", label: GAME_TYPE_LABEL.practice },
  { key: "league", label: GAME_TYPE_LABEL.league },
];

/** 試合日（YYYY-MM-DD）を "M/D" にする。今年以外の試合は年も付ける */
function formatGameDate(dateStr: string, currentYear: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return y === currentYear ? `${m}/${d}` : `${y}/${m}/${d}`;
}

/** "X勝Y敗" 形式（引き分けがある場合のみ "Z分" を付ける） */
function formatRecord({ wins, losses, draws }: WinLossSummary): string {
  return `${wins}勝${losses}敗${draws > 0 ? `${draws}分` : ""}`;
}

function FilterChips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => onChange(item.key)}
          aria-pressed={value === item.key}
          className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
            value === item.key
              ? "bg-green-600 text-white"
              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export default function TeamRecordsPage() {
  const { currentTeam, isLoading: teamLoading } = useCurrentTeam();
  const [rows, setRows] = useState<GameRecordRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<RecordPeriod>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  const fetchData = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getGameRecordsByOpponent(currentTeam.id);
      setRows(data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (!teamLoading && currentTeam) {
      fetchData();
    }
  }, [teamLoading, currentTeam, fetchData]);

  // リーグ戦の試合が1つもないチームではフィルターに出さない（表示を仕様どおり「すべて / 大会 / 練習試合」に保つ）
  const hasLeagueGames = useMemo(() => rows.some((r) => r.game_type === "league"), [rows]);
  const typeOptions = useMemo(
    () => (hasLeagueGames ? TYPE_OPTIONS : TYPE_OPTIONS.filter((o) => o.key !== "league")),
    [hasLeagueGames]
  );

  const filteredRows = useMemo(() => {
    const range = getPeriodRange(period);
    return rows.filter(
      (r) =>
        (typeFilter === "all" || r.game_type === typeFilter) &&
        (!range || (r.game_date >= range.start && r.game_date <= range.end))
    );
  }, [rows, period, typeFilter]);

  const records = useMemo(() => aggregateGamesByOpponent(filteredRows), [filteredRows]);

  const total = useMemo(() => summarizeResults(filteredRows), [filteredRows]);
  const byType = useMemo(
    () =>
      (Object.keys(GAME_TYPE_LABEL) as GameType[]).map((type) => ({
        type,
        label: GAME_TYPE_LABEL[type],
        summary: summarizeResults(filteredRows.filter((r) => r.game_type === type)),
      })),
    [filteredRows]
  );

  if (teamLoading || isLoading) {
    return <Loading text="対戦成績を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  if (!currentTeam) {
    return <ErrorDisplay title="チーム未選択" message="チームを選択してください。" />;
  }

  const currentYear = getJstParts(new Date()).year;
  // 種別で絞り込んでいるときは内訳が1行だけになるため表示しない
  const showBreakdown = typeFilter === "all";

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">対戦成績</h2>
        <p className="text-xs text-muted-foreground">{currentTeam.name}</p>
      </div>

      {/* フィルター */}
      <div className="space-y-2 border-b border-gray-200 bg-white px-4 py-3">
        <FilterChips options={PERIOD_OPTIONS} value={period} onChange={setPeriod} />
        <FilterChips options={typeOptions} value={typeFilter} onChange={setTypeFilter} />
      </div>

      <div className="space-y-4 p-4">
        {rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-400">結果が入力された試合がありません</p>
        ) : (
          <>
            {/* 通算成績サマリー */}
            <Card className="p-4">
              <p className="text-xs font-medium text-gray-500">{SUMMARY_TITLE[period]}</p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-2xl font-bold tabular-nums text-gray-900">
                  <span className="text-green-700">{total.wins}勝</span>{" "}
                  <span className="text-red-700">{total.losses}敗</span>{" "}
                  <span className="text-gray-600">{total.draws}分</span>
                </p>
                <p className="text-sm text-gray-600">
                  勝率{" "}
                  <span className="font-bold tabular-nums text-gray-900">
                    {formatWinRate(total.wins, total.losses)}
                  </span>
                </p>
              </div>
              {showBreakdown && (
                <dl className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm">
                  {byType
                    // リーグ戦は該当する試合がある場合のみ内訳に出す
                    .filter((t) => t.type !== "league" || hasLeagueGames)
                    .map((t) => (
                      <div key={t.type} className="flex items-center justify-between">
                        <dt className="text-gray-500">{t.label}</dt>
                        <dd className="tabular-nums text-gray-900">
                          {t.summary.wins}勝 {t.summary.losses}敗 {t.summary.draws}分
                        </dd>
                      </div>
                    ))}
                </dl>
              )}
            </Card>

            {/* 対戦チーム別の成績一覧（対戦回数が多い順） */}
            {records.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-400">該当する試合がありません</p>
            ) : (
              <div className="space-y-3">
                {records.map((record) => (
                  <Card key={record.opponentName} className="overflow-hidden">
                    <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
                      <h3 className="min-w-0 truncate text-sm font-bold text-gray-900">
                        vs {record.opponentName}
                      </h3>
                      <p className="shrink-0 text-xs tabular-nums text-gray-600">
                        {record.totalGames}戦 {formatRecord(record)}
                      </p>
                    </div>
                    <ul className="divide-y divide-gray-100">
                      {record.games.map((game) => {
                        const resultConfig = GAME_RESULT_CONFIG[game.result];
                        const hasScore = game.scoreTeam != null && game.scoreOpponent != null;
                        return (
                          <li key={game.id}>
                            <Link
                              href={`/games/${game.id}`}
                              className="flex items-center gap-2 px-4 py-2.5 transition-colors hover:bg-gray-50"
                            >
                              <span className="min-w-[2.75rem] shrink-0 text-xs tabular-nums text-gray-500">
                                {formatGameDate(game.date, currentYear)}
                              </span>
                              <Badge variant={getGameTypeVariant(game.gameType)}>
                                {getGameTypeLabel(game.gameType)}
                              </Badge>
                              <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
                                {game.tournamentName ?? ""}
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${resultConfig.bg} ${resultConfig.color}`}
                              >
                                {resultConfig.label}
                              </span>
                              <span className="min-w-[3.5rem] shrink-0 text-right text-sm font-bold tabular-nums text-gray-900">
                                {hasScore ? `${game.scoreTeam} - ${game.scoreOpponent}` : "-"}
                              </span>
                              <svg
                                className="h-4 w-4 shrink-0 text-gray-400"
                                fill="none"
                                viewBox="0 0 24 24"
                                strokeWidth={2}
                                stroke="currentColor"
                                aria-hidden="true"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="m8.25 4.5 7.5 7.5-7.5 7.5"
                                />
                              </svg>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
