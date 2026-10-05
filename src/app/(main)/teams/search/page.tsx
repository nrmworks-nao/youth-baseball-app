"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { Heart } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import {
  searchTeams,
  getFavoriteTeams,
  getFavoriteTeamProfiles,
  addFavoriteTeam,
  removeFavoriteTeam,
} from "@/lib/supabase/queries/inter-team";
import { supabase } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import type { TeamProfile, TeamSearchResult } from "@/types";

/** 検索結果・お気に入りのカードに出すチーム（検索 API の結果か、お気に入りのプロフィール） */
type TeamCardProfile = TeamSearchResult | TeamProfile;

/** 検索した時点の条件（「もっと見る」は入力欄を書き換えた後でも、この条件で続きを取得する） */
interface SearchCriteria {
  keyword?: string;
  region?: string;
  league?: string;
}

const PREFECTURES = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県',
  '岐阜県', '静岡県', '愛知県', '三重県',
  '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県',
  '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県',
];
const LEAGUES = ["", "少年野球連盟A", "少年野球連盟B", "少年野球連盟C"];

export default function TeamSearchPage() {
  const { currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canManageInterTeam } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  const [keyword, setKeyword] = useState("");
  const [region, setRegion] = useState("");
  const [league, setLeague] = useState("");
  const [results, setResults] = useState<TeamSearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [criteria, setCriteria] = useState<SearchCriteria>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  // 連続して検索したとき、古い検索の結果で上書きしないための番号
  const searchSeqRef = useRef(0);

  // お気に入り関連state
  const [userId, setUserId] = useState<string | null>(null);
  const [favoriteTeamIds, setFavoriteTeamIds] = useState<Set<string>>(new Set());
  const [favoriteProfiles, setFavoriteProfiles] = useState<TeamCardProfile[]>([]);
  const [togglingFavorite, setTogglingFavorite] = useState<Set<string>>(new Set());

  // ユーザーID取得 & お気に入り初期読み込み
  useEffect(() => {
    async function loadUserAndFavorites() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);

      try {
        const ids = await getFavoriteTeams(user.id);
        setFavoriteTeamIds(new Set(ids));
        if (ids.length > 0) {
          const profiles = await getFavoriteTeamProfiles(ids);
          setFavoriteProfiles(profiles);
        }
      } catch {
        // お気に入り読み込み失敗は静かに無視
      }
    }
    loadUserAndFavorites();
  }, []);

  const handleSearch = useCallback(async () => {
    const seq = ++searchSeqRef.current;
    const nextCriteria: SearchCriteria = {
      keyword: keyword.trim() || undefined,
      region: region || undefined,
      league: league || undefined,
    };
    setIsLoading(true);
    setError(null);
    setLoadMoreError(null);
    try {
      const page = await searchTeams(nextCriteria);
      if (seq !== searchSeqRef.current) return;
      setCriteria(nextCriteria);
      setResults(page.teams);
      setTotal(page.total);
      setNextOffset(page.nextOffset);
      setHasSearched(true);
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setError(getErrorMessage(err));
    } finally {
      if (seq === searchSeqRef.current) setIsLoading(false);
    }
  }, [keyword, region, league]);

  // 「もっと見る」: 前回の検索条件で続きを取得して末尾に追加する
  const handleLoadMore = useCallback(async () => {
    if (nextOffset === null || isLoadingMore) return;
    const seq = searchSeqRef.current;
    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await searchTeams({ ...criteria, offset: nextOffset });
      if (seq !== searchSeqRef.current) return;
      setResults((prev) => {
        // 取得の合間に公開チームが増減して重なった分は除く
        const seen = new Set(prev.map((p) => p.team_id));
        return [...prev, ...page.teams.filter((p) => !seen.has(p.team_id))];
      });
      setTotal(page.total);
      setNextOffset(page.nextOffset);
    } catch {
      if (seq !== searchSeqRef.current) return;
      setLoadMoreError("続きを読み込めませんでした。もう一度お試しください。");
    } finally {
      setIsLoadingMore(false);
    }
  }, [criteria, nextOffset, isLoadingMore]);

  const handleToggleFavorite = useCallback(async (e: React.MouseEvent, teamId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!userId || togglingFavorite.has(teamId)) return;

    setTogglingFavorite((prev) => new Set(prev).add(teamId));
    const isFav = favoriteTeamIds.has(teamId);

    try {
      if (isFav) {
        await removeFavoriteTeam(userId, teamId);
        setFavoriteTeamIds((prev) => {
          const next = new Set(prev);
          next.delete(teamId);
          return next;
        });
        setFavoriteProfiles((prev) => prev.filter((p) => p.team_id !== teamId));
      } else {
        await addFavoriteTeam(userId, teamId);
        setFavoriteTeamIds((prev) => new Set(prev).add(teamId));
        // お気に入りプロフィールに追加（検索結果 or お気に入りセクションから探す）
        const profile = results.find((p) => p.team_id === teamId);
        if (profile) {
          setFavoriteProfiles((prev) => [...prev, profile]);
        } else {
          // 検索結果にない場合は再取得
          const profiles = await getFavoriteTeamProfiles([teamId]);
          if (profiles.length > 0) {
            setFavoriteProfiles((prev) => [...prev, profiles[0]]);
          }
        }
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setTogglingFavorite((prev) => {
        const next = new Set(prev);
        next.delete(teamId);
        return next;
      });
    }
  }, [userId, favoriteTeamIds, togglingFavorite, results]);

  // タブ切り替え state
  const [activeTab, setActiveTab] = useState<"search" | "favorites">("search");

  const myTeamId = currentMembership?.team.id;

  const renderTeamCard = (profile: TeamCardProfile, showFavoriteButton: boolean) => (
    <Link key={profile.team_id} href={`/teams/${profile.team_id}/profile`}>
      <Card className="p-4 transition-colors hover:bg-gray-50">
        <div className="flex items-start gap-3">
          {profile.team?.logo_url ? (
            <Image
              src={profile.team.logo_url}
              alt={profile.team?.name ?? "チームロゴ"}
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 rounded-lg object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-lg text-gray-400">
              ⚾
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-bold text-gray-900">{profile.team?.name ?? "チーム"}</h3>
                {myTeamId && profile.team_id === myTeamId && (
                  <Badge variant="primary">自チーム</Badge>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {profile.member_count != null && (
                  <span className="text-xs text-gray-400">{profile.member_count}名</span>
                )}
                {showFavoriteButton && userId && (
                  <button
                    type="button"
                    onClick={(e) => handleToggleFavorite(e, profile.team_id)}
                    disabled={togglingFavorite.has(profile.team_id)}
                    className="p-1 transition-colors disabled:opacity-50"
                    aria-label={favoriteTeamIds.has(profile.team_id) ? "お気に入り解除" : "お気に入り追加"}
                  >
                    <Heart
                      className={`h-5 w-5 ${
                        favoriteTeamIds.has(profile.team_id)
                          ? "fill-red-500 text-red-500"
                          : "text-gray-300 hover:text-red-300"
                      }`}
                    />
                  </button>
                )}
              </div>
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {profile.team?.region && <Badge variant="default">{profile.team.region}</Badge>}
              {profile.team?.league && <Badge variant="practice">{profile.team.league}</Badge>}
            </div>
            {profile.introduction && (
              <p className="mt-1 line-clamp-2 text-xs text-gray-600">{profile.introduction}</p>
            )}
            {profile.home_ground && (
              <p className="mt-1 text-xs text-gray-500">📍 {profile.home_ground}</p>
            )}
            {profile.practice_schedule && (
              <p className="mt-1 text-xs text-gray-500">📅 {profile.practice_schedule}</p>
            )}
          </div>
        </div>
      </Card>
    </Link>
  );

  if (teamLoading) return <Loading className="min-h-screen" />;
  if (!canManageInterTeam()) return <ErrorDisplay message="権限がありません" />;

  return (
    <div className="flex flex-col">
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">チーム検索</h2>
      </div>

      {/* 検索フィルター */}
      <div className="space-y-2 bg-white px-4 py-3">
        <Input
          label=""
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="チーム名・キーワードで検索..."
        />
        <div className="grid grid-cols-2 gap-2">
          <Select label="" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">地域を選択</option>
            {PREFECTURES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </Select>
          <Select label="" value={league} onChange={(e) => setLeague(e.target.value)}>
            <option value="">リーグを選択</option>
            {LEAGUES.filter(Boolean).map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </Select>
        </div>
        <Button className="w-full bg-green-600 text-white hover:bg-green-700" onClick={handleSearch} disabled={isLoading}>
          {isLoading ? "検索中..." : "検索"}
        </Button>
      </div>

      {/* タブ切り替えボタン */}
      <div className="flex gap-2 px-4 pt-3">
        <button
          type="button"
          onClick={() => setActiveTab("search")}
          className={`flex-1 rounded-lg py-2 text-sm font-bold transition-colors ${
            activeTab === "search"
              ? "bg-green-100 text-green-700 border border-green-300"
              : "bg-gray-100 text-gray-600"
          }`}
        >
          検索結果
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("favorites")}
          className={`flex-1 rounded-lg py-2 text-sm font-bold transition-colors ${
            activeTab === "favorites"
              ? "bg-green-100 text-green-700 border border-green-300"
              : "bg-gray-100 text-gray-600"
          }`}
        >
          お気に入り ({favoriteTeamIds.size})
        </button>
      </div>

      {/* 結果 */}
      {error && <ErrorDisplay message={error} onRetry={handleSearch} />}

      {isLoading && activeTab === "search" && <Loading text="チームを検索中..." />}

      {activeTab === "search" && !isLoading && !error && (
        <div className="space-y-2 p-4">
          {hasSearched && results.length === 0 && (
            <p className="py-8 text-center text-sm text-gray-500">
              該当するチームが見つかりませんでした
            </p>
          )}
          {hasSearched && results.length > 0 && (
            <p className="text-xs text-gray-500">
              {total}チームが見つかりました
              {results.length < total && `（${results.length}チームを表示中）`}
            </p>
          )}
          {results.map((profile) => renderTeamCard(profile, true))}
          {loadMoreError && (
            <p role="alert" className="text-center text-xs text-red-600">
              {loadMoreError}
            </p>
          )}
          {nextOffset !== null && (
            <Button
              variant="outline"
              className="w-full"
              onClick={handleLoadMore}
              disabled={isLoadingMore}
            >
              {isLoadingMore ? "読み込み中..." : "もっと見る"}
            </Button>
          )}
        </div>
      )}

      {activeTab === "favorites" && (
        <div className="space-y-2 p-4">
          {favoriteProfiles.length > 0 ? (
            <>
              <p className="text-xs text-gray-500">{favoriteProfiles.length}チームをお気に入り登録中</p>
              {favoriteProfiles.map((profile) => renderTeamCard(profile, true))}
            </>
          ) : (
            <p className="py-8 text-center text-sm text-gray-500">
              お気に入りチームはまだありません。検索結果からハートをタップして追加しましょう。
            </p>
          )}
        </div>
      )}
    </div>
  );
}
