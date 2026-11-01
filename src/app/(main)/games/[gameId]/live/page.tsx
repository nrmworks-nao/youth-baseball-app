"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { BSOIndicator } from "@/components/features/scorebook/bso-indicator";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { sendNotification } from "@/lib/notifications/send";
import {
  createInitialState,
  recordPitch,
  recordAtBatResult,
  recordStolenBases,
  recordPitchAdvances,
  recordPickoffErrorAdvances,
  recordPickoff,
  recordOpponentRunnerPlay,
  isOpponentRunnerPlayWithFielding,
  recordOpponentPitcherChange,
  deriveOpponentPitcher,
  recordSubstitution,
  calcPitchCountForPitcher,
  recordOpponentRun,
  recordOpponentAtBat,
  advanceInning,
  isGameOver,
  needsExtraInningDecision,
  TIEBREAK_MODE_LABEL,
  isTeamBatting,
  getCurrentHalfRuns,
  toInningScoreTable,
  undoLastPlay,
  rebuildStateFromPlays,
  replaySubstitutions,
} from "@/lib/scorebook/game-engine";
import type {
  StolenBaseSelection,
  PitchAdvanceKind,
  PitchAdvanceSelection,
  OpponentRunnerPlayResult,
  RunnerAdvanceKind,
  RunnerAdvanceRecord,
} from "@/lib/scorebook/game-engine";
import {
  formatFieldingSequence,
  isValidErrorFieldingSequence,
  type FieldingToken,
} from "@/lib/scorebook/fielding-sequence";
import { PitchAdvanceForm } from "@/components/features/scorebook/pitch-advance-form";
import { PickoffForm } from "@/components/features/scorebook/pickoff-form";
import {
  PITCH_COUNT_LIMIT,
  PITCH_COUNT_WARNING_THRESHOLD,
  POSITIONS,
  formatPositionLabel,
} from "@/lib/constants/baseball";
import {
  MAX_POSITION_CHANGES,
  buildPositionChangeSubstitutions,
  groupSubstitutions,
  validatePositionChanges,
  type PositionChangeInput,
} from "@/lib/scorebook/position-change";
import { aggregateAllStats, toPlayerGameStats } from "@/lib/scorebook/stats-calculator";
import { resolveFieldersByPlay } from "@/lib/scorebook/fielding-timeline";
import {
  savePlayByPlay,
  getPlayByPlays,
  getSubstitutions,
  saveSubstitutionGroup,
  deleteSubstitutions,
  finalizeGameStats,
  deletePlayByPlay,
  updatePlayByPlayRuns,
  updateGamePublicSettings,
} from "@/lib/supabase/queries/scorebook-live";
import { getGame, getGameLineups, updateGame } from "@/lib/supabase/queries/games";
import type {
  PlayResult,
  PitchResult,
  PlayByPlay,
  Substitution,
  LineupEntry,
  LiveGameState,
  RunnerAdvance,
  InningHalf,
  TiebreakMode,
} from "@/types/scorebook";
import type { Game, GameResult } from "@/types";

// ============================================================
// 定数
// ============================================================

const INNING_HALF_LABEL: Record<string, string> = {
  top: "表",
  bottom: "裏",
};

const PLAY_RESULT_LABEL: Record<PlayResult, string> = {
  single: "安打",
  double: "二塁打",
  triple: "三塁打",
  homerun: "本塁打",
  groundout: "ゴロ",
  flyout: "フライ",
  lineout: "ライナー",
  popout: "ポップ",
  strikeout_swinging: "三振(空)",
  strikeout_looking: "三振(見)",
  walk: "四球",
  intentional_walk: "敬遠",
  hit_by_pitch: "死球",
  sacrifice_bunt: "犠打",
  sacrifice_fly: "犠飛",
  fielders_choice: "野選",
  error: "エラー",
  double_play: "併殺打",
  dropped_third: "振り逃げ",
  stolen_base: "盗塁",
  caught_stealing: "盗塁死",
  wild_pitch: "暴投",
  passed_ball: "捕逸",
  picked_off: "牽制死",
  pickoff_error: "牽制悪送球",
  wild_pitch_advance: "暴投進塁",
  opponent_pitcher_change: "相手投手交代",
};

const BASE_LABELS: Record<number, string> = {
  1: "1塁",
  2: "2塁",
  3: "3塁",
};

// 守備位置番号（守備経過モーダルのボタン表示。kana は野球に詳しくない保護者向けの補足）
const FIELDING_POSITIONS = POSITIONS.flatMap((p) =>
  p.number === null ? [] : [{ num: p.number, label: p.name, kana: p.label }]
);

// ============================================================
// エラー表示
// ============================================================

/** Supabase / PostgREST のエラーコードを利用者向けの説明に写像する */
const SAVE_ERROR_HINT: Record<string, string> = {
  "42501": "権限がありません。チームの管理者に確認してください",
  "42703": "データ形式が一致しません。アプリを更新してください",
  PGRST204: "データ形式が一致しません。アプリを更新してください",
  "23503": "参照先のデータが見つかりません",
  "23505": "同じ記録が既に保存されています",
};

/**
 * 保存失敗時のメッセージにエラーコードに応じた説明を添える
 * （原因の切り分けに必要なコードのみを表示し、テーブル名などを含む生のメッセージは出さない）
 */
function describeSaveError(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const code = (err as { code?: unknown }).code;
  if (typeof code !== "string" || !code) return "";
  const hint = SAVE_ERROR_HINT[code];
  return hint ? `（${hint}: ${code}）` : `（コード: ${code}）`;
}

// ============================================================
// 実況中継用のカウント
// ============================================================

/**
 * games.live_balls / live_strikes に保存する値を表示上の上限（3ボール・2ストライク）に収める
 * （画面の状態はそのままにし、DB に保存する値だけを丸める）
 */
function toLiveCountColumns(
  balls: number,
  strikes: number
): { live_balls: number; live_strikes: number } {
  return {
    live_balls: Math.min(3, Math.max(0, balls)),
    live_strikes: Math.min(2, Math.max(0, strikes)),
  };
}

// ============================================================
// 開始できない場合の案内パネル
// ============================================================

interface BlockedPanelProps {
  title: string;
  message: string;
  links: Array<{ href: string; label: string }>;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  /** 操作に失敗したときの案内（パネル内に表示し、操作をやり直せるようにする） */
  error?: string | null;
}

function BlockedPanel({ title, message, links, action, error }: BlockedPanelProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-gray-200 bg-white p-5 text-center">
        <h2 className="text-base font-bold text-gray-900">{title}</h2>
        <p className="mt-2 text-sm text-gray-600">{message}</p>
        {error && (
          <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-4 space-y-2">
          {action && (
            <Button
              variant="destructive"
              onClick={action.onClick}
              disabled={action.disabled}
              className="min-h-[44px] w-full"
            >
              {action.label}
            </Button>
          )}
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
            >
              {link.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 型定義（ページローカル）
// ============================================================

interface PlayDetail {
  runner_advances?: RunnerAdvance[];
  fielding_sequence?: string;
  error_by?: string;
  rbis?: number;
  pitch_count?: number;
}

// ============================================================
// SVG ダイヤモンド図
// ============================================================

interface DiamondProps {
  runners: LiveGameState["runners"];
}

// ============================================================
// カウント修正モーダル
// ============================================================

interface CountEditModalProps {
  balls: number;
  strikes: number;
  outs: number;
  onApply: (balls: number, strikes: number, outs: number) => void;
  onCancel: () => void;
}

const MAX_BALLS = 3;
const MAX_STRIKES = 2;
const MAX_OUTS = 2;

/**
 * ボール・ストライク・アウトを +/− で手動修正する
 * アウトの変更は打席結果を遡って直すものではなく、現在のアウト数を直接上書きする手動補正
 */
function CountEditModal({ balls, strikes, outs, onApply, onCancel }: CountEditModalProps) {
  const [editBalls, setEditBalls] = useState(Math.min(Math.max(balls, 0), MAX_BALLS));
  const [editStrikes, setEditStrikes] = useState(Math.min(Math.max(strikes, 0), MAX_STRIKES));
  const [editOuts, setEditOuts] = useState(Math.min(Math.max(outs, 0), MAX_OUTS));

  const stepperClass =
    "flex h-11 w-11 items-center justify-center rounded-full border border-gray-300 bg-white text-xl font-bold text-gray-700 disabled:opacity-40";

  const renderStepper = (
    label: string,
    value: number,
    max: number,
    setValue: (v: number) => void
  ) => (
    <div className="flex items-center justify-between">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={stepperClass}
          onClick={() => setValue(Math.max(0, value - 1))}
          disabled={value <= 0}
          aria-label={`${label}を1減らす`}
        >
          −
        </button>
        <span className="w-6 text-center text-2xl font-bold text-gray-900" aria-live="polite">
          {value}
        </span>
        <button
          type="button"
          className={stepperClass}
          onClick={() => setValue(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label={`${label}を1増やす`}
        >
          ＋
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="カウント修正"
    >
      <div className="w-full max-w-sm rounded-t-2xl bg-white p-6 sm:rounded-2xl">
        <h3 className="text-base font-bold text-gray-900">カウント修正</h3>
        <p className="mt-1 text-xs text-gray-500">
          誤って記録したカウントを修正します（0〜{MAX_BALLS}ボール、0〜{MAX_STRIKES}ストライク、0〜
          {MAX_OUTS}アウト）
        </p>
        <div className="mt-4 space-y-4">
          {renderStepper("ボール", editBalls, MAX_BALLS, setEditBalls)}
          {renderStepper("ストライク", editStrikes, MAX_STRIKES, setEditStrikes)}
          <div className="border-t border-gray-100 pt-3">
            {renderStepper("アウト", editOuts, MAX_OUTS, setEditOuts)}
            <p className="mt-1 text-[11px] text-gray-400">
              アウトの変更は現在のアウト数を直接上書きします（プレー記録は変わりません）
            </p>
          </div>
        </div>
        <div className="mt-5 flex gap-3">
          <Button variant="outline" className="min-h-[44px] flex-1" onClick={onCancel}>
            キャンセル
          </Button>
          <Button
            className="min-h-[44px] flex-1"
            onClick={() => onApply(editBalls, editStrikes, editOuts)}
            disabled={editBalls === balls && editStrikes === strikes && editOuts === outs}
          >
            適用
          </Button>
        </div>
      </div>
    </div>
  );
}

function Diamond({ runners }: DiamondProps) {
  const hasFirst = !!runners.first;
  const hasSecond = !!runners.second;
  const hasThird = !!runners.third;

  return (
    <svg viewBox="0 0 60 60" width="60" height="60" aria-label="走者状況">
      {/* 二塁 */}
      <rect
        x="22"
        y="4"
        width="16"
        height="16"
        transform="rotate(45 30 12)"
        fill={hasSecond ? "#16a34a" : "transparent"}
        stroke="#6b7280"
        strokeWidth="1.5"
      />
      {/* 三塁 */}
      <rect
        x="4"
        y="22"
        width="16"
        height="16"
        transform="rotate(45 12 30)"
        fill={hasThird ? "#16a34a" : "transparent"}
        stroke="#6b7280"
        strokeWidth="1.5"
      />
      {/* 一塁 */}
      <rect
        x="40"
        y="22"
        width="16"
        height="16"
        transform="rotate(45 48 30)"
        fill={hasFirst ? "#16a34a" : "transparent"}
        stroke="#6b7280"
        strokeWidth="1.5"
      />
      {/* 本塁（常に白抜き） */}
      <rect
        x="22"
        y="40"
        width="16"
        height="16"
        transform="rotate(45 30 48)"
        fill="transparent"
        stroke="#9ca3af"
        strokeWidth="1"
      />
    </svg>
  );
}

// ============================================================
// RunnerAdvanceModal
// ============================================================

interface RunnerAdvanceModalProps {
  runners: LiveGameState["runners"];
  batterResult: PlayResult;
  currentBatter: LineupEntry | null;
  batting_order_by_id: Map<string, LineupEntry>;
  onConfirm: (advances: RunnerAdvance[], rbis: number) => void;
  onCancel: () => void;
}

function RunnerAdvanceModal({
  runners,
  batterResult,
  currentBatter,
  batting_order_by_id,
  onConfirm,
  onCancel,
}: RunnerAdvanceModalProps) {
  // 打者 + 走者のリスト（fromBase の昇順）
  type AdvanceEntry = { runnerId: string; fromBase: 1 | 2 | 3 | "batter"; name: string };
  const entries: AdvanceEntry[] = [];

  // 打者が出塁するケース（安打/四死球/エラー等）
  const batterReachesBase = [
    "single", "double", "triple", "homerun",
    "walk", "intentional_walk", "hit_by_pitch",
    "error", "fielders_choice", "dropped_third",
    "sacrifice_bunt", "sacrifice_fly",
  ].includes(batterResult);

  if (batterReachesBase && currentBatter) {
    entries.push({ runnerId: currentBatter.player_id, fromBase: "batter", name: currentBatter.player_name });
  }
  if (runners.first) {
    const e = batting_order_by_id.get(runners.first);
    entries.push({ runnerId: runners.first, fromBase: 1, name: e?.player_name ?? "走者" });
  }
  if (runners.second) {
    const e = batting_order_by_id.get(runners.second);
    entries.push({ runnerId: runners.second, fromBase: 2, name: e?.player_name ?? "走者" });
  }
  if (runners.third) {
    const e = batting_order_by_id.get(runners.third);
    entries.push({ runnerId: runners.third, fromBase: 3, name: e?.player_name ?? "走者" });
  }

  type ToBase = 1 | 2 | 3 | 4 | "out";
  const [advances, setAdvances] = useState<Record<string, ToBase>>(() => {
    const init: Record<string, ToBase> = {};
    for (const e of entries) {
      init[e.runnerId] = e.fromBase === "batter" ? 1 : (e.fromBase as ToBase);
    }
    return init;
  });

  const setAdvance = (runnerId: string, to: ToBase) => {
    setAdvances((prev) => ({ ...prev, [runnerId]: to }));
  };

  const handleConfirm = () => {
    const adv: RunnerAdvance[] = entries.map((e) => ({
      runnerId: e.runnerId,
      fromBase: e.fromBase,
      toBase: advances[e.runnerId] ?? (e.fromBase === "batter" ? 1 : e.fromBase),
    }));
    const rbis = adv.filter((a) => a.toBase === 4).length;
    onConfirm(adv, rbis);
  };

  const toBaseOptions: Array<{ value: ToBase; label: string }> = [
    { value: "out", label: "アウト" },
    { value: 1, label: "1塁" },
    { value: 2, label: "2塁" },
    { value: 3, label: "3塁" },
    { value: 4, label: "ホーム(得点)" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="走者進塁確認">
      <div className="w-full rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">走者の進塁先を確認</h3>
          <button onClick={onCancel} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="space-y-3">
          {entries.map((e) => (
            <div key={e.runnerId} className="rounded-lg border border-gray-200 p-3">
              <div className="mb-2 text-sm font-medium text-gray-700">
                {e.fromBase === "batter" ? "打者" : BASE_LABELS[e.fromBase as number]}: {e.name}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {toBaseOptions
                  .filter((opt) => {
                    if (e.fromBase === "batter") return opt.value !== "out";
                    return true;
                  })
                  .map((opt) => (
                    <button
                      key={String(opt.value)}
                      onClick={() => setAdvance(e.runnerId, opt.value)}
                      className={`min-h-[44px] rounded-md px-3 text-sm font-medium transition-colors ${
                        advances[e.runnerId] === opt.value
                          ? "bg-green-600 text-white"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
        {entries.length === 0 && (
          <p className="py-4 text-center text-sm text-gray-500">走者がいません</p>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onCancel}>キャンセル</Button>
          <Button onClick={handleConfirm} className="bg-green-600 hover:bg-green-700 text-white">確認</Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// FieldingDetailModal
// ============================================================

/**
 * 失策（E）の入力
 * - required: 失策した野手に E を付けた守備経過が必須（スキップ不可。牽制悪送球）
 * - skippable: 入力するなら E が必要。わからなければスキップできる（相手打席の「エラー」）
 */
type FieldingErrorMode = "required" | "skippable";

interface FieldingDetailModalProps {
  result: PlayResult;
  /** 指定すると「E」ボタンを出し、失策した野手の入力を求める（未指定は E なしの従来の入力） */
  errorMode?: FieldingErrorMode;
  onConfirm: (fieldingSeq: string) => void;
  onCancel: () => void;
}

function FieldingDetailModal({ result, errorMode, onConfirm, onCancel }: FieldingDetailModalProps) {
  const [sequence, setSequence] = useState<FieldingToken[]>([]);

  const resultLabel = PLAY_RESULT_LABEL[result];
  const seqStr = formatFieldingSequence(sequence);
  // 失策の入力が必要な場合は、E の付いた野手が1人以上いる正しい形式でなければ確定できない
  const errorMissing =
    errorMode !== undefined && sequence.length > 0 && !isValidErrorFieldingSequence(seqStr);
  const canConfirm = sequence.length > 0 && !errorMissing;
  const canSkip = errorMode !== "required";

  const handlePositionClick = (num: number) => {
    setSequence((prev) => [...prev, { position: num, isError: false }]);
  };

  // 直前に選んだ野手に E を付ける（もう一度押すと外す）
  const handleToggleError = () => {
    setSequence((prev) =>
      prev.length === 0
        ? prev
        : [...prev.slice(0, -1), { ...prev[prev.length - 1], isError: !prev[prev.length - 1].isError }]
    );
  };

  const handleUndo = () => {
    setSequence((prev) => prev.slice(0, -1));
  };

  const handleConfirm = () => {
    if (!canConfirm) return;
    onConfirm(seqStr);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="守備経過入力">
      <div className="w-full rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-gray-900">守備経過: {resultLabel}</h3>
            <p className="mt-1 text-xs text-gray-500">
              ボールを触った野手を順番にタップしてください。
              {errorMode !== undefined &&
                "失策した野手は、その番号の直後に「E」を押してください（例: 投手の悪送球は 1 → E → 3、一塁手の捕球ミスは 1 → 3 → E）。"}
              {canSkip && "わからなければ「スキップ」できます。"}
            </p>
          </div>
          <button onClick={onCancel} className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* 入力済みシーケンス表示 */}
        <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-center">
          <span className="text-lg font-bold text-gray-900">
            {sequence.length > 0
              ? sequence.map((t) => `${t.position}${t.isError ? "E" : ""}`).join(" → ")
              : "守備番号を選択してください"}
          </span>
          {sequence.length > 0 && (
            <button
              onClick={handleUndo}
              className="ml-3 rounded-md bg-gray-200 px-2 py-0.5 text-xs text-gray-600"
            >
              戻す
            </button>
          )}
        </div>

        {/* 守備ポジションボタン（番号＋位置名、下段にカタカナの補足） */}
        <div className="grid grid-cols-3 gap-2">
          {FIELDING_POSITIONS.map((pos) => (
            <button
              key={pos.num}
              onClick={() => handlePositionClick(pos.num)}
              className="min-h-[52px] rounded-lg bg-gray-100 px-1 py-1 text-gray-700 transition-colors active:bg-green-100"
            >
              <span className="text-sm font-medium">
                {pos.num} {pos.label}
              </span>
              <span className="block text-[10px] leading-tight text-gray-400">{pos.kana}</span>
            </button>
          ))}
        </div>

        {/* 失策（E）: 直前に選んだ野手に付ける */}
        {errorMode !== undefined && (
          <>
            <button
              type="button"
              onClick={handleToggleError}
              disabled={sequence.length === 0}
              aria-pressed={sequence.length > 0 && sequence[sequence.length - 1].isError}
              className={`mt-2 min-h-[44px] w-full rounded-lg text-sm font-bold transition-colors disabled:opacity-50 ${
                sequence.length > 0 && sequence[sequence.length - 1].isError
                  ? "bg-red-600 text-white"
                  : "bg-red-50 text-red-700"
              }`}
            >
              E（直前の野手の失策）
            </button>
            {errorMissing && (
              <p role="alert" className="mt-2 text-xs text-red-600">
                失策した野手の番号の直後に「E」を押してください
              </p>
            )}
          </>
        )}

        {/* スキップは守備経過なし（空文字）で確定する（失策の入力が必須の場合は出さない） */}
        <div className={`mt-4 grid gap-2 ${canSkip ? "grid-cols-3" : "grid-cols-2"}`}>
          <Button variant="outline" onClick={onCancel}>キャンセル</Button>
          {canSkip && (
            <Button
              variant="outline"
              onClick={() => onConfirm("")}
              className="text-gray-500"
            >
              スキップ
            </Button>
          )}
          <Button
            onClick={handleConfirm}
            disabled={!canConfirm}
            className="bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
          >
            確認
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// SubstitutionModal
// ============================================================

interface BenchPlayer {
  id: string;
  name: string;
  number: number | null;
  position?: string | null;
}

interface SubstitutionModalProps {
  lineup: LineupEntry[];
  benchPlayers: BenchPlayer[];
  gameId: string;
  teamId: string;
  currentInning: number;
  currentHalf: "top" | "bottom";
  /** 現在の投手（投手交代の「退く選手」の初期値） */
  currentPitcherId: string;
  /** 開いたときの交代タイプ（攻撃時は代打、守備時は投手交代） */
  defaultType: Substitution["substitution_type"];
  /** 1回の操作の交代（守備位置の変更は1人1行、控えとの交代は1行）。まとめて1つの交代として保存する */
  onConfirm: (subs: Array<Omit<Substitution, "id" | "created_at">>) => void;
  onCancel: () => void;
}

const SUB_TYPE_OPTIONS: Array<{ value: Substitution["substitution_type"]; label: string }> = [
  { value: "pinch_hitter", label: "代打" },
  { value: "pinch_runner", label: "代走" },
  { value: "defensive", label: "守備交代" },
  { value: "pitcher", label: "投手交代" },
  { value: "position_swap", label: "守備位置の変更" },
];

/** 守備位置の変更の入力行の初期値（2人の交換から始め、最大5行まで追加できる） */
const INITIAL_POSITION_CHANGE_ROWS: PositionChangeInput[] = [
  { playerId: "", newPosition: "" },
  { playerId: "", newPosition: "" },
];

/**
 * 選手交代・守備位置の変更のモーダル
 *
 * - 代打・代走・守備交代: 出場中の選手（退く）と控え選手（入る）を入れ替える
 * - 投手交代: 入る選手は控え選手のほか、出場中の選手も選べる。出場中の選手を選ぶと
 *   その選手が投手になり、今の投手はその選手の守備位置に移る（守備位置の変更2人分として記録）
 * - 守備位置の変更: 出場中の選手の守備位置を最大5人分まとめて変える（ローテーション・複数組の交換。打順はそのまま）
 */
function SubstitutionModal({
  lineup,
  benchPlayers,
  gameId,
  teamId,
  currentInning,
  currentHalf,
  currentPitcherId,
  defaultType,
  onConfirm,
  onCancel,
}: SubstitutionModalProps) {
  const activeLineup = lineup.filter((e) => e.is_active);
  const pitcherIsActive = activeLineup.some((e) => e.player_id === currentPitcherId);
  const [subType, setSubType] = useState<Substitution["substitution_type"]>(defaultType);
  const [playerOutId, setPlayerOutId] = useState(
    defaultType === "pitcher" && pitcherIsActive ? currentPitcherId : ""
  );
  const [playerInId, setPlayerInId] = useState("");
  // 守備位置の変更の入力行
  const [changeRows, setChangeRows] = useState<PositionChangeInput[]>(INITIAL_POSITION_CHANGE_ROWS);
  // 確定を押した後は未選択の行のエラーも表示する（押す前は選び終えた行のエラーだけ表示する）
  const [showAllErrors, setShowAllErrors] = useState(false);
  // 行の上限を超えて追加しようとしたときの案内
  const [rowLimitNotice, setRowLimitNotice] = useState(false);

  const isPositionChange = subType === "position_swap";
  const outEntry = activeLineup.find((e) => e.player_id === playerOutId);
  const inActiveEntry = activeLineup.find((e) => e.player_id === playerInId);
  // 出場中の選手を投手にする投手交代（守備位置の変更2人分として記録する）
  const isPitcherSwap = subType === "pitcher" && inActiveEntry !== undefined;
  const otherActive = activeLineup.filter((e) => e.player_id !== playerOutId);
  const canConfirmSub = !!playerOutId && !!playerInId && playerOutId !== playerInId;

  const validation = validatePositionChanges(activeLineup, changeRows);
  const entryById = new Map(activeLineup.map((e) => [e.player_id, e]));

  const changeType = (type: Substitution["substitution_type"]) => {
    setSubType(type);
    // 入る選手の候補がタイプで変わるため選び直す
    setPlayerInId("");
    if (type === "pitcher" && pitcherIsActive) setPlayerOutId(currentPitcherId);
  };

  const updateRow = (index: number, patch: Partial<PositionChangeInput>) => {
    setChangeRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const addRow = () => {
    if (changeRows.length >= MAX_POSITION_CHANGES) {
      setRowLimitNotice(true);
      return;
    }
    setChangeRows((prev) => [...prev, { playerId: "", newPosition: "" }]);
  };

  const removeRow = (index: number) => {
    setRowLimitNotice(false);
    setChangeRows((prev) => prev.filter((_, i) => i !== index));
  };

  const base = {
    game_id: gameId,
    team_id: teamId,
    inning: currentInning,
    inning_half: currentHalf,
  };

  const handleConfirm = () => {
    if (isPositionChange) {
      setShowAllErrors(true);
      if (!validation.isValid) return;
      onConfirm(buildPositionChangeSubstitutions(base, changeRows));
      return;
    }
    if (!canConfirmSub) return;
    if (isPitcherSwap && outEntry && inActiveEntry) {
      // 出場中の選手どうしの守備位置の交換（2人分の守備位置の変更）
      onConfirm(
        buildPositionChangeSubstitutions(base, [
          { playerId: outEntry.player_id, newPosition: inActiveEntry.position },
          { playerId: inActiveEntry.player_id, newPosition: outEntry.position },
        ])
      );
      return;
    }
    onConfirm([
      {
        ...base,
        player_out_id: playerOutId,
        player_in_id: playerInId,
        substitution_type: subType,
        batting_order: outEntry?.batting_order,
        position: outEntry?.position,
      },
    ]);
  };

  const formatEntry = (e: LineupEntry) =>
    `#${e.player_number} ${e.player_name}${e.position ? ` (${formatPositionLabel(e.position)})` : ""}`;

  // 行のエラーを表示するか（確定を押した後、または選手と守備位置を選び終えた行）
  const rowErrorsToShow = (index: number): string[] => {
    const row = changeRows[index];
    const complete = !!row.playerId && !!row.newPosition;
    return showAllErrors || complete ? validation.rowErrors[index] ?? [] : [];
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="選手交代">
      <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">選手交代</h3>
          <button onClick={onCancel} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>

        {!isPositionChange && benchPlayers.length === 0 && (
          <p role="alert" className="mb-3 rounded-lg bg-yellow-50 px-3 py-2 text-xs text-yellow-800">
            控え選手がいません。試合の編集画面で控え選手を登録すると交代できます。
            {subType === "pitcher" && "出場中の選手を投手にする交代はできます。"}
          </p>
        )}

        {/* 交代タイプ */}
        <div className="mb-3">
          <label className="mb-1.5 block text-xs font-medium text-gray-600">交代タイプ</label>
          <div className="flex flex-wrap gap-2">
            {SUB_TYPE_OPTIONS.map((t) => (
              <button
                key={t.value}
                onClick={() => changeType(t.value)}
                className={`min-h-[44px] rounded-md px-3 text-sm font-medium ${
                  subType === t.value ? "bg-green-600 text-white" : "bg-gray-100 text-gray-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {isPositionChange && (
            <p className="mt-1.5 text-xs text-gray-500">
              出場中の選手の守備位置を、{MAX_POSITION_CHANGES}人までまとめて変更します（打順はそのまま）。
              変更後も守備位置が1人ずつになるように選んでください（例: 投手→中堅、中堅→右翼、右翼→投手）。
            </p>
          )}
          {subType === "pitcher" && (
            <p className="mt-1.5 text-xs text-gray-500">
              出場中の選手を選ぶと、その選手が投手になり、今の投手はその選手の守備位置に移ります。
            </p>
          )}
        </div>

        {isPositionChange ? (
          <div className="mb-4 space-y-3">
            {changeRows.map((row, i) => {
              const errors = rowErrorsToShow(i);
              const entry = entryById.get(row.playerId);
              return (
                <fieldset
                  key={i}
                  className={`rounded-lg border p-2 ${errors.length > 0 ? "border-red-300 bg-red-50" : "border-gray-200"}`}
                >
                  <legend className="px-1 text-xs font-medium text-gray-600">{i + 1}行目</legend>
                  <div className="flex items-end gap-2">
                    <label className="min-w-0 flex-1">
                      <span className="mb-1 block text-[11px] text-gray-500">選手（出場中）</span>
                      <select
                        value={row.playerId}
                        onChange={(e) => updateRow(i, { playerId: e.target.value })}
                        className="min-h-[44px] w-full rounded-lg border border-gray-300 px-2 text-sm focus:border-green-500 focus:outline-none"
                      >
                        <option value="">選択してください</option>
                        {activeLineup.map((e) => (
                          <option key={e.player_id} value={e.player_id}>
                            {formatEntry(e)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="w-28 shrink-0">
                      <span className="mb-1 block text-[11px] text-gray-500">新しい守備位置</span>
                      <select
                        value={row.newPosition}
                        onChange={(e) => updateRow(i, { newPosition: e.target.value })}
                        className="min-h-[44px] w-full rounded-lg border border-gray-300 px-2 text-sm focus:border-green-500 focus:outline-none"
                      >
                        <option value="">選択</option>
                        {POSITIONS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {formatPositionLabel(p.value)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {changeRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRow(i)}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-gray-400 hover:text-red-600"
                        aria-label={`${i + 1}行目を削除`}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  {entry && row.newPosition && errors.length === 0 && (
                    <p className="mt-1 text-xs text-blue-800">
                      {entry.player_name}: {formatPositionLabel(entry.position)} → {formatPositionLabel(row.newPosition)}
                    </p>
                  )}
                  {errors.length > 0 && (
                    <ul role="alert" className="mt-1 space-y-0.5 text-xs text-red-700">
                      {errors.map((message) => (
                        <li key={message}>{i + 1}行目: {message}</li>
                      ))}
                    </ul>
                  )}
                </fieldset>
              );
            })}
            <button
              type="button"
              onClick={addRow}
              className="min-h-[44px] w-full rounded-lg border border-dashed border-gray-300 text-sm font-medium text-gray-600"
            >
              ＋ 行を追加（{changeRows.length}/{MAX_POSITION_CHANGES}人）
            </button>
            {rowLimitNotice && (
              <p role="alert" className="text-xs text-red-700">
                一度に変更できるのは{MAX_POSITION_CHANGES}人までです。6人目以降は、確定してから別の変更として登録してください。
              </p>
            )}
            {showAllErrors && validation.generalErrors.length > 0 && (
              <ul role="alert" className="space-y-0.5 text-xs text-red-700">
                {validation.generalErrors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            {/* 退く選手 */}
            <div className="mb-3">
              <label className="mb-1.5 block text-xs font-medium text-gray-600">退く選手</label>
              <select
                value={playerOutId}
                onChange={(e) => setPlayerOutId(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
              >
                <option value="">選択してください</option>
                {activeLineup.map((e) => (
                  <option key={e.player_id} value={e.player_id}>
                    {formatEntry(e)}
                  </option>
                ))}
              </select>
            </div>

            {/* 入る選手 */}
            <div className="mb-4">
              <label className="mb-1.5 block text-xs font-medium text-gray-600">入る選手</label>
              <select
                value={playerInId}
                onChange={(e) => setPlayerInId(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
              >
                <option value="">選択してください</option>
                {subType === "pitcher" ? (
                  <>
                    <optgroup label="控え選手">
                      {benchPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.number ?? "-"} {p.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="出場中の選手（守備位置を入れ替え）">
                      {otherActive.map((e) => (
                        <option key={e.player_id} value={e.player_id}>
                          {formatEntry(e)}
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  benchPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.number ?? "-"} {p.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* 交換内容の確認 */}
            {isPitcherSwap && outEntry && inActiveEntry && (
              <div className="mb-4 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">
                <p>
                  {outEntry.player_name}: {formatPositionLabel(outEntry.position)} →{" "}
                  {formatPositionLabel(inActiveEntry.position)}
                </p>
                <p>
                  {inActiveEntry.player_name}: {formatPositionLabel(inActiveEntry.position)} →{" "}
                  {formatPositionLabel(outEntry.position)}
                </p>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onCancel}>キャンセル</Button>
          <Button
            onClick={handleConfirm}
            disabled={!isPositionChange && !canConfirmSub}
            className="bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
          >
            {isPositionChange ? "変更を登録" : isPitcherSwap ? "交換" : "交代"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// RunningPlayModal（自チーム攻撃時の走塁: 盗塁・盗塁死、暴投・捕逸・牽制悪送球による進塁、牽制死を記録する）
// ============================================================

type StolenBaseChoice = "stolen" | "caught" | "stay";

/** 走塁モーダルで記録する種類（盗塁・盗塁死 / 暴投・捕逸・牽制悪送球による進塁 / 牽制死） */
type RunningPlayMode = "steal" | RunnerAdvanceKind | "picked_off";

const RUNNING_PLAY_MODES: Array<{ value: RunningPlayMode; label: string }> = [
  { value: "steal", label: "盗塁・盗塁死" },
  { value: "wild_pitch", label: "暴投" },
  { value: "passed_ball", label: "捕逸" },
  { value: "picked_off", label: "牽制死" },
  { value: "pickoff_error", label: "牽制悪送球" },
];

interface RunningPlayModalProps {
  runners: LiveGameState["runners"];
  getRunnerName: (id: string | null) => string;
  onConfirmSteal: (selections: StolenBaseSelection[]) => void;
  onConfirmPitchAdvance: (kind: PitchAdvanceKind, selections: PitchAdvanceSelection[]) => void;
  /** 牽制悪送球で進塁した走者を選んだとき（守備経過の入力に進む） */
  onSelectPickoffError: (selections: PitchAdvanceSelection[]) => void;
  /** 牽制死の走者を選んだとき（守備経過の入力に進む） */
  onSelectPickoff: (runnerId: string) => void;
  onCancel: () => void;
}

function RunningPlayModal({
  runners,
  getRunnerName,
  onConfirmSteal,
  onConfirmPitchAdvance,
  onSelectPickoffError,
  onSelectPickoff,
  onCancel,
}: RunningPlayModalProps) {
  const [mode, setMode] = useState<RunningPlayMode>("steal");
  // 先頭走者（3塁）から順に並べる
  const entries = (
    [
      { base: 3, runnerId: runners.third },
      { base: 2, runnerId: runners.second },
      { base: 1, runnerId: runners.first },
    ] as Array<{ base: 1 | 2 | 3; runnerId: string | null }>
  ).filter((e): e is { base: 1 | 2 | 3; runnerId: string } => e.runnerId !== null);

  const [choices, setChoices] = useState<Record<string, StolenBaseChoice>>(() => {
    const init: Record<string, StolenBaseChoice> = {};
    for (const e of entries) init[e.runnerId] = "stay";
    // 走者が1人だけならその走者の盗塁を初期選択にする
    if (entries.length === 1) init[entries[0].runnerId] = "stolen";
    return init;
  });

  const options: Array<{ value: StolenBaseChoice; label: string; activeClass: string }> = [
    { value: "stolen", label: "盗塁", activeClass: "bg-green-600 text-white" },
    { value: "caught", label: "盗塁死", activeClass: "bg-orange-600 text-white" },
    { value: "stay", label: "動かない", activeClass: "bg-gray-700 text-white" },
  ];

  const selections: StolenBaseSelection[] = entries
    .filter((e) => choices[e.runnerId] !== "stay")
    .map((e) => ({
      runnerId: e.runnerId,
      result: choices[e.runnerId] === "caught" ? "caught" : "stolen",
    }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-label="走塁の記録"
    >
      <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">走塁を記録</h3>
          <button
            onClick={onCancel}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500"
            aria-label="閉じる"
          >
            ✕
          </button>
        </div>
        <div role="radiogroup" aria-label="走塁の種類" className="mb-3 grid grid-cols-2 gap-1.5">
          {RUNNING_PLAY_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => setMode(m.value)}
              className={`min-h-[44px] rounded-md text-sm font-bold transition-colors ${
                mode === m.value ? "bg-green-600 text-white" : "bg-gray-100 text-gray-700"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode === "wild_pitch" || mode === "passed_ball" || mode === "pickoff_error" ? (
          <PitchAdvanceForm
            // 暴投 ⇔ 捕逸 ⇔ 牽制悪送球の切り替えで選択中の進塁先を持ち越さない
            key={mode}
            kind={mode}
            runners={runners}
            getRunnerName={getRunnerName}
            onConfirm={(selections) =>
              mode === "pickoff_error"
                ? onSelectPickoffError(selections)
                : onConfirmPitchAdvance(mode, selections)
            }
            onCancel={onCancel}
          />
        ) : mode === "picked_off" ? (
          <PickoffForm
            runners={runners}
            getRunnerName={getRunnerName}
            onNext={onSelectPickoff}
            onCancel={onCancel}
          />
        ) : (
          <>
            <p className="mb-3 text-xs text-gray-500">
              走者ごとに結果を選んでください（複数走者の同時盗塁も記録できます。進塁先に走者が残る場合は動けません）
            </p>
            <div className="space-y-3">
              {entries.map((e) => (
                <div key={e.runnerId} className="rounded-lg border border-gray-200 p-3">
                  <div className="mb-2 text-sm font-medium text-gray-700">
                    {BASE_LABELS[e.base]}: {getRunnerName(e.runnerId)}
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={`${BASE_LABELS[e.base]}走者の結果`}
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {options.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={choices[e.runnerId] === opt.value}
                        onClick={() =>
                          setChoices((prev) => ({ ...prev, [e.runnerId]: opt.value }))
                        }
                        className={`min-h-[44px] rounded-md text-sm font-medium transition-colors ${
                          choices[e.runnerId] === opt.value
                            ? opt.activeClass
                            : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {entries.length === 0 && (
              <p className="py-4 text-center text-sm text-gray-500">走者がいません</p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={onCancel}>キャンセル</Button>
              <Button
                onClick={() => onConfirmSteal(selections)}
                disabled={selections.length === 0}
                className="bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
              >
                記録する
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================
// OpponentPitcherModal（自チーム攻撃時: 相手投手の交代）
// ============================================================

interface OpponentPitcherModalProps {
  currentName: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
}

function OpponentPitcherModal({ currentName, onConfirm, onCancel }: OpponentPitcherModalProps) {
  const [name, setName] = useState("");

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="相手投手交代"
    >
      <div className="w-full max-w-sm rounded-t-2xl bg-white p-6 sm:rounded-2xl">
        <h3 className="text-base font-bold text-gray-900">相手投手交代</h3>
        <p className="mt-1 text-xs text-gray-500">
          現在: {currentName || "相手投手"}。交代すると投球数を0から数え直します。
        </p>
        <label
          htmlFor="opponent-pitcher-name"
          className="mt-4 block text-xs font-medium text-gray-600"
        >
          新しい投手名（任意。空欄なら「相手投手」と表示）
        </label>
        <input
          id="opponent-pitcher-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例: 山田"
          maxLength={30}
          className="mt-1 w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
        />
        <div className="mt-5 flex gap-3">
          <Button variant="outline" className="min-h-[44px] flex-1" onClick={onCancel}>
            キャンセル
          </Button>
          <Button
            className="min-h-[44px] flex-1 bg-green-600 hover:bg-green-700 text-white"
            onClick={() => onConfirm(name)}
          >
            交代
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// OpponentRunnerPlayModal（自チーム守備時: 相手走者の盗塁・盗塁阻止・暴投・捕逸・牽制死・牽制悪送球）
// ============================================================

/** 相手走者のプレーの選択肢（ラベルと選択時の色） */
const OPPONENT_RUNNER_PLAY_OPTIONS: Array<{
  value: OpponentRunnerPlayResult;
  label: string;
  activeClass: string;
}> = [
  { value: "stolen_base", label: "盗塁成功", activeClass: "bg-yellow-500 text-white" },
  { value: "caught_stealing", label: "盗塁阻止（アウト）", activeClass: "bg-red-600 text-white" },
  { value: "wild_pitch", label: "暴投で進塁", activeClass: "bg-yellow-500 text-white" },
  { value: "passed_ball", label: "捕逸で進塁", activeClass: "bg-yellow-500 text-white" },
  { value: "picked_off", label: "牽制死（アウト）", activeClass: "bg-red-600 text-white" },
  { value: "pickoff_error", label: "牽制悪送球で進塁", activeClass: "bg-yellow-500 text-white" },
];

interface OpponentRunnerPlayModalProps {
  /** 開いたときに選択しておくプレー */
  initialResult: OpponentRunnerPlayResult;
  /** 走者のいた塁と結果を選んで「記録する」（牽制死・牽制悪送球は「次へ」で守備経過の入力に進む） */
  onConfirm: (base: 1 | 2 | 3, result: OpponentRunnerPlayResult) => void;
  onCancel: () => void;
}

function OpponentRunnerPlayModal({
  initialResult,
  onConfirm,
  onCancel,
}: OpponentRunnerPlayModalProps) {
  const [base, setBase] = useState<1 | 2 | 3 | null>(null);
  const [result, setResult] = useState<OpponentRunnerPlayResult>(initialResult);

  const bases: Array<1 | 2 | 3> = [1, 2, 3];
  // 生還すると相手の得点になるプレー（暴投・捕逸・牽制悪送球）
  const canScore =
    result === "wild_pitch" || result === "passed_ball" || result === "pickoff_error";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="相手の走塁"
    >
      <div className="w-full max-w-sm rounded-t-2xl bg-white p-6 sm:rounded-2xl">
        <h3 className="text-base font-bold text-gray-900">相手の走塁</h3>
        <p className="mt-1 text-xs text-gray-500">
          相手の走者は追跡していないため、走者がいた塁と結果だけを記録します
        </p>

        <p className="mt-4 mb-1.5 text-xs font-medium text-gray-600">どの塁の走者？</p>
        <div role="radiogroup" aria-label="走者のいた塁" className="grid grid-cols-3 gap-1.5">
          {bases.map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={base === b}
              onClick={() => setBase(b)}
              className={`min-h-[44px] rounded-md text-sm font-medium transition-colors ${
                base === b ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700"
              }`}
            >
              {BASE_LABELS[b]}
            </button>
          ))}
        </div>

        <p className="mt-4 mb-1.5 text-xs font-medium text-gray-600">結果</p>
        <div role="radiogroup" aria-label="走塁の結果" className="grid grid-cols-2 gap-1.5">
          {OPPONENT_RUNNER_PLAY_OPTIONS.map((r) => (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={result === r.value}
              onClick={() => setResult(r.value)}
              className={`min-h-[44px] rounded-md px-1 text-sm font-medium transition-colors ${
                result === r.value ? r.activeClass : "bg-gray-100 text-gray-700"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        {canScore && (
          <p className="mt-2 text-[11px] text-gray-500">
            本塁に生還した場合は、記録した後に「+1点」で相手の得点を入れてください
          </p>
        )}

        <div className="mt-5 flex gap-3">
          <Button variant="outline" className="min-h-[44px] flex-1" onClick={onCancel}>
            キャンセル
          </Button>
          <Button
            className="min-h-[44px] flex-1"
            onClick={() => base !== null && onConfirm(base, result)}
            disabled={base === null}
          >
            {isOpponentRunnerPlayWithFielding(result) ? "次へ（守備経過）" : "記録する"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// ShareModal
// ============================================================

interface ShareModalProps {
  gameId: string;
  isPublic: boolean;
  shareToken: string | undefined;
  /** チームの公開ページが有効か（teams.public_page_enabled）。無効なら公開ページは表示されない */
  teamPublicPageEnabled: boolean;
  onTogglePublic: (val: boolean) => void;
  onClose: () => void;
}

function ShareModal({
  gameId,
  isPublic,
  shareToken,
  teamPublicPageEnabled,
  onTogglePublic,
  onClose,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const token = shareToken ?? "";
  const shareUrl = `${origin}/public/games/${gameId}?token=${token}`;

  const handleTogglePublic = async (val: boolean) => {
    setIsSaving(true);
    try {
      let newToken = shareToken;
      if (val && !shareToken) {
        newToken = crypto.randomUUID();
      }
      await updateGamePublicSettings(gameId, { is_public: val, share_token: newToken });
      onTogglePublic(val);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard API unavailable
    }
  };

  const handleLineSend = () => {
    const encoded = encodeURIComponent(shareUrl);
    window.open(`https://social-plugins.line.me/lineit/share?url=${encoded}`, "_blank");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="速報共有">
      <div className="w-full rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">速報を共有する</h3>
          <button onClick={onClose} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* 公開トグル */}
        <div className="mb-4 flex items-center justify-between rounded-lg border border-gray-200 p-3">
          <span className="text-sm font-medium text-gray-700">一般公開する</span>
          <button
            onClick={() => handleTogglePublic(!isPublic)}
            disabled={isSaving}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              isPublic ? "bg-green-600" : "bg-gray-300"
            }`}
            role="switch"
            aria-checked={isPublic}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                isPublic ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {/* チームの公開ページがオフだと公開ページは表示されない（404）ため、リンクを出さずに案内する */}
        {isPublic && !teamPublicPageEnabled && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            チームの公開ページがオフのため、このリンクは表示されません。設定画面で公開ページをオンにしてください。
          </p>
        )}

        {isPublic && teamPublicPageEnabled && (
          <>
            <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-2">
              <p className="break-all text-xs text-gray-600">{shareUrl}</p>
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={handleCopy} className="text-sm">
                {copied ? "コピー済み" : "URLをコピー"}
              </Button>
              <Button onClick={handleLineSend} className="bg-green-500 hover:bg-green-600 text-white text-sm">
                LINEで送る
              </Button>
            </div>
          </>
        )}

        <Button variant="outline" onClick={onClose} className="w-full">閉じる</Button>
      </div>
    </div>
  );
}

// ============================================================
// GameMenuModal
// ============================================================

interface GameMenuModalProps {
  isPublic: boolean;
  shareToken: string | undefined;
  isSaving: boolean;
  onViewScoresheet: () => void;
  onShare: () => void;
  onGameEnd: () => void;
  onCalledGameEnd: () => void;
  onSuspend: () => void;
  onClose: () => void;
}

function GameMenuModal({
  isPublic,
  shareToken,
  isSaving,
  onViewScoresheet,
  onShare,
  onGameEnd,
  onCalledGameEnd,
  onSuspend,
  onClose,
}: GameMenuModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="メニュー">
      <div className="w-full rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">メニュー</h3>
          <button onClick={onClose} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="space-y-2">
          <button
            onClick={onViewScoresheet}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-700 active:bg-gray-50"
          >
            スコアシートを見る
          </button>
          <button
            onClick={onShare}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-700 active:bg-gray-50"
          >
            速報を共有する
            {isPublic && shareToken && (
              <span className="ml-auto text-xs text-green-600">公開中</span>
            )}
          </button>
          <button
            onClick={onGameEnd}
            disabled={isSaving}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-700 disabled:opacity-50 active:bg-red-100"
          >
            試合終了
          </button>
          <button
            onClick={onCalledGameEnd}
            disabled={isSaving}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 text-sm font-bold text-amber-800 disabled:opacity-50 active:bg-amber-100"
          >
            コールド終了
            <span className="ml-auto text-xs font-normal text-amber-700">現在のスコアで確定</span>
          </button>
          <button
            onClick={onSuspend}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-500 active:bg-gray-50"
          >
            試合を中断
          </button>
        </div>
        <Button variant="outline" onClick={onClose} className="mt-4 w-full">キャンセル</Button>
      </div>
    </div>
  );
}

// ============================================================
// メインページコンポーネント
// ============================================================

export default function LiveScoreBookPage() {
  const router = useRouter();
  const params = useParams();
  const gameId = params.gameId as string;

  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canManageScorebook } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );

  // ---- state ----
  const [gameState, setGameState] = useState<LiveGameState | null>(null);
  const [allPlays, setAllPlays] = useState<PlayByPlay[]>([]);
  const [showRunnerModal, setShowRunnerModal] = useState(false);
  const [showFieldingModal, setShowFieldingModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);
  // 走塁モーダル（盗塁・盗塁死 / 暴投・捕逸による進塁 / 牽制死。自チームの攻撃中のみ）
  const [showRunningModal, setShowRunningModal] = useState(false);
  // 自チームの走者の牽制死で守備経過の入力待ちになっている走者（null なら未表示）
  const [pendingPickoffRunnerId, setPendingPickoffRunnerId] = useState<string | null>(null);
  // 自チームの走者の牽制悪送球で守備経過（必須）の入力待ちになっている進塁（null なら未表示）
  const [pendingPickoffErrorSelections, setPendingPickoffErrorSelections] = useState<
    PitchAdvanceSelection[] | null
  >(null);
  const [showOpponentPitcherModal, setShowOpponentPitcherModal] = useState(false);
  // 守備時の相手の走塁モーダル（押したボタンのプレーを初期選択にする）
  const [opponentRunnerPlay, setOpponentRunnerPlay] = useState<{
    initialResult: OpponentRunnerPlayResult;
  } | null>(null);
  // 相手走者の牽制死・牽制悪送球で守備経過の入力待ちになっている塁とプレー（null なら未表示）
  const [pendingOpponentFielding, setPendingOpponentFielding] = useState<{
    base: 1 | 2 | 3;
    result: Extract<OpponentRunnerPlayResult, "picked_off" | "pickoff_error">;
  } | null>(null);
  // コールド終了の確認ダイアログ
  const [showCalledGameConfirm, setShowCalledGameConfirm] = useState(false);
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [pendingResult, setPendingResult] = useState<PlayResult | null>(null);
  const [pendingFielding, setPendingFielding] = useState<string>("");
  // 守備時のアウト（ゴロ・フライなど）で守備経過の入力待ちになっている結果（null なら未表示）
  const [pendingDefenseResult, setPendingDefenseResult] = useState<PlayResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gameData, setGameData] = useState<Game | null>(null);
  const [benchPlayers, setBenchPlayers] = useState<BenchPlayer[]>([]);
  // 選手交代の記録（記録順）。取り消しで直前の交代（1回の操作の行）をまとめて戻すのに使う
  const [allSubs, setAllSubs] = useState<Substitution[]>([]);
  // 交代の取り消しで打順表を作り直すための、スタメン・出場登録（控えを含む）・控え選手の全員
  const [startingLineup, setStartingLineup] = useState<LineupEntry[]>([]);
  const [rosterEntries, setRosterEntries] = useState<LineupEntry[]>([]);
  const [allBenchPlayers, setAllBenchPlayers] = useState<BenchPlayer[]>([]);
  const [isPublic, setIsPublic] = useState(false);
  const [shareToken, setShareToken] = useState<string | undefined>(undefined);
  // 開始できない場合の案内（終了済み・中止）
  const [blocked, setBlocked] = useState<BlockedPanelProps | null>(null);
  // 得点が登録済みの試合を開始する前の確認待ち
  const [pendingStart, setPendingStart] = useState<{
    game: Game;
    lineupEntries: LineupEntry[];
  } | null>(null);
  // 最終回の相手の攻撃終了（＝試合終了）の確認ダイアログ
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  // 規定最終回裏が同点で終わったときの、延長（タイブレークの有無）か引き分けかの選択ダイアログ
  const [showExtraInningDialog, setShowExtraInningDialog] = useState(false);
  // 半イニングをまたぐ取消（相手の得点も取り消される）の確認ダイアログ
  const [showUndoConfirm, setShowUndoConfirm] = useState(false);
  // カウント修正モーダル（BSO インジケータのタップで開く）
  const [showCountModal, setShowCountModal] = useState(false);
  // 3ストライク・4ボールで自動確定する三振・四球の確認待ち（確定前はDBに保存しない）
  const [pendingAutoResult, setPendingAutoResult] = useState<{
    result: PlayResult;
    label: string;
    /** attack: 自チームの打席（confirmPlay）、defense: 相手打席（confirmOpponentPlay） */
    mode: "attack" | "defense";
    /** 「カウントを戻す」で復元する投球前のカウント */
    countBefore: { balls: number; strikes: number; pitchesThisAtBat: number };
  } | null>(null);
  // 確認ダイアログでボタンを押して決定済みか（Radix が閉じる際の onOpenChange で二重にカウントを戻さないため）
  const autoResultDecidedRef = useRef(false);
  // 得点登録済みの試合の開始に失敗したときの案内（確認パネル内に表示）
  const [startError, setStartError] = useState<string | null>(null);
  // 初期ロードは試合ごとに1回だけ行う（チーム情報の再取得で進行中の状態を巻き戻さない）。
  // 失敗時は解除し、再試行ボタン（reloadKey）で再実行できるようにする
  const loadedGameIdRef = useRef<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // ---- 打者 ID → LineupEntry マップ ----
  const batingOrderMap = new Map<string, LineupEntry>(
    (gameState?.currentBattingOrder ?? []).map((e) => [e.player_id, e])
  );

  // ---- 試合開始（scheduled → in_progress）----
  // ステータスを進行中にし、ライブ入力で都度更新する得点欄を初期化する
  const startLiveGame = useCallback(
    async (game: Game, lineupEntries: LineupEntry[]) => {
      if (!currentTeam) return;
      const state = createInitialState(
        gameId,
        currentTeam.id,
        lineupEntries,
        game.total_innings ?? 7,
        game.is_home ?? false
      );
      await updateGame(gameId, {
        status: "in_progress",
        inning_scores: [],
        score_team: 0,
        score_opponent: 0,
        live_inning: state.currentInning,
        live_half: state.currentHalf,
        ...toLiveCountColumns(0, 0),
      });
      setGameState(state);
    },
    [currentTeam, gameId]
  );

  // ---- 初期ロード ----
  useEffect(() => {
    if (teamLoading || !currentTeam || !gameId) return;
    // 権限のないユーザーでは試合開始（games の UPDATE）を試みない（描画側の権限ゲートに加えた多層防御）
    if (!currentMembership || !canManageScorebook()) {
      setIsLoading(false);
      return;
    }
    if (loadedGameIdRef.current === gameId) return;
    loadedGameIdRef.current = gameId;

    const load = async () => {
      try {
        const [game, lineups, plays, subs] = await Promise.all([
          getGame(gameId),
          getGameLineups(gameId),
          getPlayByPlays(gameId),
          getSubstitutions(gameId),
        ]);
        setGameData(game);
        setIsPublic(game.is_public ?? false);
        setShareToken(game.share_token ?? undefined);

        const starters = lineups
          .filter((l) => l.is_starter && l.players)
          .sort((a, b) => (a.batting_order ?? 99) - (b.batting_order ?? 99));
        const bench = lineups.filter((l) => !l.is_starter);

        const benchList: BenchPlayer[] = bench
          .filter((l) => l.players != null)
          .map((l) => ({
            id: l.player_id,
            name: l.players?.name ?? "不明",
            // この試合の背番号（game_number）があればそちらを表示
            number: l.game_number ?? l.players?.number ?? null,
            position: l.position ?? null,
          }));
        setAllBenchPlayers(benchList);
        setBenchPlayers(benchList);
        setAllSubs(subs);

        const lineupEntries: LineupEntry[] = starters.map((l) => ({
          player_id: l.player_id,
          player_name: l.players?.name ?? "不明",
          // この試合の背番号（game_number）があればそちらを表示
          player_number: l.game_number ?? l.players?.number ?? 0,
          position: l.position ?? "",
          batting_order: l.batting_order ?? 0,
          is_active: true,
        }));
        setStartingLineup(lineupEntries);
        setRosterEntries([
          ...lineupEntries,
          ...benchList.map((p) => ({
            player_id: p.id,
            player_name: p.name,
            player_number: p.number ?? 0,
            position: p.position ?? "",
            batting_order: 0,
            is_active: false,
          })),
        ]);

        if (game.status === "completed") {
          // 終了済みの試合をライブ入力で開き直すと得点欄を初期化してしまうため開始しない
          setBlocked({
            title: "この試合は終了しています",
            message: "結果はスコアシートから確認できます。",
            links: [
              { href: `/games/${gameId}/scoresheet`, label: "スコアシートを見る" },
              { href: `/games/${gameId}`, label: "試合詳細へ戻る" },
            ],
          });
          return;
        }
        if (game.status === "cancelled") {
          setBlocked({
            title: "この試合は中止されています",
            message: "中止された試合ではライブ入力できません。",
            links: [{ href: `/games/${gameId}`, label: "試合詳細へ戻る" }],
          });
          return;
        }

        if (game.status === "in_progress") {
          // 中断からの再開: プレー記録（自チーム）と games.inning_scores（相手得点）から復元
          const state = rebuildStateFromPlays(game, lineups, plays, subs);
          setGameState(state);
          setAllPlays(plays);
          // 規定最終回裏の3アウト・同点のまま中断していれば、延長か引き分けかの選択から再開する
          if (needsExtraInningDecision(state)) setShowExtraInningDialog(true);
          // 交代で既に入った選手は控えの候補から外す
          const enteredIds = new Set(state.currentBattingOrder.map((e) => e.player_id));
          setBenchPlayers(benchList.filter((p) => !enteredIds.has(p.id)));
          return;
        }

        // スタメン未登録では打者がいないため開始しない（status だけ進行中になるのを防ぐ）
        if (lineupEntries.length === 0) {
          setBlocked({
            title: "スタメンが登録されていません",
            message: "ライブ入力を始める前に、出場選手（スタメン）を登録してください。",
            links: [
              { href: `/games/${gameId}/edit`, label: "スタメンを登録する" },
              { href: `/games/${gameId}`, label: "試合詳細へ戻る" },
            ],
          });
          return;
        }

        // 得点が登録済み（結果込みで登録した過去の試合など）の場合は、消去の確認を取ってから開始する
        const hasRecordedScore =
          (game.score_team ?? 0) > 0 ||
          (game.score_opponent ?? 0) > 0 ||
          (game.inning_scores ?? []).some((s) => s.score_team > 0 || s.score_opponent > 0);
        if (hasRecordedScore) {
          setPendingStart({ game, lineupEntries });
          return;
        }

        try {
          await startLiveGame(game, lineupEntries);
        } catch (err) {
          loadedGameIdRef.current = null;
          setError(`試合の開始に失敗しました。再試行してください。${describeSaveError(err)}`);
        }
      } catch {
        loadedGameIdRef.current = null;
        setError("試合データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [
    teamLoading,
    currentTeam,
    currentMembership,
    canManageScorebook,
    gameId,
    startLiveGame,
    reloadKey,
  ]);

  // ---- 得点が登録済みの試合の開始（確認後）----
  const handleConfirmStart = useCallback(async () => {
    if (!pendingStart) return;
    setIsSaving(true);
    setStartError(null);
    try {
      await startLiveGame(pendingStart.game, pendingStart.lineupEntries);
      setPendingStart(null);
    } catch (err) {
      // 全画面エラーにせず確認パネル内に表示し、開始ボタンを押し直せるようにする
      setStartError(`試合の開始に失敗しました。再試行してください。${describeSaveError(err)}`);
    } finally {
      setIsSaving(false);
    }
  }, [pendingStart, startLiveGame]);

  // ---- games 行への書き込みの直列化 ----
  // 投球ごとのカウント保存は待たずに送るため、連打や打席確定と前後して届くと古い値で上書きされうる。
  // カウントを含む games の更新はすべてこのチェーンで順番に送る（前の書き込みの成否は問わない）
  const gameWriteChainRef = useRef<Promise<void>>(Promise.resolve());
  // 送信待ち（チェーンに積んだがまだ送信を始めていない）の投球カウント。連打時はこれを書き換えて最新の値だけを1回で送る。
  // superseded: その後に積んだ得点欄の同期（カウントを含む）があり、送る必要がなくなった
  const pendingLiveCountRef = useRef<{
    balls: number;
    strikes: number;
    superseded: boolean;
  } | null>(null);

  const enqueueGameWrite = useCallback((write: () => Promise<void>): Promise<void> => {
    const run = gameWriteChainRef.current.then(write);
    gameWriteChainRef.current = run.catch(() => {});
    return run;
  }, []);

  // ---- 得点欄（games.inning_scores / score_*）・現在位置（live_inning / live_half）・
  //      カウント（live_balls / live_strikes）をライブ状態と同期 ----
  // 相手の攻撃の得点と攻守交代はプレー記録に残らないため、この保存が再開時の唯一の復元元になる
  // extra: 一緒に保存する列（延長を選んだときのタイブレーク設定）
  const persistLineScore = useCallback(
    (state: LiveGameState, extra?: { tiebreak_mode: TiebreakMode | null }): Promise<void> => {
      // この保存がカウントも含むため、まだ送っていない投球カウントは送らない
      if (pendingLiveCountRef.current) {
        pendingLiveCountRef.current.superseded = true;
        pendingLiveCountRef.current = null;
      }
      return enqueueGameWrite(async () => {
        await updateGame(gameId, {
          inning_scores: toInningScoreTable(state),
          score_team: state.scoreTeam,
          score_opponent: state.scoreOpponent,
          live_inning: state.currentInning,
          live_half: state.currentHalf,
          ...toLiveCountColumns(state.balls, state.strikes),
          ...extra,
        });
      });
    },
    [gameId, enqueueGameWrite]
  );

  // ---- 進行中の打席のカウントを保存（実況中継の表示用） ----
  // 投球ごとに呼ぶ。失敗しても入力は止めず、エラーも表示しない（次の保存で上書きされる）
  const saveLiveCount = useCallback(
    (balls: number, strikes: number) => {
      const pending = pendingLiveCountRef.current;
      if (pending) {
        // まだ送信を始めていない書き込みがあれば、その値を最新にする
        pending.balls = balls;
        pending.strikes = strikes;
        return;
      }
      const slot = { balls, strikes, superseded: false };
      pendingLiveCountRef.current = slot;
      void enqueueGameWrite(async () => {
        // 送信を始めたら、以降の投球は新しい書き込みとして積む
        if (pendingLiveCountRef.current === slot) pendingLiveCountRef.current = null;
        if (slot.superseded) return;
        await updateGame(gameId, toLiveCountColumns(slot.balls, slot.strikes));
      }).catch(() => {});
    },
    [gameId, enqueueGameWrite]
  );

  // ---- 試合終了処理 ----
  // plays: 成績集計に使うプレー記録。confirmPlay から呼ぶ場合は保存直後のプレーを含めた配列を渡す
  // （state の allPlays はクロージャ時点の値で、試合を終わらせた最後のプレーが含まれないため）
  const handleGameEnd = useCallback(
    async (finalState: LiveGameState, plays: PlayByPlay[] = allPlays) => {
      if (!gameData || !currentTeam) return;
      setIsSaving(true);
      try {
        // 守備成績は、プレーの時点でその守備位置にいた選手に付ける（守備位置の変更・選手交代を反映）
        const fieldersByPlay = resolveFieldersByPlay(startingLineup, allSubs, plays);
        const statsAccList = aggregateAllStats(plays, finalState.currentBattingOrder, fieldersByPlay);
        const statsForDb = statsAccList.map((acc) =>
          toPlayerGameStats(acc, gameId, currentTeam.id)
        );

        // 累積スナップショットからイニング別得点表を作る（先攻・後攻に依存しない）
        const inningScores = toInningScoreTable(finalState);

        const result: GameResult =
          finalState.scoreTeam > finalState.scoreOpponent
            ? "win"
            : finalState.scoreTeam < finalState.scoreOpponent
            ? "lose"
            : "draw";

        await finalizeGameStats(
          gameId,
          statsForDb,
          inningScores,
          result,
          finalState.scoreTeam,
          finalState.scoreOpponent
        );

        if (isPublic && gameData.opponent_name) {
          const resultLabel = result === "win" ? "○勝ち" : result === "lose" ? "×負け" : "△引分";
          // 結果ページの URL は、チームの公開ページが有効なときだけ付ける（無効だと開けないため）
          const resultUrl =
            currentTeam.public_page_enabled === true
              ? `${window.location.origin}/public/games/${gameId}`
              : null;
          void sendNotification({
            team_id: currentTeam.id,
            notification_type: "game_result",
            title: `試合結果: ${finalState.scoreTeam}-${finalState.scoreOpponent} vs ${gameData.opponent_name}`,
            message_body: resultUrl ? `${resultLabel}\n${resultUrl}` : resultLabel,
            link: `/games/${gameId}`,
          });
        }

        router.push(`/games/${gameId}/scoresheet`);
      } catch (err) {
        setError(`試合終了処理に失敗しました。再試行してください。${describeSaveError(err)}`);
        setIsSaving(false);
      }
    },
    [allPlays, allSubs, startingLineup, currentTeam, gameData, gameId, isPublic, router]
  );

  // ---- confirmPlay ----
  const confirmPlay = useCallback(
    async (result: PlayResult, detail: PlayDetail) => {
      if (!gameState || !gameData) return;
      setIsSaving(true);
      try {
        const { newState, play } = recordAtBatResult(gameState, result, detail);
        const savedPlay = await savePlayByPlay(play);
        const nextPlays = [...allPlays, savedPlay];
        setGameState(newState);
        setAllPlays(nextPlays);

        if (newState.outs >= 3) {
          if (isGameOver(newState)) {
            await handleGameEnd(newState, nextPlays);
            return;
          }
          // 規定最終回裏が同点で終わった: 次の半イニングへ進めず、延長か引き分けかを選ぶ
          if (needsExtraInningDecision(newState)) {
            await persistLineScore(newState).catch(() => {});
            setShowExtraInningDialog(true);
            return;
          }
          const advanced = advanceInning(newState);
          setGameState(advanced);
          // 得点欄の同期失敗はプレー記録から復元できるため画面エラーにしない
          await persistLineScore(advanced).catch(() => {});
        } else {
          // 打席確定でカウントが 0 に戻るため、得点の有無にかかわらず同期する
          await persistLineScore(newState).catch(() => {});
        }
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
        setPendingResult(null);
        setShowRunnerModal(false);
        setShowFieldingModal(false);
        setPendingFielding("");
      }
    },
    [gameState, gameData, allPlays, handleGameEnd, persistLineScore]
  );

  // ---- 相手の攻撃: 得点の増減 ----
  // 同じ半イニングに相手打席を記録済みなら、直近の相手打席の rbis に得点を紐づけて
  // 投手の失点として残す（未記録なら games.inning_scores のみに反映する）
  const handleOpponentRun = useCallback(
    async (delta: number) => {
      if (!gameState || isSaving) return;
      const newState = recordOpponentRun(gameState, delta);
      if (newState.scoreOpponent === gameState.scoreOpponent) return;

      const last = allPlays.length > 0 ? allPlays[allPlays.length - 1] : null;
      const attachTo =
        last &&
        last.id &&
        last.is_opponent_play &&
        last.inning === gameState.currentInning &&
        last.inning_half === gameState.currentHalf &&
        last.rbis + delta >= 0
          ? last
          : null;

      // 楽観更新: 先に画面へ反映し、保存に失敗したら元に戻す
      const previous = gameState;
      setGameState(newState);
      setIsSaving(true);
      try {
        if (attachTo?.id) {
          const nextRbis = attachTo.rbis + delta;
          await updatePlayByPlayRuns(attachTo.id, nextRbis, newState.scoreOpponent);
          setAllPlays((prev) =>
            prev.map((p) =>
              p.id === attachTo.id
                ? { ...p, rbis: nextRbis, score_opponent_after: newState.scoreOpponent }
                : p
            )
          );
        }
        await persistLineScore(newState);
      } catch (err) {
        setGameState(previous);
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, allPlays, isSaving, persistLineScore]
  );

  // ---- 守備時: 相手のプレー（打席結果・盗塁）の保存と3アウト処理 ----
  const commitOpponentPlay = useCallback(
    async (newState: LiveGameState, play: Omit<PlayByPlay, "id" | "created_at">) => {
      if (!gameData) return;
      setIsSaving(true);
      try {
        const savedPlay = await savePlayByPlay(play);
        const nextPlays = [...allPlays, savedPlay];
        setGameState(newState);
        setAllPlays(nextPlays);

        if (newState.outs >= 3) {
          if (isGameOver(newState)) {
            // 最終回の相手の攻撃終了は結果確定になるため、3アウトのまま確認ダイアログを出す
            // （誤操作なら「取消」で戻せる。確定は finishOpponentHalf が行う）
            await persistLineScore(newState).catch(() => {});
            setShowEndConfirm(true);
            return;
          }
          // 規定最終回裏が同点で終わった: 試合終了の確認ではなく、延長か引き分けかの選択を出す
          if (needsExtraInningDecision(newState)) {
            await persistLineScore(newState).catch(() => {});
            setShowExtraInningDialog(true);
            return;
          }
          const advanced = advanceInning(newState);
          setGameState(advanced);
          // 得点欄の同期失敗はプレー記録から復元できるため画面エラーにしない
          await persistLineScore(advanced).catch(() => {});
        } else {
          // 相手打席の確定でカウントが 0 に戻るため同期する
          await persistLineScore(newState).catch(() => {});
        }
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameData, allPlays, persistLineScore]
  );

  // ---- 守備時: 相手打席の確定 ----
  // baseState: 記録の基準にする状態（4ボール・3ストライクからの自動確定では投球反映後の状態を渡す）
  // extraPitches: 打席結果となった最後の1球が投球ボタンで記録されていなければ 1
  // fieldingSequence: 自チーム野手の守備経過（ゴロ・フライで入力。三振はエンジンが捕手の刺殺を自動付与）
  const confirmOpponentPlay = useCallback(
    async (
      baseState: LiveGameState,
      result: PlayResult,
      extraPitches: 0 | 1,
      fieldingSequence?: string
    ) => {
      const { newState, play } = recordOpponentAtBat(baseState, result, extraPitches, {
        fielding_sequence: fieldingSequence,
      });
      await commitOpponentPlay(newState, play);
    },
    [commitOpponentPlay]
  );

  // ---- 守備時: 相手走者のプレー（盗塁・盗塁阻止・暴投・捕逸・牽制死・牽制悪送球。塁と結果だけを記録） ----
  // 盗塁阻止・牽制死はアウト +1。牽制死は守備経過（任意）を入力してから記録する（守備成績の刺殺・補殺に反映）。
  // 牽制悪送球は守備経過（必須。失策した野手に E）を入力してから記録する（E の野手に失策）
  const commitOpponentRunnerPlay = useCallback(
    async (base: 1 | 2 | 3, result: OpponentRunnerPlayResult, fieldingSequence?: string) => {
      if (!gameState || isSaving || gameState.outs >= 3) return;
      const { newState, play } = recordOpponentRunnerPlay(
        gameState,
        base,
        result,
        fieldingSequence
      );
      await commitOpponentPlay(newState, play);
    },
    [gameState, isSaving, commitOpponentPlay]
  );

  const handleOpponentRunnerPlay = useCallback(
    async (base: 1 | 2 | 3, result: OpponentRunnerPlayResult) => {
      setOpponentRunnerPlay(null);
      if (result === "picked_off" || result === "pickoff_error") {
        setPendingOpponentFielding({ base, result });
        return;
      }
      await commitOpponentRunnerPlay(base, result);
    },
    [commitOpponentRunnerPlay]
  );

  // ---- 守備時: 相手走者の牽制死・牽制悪送球の守備経過の確定 ----
  // 牽制死はスキップ（空文字）なら守備経過なしで記録する。牽制悪送球は E を含む守備経過がなければ記録しない
  // （入力画面でスキップできないようにしている）
  const handleOpponentRunnerFieldingConfirm = useCallback(
    async (fieldingSeq: string) => {
      const pending = pendingOpponentFielding;
      setPendingOpponentFielding(null);
      if (pending === null) return;
      if (pending.result === "pickoff_error" && !isValidErrorFieldingSequence(fieldingSeq)) return;
      await commitOpponentRunnerPlay(pending.base, pending.result, fieldingSeq || undefined);
    },
    [pendingOpponentFielding, commitOpponentRunnerPlay]
  );

  // ---- 守備時: 投球カウント（4ボール → 四球、3ストライク → 三振 を自動確定） ----
  // 3ストライク・4ボールでは即確定せず、確認ダイアログを出す（最後の1球の誤記録を戻せるようにする）
  const handleDefensePitch = useCallback(
    (pitchResult: PitchResult) => {
      if (!gameState || isSaving || pendingAutoResult || gameState.outs >= 3) return;
      const newState = recordPitch(gameState, pitchResult);
      const countBefore = {
        balls: gameState.balls,
        strikes: gameState.strikes,
        pitchesThisAtBat: gameState.pitchesThisAtBat,
      };

      if (newState.strikes >= 3) {
        const result: PlayResult =
          pitchResult === "swinging_strike" ? "strikeout_swinging" : "strikeout_looking";
        autoResultDecidedRef.current = false;
        setPendingAutoResult({
          result,
          label: result === "strikeout_swinging" ? "三振（空振り）" : "三振（見逃し）",
          mode: "defense",
          countBefore,
        });
        // 表示上は2ストライクのまま（最後の1球は投球数に含めた状態で確認待ち）
        setGameState({ ...newState, strikes: 2 });
        saveLiveCount(newState.balls, 2);
        return;
      }
      if (newState.balls >= 4) {
        autoResultDecidedRef.current = false;
        setPendingAutoResult({ result: "walk", label: "四球", mode: "defense", countBefore });
        setGameState({ ...newState, balls: 3 });
        saveLiveCount(3, newState.strikes);
        return;
      }
      setGameState(newState);
      saveLiveCount(newState.balls, newState.strikes);
    },
    [gameState, isSaving, pendingAutoResult, saveLiveCount]
  );

  // ---- 守備時: 相手打席結果ボタン ----
  // ゴロ・フライなど野手が処理するアウトは守備経過モーダルを挟む（守備成績の刺殺・補殺に反映する）。
  // エラーも守備経過（失策した野手に E。"4-3E" など）を入力できるようにする（E の野手に失策。スキップ可）。
  // 三振は捕手の刺殺として自動記録、その他の出塁系はそのまま記録
  const handleDefenseResult = useCallback(
    async (result: PlayResult) => {
      if (!gameState || isSaving || gameState.outs >= 3) return;
      if (
        result === "groundout" ||
        result === "flyout" ||
        result === "lineout" ||
        result === "popout" ||
        result === "error"
      ) {
        setPendingDefenseResult(result);
        return;
      }
      await confirmOpponentPlay(gameState, result, 1);
    },
    [gameState, isSaving, confirmOpponentPlay]
  );

  // ---- 守備時: 守備経過モーダルの確定（スキップは空文字 → 守備経過なしで記録） ----
  const handleDefenseFieldingConfirm = useCallback(
    async (fieldingSeq: string) => {
      const result = pendingDefenseResult;
      setPendingDefenseResult(null);
      if (!result || !gameState || isSaving || gameState.outs >= 3) return;
      await confirmOpponentPlay(gameState, result, 1, fieldingSeq || undefined);
    },
    [pendingDefenseResult, gameState, isSaving, confirmOpponentPlay]
  );

  // ---- 相手の攻撃終了（攻守交代） ----
  const finishOpponentHalf = useCallback(async () => {
    if (!gameState || isSaving) return;
    // 3アウトで半イニング終了とみなして試合終了判定・次の半イニングへ
    const ended: LiveGameState = { ...gameState, outs: 3 };
    setIsSaving(true);
    try {
      if (isGameOver(ended)) {
        await handleGameEnd(ended);
        return;
      }
      // 規定最終回裏が同点で終わる: 進めずに延長か引き分けかの選択を出す（選択は handleExtraInningChoice）
      if (needsExtraInningDecision(ended)) {
        setShowExtraInningDialog(true);
        return;
      }
      const advanced = advanceInning(ended);
      await persistLineScore(advanced);
      setGameState(advanced);
    } catch (err) {
      setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
    } finally {
      setIsSaving(false);
    }
  }, [gameState, isSaving, handleGameEnd, persistLineScore]);

  // 最終回の相手の攻撃終了は試合終了（結果確定）になるため、確認を挟む
  const handleEndOpponentHalf = useCallback(() => {
    if (!gameState || isSaving) return;
    if (isGameOver({ ...gameState, outs: 3 })) {
      setShowEndConfirm(true);
      return;
    }
    // 規定最終回裏が同点で終わる場合は、延長か引き分けかを選ぶ
    if (needsExtraInningDecision({ ...gameState, outs: 3 })) {
      setShowExtraInningDialog(true);
      return;
    }
    void finishOpponentHalf();
  }, [gameState, isSaving, finishOpponentHalf]);

  // ---- 規定最終回裏が同点で終わったときの選択（延長〔タイブレークの有無〕・引き分けで試合終了） ----
  // 延長: 規定+1回表へ進め、タイブレーク設定と現在位置を games に保存する（保存に失敗したら進めずにエラーを出す）。
  // 延長に入った後は needsExtraInningDecision が false になるため、このダイアログは二度と出ない
  const handleExtraInningChoice = useCallback(
    async (choice: "none" | TiebreakMode | "draw") => {
      setShowExtraInningDialog(false);
      if (!gameState || isSaving) return;
      // 相手の攻撃を手動で終える場合（攻守交代ボタン）は 3 アウト未満のため、3 アウトで終わったものとして扱う
      const ended: LiveGameState = { ...gameState, outs: 3 };
      if (!needsExtraInningDecision(ended)) return;
      if (choice === "draw") {
        // 同点なので結果は引き分け（draw）になる
        await handleGameEnd(ended);
        return;
      }
      const tiebreakMode = choice === "none" ? null : choice;
      const advanced = advanceInning({ ...ended, tiebreakMode });
      setIsSaving(true);
      try {
        await persistLineScore(advanced, { tiebreak_mode: tiebreakMode });
        setGameState(advanced);
      } catch (err) {
        setError(`延長の開始を保存できませんでした。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, isSaving, handleGameEnd, persistLineScore]
  );

  // ---- handlePlayResult ----
  const handlePlayResult = useCallback(
    async (result: PlayResult) => {
      if (!gameState || isSaving) return;

      // 守備位置が必要なアウト系
      if (["groundout", "flyout", "lineout", "popout"].includes(result)) {
        setPendingResult(result);
        setShowFieldingModal(true);
        return;
      }

      // 走者がいる場合（一部除く）
      const hasRunners =
        gameState.runners.first || gameState.runners.second || gameState.runners.third;
      const noRunnerNeeded = [
        "strikeout_swinging",
        "strikeout_looking",
        "walk",
        "intentional_walk",
        "hit_by_pitch",
      ].includes(result);

      if (hasRunners && !noRunnerNeeded) {
        setPendingResult(result);
        setShowRunnerModal(true);
        return;
      }

      await confirmPlay(result, {});
    },
    [gameState, isSaving, confirmPlay]
  );

  // ---- FieldingDetailModal の確認 ----
  const handleFieldingConfirm = useCallback(
    (fieldingSeq: string) => {
      setPendingFielding(fieldingSeq);
      setShowFieldingModal(false);

      if (!gameState) return;
      const hasRunners =
        gameState.runners.first || gameState.runners.second || gameState.runners.third;

      if (hasRunners && pendingResult) {
        // 守備経過を記録した上で走者モーダルを表示
        setShowRunnerModal(true);
      } else if (pendingResult) {
        // 走者なし → そのまま確定（スキップの空文字は守備記録なしとして保存する）
        confirmPlay(pendingResult, { fielding_sequence: fieldingSeq || undefined });
      }
    },
    [gameState, pendingResult, confirmPlay]
  );

  // ---- RunnerAdvanceModal の確認 ----
  const handleRunnerConfirm = useCallback(
    (advances: RunnerAdvance[], rbis: number) => {
      if (!pendingResult) return;
      confirmPlay(pendingResult, {
        runner_advances: advances,
        rbis,
        fielding_sequence: pendingFielding || undefined,
      });
    },
    [pendingResult, pendingFielding, confirmPlay]
  );

  // ---- 投球カウントの手動修正（BSO インジケータのタップ → モーダル → 適用） ----
  // 打席の投球数（pitchesThisAtBat）もカウントの増減分だけ合わせて補正する
  // アウトは手動補正として現在値を直接上書きする（プレー記録は遡って変更しない）
  const handleCountApply = useCallback(
    (balls: number, strikes: number, outs: number) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const delta = balls + strikes - (prev.balls + prev.strikes);
        return {
          ...prev,
          balls,
          strikes,
          outs,
          pitchesThisAtBat: Math.max(0, prev.pitchesThisAtBat + delta),
        };
      });
      saveLiveCount(balls, strikes);
      setShowCountModal(false);
    },
    [saveLiveCount]
  );

  // ---- 投球カウントボタン ----
  // 3ストライク・4ボールでは即確定せず、確認ダイアログを出す（最後の1球の誤記録を戻せるようにする）
  const handlePitch = useCallback(
    (pitchResult: PitchResult) => {
      if (!gameState || isSaving || pendingAutoResult) return;

      const newState = recordPitch(gameState, pitchResult);
      const countBefore = {
        balls: gameState.balls,
        strikes: gameState.strikes,
        pitchesThisAtBat: gameState.pitchesThisAtBat,
      };

      // 3ストライク → 三振（バントファウル・見逃し・空振り）
      if (newState.strikes >= 3) {
        const result: PlayResult =
          pitchResult === "swinging_strike" ? "strikeout_swinging" : "strikeout_looking";
        const label =
          pitchResult === "bunt_foul"
            ? "三振（バントファウル）"
            : result === "strikeout_swinging"
              ? "三振（空振り）"
              : "三振（見逃し）";
        autoResultDecidedRef.current = false;
        setPendingAutoResult({ result, label, mode: "attack", countBefore });
        // 表示上は2ストライクのまま（最後の1球は投球数に含めた状態で確認待ち）
        setGameState({ ...newState, strikes: 2 });
        saveLiveCount(newState.balls, 2);
        return;
      }

      // 4ボール → 四球
      if (newState.balls >= 4) {
        autoResultDecidedRef.current = false;
        setPendingAutoResult({ result: "walk", label: "四球", mode: "attack", countBefore });
        setGameState({ ...newState, balls: 3 });
        saveLiveCount(3, newState.strikes);
        return;
      }

      setGameState(newState);
      saveLiveCount(newState.balls, newState.strikes);
    },
    [gameState, isSaving, pendingAutoResult, saveLiveCount]
  );

  // ---- 自動確定（三振・四球）の確認 ----
  // 「記録する」: 最後の1球は投球時に投球数へ含めているので、pitch_count はそのまま渡す（+1 しない）
  const handleAutoResultConfirm = useCallback(async () => {
    if (!pendingAutoResult || !gameState) return;
    autoResultDecidedRef.current = true;
    const { result, mode } = pendingAutoResult;
    setPendingAutoResult(null);
    if (mode === "defense") {
      await confirmOpponentPlay(gameState, result, 0);
    } else {
      await confirmPlay(result, { pitch_count: gameState.pitchesThisAtBat });
    }
  }, [pendingAutoResult, gameState, confirmOpponentPlay, confirmPlay]);

  // 「カウントを戻す」: 最後の1球を記録する前のカウント・投球数に戻す
  const handleAutoResultCancel = useCallback(() => {
    if (!pendingAutoResult) return;
    autoResultDecidedRef.current = true;
    const { countBefore } = pendingAutoResult;
    setGameState((prev) =>
      prev
        ? {
            ...prev,
            balls: countBefore.balls,
            strikes: countBefore.strikes,
            pitchesThisAtBat: countBefore.pitchesThisAtBat,
          }
        : prev
    );
    saveLiveCount(countBefore.balls, countBefore.strikes);
    setPendingAutoResult(null);
  }, [pendingAutoResult, saveLiveCount]);

  // ---- 盗塁ハンドラ（モーダルで選んだ走者だけを記録。複数走者は3塁側から順に適用） ----
  const handleStolenBaseConfirm = useCallback(
    async (selections: StolenBaseSelection[]) => {
      setShowRunningModal(false);
      if (!gameState || isSaving || selections.length === 0) return;
      const { newState, plays } = recordStolenBases(gameState, selections);
      if (plays.length === 0) return;

      setIsSaving(true);
      const savedPlays: PlayByPlay[] = [];
      try {
        for (const play of plays) {
          savedPlays.push(await savePlayByPlay(play));
        }
        const nextPlays = [...allPlays, ...savedPlays];
        setGameState(newState);
        setAllPlays(nextPlays);

        // 盗塁死で3アウトになった場合は打席結果と同様に攻守交代・試合終了判定を行う
        if (newState.outs >= 3) {
          if (isGameOver(newState)) {
            await handleGameEnd(newState, nextPlays);
            return;
          }
          // 規定最終回裏が同点で終わった: 次の半イニングへ進めず、延長か引き分けかを選ぶ
          if (needsExtraInningDecision(newState)) {
            await persistLineScore(newState).catch(() => {});
            setShowExtraInningDialog(true);
            return;
          }
          const advanced = advanceInning(newState);
          setGameState(advanced);
          await persistLineScore(advanced).catch(() => {});
        } else if (newState.scoreTeam !== gameState.scoreTeam) {
          // 本盗で得点した場合は得点欄を同期する
          await persistLineScore(newState).catch(() => {});
        }
      } catch (err) {
        // 途中まで保存できた場合は、その分だけ画面に反映して DB との整合を保つ
        if (savedPlays.length > 0) {
          const last = savedPlays[savedPlays.length - 1];
          setGameState({
            ...gameState,
            runners: { ...last.runners_after },
            outs: last.outs_after,
            scoreTeam: last.score_team_after,
            playNumber: gameState.playNumber + savedPlays.length,
          });
          setAllPlays((prev) => [...prev, ...savedPlays]);
        }
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, allPlays, isSaving, handleGameEnd, persistLineScore]
  );

  // ---- 暴投・捕逸・牽制悪送球による進塁の保存（モーダルで選んだ走者だけ。先の塁の走者から順に1人1行で保存する） ----
  // 走者ごとのプレーはエンジンが直前の走者を適用した後の状態から作るため、play_number・走者状況・得点が連続する。
  // カウントは変えない（暴投・捕逸になった投球は投球ボタンで記録する）
  const commitRunnerAdvances = useCallback(
    async ({ newState, steps }: RunnerAdvanceRecord) => {
      if (!gameState || steps.length === 0) return;

      setIsSaving(true);
      const savedPlays: PlayByPlay[] = [];
      // 保存できたプレーまでを適用した状態（途中で失敗した場合はここまでを画面に反映する）
      let savedState: LiveGameState = gameState;
      try {
        for (const step of steps) {
          savedPlays.push(await savePlayByPlay(step.play));
          savedState = step.stateAfter;
        }
        setGameState(newState);
        setAllPlays([...allPlays, ...savedPlays]);
        // 本塁に生還した場合は得点欄を同期する
        if (newState.scoreTeam !== gameState.scoreTeam) {
          await persistLineScore(newState).catch(() => {});
        }
      } catch (err) {
        // 途中まで保存できた場合は、その分だけ画面に反映して DB との整合を保つ
        if (savedPlays.length > 0) {
          setGameState(savedState);
          setAllPlays((prev) => [...prev, ...savedPlays]);
          if (savedState.scoreTeam !== gameState.scoreTeam) {
            await persistLineScore(savedState).catch(() => {});
          }
        }
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, allPlays, persistLineScore]
  );

  // ---- 暴投・捕逸による進塁 ----
  const handlePitchAdvanceConfirm = useCallback(
    async (kind: PitchAdvanceKind, selections: PitchAdvanceSelection[]) => {
      setShowRunningModal(false);
      if (!gameState || isSaving || selections.length === 0) return;
      await commitRunnerAdvances(recordPitchAdvances(gameState, kind, selections));
    },
    [gameState, isSaving, commitRunnerAdvances]
  );

  // ---- 牽制悪送球による進塁（走者と進塁先を選び、守備経過〔必須。失策した野手に E〕の入力後に記録する） ----
  // アウトは増えず、生還は得点 +1（打点なし）。守備経過が E を含む正しい形式でなければエンジンが記録しない
  const handlePickoffErrorFieldingConfirm = useCallback(
    async (fieldingSeq: string) => {
      const selections = pendingPickoffErrorSelections;
      setPendingPickoffErrorSelections(null);
      if (!selections || selections.length === 0 || !gameState || isSaving) return;
      await commitRunnerAdvances(recordPickoffErrorAdvances(gameState, selections, fieldingSeq));
    },
    [pendingPickoffErrorSelections, gameState, isSaving, commitRunnerAdvances]
  );

  // ---- 自チームの走者の牽制死（走者を選び、守備経過〔任意〕の入力後に記録する。アウト +1） ----
  // 盗塁死と同じく打席継続中のプレー。3アウトになった場合は攻守交代・試合終了判定を行う
  const handlePickoffFieldingConfirm = useCallback(
    async (fieldingSeq: string) => {
      const runnerId = pendingPickoffRunnerId;
      setPendingPickoffRunnerId(null);
      if (!runnerId || !gameState || isSaving) return;
      const recorded = recordPickoff(gameState, runnerId, fieldingSeq || undefined);
      if (!recorded) return;
      const { newState, play } = recorded;

      setIsSaving(true);
      try {
        const savedPlay = await savePlayByPlay(play);
        const nextPlays = [...allPlays, savedPlay];
        setGameState(newState);
        setAllPlays(nextPlays);

        if (newState.outs >= 3) {
          if (isGameOver(newState)) {
            await handleGameEnd(newState, nextPlays);
            return;
          }
          // 規定最終回裏が同点で終わった: 次の半イニングへ進めず、延長か引き分けかを選ぶ
          if (needsExtraInningDecision(newState)) {
            await persistLineScore(newState).catch(() => {});
            setShowExtraInningDialog(true);
            return;
          }
          const advanced = advanceInning(newState);
          setGameState(advanced);
          await persistLineScore(advanced).catch(() => {});
        }
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [pendingPickoffRunnerId, gameState, allPlays, isSaving, handleGameEnd, persistLineScore]
  );

  // ---- 相手投手交代（自チーム攻撃時） ----
  // プレー記録にも残し、中断→再開時に投手名・投球数を復元できるようにする
  const handleOpponentPitcherChange = useCallback(
    async (name: string) => {
      setShowOpponentPitcherModal(false);
      if (!gameState || isSaving) return;
      setIsSaving(true);
      try {
        const { newState, play } = recordOpponentPitcherChange(gameState, name);
        const savedPlay = await savePlayByPlay(play);
        // 識別子は復元時（deriveOpponentPitcher）と同じくプレーの id にそろえる
        setGameState({
          ...newState,
          opponentPitcherId: savedPlay.id ?? newState.opponentPitcherId,
        });
        setAllPlays((prev) => [...prev, savedPlay]);
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, isSaving]
  );

  // ---- Undo ----
  // 直前の操作がプレーか選手交代かを記録時刻で判定し、新しい方を取り消す。
  // 選手交代は1回の操作の行（複数人の守備位置の変更など）をまとめて取り消す
  const subGroups = groupSubstitutions(allSubs);
  const lastSubGroup = subGroups.length > 0 ? subGroups[subGroups.length - 1] : null;
  const lastRecordedPlay = allPlays.length > 0 ? allPlays[allPlays.length - 1] : null;
  const undoTargetsSubstitution =
    !!lastSubGroup &&
    (!lastRecordedPlay?.created_at ||
      !lastSubGroup[0].created_at ||
      lastSubGroup[0].created_at > lastRecordedPlay.created_at);

  const performSubstitutionUndo = useCallback(async () => {
    if (!gameState || !lastSubGroup || isSaving) return;
    const ids = lastSubGroup.map((s) => s.id).filter((id): id is string => !!id);
    if (ids.length !== lastSubGroup.length) return;
    setIsSaving(true);
    try {
      await deleteSubstitutions(ids);
      const remaining = allSubs.filter((s) => !s.id || !ids.includes(s.id));
      const newState = replaySubstitutions(
        gameState,
        startingLineup,
        remaining,
        rosterEntries,
        allPlays
      );
      setGameState(newState);
      setAllSubs(remaining);
      // 取り消した交代で入っていた控え選手を控えの候補に戻す
      const enteredIds = new Set(newState.currentBattingOrder.map((e) => e.player_id));
      setBenchPlayers(allBenchPlayers.filter((p) => !enteredIds.has(p.id)));
    } catch (err) {
      setError(`取り消しに失敗しました。再試行してください。${describeSaveError(err)}`);
    } finally {
      setIsSaving(false);
    }
  }, [gameState, lastSubGroup, isSaving, allSubs, startingLineup, rosterEntries, allPlays, allBenchPlayers]);

  const performUndo = useCallback(async () => {
    if (!gameState || allPlays.length === 0 || isSaving) return;
    const lastPlay = allPlays[allPlays.length - 1];
    if (!lastPlay.id) return;
    setIsSaving(true);
    try {
      await deletePlayByPlay(lastPlay.id);
      const remaining = allPlays.slice(0, -1);
      const undone = undoLastPlay(gameState, lastPlay);
      // 相手投手交代を取り消した場合は、残りの記録から前の投手（名前・投球数）を復元する
      const newState =
        lastPlay.play_result === "opponent_pitcher_change"
          ? { ...undone, ...deriveOpponentPitcher(remaining) }
          : undone;
      setGameState(newState);
      setAllPlays(remaining);
      // 3アウト目の取り消しで半イニングが戻ることがあるため、得点欄は常に同期する
      await persistLineScore(newState).catch(() => {});
    } catch (err) {
      setError(`取り消しに失敗しました。再試行してください。${describeSaveError(err)}`);
    } finally {
      setIsSaving(false);
    }
  }, [allPlays, gameState, isSaving, persistLineScore]);

  // 取り消すプレーが現在の半イニングより前（3アウト目の取り消し等）で、その後に相手の得点を
  // 入力していた場合は、相手の得点も取り消されるため確認を挟む
  const lastPlay = allPlays.length > 0 ? allPlays[allPlays.length - 1] : null;
  const undoCrossesHalf =
    !!gameState &&
    !!lastPlay &&
    (lastPlay.inning !== gameState.currentInning ||
      lastPlay.inning_half !== gameState.currentHalf);
  const undoDiscardsOpponentRuns =
    undoCrossesHalf && gameState && lastPlay
      ? Math.max(0, gameState.scoreOpponent - lastPlay.score_opponent_after)
      : 0;
  // 取り消される相手得点は、取り消すプレー（自チームの攻撃）の次の半イニングに入力したもの
  const discardedHalf: { inning: number; half: InningHalf } | null = lastPlay
    ? lastPlay.inning_half === "top"
      ? { inning: lastPlay.inning, half: "bottom" }
      : { inning: lastPlay.inning + 1, half: "top" }
    : null;

  const handleUndo = useCallback(() => {
    if (!gameState || isSaving) return;
    if (undoTargetsSubstitution) {
      void performSubstitutionUndo();
      return;
    }
    if (allPlays.length === 0) return;
    if (undoDiscardsOpponentRuns > 0) {
      setShowUndoConfirm(true);
      return;
    }
    void performUndo();
  }, [
    gameState,
    allPlays.length,
    isSaving,
    undoTargetsSubstitution,
    performSubstitutionUndo,
    undoDiscardsOpponentRuns,
    performUndo,
  ]);

  // ---- 選手交代ハンドラ ----
  // 1回の操作の交代（守備位置の変更は1人1行、控えとの交代は1行）を1つの INSERT 文でまとめて保存し、記録順に適用する
  const handleSubstitution = useCallback(
    async (subs: Array<Omit<Substitution, "id" | "created_at">>) => {
      if (!gameState || subs.length === 0) return;
      setIsSaving(true);
      try {
        const saved = await saveSubstitutionGroup(subs);
        let substituted = gameState;
        for (const sub of saved) {
          substituted = recordSubstitution(substituted, sub);
        }
        // 投手交代では新しい投手の球数を保存済みのプレー記録から数え直す
        // （エンジンは 0 に戻すだけなので、再登板の場合もここで正しい値になる）
        const newState =
          substituted.currentPitcherId !== gameState.currentPitcherId
            ? {
                ...substituted,
                pitchCountInGame: calcPitchCountForPitcher(allPlays, substituted.currentPitcherId),
              }
            : substituted;
        // エンジンは選手名を持たないため、控えリストから名前・背番号を補完する
        const benchById = new Map(benchPlayers.map((p) => [p.id, p]));
        setGameState({
          ...newState,
          currentBattingOrder: newState.currentBattingOrder.map((e) => {
            const bench = e.player_name ? undefined : benchById.get(e.player_id);
            return bench ? { ...e, player_name: bench.name, player_number: bench.number ?? 0 } : e;
          }),
        });
        setAllSubs((prev) => [...prev, ...saved]);
        // 入った選手を控えリストから除外
        const enteredIds = new Set(saved.map((s) => s.player_in_id));
        setBenchPlayers((prev) => prev.filter((p) => !enteredIds.has(p.id)));
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
        setShowSubModal(false);
      }
    },
    [gameState, benchPlayers, allPlays]
  );

  // ---- 現在の打者情報 ----
  const activeLineup = gameState?.currentBattingOrder.filter((e) => e.is_active) ?? [];
  const currentBatter =
    activeLineup.length > 0
      ? activeLineup[gameState!.currentBatterIndex % activeLineup.length]
      : null;

  // ---- 現在の投手情報（守備時の表示用。打順表になければ控えリストから引く） ----
  const currentPitcherEntry = gameState
    ? batingOrderMap.get(gameState.currentPitcherId) ?? null
    : null;
  const currentPitcherBench = gameState
    ? benchPlayers.find((p) => p.id === gameState.currentPitcherId) ?? null
    : null;
  const currentPitcherName =
    currentPitcherEntry?.player_name || currentPitcherBench?.name || null;
  const currentPitcherNumber =
    currentPitcherEntry?.player_number ?? currentPitcherBench?.number ?? null;

  // ---- 走者名取得 ----
  const getRunnerName = (id: string | null): string => {
    if (!id) return "";
    return batingOrderMap.get(id)?.player_name ?? "走者";
  };

  // ---- ローディング / エラー / 権限チェック ----
  if (isLoading) return <Loading className="min-h-screen" />;
  if (!canManageScorebook()) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <ErrorDisplay
          title="権限がありません"
          message="スコアブック入力の権限がありません"
        />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <ErrorDisplay
          message={error}
          onRetry={() => {
            // 試合中の保存失敗からの再試行でも初期ロードを再実行できるよう、1回実行ガードを解除する
            loadedGameIdRef.current = null;
            setError(null);
            setIsLoading(true);
            setReloadKey((k) => k + 1);
          }}
        />
      </div>
    );
  }
  if (blocked) {
    return <BlockedPanel {...blocked} />;
  }
  if (pendingStart) {
    return (
      <BlockedPanel
        title="得点が登録済みの試合です"
        message="ライブ入力を始めると、登録済みの得点（スコア・イニング別得点）は消去され、ライブ入力の結果で上書きされます。"
        error={startError}
        links={[{ href: `/games/${gameId}`, label: "試合詳細へ戻る" }]}
        action={{
          label: "得点を消去してライブ入力を開始",
          onClick: () => void handleConfirmStart(),
          disabled: isSaving,
        }}
      />
    );
  }
  if (!gameState) return <Loading className="min-h-screen" />;

  const opponent = gameData?.opponent_name ?? "相手";
  // 保存中、または三振・四球の確認ダイアログ表示中は他の操作を受け付けない
  const inputLocked = isSaving || pendingAutoResult !== null;
  // 自チーム投手の投球数と制限（学童野球の1日の投球数制限。残り10球以内で警告、到達でアラート）
  const ourPitchCount = gameState.pitchCountInGame + gameState.pitchesThisAtBat;
  const pitchesRemaining = Math.max(0, PITCH_COUNT_LIMIT - ourPitchCount);
  const pitchLimitReached = ourPitchCount >= PITCH_COUNT_LIMIT;
  const pitchLimitNear = !pitchLimitReached && pitchesRemaining <= PITCH_COUNT_WARNING_THRESHOLD;
  const pitchCountClass = pitchLimitReached
    ? "text-red-600"
    : pitchLimitNear
      ? "text-orange-600"
      : "text-gray-900";
  // 相手投手の投球数（確定した打席の合計 + 現在の打席）
  const opponentPitchCount = gameState.opponentPitchCount + gameState.pitchesThisAtBat;
  // 先攻（is_home=false）は表、後攻（is_home=true）は裏が自チームの攻撃
  const teamBatting = isTeamBatting(gameState.currentHalf, gameState.isHome);
  const halfRuns = getCurrentHalfRuns(gameState);
  // 相手の攻撃が終わると試合終了になる局面（最終回で後攻がリード等）
  const willEndGame = !teamBatting && isGameOver({ ...gameState, outs: 3 });
  // 規定最終回裏が3アウト・同点で終わり、延長か引き分けかの選択待ち
  const extraDecisionPending = needsExtraInningDecision(gameState);
  // 相手の攻撃が終わると規定最終回裏が同点で終わる局面（攻守交代ボタンで延長・引き分けの選択を出す）
  const endsRegulationTied = !teamBatting && needsExtraInningDecision({ ...gameState, outs: 3 });
  // タイブレークで延長に入っている（延長回の表示に添える）
  const tiebreakLabel =
    gameState.tiebreakMode !== null && gameState.currentInning > gameState.totalInnings
      ? `タイブレーク（${TIEBREAK_MODE_LABEL[gameState.tiebreakMode]}）`
      : null;

  return (
    <div className="flex min-h-screen flex-col bg-gray-50 pb-20">
      {/* ===== ヘッダー（固定） ===== */}
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white px-3 py-2">
        {/* イニング・スコア行 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex shrink-0 flex-col">
            <span className="text-sm font-bold text-gray-900">
              {gameState.currentInning}回{INNING_HALF_LABEL[gameState.currentHalf]}
            </span>
            {tiebreakLabel && (
              <span className="text-[10px] font-bold leading-tight text-purple-700">
                {tiebreakLabel}
              </span>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-sm font-medium text-gray-600">自チーム</span>
            <span className="shrink-0 text-2xl font-bold text-gray-900">{gameState.scoreTeam}</span>
            <span className="shrink-0 text-sm text-gray-400">-</span>
            <span className="shrink-0 text-2xl font-bold text-gray-900">{gameState.scoreOpponent}</span>
            <span className="min-w-0 truncate text-sm font-medium text-gray-600">{opponent}</span>
          </div>
        </div>

        {/* 攻撃側・カウント行（360px 幅でも収まるよう短い文言 + flex-wrap） */}
        <div className="mt-1.5 flex flex-wrap items-center gap-3">
          <span
            role="status"
            aria-label={teamBatting ? "自チームの攻撃中" : `${opponent}の攻撃中（守備中）`}
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
              teamBatting
                ? "bg-red-100 text-red-600"
                : "bg-blue-100 text-blue-600"
            }`}
          >
            {teamBatting ? "攻撃中" : "守備中"}
          </span>
          {/* BSO カウント（電光掲示板スタイル。攻守共通。タップでカウント修正） */}
          <BSOIndicator
            balls={gameState.balls}
            strikes={gameState.strikes}
            outs={gameState.outs}
            onClick={() => setShowCountModal(true)}
            disabled={inputLocked}
          />
          {/* ダイヤモンド（相手の走者は追跡しないため自チームの攻撃中のみ） */}
          {teamBatting && (
            <div className="ml-auto">
              <Diamond runners={gameState.runners} />
            </div>
          )}
        </div>
      </header>

      {/* ===== 守備パネル（相手の攻撃中: 投球カウント・相手打席結果・得点の簡易記録） ===== */}
      {!teamBatting && (
        <div className="flex-1 space-y-3 p-3">
          {/* 投手情報 */}
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-blue-700">{opponent}の攻撃中</p>
                <p className="mt-0.5 truncate text-base font-bold text-gray-900">
                  {currentPitcherName ? (
                    <>
                      {currentPitcherNumber != null && `#${currentPitcherNumber} `}
                      {currentPitcherName}
                      <span className="ml-2 text-sm font-normal text-gray-500">({formatPositionLabel("P")})</span>
                    </>
                  ) : (
                    <span className="text-sm font-normal text-gray-400">投手未設定（交代で登録）</span>
                  )}
                </p>
              </div>
              <div className="shrink-0 text-right" role="status">
                <div className={`text-2xl font-bold ${pitchCountClass}`}>{ourPitchCount}</div>
                <div className="text-xs text-gray-500">本日の投球数</div>
                <div className={`text-xs font-bold ${pitchCountClass}`}>
                  残り {pitchesRemaining} 球
                  <span className="ml-1 font-normal text-gray-400">/ {PITCH_COUNT_LIMIT}球</span>
                </div>
              </div>
            </div>
            {pitchLimitReached && (
              <p
                role="alert"
                className="mt-2 rounded-md bg-red-100 px-2 py-1.5 text-xs font-bold text-red-700"
              >
                投球数制限（{PITCH_COUNT_LIMIT}球）に達しました。投手交代を検討してください
              </p>
            )}
            {pitchLimitNear && (
              <p className="mt-2 rounded-md bg-orange-100 px-2 py-1.5 text-xs font-medium text-orange-700">
                投球数制限まで残り{pitchesRemaining}球です
              </p>
            )}
            {gameState.outs >= 3 && (
              <p className="mt-2 text-xs text-red-600">
                3アウトです。
                {willEndGame
                  ? "「試合終了（結果を確定）」"
                  : endsRegulationTied
                    ? "「延長・引き分けを選ぶ」"
                    : "「攻守交代」"}
                を押してください
              </p>
            )}
          </div>

          {/* 投球カウント */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">投球カウント</p>
            <div className="flex gap-1.5">
              {(
                [
                  { key: "ball" as PitchResult, label: "ボール", color: "bg-blue-100 text-blue-700 border-blue-200" },
                  { key: "called_strike" as PitchResult, label: "見逃し", color: "bg-yellow-100 text-yellow-700 border-yellow-200" },
                  { key: "swinging_strike" as PitchResult, label: "空振り", color: "bg-orange-100 text-orange-700 border-orange-200" },
                  { key: "foul" as PitchResult, label: "ファウル", color: "bg-gray-100 text-gray-700 border-gray-200" },
                ] as Array<{ key: PitchResult; label: string; color: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleDefensePitch(btn.key)}
                  disabled={inputLocked || gameState.outs >= 3}
                  className={`min-h-[44px] flex-1 rounded-lg border px-1 text-center text-xs font-medium leading-tight disabled:opacity-50 ${btn.color}`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* 相手打席結果: アウト */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">アウト</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "groundout" as PlayResult, label: "ゴロ" },
                  { key: "flyout" as PlayResult, label: "フライ" },
                  { key: "strikeout_swinging" as PlayResult, label: "三振" },
                ] as Array<{ key: PlayResult; label: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleDefenseResult(btn.key)}
                  disabled={inputLocked || gameState.outs >= 3}
                  className="min-h-[44px] rounded-lg bg-red-50 text-sm font-medium text-red-700 disabled:opacity-50 active:bg-red-100"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* 相手打席結果: 出塁 */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">出塁</p>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { key: "single" as PlayResult, label: "安打(H)" },
                  { key: "walk" as PlayResult, label: "四死球" },
                  { key: "error" as PlayResult, label: "エラー(E)" },
                  { key: "fielders_choice" as PlayResult, label: "野選(Fc)" },
                ] as Array<{ key: PlayResult; label: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleDefenseResult(btn.key)}
                  disabled={inputLocked || gameState.outs >= 3}
                  className="min-h-[44px] rounded-lg bg-green-100 px-1 text-sm font-medium text-green-800 disabled:opacity-50 active:bg-green-200"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* 相手の走塁（相手走者は追跡しないため、塁と結果だけを記録する。盗塁阻止・牽制死はアウト +1。
              牽制悪送球は守備経過〔必須〕の E の野手に失策） */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">相手の走塁</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setOpponentRunnerPlay({ initialResult: "stolen_base" })}
                disabled={inputLocked || gameState.outs >= 3}
                className="min-h-[44px] rounded-lg bg-yellow-100 text-sm font-medium text-yellow-800 disabled:opacity-50 active:bg-yellow-200"
              >
                盗塁された
              </button>
              <button
                type="button"
                onClick={() => setOpponentRunnerPlay({ initialResult: "caught_stealing" })}
                disabled={inputLocked || gameState.outs >= 3}
                className="min-h-[44px] rounded-lg bg-red-50 text-sm font-medium text-red-700 disabled:opacity-50 active:bg-red-100"
              >
                盗塁阻止
              </button>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setOpponentRunnerPlay({ initialResult: "wild_pitch" })}
                disabled={inputLocked || gameState.outs >= 3}
                className="min-h-[44px] rounded-lg bg-yellow-100 text-sm font-medium text-yellow-800 disabled:opacity-50 active:bg-yellow-200"
              >
                暴投
              </button>
              <button
                type="button"
                onClick={() => setOpponentRunnerPlay({ initialResult: "passed_ball" })}
                disabled={inputLocked || gameState.outs >= 3}
                className="min-h-[44px] rounded-lg bg-yellow-100 text-sm font-medium text-yellow-800 disabled:opacity-50 active:bg-yellow-200"
              >
                捕逸
              </button>
              <button
                type="button"
                onClick={() => setOpponentRunnerPlay({ initialResult: "picked_off" })}
                disabled={inputLocked || gameState.outs >= 3}
                className="min-h-[44px] rounded-lg bg-red-50 text-sm font-medium text-red-700 disabled:opacity-50 active:bg-red-100"
              >
                牽制死
              </button>
              <button
                type="button"
                onClick={() => setOpponentRunnerPlay({ initialResult: "pickoff_error" })}
                disabled={inputLocked || gameState.outs >= 3}
                className="min-h-[44px] rounded-lg bg-yellow-100 text-sm font-medium text-yellow-800 disabled:opacity-50 active:bg-yellow-200"
              >
                牽制悪送球
              </button>
            </div>
          </div>

          {/* 相手の得点 */}
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-3">
            <p className="text-xs font-medium text-orange-700">相手の得点</p>
            <p className="mt-0.5 text-xs text-gray-600">
              相手が得点したら「+1点」で記録します（直前の相手打席に紐づけて投手の失点として集計）
            </p>
            <div className="mt-3 flex items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => handleOpponentRun(-1)}
                disabled={inputLocked || halfRuns.opponent === 0}
                aria-label="相手の得点を1点減らす"
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full border border-gray-300 bg-white text-xl font-bold text-gray-700 disabled:opacity-40"
              >
                −
              </button>
              <div role="status" className="text-center">
                <div className="text-4xl font-bold text-gray-900">{halfRuns.opponent}</div>
                <div className="text-xs text-gray-500">この回の相手得点</div>
              </div>
              <button
                type="button"
                onClick={() => handleOpponentRun(1)}
                disabled={inputLocked}
                aria-label="相手の得点を1点増やす"
                className="flex min-h-[48px] min-w-[72px] items-center justify-center rounded-full bg-orange-600 px-3 text-base font-bold text-white disabled:opacity-40 active:bg-orange-700"
              >
                +1点
              </button>
            </div>
          </div>

          {/* 攻守交代（打席を記録しない場合の手動終了。3アウト目を記録した場合は自動で進む） */}
          <Button
            onClick={handleEndOpponentHalf}
            disabled={inputLocked}
            className={`min-h-[48px] w-full text-white ${
              willEndGame ? "bg-red-600 hover:bg-red-700" : "bg-green-600 hover:bg-green-700"
            }`}
          >
            {willEndGame
              ? "試合終了（結果を確定）"
              : endsRegulationTied
                ? `${gameState.currentInning}回${INNING_HALF_LABEL[gameState.currentHalf]}終了（延長・引き分けを選ぶ）`
                : `攻守交代（${gameState.currentInning}回${INNING_HALF_LABEL[gameState.currentHalf]}終了）`}
          </Button>
        </div>
      )}

      {/* ===== 打者情報パネル ===== */}
      {teamBatting && (
        <div className="border-b border-gray-100 bg-white px-4 py-3">
          {currentBatter ? (
            <>
              <div className="text-base font-bold text-gray-900">
                #{currentBatter.player_number} {currentBatter.player_name}
                {currentBatter.position && (
                  <span className="ml-2 text-sm font-normal text-gray-500">
                    ({formatPositionLabel(currentBatter.position)})
                  </span>
                )}
              </div>
              {/* 走者情報 */}
              <div className="mt-1 flex flex-wrap gap-2">
                {gameState.runners.first && (
                  <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">
                    1塁: {getRunnerName(gameState.runners.first)}
                  </span>
                )}
                {gameState.runners.second && (
                  <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">
                    2塁: {getRunnerName(gameState.runners.second)}
                  </span>
                )}
                {gameState.runners.third && (
                  <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">
                    3塁: {getRunnerName(gameState.runners.third)}
                  </span>
                )}
                {!gameState.runners.first && !gameState.runners.second && !gameState.runners.third && (
                  <span className="text-xs text-gray-400">走者なし</span>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-gray-400">打者情報なし</p>
          )}
          {/* 相手投手・投球数（交代は打席途中でも記録できる。制限の警告は自チーム投手のみ） */}
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-1.5">
            <p role="status" className="min-w-0 truncate text-xs text-gray-600">
              相手投手:{" "}
              <span className="font-medium text-gray-900">
                {gameState.opponentPitcherName || "相手投手"}
              </span>
              <span className="ml-2">
                投球数:{" "}
                <span className="text-sm font-bold text-gray-900">{opponentPitchCount}</span>
              </span>
            </p>
            <button
              type="button"
              onClick={() => setShowOpponentPitcherModal(true)}
              disabled={inputLocked}
              className="min-h-[44px] shrink-0 rounded-md border border-gray-300 bg-white px-2 text-xs font-medium text-gray-700 disabled:opacity-40"
            >
              相手投手交代
            </button>
          </div>
        </div>
      )}

      {/* ===== 延長・引き分けの選択待ち（自チームの攻撃で規定最終回裏が同点のまま3アウト） ===== */}
      {teamBatting && extraDecisionPending && (
        <div className="flex-1 p-3">
          <div className="rounded-xl border border-purple-200 bg-purple-50 px-4 py-3">
            <p className="text-sm font-bold text-gray-900">
              {gameState.currentInning}回裏が終わって {gameState.scoreTeam}-{gameState.scoreOpponent}{" "}
              の同点です
            </p>
            <p className="mt-1 text-xs text-gray-600">
              延長するか、引き分けで試合を終了するかを選んでください。3アウト目が誤りなら「入力取消」で戻せます。
            </p>
            <Button
              onClick={() => setShowExtraInningDialog(true)}
              disabled={inputLocked}
              className="mt-3 min-h-[48px] w-full bg-purple-600 text-white hover:bg-purple-700"
            >
              延長・引き分けを選ぶ
            </Button>
          </div>
        </div>
      )}

      {/* ===== ボタンパネル（自チームの攻撃中のみ） ===== */}
      {teamBatting && !extraDecisionPending && (
        <div className="flex-1 space-y-3 p-3">
          {/* 投球カウント */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">投球カウント</p>
            <div className="flex gap-1.5">
              {(
                [
                  { key: "ball" as PitchResult, label: "ボール", color: "bg-blue-100 text-blue-700 border-blue-200" },
                  { key: "called_strike" as PitchResult, label: "見逃し", color: "bg-yellow-100 text-yellow-700 border-yellow-200" },
                  { key: "swinging_strike" as PitchResult, label: "空振り", color: "bg-orange-100 text-orange-700 border-orange-200" },
                  { key: "foul" as PitchResult, label: "ファウル", color: "bg-gray-100 text-gray-700 border-gray-200" },
                  { key: "bunt_foul" as PitchResult, label: "バント\nファウル", color: "bg-purple-100 text-purple-700 border-purple-200" },
                ] as Array<{ key: PitchResult; label: string; color: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => handlePitch(btn.key)}
                  disabled={inputLocked}
                  className={`min-h-[44px] flex-1 rounded-lg border px-1 text-center text-xs font-medium leading-tight whitespace-pre-wrap disabled:opacity-50 ${btn.color}`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* 安打 */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">安打</p>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { key: "single" as PlayResult, label: "安打" },
                  { key: "double" as PlayResult, label: "二塁打" },
                  { key: "triple" as PlayResult, label: "三塁打" },
                  { key: "homerun" as PlayResult, label: "本塁打" },
                ] as Array<{ key: PlayResult; label: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => handlePlayResult(btn.key)}
                  disabled={inputLocked}
                  className="min-h-[44px] rounded-lg bg-green-100 text-sm font-medium text-green-800 disabled:opacity-50 active:bg-green-200"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* アウト */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">アウト</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "groundout" as PlayResult, label: "ゴロ" },
                  { key: "flyout" as PlayResult, label: "フライ" },
                  { key: "lineout" as PlayResult, label: "ライナー" },
                  { key: "strikeout_swinging" as PlayResult, label: "三振(空)" },
                  { key: "strikeout_looking" as PlayResult, label: "三振(見)" },
                  { key: "popout" as PlayResult, label: "ポップ" },
                ] as Array<{ key: PlayResult; label: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => handlePlayResult(btn.key)}
                  disabled={inputLocked}
                  className="min-h-[44px] rounded-lg bg-red-50 text-sm font-medium text-red-700 disabled:opacity-50 active:bg-red-100"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* 四死球 */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">四死球</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "walk" as PlayResult, label: "四球" },
                  { key: "hit_by_pitch" as PlayResult, label: "死球" },
                  { key: "intentional_walk" as PlayResult, label: "敬遠" },
                ] as Array<{ key: PlayResult; label: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => handlePlayResult(btn.key)}
                  disabled={inputLocked}
                  className="min-h-[44px] rounded-lg bg-blue-50 text-sm font-medium text-blue-700 disabled:opacity-50 active:bg-blue-100"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* その他（野球に詳しくない保護者向けに、各ボタンの下へ意味の補足を表示する） */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">その他</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "sacrifice_bunt" as PlayResult, label: "犠打", hint: "バントで走者を進める" },
                  { key: "sacrifice_fly" as PlayResult, label: "犠飛", hint: "フライで走者がタッチアップ" },
                  { key: "error" as PlayResult, label: "エラー", hint: "相手の失策で出塁" },
                  {
                    key: "fielders_choice" as PlayResult,
                    label: "野選",
                    hint: "野手が他の走者をアウトにする間に出塁",
                  },
                  {
                    key: "dropped_third" as PlayResult,
                    label: "振り逃げ",
                    hint: "三振だがキャッチャーが捕れず出塁",
                  },
                  { key: "double_play" as PlayResult, label: "併殺打", hint: "一度に2人アウト" },
                ] as Array<{ key: PlayResult; label: string; hint: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => handlePlayResult(btn.key)}
                  disabled={inputLocked}
                  className="min-h-[56px] rounded-lg bg-gray-100 px-1 py-1 text-gray-700 disabled:opacity-50 active:bg-gray-200"
                >
                  <span className="text-sm font-medium">{btn.label}</span>
                  <span className="mt-0.5 block text-[10px] leading-tight text-gray-400">{btn.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===== フッターアクション（固定） =====
          モバイルでは共通レイアウトの下部タブ（高さ 4rem + セーフエリア、z-30）が画面最下部を占めるため、
          その上に重ねる（z-10 のままだとタブに隠れて交代・取消・メニューが見えない）。PC（lg）ではタブが無い */}
      <div className="fixed left-0 right-0 z-20 border-t border-gray-200 bg-white px-3 py-2 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0">
        <div className={`grid gap-2 ${teamBatting ? "grid-cols-4" : "grid-cols-3"}`}>
          {/* 走塁（自チームの攻撃中のみ。走者を選んで盗塁・盗塁死・暴投・捕逸による進塁・牽制死を記録する） */}
          {teamBatting && (
            <button
              onClick={() => setShowRunningModal(true)}
              disabled={
                inputLocked ||
                (!gameState.runners.first && !gameState.runners.second && !gameState.runners.third)
              }
              className="min-h-[44px] rounded-lg bg-green-600 text-sm font-bold text-white disabled:opacity-40"
            >
              走塁
            </button>
          )}

          {/* 交代（守備時は投手交代・守備交代・ポジション交換、攻撃時は代打・代走も。常に有効） */}
          <button
            onClick={() => setShowSubModal(true)}
            disabled={inputLocked}
            className="min-h-[44px] rounded-lg bg-blue-600 text-sm font-bold text-white disabled:opacity-40"
          >
            {teamBatting ? "交代" : "投手交代"}
          </button>

          {/* 入力取消（直前のプレー記録（自チーム打席・相手打席）を取り消す。3アウト目を取り消すと攻守交代前に戻る。
              攻撃時・守備時で共通のボタン） */}
          <button
            onClick={handleUndo}
            disabled={inputLocked || (allPlays.length === 0 && allSubs.length === 0)}
            className="min-h-[44px] rounded-lg border border-gray-300 bg-white text-sm font-bold text-gray-700 disabled:opacity-40"
          >
            入力取消
          </button>

          <button
            onClick={() => setShowMenuModal(true)}
            disabled={inputLocked}
            className="min-h-[44px] rounded-lg border border-gray-300 bg-white text-sm font-bold text-gray-700 disabled:opacity-40"
          >
            メニュー
          </button>
        </div>
      </div>

      {/* ===== モーダル ===== */}

      {showFieldingModal && pendingResult && (
        <FieldingDetailModal
          result={pendingResult}
          onConfirm={handleFieldingConfirm}
          onCancel={() => {
            setShowFieldingModal(false);
            setPendingResult(null);
            setPendingFielding("");
          }}
        />
      )}

      {/* 守備時のアウト（ゴロ・フライなど）・エラーの守備経過。走者処理は相手打席にはない。
          エラーは失策した野手に E を付ける（わからなければスキップ可） */}
      {pendingDefenseResult && (
        <FieldingDetailModal
          result={pendingDefenseResult}
          errorMode={pendingDefenseResult === "error" ? "skippable" : undefined}
          onConfirm={(seq) => void handleDefenseFieldingConfirm(seq)}
          onCancel={() => setPendingDefenseResult(null)}
        />
      )}

      {showRunnerModal && pendingResult && (
        <RunnerAdvanceModal
          runners={gameState.runners}
          batterResult={pendingResult}
          currentBatter={currentBatter}
          batting_order_by_id={batingOrderMap}
          onConfirm={handleRunnerConfirm}
          onCancel={() => {
            setShowRunnerModal(false);
            setPendingResult(null);
            setPendingFielding("");
          }}
        />
      )}

      {showRunningModal && (
        <RunningPlayModal
          runners={gameState.runners}
          getRunnerName={getRunnerName}
          onConfirmSteal={(selections) => void handleStolenBaseConfirm(selections)}
          onConfirmPitchAdvance={(kind, selections) =>
            void handlePitchAdvanceConfirm(kind, selections)
          }
          onSelectPickoffError={(selections) => {
            setShowRunningModal(false);
            setPendingPickoffErrorSelections(selections);
          }}
          onSelectPickoff={(runnerId) => {
            setShowRunningModal(false);
            setPendingPickoffRunnerId(runnerId);
          }}
          onCancel={() => setShowRunningModal(false)}
        />
      )}

      {/* 自チームの走者の牽制死の守備経過（相手野手。スキップ可） */}
      {pendingPickoffRunnerId && (
        <FieldingDetailModal
          result="picked_off"
          onConfirm={(seq) => void handlePickoffFieldingConfirm(seq)}
          onCancel={() => setPendingPickoffRunnerId(null)}
        />
      )}

      {/* 自チームの走者の牽制悪送球の守備経過（相手野手。失策した野手に E。必須） */}
      {pendingPickoffErrorSelections && (
        <FieldingDetailModal
          result="pickoff_error"
          errorMode="required"
          onConfirm={(seq) => void handlePickoffErrorFieldingConfirm(seq)}
          onCancel={() => setPendingPickoffErrorSelections(null)}
        />
      )}

      {showOpponentPitcherModal && (
        <OpponentPitcherModal
          currentName={gameState.opponentPitcherName}
          onConfirm={(name) => void handleOpponentPitcherChange(name)}
          onCancel={() => setShowOpponentPitcherModal(false)}
        />
      )}

      {opponentRunnerPlay && (
        <OpponentRunnerPlayModal
          initialResult={opponentRunnerPlay.initialResult}
          onConfirm={(base, result) => void handleOpponentRunnerPlay(base, result)}
          onCancel={() => setOpponentRunnerPlay(null)}
        />
      )}

      {/* 相手走者の牽制死・牽制悪送球の守備経過（自チーム野手。牽制死は刺殺・補殺に反映しスキップ可、牽制悪送球は E の野手に失策で必須） */}
      {pendingOpponentFielding !== null && (
        <FieldingDetailModal
          // 牽制悪送球に切り替わったときに入力途中の守備経過を持ち越さない
          key={pendingOpponentFielding.result}
          result={pendingOpponentFielding.result}
          errorMode={pendingOpponentFielding.result === "pickoff_error" ? "required" : undefined}
          onConfirm={(seq) => void handleOpponentRunnerFieldingConfirm(seq)}
          onCancel={() => setPendingOpponentFielding(null)}
        />
      )}

      {showSubModal && currentTeam && (
        <SubstitutionModal
          lineup={gameState.currentBattingOrder}
          benchPlayers={benchPlayers}
          gameId={gameId}
          teamId={currentTeam.id}
          currentInning={gameState.currentInning}
          currentHalf={gameState.currentHalf}
          currentPitcherId={gameState.currentPitcherId}
          defaultType={teamBatting ? "pinch_hitter" : "pitcher"}
          onConfirm={handleSubstitution}
          onCancel={() => setShowSubModal(false)}
        />
      )}

      {showMenuModal && (
        <GameMenuModal
          isPublic={isPublic}
          shareToken={shareToken}
          isSaving={isSaving}
          onViewScoresheet={() => {
            setShowMenuModal(false);
            router.push(`/games/${gameId}/scoresheet`);
          }}
          onShare={() => {
            setShowMenuModal(false);
            setShowShareModal(true);
          }}
          onGameEnd={async () => {
            setShowMenuModal(false);
            await handleGameEnd(gameState);
          }}
          onCalledGameEnd={() => {
            setShowMenuModal(false);
            setShowCalledGameConfirm(true);
          }}
          onSuspend={() => {
            setShowMenuModal(false);
            router.push(`/games/${gameId}`);
          }}
          onClose={() => setShowMenuModal(false)}
        />
      )}

      {showShareModal && (
        <ShareModal
          gameId={gameId}
          isPublic={isPublic}
          shareToken={shareToken}
          teamPublicPageEnabled={currentTeam?.public_page_enabled === true}
          onTogglePublic={(val) => {
            setIsPublic(val);
            if (!val) setShareToken(undefined);
          }}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* カウント修正モーダル */}
      {showCountModal && (
        <CountEditModal
          balls={gameState.balls}
          strikes={gameState.strikes}
          outs={gameState.outs}
          onApply={handleCountApply}
          onCancel={() => setShowCountModal(false)}
        />
      )}

      {/* 3ストライク・4ボールの自動確定（三振・四球）の確認 */}
      <AlertDialog
        open={pendingAutoResult !== null}
        onOpenChange={(open) => {
          // ESC・背景タップで閉じた場合はカウントを戻す（ボタンで決定済みなら何もしない）
          if (!open && !autoResultDecidedRef.current) handleAutoResultCancel();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingAutoResult?.label}を記録しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              最後の投球が誤りなら「カウントを戻す」で投球前のカウントに戻せます。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleAutoResultCancel}>カウントを戻す</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleAutoResultConfirm()}>
              記録する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* コールド終了の確認（現在のスコアで結果を確定する。進行中の回の得点も得点欄に反映される） */}
      <AlertDialog
        open={showCalledGameConfirm}
        onOpenChange={(open) => {
          if (!open) setShowCalledGameConfirm(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>コールドゲームとして試合を終了しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {gameState.currentInning}回{INNING_HALF_LABEL[gameState.currentHalf]}
              までの結果 {gameState.scoreTeam}-{gameState.scoreOpponent} で確定し、成績を集計します。
              この操作は取り消せません。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={() => {
                setShowCalledGameConfirm(false);
                void handleGameEnd(gameState);
              }}
            >
              終了する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 最終回の相手の攻撃終了（試合終了）の確認 */}
      <AlertDialog
        open={showEndConfirm}
        onOpenChange={(open) => {
          if (!open) setShowEndConfirm(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>試合を終了しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {gameState.currentInning}回{INNING_HALF_LABEL[gameState.currentHalf]}
              の相手の攻撃が終わると試合終了となり、成績を集計して結果
              {gameState.scoreTeam}-{gameState.scoreOpponent} を確定します。この操作は取り消せません。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>戻る</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={() => {
                setShowEndConfirm(false);
                void finishOpponentHalf();
              }}
            >
              試合終了
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 規定最終回裏が同点で終わったときの選択（延長〔タイブレークの有無〕・引き分けで試合終了） */}
      <AlertDialog
        open={showExtraInningDialog}
        onOpenChange={(open) => {
          if (!open) setShowExtraInningDialog(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>同点です。延長しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {gameState.totalInnings}回裏が終わって {gameState.scoreTeam}-{gameState.scoreOpponent}{" "}
              の同点です。延長する場合は{gameState.totalInnings + 1}回表から始めます。
              タイブレークでは、自チームの攻撃の先頭打者の前の打者を塁に置いて始めます。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-2">
            <Button
              onClick={() => void handleExtraInningChoice("none")}
              disabled={isSaving}
              className="min-h-[48px] w-full bg-green-600 text-white hover:bg-green-700"
            >
              延長（タイブレークなし）
            </Button>
            <Button
              onClick={() => void handleExtraInningChoice("first_second")}
              disabled={isSaving}
              className="min-h-[48px] w-full bg-purple-600 text-white hover:bg-purple-700"
            >
              延長（タイブレーク：1塁・2塁から）
            </Button>
            <Button
              onClick={() => void handleExtraInningChoice("first")}
              disabled={isSaving}
              className="min-h-[48px] w-full bg-purple-600 text-white hover:bg-purple-700"
            >
              延長（タイブレーク：1塁から）
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleExtraInningChoice("draw")}
              disabled={isSaving}
              className="min-h-[48px] w-full"
            >
              引き分けで試合終了
            </Button>
            <p className="text-xs text-gray-500">
              引き分けで終了すると、成績を集計して結果を確定します。この操作は取り消せません。
            </p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>戻る</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 半イニングをまたぐ取消（相手の得点も取り消される）の確認 */}
      <AlertDialog
        open={showUndoConfirm}
        onOpenChange={(open) => {
          if (!open) setShowUndoConfirm(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>直前のプレーを取り消しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {lastPlay && discardedHalf
                ? `${lastPlay.inning}回${INNING_HALF_LABEL[lastPlay.inning_half]}のプレーを取り消すと` +
                  `${lastPlay.inning}回${INNING_HALF_LABEL[lastPlay.inning_half]}の状態に戻り、` +
                  `${discardedHalf.inning}回${INNING_HALF_LABEL[discardedHalf.half]}に入力した` +
                  `相手の得点${undoDiscardsOpponentRuns}点も取り消されます。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>戻る</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={() => {
                setShowUndoConfirm(false);
                void performUndo();
              }}
            >
              取り消す
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* セーブ中インジケータ */}
      {isSaving && (
        <div className="fixed right-4 z-20 rounded-full bg-green-600 px-3 py-1 text-xs text-white shadow-lg bottom-[calc(9rem+env(safe-area-inset-bottom))] lg:bottom-20">
          保存中...
        </div>
      )}
    </div>
  );
}
