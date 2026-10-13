"use client";

import { useEffect, useSyncExternalStore } from "react";
import { currentTeamStore } from "@/lib/supabase/current-team";
import { INITIAL_CURRENT_TEAM_SNAPSHOT } from "@/lib/supabase/current-team-store";

const getServerSnapshot = () => INITIAL_CURRENT_TEAM_SNAPSHOT;

/**
 * ログイン中のユーザーの所属チームと、現在のチーム・自分の所属（役割）。
 * 画面内のすべての部品で 1 回の取得結果を共有する（src/lib/supabase/current-team-store.ts）。
 * 取得済みなら mount した時点で使え、ログイン中は取り直さない（参加・退団・役割変更などのあとは refetch）。
 */
export function useCurrentTeam() {
  const snapshot = useSyncExternalStore(
    currentTeamStore.subscribe,
    currentTeamStore.getSnapshot,
    getServerSnapshot
  );

  useEffect(() => {
    currentTeamStore.ensureFresh();
  }, []);

  return {
    currentTeam: snapshot.currentTeam,
    currentMembership: snapshot.currentMembership,
    teams: snapshot.teams,
    isLoading: snapshot.isLoading,
    /** 裏で取り直す（表示は読み込み中に戻さない） */
    refetch: currentTeamStore.refresh,
  };
}
