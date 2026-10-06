"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { IntentPrefetchLink } from "@/components/ui/intent-prefetch-link";
import Image from "next/image";
import { ArrowUp, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { Badge } from "@/components/ui/badge";
import { OpenTaskCountBadge } from "@/components/features/player-tasks/open-task-count-badge";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { useAvatarImageUrls } from "@/hooks/useAvatarImageUrls";
import { AvatarThumbnail } from "@/components/features/AvatarThumbnail";
import { getPlayers } from "@/lib/supabase/queries/players";
import { getActiveMembers } from "@/lib/supabase/queries/members";
import { getOpenTaskCountsByTeam } from "@/lib/supabase/queries/player-tasks";
import { getRoleLabel } from "@/lib/utils/roles";
import { supabase } from "@/lib/supabase/client";
import { cn } from "@/lib/utils/cn";
import {
  comparePlayersBy,
  DEFAULT_PLAYER_SORT_PRIMARY,
  DEFAULT_PLAYER_SORT_SECONDARY,
  type PlayerSortKey,
  type SortDirection,
} from "@/lib/utils/player-sort";
import type { Player, StaffMember, PermissionGroup } from "@/types";

type Tab = "players" | "staff";

// 保護者・スタッフ役割フィルタ一覧（一般の保護者も含める）
const STAFF_ROLES: PermissionGroup[] = [
  "director", "president", "vice_president", "captain", "coach", "treasurer", "publicity", "parent",
];

// 役割ソート順（保護者は末尾）
const ROLE_SORT_ORDER: Record<string, number> = {
  director: 0,
  president: 1,
  vice_president: 2,
  captain: 3,
  coach: 4,
  treasurer: 5,
  publicity: 6,
  parent: 7,
};

// ソートオプション（選手のキー・比較方法は player-sort.ts で参加者リストと共用）
type StaffSortKey = "role" | "name";

// 学年フィルタ固定リスト
const GRADES = [1, 2, 3, 4, 5, 6];

export default function MembersPage() {
  const [activeTab, setActiveTab] = useState<Tab>("players");

  // 選手フィルタ・ソート
  const [filterGrade, setFilterGrade] = useState<number | null>(null);
  // 初期表示は学年の降順（上級生を先に）→ 名前の昇順
  const [playerSort1, setPlayerSort1] = useState<PlayerSortKey>(DEFAULT_PLAYER_SORT_PRIMARY.key);
  const [playerSort2, setPlayerSort2] = useState<PlayerSortKey>(DEFAULT_PLAYER_SORT_SECONDARY.key);
  const [playerSort1Dir, setPlayerSort1Dir] = useState<SortDirection>(DEFAULT_PLAYER_SORT_PRIMARY.dir);
  const [playerSort2Dir, setPlayerSort2Dir] = useState<SortDirection>(DEFAULT_PLAYER_SORT_SECONDARY.dir);

  // 保護者・スタッフフィルタ・ソート
  const [filterRole, setFilterRole] = useState<string>("all");
  const [staffSort1, setStaffSort1] = useState<StaffSortKey>("role");
  const [staffSort2, setStaffSort2] = useState<StaffSortKey>("name");
  const [staffSort1Dir, setStaffSort1Dir] = useState<SortDirection>("asc");
  const [staffSort2Dir, setStaffSort2Dir] = useState<SortDirection>("asc");

  // データ
  const [players, setPlayers] = useState<Player[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentTeam, isLoading: teamLoading } = useCurrentTeam();

  // 選手ごとの取り組み中の課題の件数（null = 非表示: 取得中・取得失敗）。
  // 件数だけを返す SECURITY DEFINER 関数 get_open_player_task_counts で取得するため、
  // 役割に関係なく在籍中のメンバー全員に表示する（課題の中身の閲覧範囲は player_tasks の RLS のまま）。
  // 取得に成功して Map にキーがない選手は 0 件、取得に失敗したら（関数が未作成など）全員バッジなし。
  const [openTaskCounts, setOpenTaskCounts] = useState<Map<string, number> | null>(null);

  const loadData = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      // 分割クエリパターン: players, team_members, users を個別取得してマージ
      // 保護者・スタッフタブには一般の保護者（parent）も表示するため、アクティブメンバー全員を取得する
      const [playerList, staffList] = await Promise.all([
        getPlayers(currentTeam.id),
        getActiveMembers(currentTeam.id),
      ]);

      setPlayers(playerList.filter((p) => p.is_active));

      // メンバーのuser_idを収集してusers情報を取得
      const userIds = staffList.map((m) => m.user_id);
      if (userIds.length > 0) {
        const { data: usersData } = await supabase
          .from("users")
          .select("id, display_name, avatar_url")
          .in("id", userIds);

        const usersMap = new Map(
          (usersData || []).map((u: { id: string; display_name: string; avatar_url?: string }) => [u.id, u])
        );

        const merged: StaffMember[] = staffList.map((m) => {
          const user = usersMap.get(m.user_id);
          return {
            id: m.id,
            team_id: m.team_id,
            user_id: m.user_id,
            permission_group: m.permission_group,
            is_admin: m.is_admin,
            experience: m.experience,
            motivation: m.motivation,
            display_name: user?.display_name || "名前未設定",
            avatar_url: user?.avatar_url,
          };
        });
        setStaffMembers(merged);
      } else {
        setStaffMembers([]);
      }
    } catch {
      setError("データの取得に失敗しました");
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    loadData();
  }, [currentTeam, teamLoading, loadData]);

  // 課題の件数は選手一覧とは別に取得する（失敗しても一覧の表示は壊さず、バッジを出さないだけ）
  const teamId = currentTeam?.id ?? null;
  useEffect(() => {
    setOpenTaskCounts(null);
    if (!teamId) return;
    let cancelled = false;
    getOpenTaskCountsByTeam(teamId)
      .then((counts) => {
        if (!cancelled) setOpenTaskCounts(counts);
      })
      .catch(() => {
        // 件数は補助表示のため、取得に失敗したら（関数が未作成の PGRST202 など）非表示のままにする
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  // スタッフソート関数
  const sortStaff = useCallback((a: StaffMember, b: StaffMember, key: StaffSortKey, dir: SortDirection): number => {
    const mul = dir === "asc" ? 1 : -1;
    if (key === "role") return mul * ((ROLE_SORT_ORDER[a.permission_group] ?? 99) - (ROLE_SORT_ORDER[b.permission_group] ?? 99));
    return mul * a.display_name.localeCompare(b.display_name, "ja");
  }, []);

  // フィルタ・ソート済み選手
  const filteredPlayers = useMemo(() => {
    let list = [...players];
    if (filterGrade !== null) {
      list = list.filter((p) => p.grade === filterGrade);
    }
    list.sort((a, b) => {
      const c = comparePlayersBy(a, b, playerSort1, playerSort1Dir);
      return c !== 0 ? c : comparePlayersBy(a, b, playerSort2, playerSort2Dir);
    });
    return list;
  }, [players, filterGrade, playerSort1, playerSort2, playerSort1Dir, playerSort2Dir]);

  // フィルタ・ソート済みスタッフ
  const filteredStaff = useMemo(() => {
    let list = [...staffMembers];
    if (filterRole !== "all") {
      list = list.filter((s) => s.permission_group === filterRole);
    }
    list.sort((a, b) => {
      const c = sortStaff(a, b, staffSort1, staffSort1Dir);
      return c !== 0 ? c : sortStaff(a, b, staffSort2, staffSort2Dir);
    });
    return list;
  }, [staffMembers, filterRole, staffSort1, staffSort2, staffSort1Dir, staffSort2Dir, sortStaff]);

  // 選手顔写真のサムネイル・元の写真の URL を署名URLへ一括解決（avatars バケット、legacy URL はパススルー）
  const getPhotoSources = useAvatarImageUrls(players.map((p) => p.card_photo_url));

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} onRetry={loadData} />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">メンバー</h2>
      </div>

      {/* タブ切り替え */}
      <div className="flex bg-white border-b border-gray-200">
        <button
          onClick={() => setActiveTab("players")}
          className={cn(
            "flex-1 py-3 text-sm font-medium text-center border-b-2 transition-colors lg:flex-none lg:px-8",
            activeTab === "players"
              ? "border-green-600 text-green-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          )}
        >
          選手 ({players.length})
        </button>
        <button
          onClick={() => setActiveTab("staff")}
          className={cn(
            "flex-1 py-3 text-sm font-medium text-center border-b-2 transition-colors lg:flex-none lg:px-8",
            activeTab === "staff"
              ? "border-green-600 text-green-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          )}
        >
          保護者・スタッフ ({staffMembers.length})
        </button>
      </div>

      {/* 選手タブ */}
      {activeTab === "players" && (
        <>
          {/* フィルタ・ソート */}
          <div className="space-y-1 bg-white px-4 py-2 border-b border-gray-100">
            {/* ソート（1行目） */}
            <div className="flex items-center gap-2">
              <span className="flex-shrink-0 text-[11px] text-gray-500">1st</span>
              <select
                value={playerSort1}
                onChange={(e) => setPlayerSort1(e.target.value as PlayerSortKey)}
                className="h-7 rounded-lg border border-gray-300 bg-white px-1.5 py-0 text-[11px] focus:border-green-500 focus:outline-none"
              >
                <option value="grade">学年</option>
                <option value="number">背番号</option>
                <option value="name">名前</option>
              </select>
              <Button
                variant={playerSort1Dir === "asc" ? "default" : "outline"}
                size="sm"
                className="h-7 w-7 text-[11px] p-0"
                onClick={() => setPlayerSort1Dir(playerSort1Dir === "asc" ? "desc" : "asc")}
              >
                {playerSort1Dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              </Button>
              <span className="flex-shrink-0 text-[11px] text-gray-500 ml-1">2nd</span>
              <select
                value={playerSort2}
                onChange={(e) => setPlayerSort2(e.target.value as PlayerSortKey)}
                className="h-7 rounded-lg border border-gray-300 bg-white px-1.5 py-0 text-[11px] focus:border-green-500 focus:outline-none"
              >
                <option value="name">名前</option>
                <option value="grade">学年</option>
                <option value="number">背番号</option>
              </select>
              <Button
                variant={playerSort2Dir === "asc" ? "default" : "outline"}
                size="sm"
                className="h-7 w-7 text-[11px] p-0"
                onClick={() => setPlayerSort2Dir(playerSort2Dir === "asc" ? "desc" : "asc")}
              >
                {playerSort2Dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              </Button>
            </div>

            {/* 学年フィルター（固定1〜6年） */}
            <div className="flex items-center gap-1.5">
              <span className="flex-shrink-0 text-[11px] text-gray-500">学年:</span>
              <div className="flex gap-1 flex-wrap">
                <button
                  onClick={() => setFilterGrade(null)}
                  className={cn(
                    "rounded-full h-7 px-2 text-[11px] font-medium transition-colors",
                    filterGrade === null ? "bg-green-600 text-white" : "bg-gray-100 text-gray-600"
                  )}
                >
                  全て
                </button>
                {GRADES.map((g) => (
                  <button
                    key={g}
                    onClick={() => setFilterGrade(g)}
                    className={cn(
                      "rounded-full h-7 px-2 text-[11px] font-medium transition-colors",
                      filterGrade === g ? "bg-green-600 text-white" : "bg-gray-100 text-gray-600"
                    )}
                  >
                    {g}年
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 選手カード一覧 */}
          {filteredPlayers.length === 0 ? (
            <EmptyState
              title="該当する選手がいません"
              description="条件を変更してみてください"
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-2 lg:gap-4 lg:p-6 2xl:grid-cols-3">
              {filteredPlayers.map((player) => {
                const photoSources = getPhotoSources(player.card_photo_url);
                return (
                  // 自動の先読みはせず、タップを始めたときだけ先読みする（選手の人数分の先読みで一覧の通信を遅らせない）
                  <IntentPrefetchLink key={player.id} href={`/players/${player.id}`}>
                    <div className="relative overflow-hidden rounded-xl border-2 border-gray-200 bg-white p-3 transition-transform active:scale-[0.98]">
                      <div className="flex items-center gap-3">
                        {/* 顔写真 */}
                        <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg border-2 border-gray-100 bg-gray-200 shadow-sm">
                          {photoSources ? (
                            <AvatarThumbnail
                              sources={photoSources}
                              alt={player.name}
                              size={56}
                              className="h-full w-full object-cover"
                            />
                          ) : player.card_photo_url ? (
                            // 署名URL解決中のプレースホルダー
                            <div className="h-full w-full animate-pulse bg-gray-200" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-gray-400">
                              {player.number ?? "?"}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          {/* 課題の件数は名前の右に置く（背番号・ポジション・学年の行の幅を狭めない。長い名前は省略表示） */}
                          <div className="flex items-center gap-1.5">
                            <span className="min-w-0 text-sm font-bold text-gray-900 truncate block">
                              {player.name}
                            </span>
                            {openTaskCounts !== null && (
                              <OpenTaskCountBadge count={openTaskCounts.get(player.id) ?? 0} />
                            )}
                          </div>
                          {player.name_kana && (
                            <span className="text-[10px] text-gray-400 truncate block">
                              {player.name_kana}
                            </span>
                          )}
                          <div className="flex items-center gap-2 text-xs text-gray-500">
                            {player.number != null && <span>#{player.number}</span>}
                            {player.position && <span>{player.position}</span>}
                            {player.grade && <span>{player.grade}年</span>}
                          </div>
                        </div>
                        <svg
                          className="h-4 w-4 flex-shrink-0 text-gray-400"
                          fill="none"
                          viewBox="0 0 24 24"
                          strokeWidth={2}
                          stroke="currentColor"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                        </svg>
                      </div>
                    </div>
                  </IntentPrefetchLink>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* 保護者・スタッフタブ */}
      {activeTab === "staff" && (
        <>
          {/* フィルタ・ソート */}
          <div className="space-y-1 bg-white px-4 py-2 border-b border-gray-100">
            {/* ソート（1行） */}
            <div className="flex items-center gap-2">
              <span className="flex-shrink-0 text-[11px] text-gray-500">1st</span>
              <select
                value={staffSort1}
                onChange={(e) => setStaffSort1(e.target.value as StaffSortKey)}
                className="h-7 rounded-lg border border-gray-300 bg-white px-1.5 py-0 text-[11px] focus:border-green-500 focus:outline-none"
              >
                <option value="role">役割</option>
                <option value="name">名前</option>
              </select>
              <Button
                variant={staffSort1Dir === "asc" ? "default" : "outline"}
                size="sm"
                className="h-7 w-7 text-[11px] p-0"
                onClick={() => setStaffSort1Dir(staffSort1Dir === "asc" ? "desc" : "asc")}
              >
                {staffSort1Dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              </Button>
              <span className="flex-shrink-0 text-[11px] text-gray-500 ml-1">2nd</span>
              <select
                value={staffSort2}
                onChange={(e) => setStaffSort2(e.target.value as StaffSortKey)}
                className="h-7 rounded-lg border border-gray-300 bg-white px-1.5 py-0 text-[11px] focus:border-green-500 focus:outline-none"
              >
                <option value="name">名前</option>
                <option value="role">役割</option>
              </select>
              <Button
                variant={staffSort2Dir === "asc" ? "default" : "outline"}
                size="sm"
                className="h-7 w-7 text-[11px] p-0"
                onClick={() => setStaffSort2Dir(staffSort2Dir === "asc" ? "desc" : "asc")}
              >
                {staffSort2Dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              </Button>
            </div>

            {/* 役割フィルター */}
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="flex-shrink-0 text-[11px] text-gray-500">役割:</span>
              <div className="flex gap-1">
                <button
                  onClick={() => setFilterRole("all")}
                  className={cn(
                    "flex-shrink-0 rounded-full h-7 px-2 text-[11px] font-medium transition-colors",
                    filterRole === "all" ? "bg-green-600 text-white" : "bg-gray-100 text-gray-600"
                  )}
                >
                  全て
                </button>
                {STAFF_ROLES.map((role) => (
                  <button
                    key={role}
                    onClick={() => setFilterRole(role)}
                    className={cn(
                      "flex-shrink-0 rounded-full h-7 px-2 text-[11px] font-medium transition-colors",
                      filterRole === role ? "bg-green-600 text-white" : "bg-gray-100 text-gray-600"
                    )}
                  >
                    {getRoleLabel(role)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 保護者・スタッフカード一覧 */}
          {filteredStaff.length === 0 ? (
            <EmptyState
              title="該当するメンバーがいません"
              description="条件を変更してみてください"
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-2 lg:gap-4 lg:p-6 2xl:grid-cols-3">
              {filteredStaff.map((staff) => (
                <Link key={staff.id} href={`/members/staff/${staff.id}`}>
                  <div className="relative overflow-hidden rounded-xl border-2 border-blue-300 bg-gradient-to-br from-blue-50 to-blue-100 p-3 transition-transform active:scale-[0.98]">
                    {/* 光沢エフェクト */}
                    <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rotate-45 bg-gradient-to-br from-blue-200/50 to-transparent opacity-60" />

                    <div className="flex items-center gap-3">
                      {/* プロフィール写真 */}
                      <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg border-2 border-white bg-gray-200 shadow-sm">
                        {staff.avatar_url ? (
                          <Image
                            src={staff.avatar_url}
                            alt={staff.display_name}
                            width={56}
                            height={56}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-gray-400">
                            {staff.display_name.charAt(0)}
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-gray-900 truncate">
                            {staff.display_name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <Badge variant="secondary" className="text-[10px]">
                            {getRoleLabel(staff.permission_group)}
                          </Badge>
                          {staff.is_admin && (
                            <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-700">
                              ⚙チーム管理者
                            </span>
                          )}
                        </div>
                      </div>

                      <svg
                        className="h-4 w-4 flex-shrink-0 text-gray-400"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={2}
                        stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                      </svg>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
