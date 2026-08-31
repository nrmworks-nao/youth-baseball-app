"use client";

import { useEffect } from "react";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import {
  TEAM_COLOR_CSS_VARIABLES,
  getTeamColorVariables,
} from "@/lib/utils/team-color";

/**
 * チームカラーを <html> の CSS カスタムプロパティへ適用する。
 * 設定画面での保存直後にリロードなしで反映させる用途でも使う。
 */
export function applyTeamColor(color: string | null | undefined): void {
  if (typeof document === "undefined") return;
  const variables = getTeamColorVariables(color);
  const root = document.documentElement;
  for (const name of TEAM_COLOR_CSS_VARIABLES) {
    root.style.setProperty(name, variables[name]);
  }
}

/** 適用済みのチームカラーを取り除き、globals.css の :root デフォルトへ戻す */
export function clearTeamColor(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const name of TEAM_COLOR_CSS_VARIABLES) {
    root.style.removeProperty(name);
  }
}

/**
 * 現在のチームの team_color をアプリ全体のアクセント色として適用するコンポーネント。
 * 描画するものはないが、チーム切替・カラー変更に追従して CSS 変数を更新する。
 */
export function TeamTheme() {
  const { currentTeam } = useCurrentTeam();
  const teamColor = currentTeam?.team_color;

  useEffect(() => {
    // チーム取得前は globals.css のデフォルト色をそのまま使う（色のちらつき防止）
    if (!teamColor) return;
    applyTeamColor(teamColor);
    return () => clearTeamColor();
  }, [teamColor]);

  return null;
}
