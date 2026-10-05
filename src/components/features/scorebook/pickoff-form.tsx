"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { RunnerState } from "@/types/scorebook";

// ============================================================
// 牽制死の走者の選択（ライブ入力の「走塁」モーダル内。自チームの攻撃中のみ）
// 走者を1人選び、「次へ」で守備経過（任意）の入力に進む
// ============================================================

const BASE_NAMES: Record<number, string> = { 1: "1塁", 2: "2塁", 3: "3塁" };

interface PickoffFormProps {
  runners: RunnerState;
  getRunnerName: (id: string | null) => string;
  /** 牽制死になった走者を選んで「次へ」を押したとき */
  onNext: (runnerId: string) => void;
  onCancel: () => void;
}

export function PickoffForm({ runners, getRunnerName, onNext, onCancel }: PickoffFormProps) {
  // 先頭走者（3塁）から順に並べる
  const entries = (
    [
      { base: 3, runnerId: runners.third },
      { base: 2, runnerId: runners.second },
      { base: 1, runnerId: runners.first },
    ] as Array<{ base: 1 | 2 | 3; runnerId: string | null }>
  ).filter((e): e is { base: 1 | 2 | 3; runnerId: string } => e.runnerId !== null);

  // 走者が1人だけならその走者を初期選択にする
  const [selected, setSelected] = useState<string | null>(
    entries.length === 1 ? entries[0].runnerId : null
  );
  const canNext = selected !== null && entries.some((e) => e.runnerId === selected);

  return (
    <>
      <p className="mb-3 text-xs text-gray-500">
        牽制でアウトになった走者を選んでください（アウトが1つ増えます）。次の画面で守備経過を入力できます
      </p>
      <div role="radiogroup" aria-label="牽制死になった走者" className="space-y-2">
        {entries.map((e) => {
          const checked = selected === e.runnerId;
          return (
            <button
              key={e.runnerId}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => setSelected(e.runnerId)}
              className={`flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm font-medium transition-colors ${
                checked ? "bg-orange-600 text-white" : "bg-gray-100 text-gray-700"
              }`}
            >
              {BASE_NAMES[e.base]}: {getRunnerName(e.runnerId)}
            </button>
          );
        })}
      </div>
      {entries.length === 0 && (
        <p className="py-4 text-center text-sm text-gray-500">走者がいません</p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onCancel}>
          キャンセル
        </Button>
        <Button
          onClick={() => selected !== null && onNext(selected)}
          disabled={!canNext}
          className="bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
        >
          次へ（守備経過）
        </Button>
      </div>
    </>
  );
}
