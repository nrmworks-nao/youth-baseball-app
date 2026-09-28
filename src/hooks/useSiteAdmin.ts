"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";

/**
 * サイト管理者（全チーム横断。platform_admins に登録済み）判定
 *
 * DB の public.is_site_admin()（20260928000003）を RPC で呼ぶ。
 * RLS も同じ関数で判定しているため、UI と DB の条件が一致する。
 * チーム管理者（team_members.is_admin）とは別の権限。混同しないこと。
 * 判定に失敗した場合は false（fail-closed）。
 */
export function useSiteAdmin() {
  const [isSiteAdmin, setIsSiteAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      let result = false;
      try {
        const { data, error } = await supabase.rpc("is_site_admin");
        result = !error && data === true;
      } catch {
        // 通信失敗などで rpc が throw した場合も fail-closed
        result = false;
      }
      if (cancelled) return;
      setIsSiteAdmin(result);
      setIsLoading(false);
    };
    check();
    return () => {
      cancelled = true;
    };
  }, []);

  return { isSiteAdmin, isLoading };
}
