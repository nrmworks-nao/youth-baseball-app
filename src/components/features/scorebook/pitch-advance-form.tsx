"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  isValidPitchAdvance,
  type PitchAdvanceSelection,
  type PitchAdvanceTargetBase,
  type RunnerAdvanceKind,
} from "@/lib/scorebook/game-engine";
import type { RunnerState } from "@/types/scorebook";

// ============================================================
// 暴投・捕逸・牽制悪送球による進塁の入力（ライブ入力の「走塁」モーダル内。自チームの攻撃中のみ）
// 塁にいる走者ごとに進塁先（そのまま / 次の塁 / 2つ先の塁 / 本塁）を選ぶ。
// 牽制悪送球は「次へ」で守備経過（必須。失策した野手に E）の入力に進む
// ============================================================

const BASE_NAMES: Record<number, string> = { 1: "1塁", 2: "2塁", 3: "3塁", 4: "本塁" };

/** 種類ごとの案内文（何を別に記録するか） */
const KIND_NOTES: Record<RunnerAdvanceKind, string> = {
  wild_pitch: "暴投になった投球（ボールなど）は、投球ボタンで記録してください。",
  passed_ball: "捕逸になった投球（ボールなど）は、投球ボタンで記録してください。",
  pickoff_error: "牽制の送球の失策で進塁した走者を選んでください。次の画面で守備経過（失策した野手に E）を入力します。",
};

interface TargetOption {
  /** 進塁先の塁（そのままなら現在の塁。4 は本塁） */
  target: number;
  label: string;
  /** 補足（進塁先の塁名） */
  sub: string;
}

/** 走者の現在の塁から選べる進塁先（本塁と重なる「次の塁」「2つ先の塁」は本塁にまとめる） */
function getTargetOptions(base: 1 | 2 | 3): TargetOption[] {
  const options: TargetOption[] = [{ target: base, label: "そのまま", sub: BASE_NAMES[base] }];
  if (base + 1 < 4) options.push({ target: base + 1, label: "次の塁", sub: BASE_NAMES[base + 1] });
  if (base + 2 < 4) options.push({ target: base + 2, label: "2つ先の塁", sub: BASE_NAMES[base + 2] });
  options.push({ target: 4, label: "本塁", sub: "生還" });
  return options;
}

/** 進塁先の値を記録用の型に絞る（2・3塁と本塁のみ。1塁は進塁先になりえない） */
function toTargetBase(value: number | undefined): PitchAdvanceTargetBase | null {
  return value === 2 || value === 3 || value === 4 ? value : null;
}

interface PitchAdvanceFormProps {
  /** 暴投（wild_pitch）/ 捕逸（passed_ball）/ 牽制悪送球（pickoff_error） */
  kind: RunnerAdvanceKind;
  runners: RunnerState;
  getRunnerName: (id: string | null) => string;
  onConfirm: (selections: PitchAdvanceSelection[]) => void;
  onCancel: () => void;
}

export function PitchAdvanceForm({
  kind,
  runners,
  getRunnerName,
  onConfirm,
  onCancel,
}: PitchAdvanceFormProps) {
  // 先頭走者（3塁）から順に並べる
  const entries = (
    [
      { base: 3, runnerId: runners.third },
      { base: 2, runnerId: runners.second },
      { base: 1, runnerId: runners.first },
    ] as Array<{ base: 1 | 2 | 3; runnerId: string | null }>
  ).filter((e): e is { base: 1 | 2 | 3; runnerId: string } => e.runnerId !== null);

  // 走者ごとの進塁先（初期値はすべて「そのまま」）
  const [targets, setTargets] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const e of entries) init[e.runnerId] = e.base;
    return init;
  });

  // 他の走者の現在の選択と組み合わせて成り立つ（重ならない・追い越さない）進塁先だけを選べるようにする
  const isSelectable = (runnerId: string, target: number) =>
    isValidPitchAdvance(runners, { ...targets, [runnerId]: target });

  // 進塁する走者だけを記録する（そのままの走者は含めない）
  const selections: PitchAdvanceSelection[] = entries.flatMap((e) => {
    const toBase = toTargetBase(targets[e.runnerId]);
    return toBase !== null && toBase > e.base ? [{ runnerId: e.runnerId, toBase }] : [];
  });
  const canConfirm = selections.length > 0 && isValidPitchAdvance(runners, targets);

  return (
    <>
      <p className="mb-1 text-xs text-gray-500">
        走者ごとに進塁先を選んでください（他の走者と重なる・追い越す進塁先は選べません）
      </p>
      <p className="mb-3 text-[11px] text-gray-500">
        {KIND_NOTES[kind]}
        本塁に生還すると得点になります（打点は付きません）
      </p>
      <div className="space-y-3">
        {entries.map((e) => {
          const options = getTargetOptions(e.base);
          return (
            <div key={e.runnerId} className="rounded-lg border border-gray-200 p-3">
              <div className="mb-2 text-sm font-medium text-gray-700">
                {BASE_NAMES[e.base]}: {getRunnerName(e.runnerId)}
              </div>
              <div
                role="radiogroup"
                aria-label={`${BASE_NAMES[e.base]}走者の進塁先`}
                className={`grid gap-1.5 ${
                  // 1塁走者（4択）は狭い画面で文字が折り返さないよう 2 列 × 2 段にする
                  options.length === 4
                    ? "grid-cols-2 sm:grid-cols-4"
                    : options.length === 3
                      ? "grid-cols-3"
                      : "grid-cols-2"
                }`}
              >
                {options.map((opt) => {
                  const checked = targets[e.runnerId] === opt.target;
                  const selectable = checked || isSelectable(e.runnerId, opt.target);
                  return (
                    <button
                      key={opt.target}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      disabled={!selectable}
                      onClick={() =>
                        setTargets((prev) => ({ ...prev, [e.runnerId]: opt.target }))
                      }
                      className={`flex min-h-[44px] flex-col items-center justify-center rounded-md px-1 text-sm font-medium leading-tight transition-colors disabled:opacity-40 ${
                        checked
                          ? opt.target === e.base
                            ? "bg-gray-700 text-white"
                            : "bg-green-600 text-white"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`text-[10px] font-normal ${checked ? "text-white/80" : "text-gray-500"}`}
                      >
                        {opt.sub}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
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
          onClick={() => onConfirm(selections)}
          disabled={!canConfirm}
          className="bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
        >
          {kind === "pickoff_error" ? "次へ（守備経過）" : "記録する"}
        </Button>
      </div>
    </>
  );
}
