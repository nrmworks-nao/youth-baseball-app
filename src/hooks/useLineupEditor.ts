"use client";

import { useState } from "react";
import { POSITION_LABEL_MAP } from "@/lib/constants/baseball";
import type { Player } from "@/types";

export interface LineupEntry {
  batting_order: number;
  player_id: string;
  position: string;
  is_starter: boolean;
  /** この試合の背番号（選手選択時に players.number を初期値として入れ、手動で上書き可能） */
  game_number?: number;
}

type LineupFieldValue = string | number | boolean | undefined;

export function useLineupEditor(players: Player[]) {
  const [lineup, setLineup] = useState<LineupEntry[]>(
    Array.from({ length: 9 }, (_, i) => ({
      batting_order: i + 1,
      player_id: "",
      position: "",
      is_starter: true,
    }))
  );
  const [substitutes, setSubstitutes] = useState<LineupEntry[]>([]);

  // 選手を選び直したときは、その選手の登録背番号を試合用背番号の初期値にする
  const withDefaultNumber = (
    entry: LineupEntry,
    field: keyof LineupEntry,
    value: LineupFieldValue
  ): LineupEntry => {
    if (field !== "player_id") return { ...entry, [field]: value };
    const player = players.find((p) => p.id === value);
    return { ...entry, player_id: String(value ?? ""), game_number: player?.number ?? undefined };
  };

  const updateLineup = (
    index: number,
    field: keyof LineupEntry,
    value: LineupFieldValue
  ) => {
    setLineup((prev) =>
      prev.map((l, i) => (i === index ? withDefaultNumber(l, field, value) : l))
    );
  };

  // 指定打順以外で使用済みの選手IDを除外した選手リストを返す
  const getAvailablePlayers = (currentIndex: number) => {
    const usedPlayerIds = lineup
      .filter((_, i) => i !== currentIndex)
      .map((l) => l.player_id)
      .filter(Boolean);
    const substitutePlayerIds = substitutes.map((s) => s.player_id).filter(Boolean);
    const allUsed = [...usedPlayerIds, ...substitutePlayerIds];
    return players.map((p) => ({
      ...p,
      disabled: allUsed.includes(p.id),
    }));
  };

  // 控え選手選択時に使用可能な選手（先発・他の控えで選択済みを除外）
  const getAvailableSubstitutePlayers = (currentIndex: number) => {
    const starterIds = lineup.map((l) => l.player_id).filter(Boolean);
    const substituteIds = substitutes
      .filter((_, i) => i !== currentIndex)
      .map((s) => s.player_id)
      .filter(Boolean);
    const allUsed = [...starterIds, ...substituteIds];
    return players.map((p) => ({
      ...p,
      disabled: allUsed.includes(p.id),
    }));
  };

  // 守備位置の重複チェック（警告表示のみ）
  const getDuplicatePositionWarning = (): string | null => {
    const positions = lineup
      .filter((l) => l.position && l.player_id)
      .map((l) => l.position);
    const duplicates = positions.filter((p, i) => positions.indexOf(p) !== i);
    if (duplicates.length > 0) {
      const labels = [...new Set(duplicates)]
        .map((d) => POSITION_LABEL_MAP[d] ?? d)
        .join(", ");
      return `同じ守備位置が重複しています: ${labels}`;
    }
    return null;
  };

  // 控え選手の追加
  const handleAddSubstitute = () => {
    setSubstitutes((prev) => [
      ...prev,
      { batting_order: 0, player_id: "", position: "", is_starter: false },
    ]);
  };

  // 控え選手の削除
  const handleRemoveSubstitute = (index: number) => {
    setSubstitutes((prev) => prev.filter((_, i) => i !== index));
  };

  // 控え選手の更新
  const updateSubstitute = (
    index: number,
    field: keyof LineupEntry,
    value: LineupFieldValue
  ) => {
    setSubstitutes((prev) =>
      prev.map((s, i) => (i === index ? withDefaultNumber(s, field, value) : s))
    );
  };

  return {
    lineup,
    setLineup,
    substitutes,
    setSubstitutes,
    updateLineup,
    updateSubstitute,
    getAvailablePlayers,
    getAvailableSubstitutePlayers,
    getDuplicatePositionWarning,
    handleAddSubstitute,
    handleRemoveSubstitute,
  };
}
