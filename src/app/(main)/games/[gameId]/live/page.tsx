"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { sendNotification } from "@/lib/notifications/send";
import {
  createInitialState,
  recordPitch,
  recordAtBatResult,
  recordStolenBase,
  recordSubstitution,
  recordOpponentRun,
  advanceInning,
  isGameOver,
  isTeamBatting,
  getCurrentHalfRuns,
  toInningScoreTable,
  undoLastPlay,
  rebuildStateFromPlays,
} from "@/lib/scorebook/game-engine";
import { aggregateAllStats, toPlayerGameStats } from "@/lib/scorebook/stats-calculator";
import {
  savePlayByPlay,
  getPlayByPlays,
  getSubstitutions,
  saveSubstitution,
  finalizeGameStats,
  deletePlayByPlay,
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
};

const BASE_LABELS: Record<number, string> = {
  1: "1塁",
  2: "2塁",
  3: "3塁",
};

// 守備位置番号
const FIELDING_POSITIONS = [
  { num: 1, label: "投" },
  { num: 2, label: "捕" },
  { num: 3, label: "一" },
  { num: 4, label: "二" },
  { num: 5, label: "三" },
  { num: 6, label: "遊" },
  { num: 7, label: "左" },
  { num: 8, label: "中" },
  { num: 9, label: "右" },
];

// ============================================================
// エラー表示
// ============================================================

/**
 * 保存失敗時のメッセージに Supabase のエラー内容（message / code）を添える
 * （RLS 違反 42501 やカラム不一致などの原因を画面から特定できるようにする）
 */
function describeSaveError(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const e = err as { message?: unknown; code?: unknown };
  const message = typeof e.message === "string" ? e.message : "";
  const code = typeof e.code === "string" ? e.code : "";
  if (!message && !code) return "";
  return `（${[message, code].filter(Boolean).join(" / ")}）`;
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

interface FieldingDetailModalProps {
  result: PlayResult;
  onConfirm: (fieldingSeq: string) => void;
  onCancel: () => void;
}

function FieldingDetailModal({ result, onConfirm, onCancel }: FieldingDetailModalProps) {
  const [sequence, setSequence] = useState<number[]>([]);

  const resultLabel = PLAY_RESULT_LABEL[result];

  const handlePositionClick = (num: number) => {
    setSequence((prev) => [...prev, num]);
  };

  const handleUndo = () => {
    setSequence((prev) => prev.slice(0, -1));
  };

  const handleConfirm = () => {
    const seqStr = sequence.join("-");
    onConfirm(seqStr);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="守備経過入力">
      <div className="w-full rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">守備経過: {resultLabel}</h3>
          <button onClick={onCancel} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* 入力済みシーケンス表示 */}
        <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-center">
          <span className="text-lg font-bold text-gray-900">
            {sequence.length > 0 ? sequence.join(" → ") : "守備番号を選択してください"}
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

        {/* 守備ポジションボタン */}
        <div className="grid grid-cols-3 gap-2">
          {FIELDING_POSITIONS.map((pos) => (
            <button
              key={pos.num}
              onClick={() => handlePositionClick(pos.num)}
              className="min-h-[44px] rounded-lg bg-gray-100 text-sm font-medium text-gray-700 transition-colors active:bg-green-100"
            >
              {pos.num} ({pos.label})
            </button>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onCancel}>キャンセル</Button>
          <Button
            onClick={handleConfirm}
            disabled={sequence.length === 0}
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
  onConfirm: (sub: Omit<Substitution, "id" | "created_at">) => void;
  onCancel: () => void;
}

function SubstitutionModal({
  lineup,
  benchPlayers,
  gameId,
  teamId,
  currentInning,
  currentHalf,
  onConfirm,
  onCancel,
}: SubstitutionModalProps) {
  const activeLineup = lineup.filter((e) => e.is_active);
  const [subType, setSubType] = useState<Substitution["substitution_type"]>("pinch_hitter");
  const [playerOutId, setPlayerOutId] = useState("");
  const [playerInId, setPlayerInId] = useState("");

  const subTypes: Array<{ value: Substitution["substitution_type"]; label: string }> = [
    { value: "pinch_hitter", label: "代打" },
    { value: "pinch_runner", label: "代走" },
    { value: "defensive", label: "守備交代" },
    { value: "pitcher", label: "投手交代" },
  ];

  const handleConfirm = () => {
    if (!playerOutId || !playerInId) return;
    const outEntry = activeLineup.find((e) => e.player_id === playerOutId);
    onConfirm({
      game_id: gameId,
      team_id: teamId,
      inning: currentInning,
      inning_half: currentHalf,
      substitution_type: subType,
      player_out_id: playerOutId,
      player_in_id: playerInId,
      batting_order: outEntry?.batting_order,
      position: outEntry?.position,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" role="dialog" aria-modal="true" aria-label="選手交代">
      <div className="w-full rounded-t-2xl bg-white p-4 pb-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">選手交代</h3>
          <button onClick={onCancel} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* 交代タイプ */}
        <div className="mb-3">
          <label className="mb-1.5 block text-xs font-medium text-gray-600">交代タイプ</label>
          <div className="flex flex-wrap gap-2">
            {subTypes.map((t) => (
              <button
                key={t.value}
                onClick={() => setSubType(t.value)}
                className={`min-h-[44px] rounded-md px-3 text-sm font-medium ${
                  subType === t.value ? "bg-green-600 text-white" : "bg-gray-100 text-gray-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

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
                #{e.player_number} {e.player_name} ({e.position})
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
            {benchPlayers.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.number ?? "-"} {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onCancel}>キャンセル</Button>
          <Button
            onClick={handleConfirm}
            disabled={!playerOutId || !playerInId}
            className="bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
          >
            交代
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
  onTogglePublic: (val: boolean) => void;
  onClose: () => void;
}

function ShareModal({ gameId, isPublic, shareToken, onTogglePublic, onClose }: ShareModalProps) {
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

        {isPublic && (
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

  const { currentTeam, currentMembership } = useCurrentTeam();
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
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [pendingResult, setPendingResult] = useState<PlayResult | null>(null);
  const [pendingFielding, setPendingFielding] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gameData, setGameData] = useState<Game | null>(null);
  const [benchPlayers, setBenchPlayers] = useState<BenchPlayer[]>([]);
  const [isPublic, setIsPublic] = useState(false);
  const [shareToken, setShareToken] = useState<string | undefined>(undefined);

  // ---- 打者 ID → LineupEntry マップ ----
  const batingOrderMap = new Map<string, LineupEntry>(
    (gameState?.currentBattingOrder ?? []).map((e) => [e.player_id, e])
  );

  // ---- 初期ロード ----
  useEffect(() => {
    if (!currentTeam || !gameId) return;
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

        setBenchPlayers(
          bench
            .filter((l) => l.players != null)
            .map((l) => ({
              id: l.player_id,
              name: l.players?.name ?? "不明",
              number: l.players?.number ?? null,
              position: l.position ?? null,
            }))
        );

        const lineupEntries: LineupEntry[] = starters.map((l) => ({
          player_id: l.player_id,
          player_name: l.players?.name ?? "不明",
          player_number: l.players?.number ?? 0,
          position: l.position ?? "",
          batting_order: l.batting_order ?? 0,
          is_active: true,
        }));

        if (game.status === "completed") {
          // 終了済みの試合をライブ入力で開き直すと得点欄を初期化してしまうため拒否する
          setError("この試合は終了しています。結果はスコアシートから確認してください。");
          return;
        }

        if (game.status === "in_progress") {
          // 中断からの再開: プレー記録（自チーム）と games.inning_scores（相手得点）から復元
          const state = rebuildStateFromPlays(game, lineups, plays, subs);
          setGameState(state);
          setAllPlays(plays);
        } else {
          const state = createInitialState(
            gameId,
            currentTeam.id,
            lineupEntries,
            game.total_innings ?? 7,
            game.is_home ?? false
          );
          setGameState(state);
          // 試合開始: ステータスを進行中にし、ライブ入力で都度更新する得点欄を初期化する
          await updateGame(gameId, {
            status: "in_progress",
            inning_scores: [],
            score_team: 0,
            score_opponent: 0,
          });
        }
      } catch {
        setError("試合データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [currentTeam, gameId]);

  // ---- 得点欄（games.inning_scores / score_*）をライブ状態と同期 ----
  // 相手の攻撃の得点はプレー記録に残らないため、この保存が再開時の唯一の復元元になる
  const persistLineScore = useCallback(
    async (state: LiveGameState) => {
      await updateGame(gameId, {
        inning_scores: toInningScoreTable(state),
        score_team: state.scoreTeam,
        score_opponent: state.scoreOpponent,
      });
    },
    [gameId]
  );

  // ---- 試合終了処理 ----
  const handleGameEnd = useCallback(
    async (finalState: LiveGameState) => {
      if (!gameData || !currentTeam) return;
      setIsSaving(true);
      try {
        const statsAccList = aggregateAllStats(allPlays, finalState.currentBattingOrder);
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
          const resultUrl = `${window.location.origin}/public/games/${gameId}`;
          void sendNotification({
            team_id: currentTeam.id,
            notification_type: "game_result",
            title: `試合結果: ${finalState.scoreTeam}-${finalState.scoreOpponent} vs ${gameData.opponent_name}`,
            message_body: `${result === "win" ? "○勝ち" : result === "lose" ? "×負け" : "△引分"}\n${resultUrl}`,
            link: `/games/${gameId}`,
          });
        }

        router.push(`/games/${gameId}/scoresheet`);
      } catch (err) {
        setError(`試合終了処理に失敗しました。再試行してください。${describeSaveError(err)}`);
        setIsSaving(false);
      }
    },
    [allPlays, currentTeam, gameData, gameId, isPublic, router]
  );

  // ---- confirmPlay ----
  const confirmPlay = useCallback(
    async (result: PlayResult, detail: PlayDetail) => {
      if (!gameState || !gameData) return;
      setIsSaving(true);
      try {
        const { newState, play } = recordAtBatResult(gameState, result, detail);
        const savedPlay = await savePlayByPlay(play);
        setGameState(newState);
        setAllPlays((prev) => [...prev, savedPlay]);

        if (newState.outs >= 3) {
          if (isGameOver(newState)) {
            await handleGameEnd(newState);
            return;
          }
          const advanced = advanceInning(newState);
          setGameState(advanced);
          // 得点欄の同期失敗はプレー記録から復元できるため画面エラーにしない
          await persistLineScore(advanced).catch(() => {});
        } else if (newState.scoreTeam !== gameState.scoreTeam) {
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
    [gameState, gameData, handleGameEnd, persistLineScore]
  );

  // ---- 相手の攻撃: 得点の増減 ----
  const handleOpponentRun = useCallback(
    async (delta: number) => {
      if (!gameState || isSaving) return;
      const newState = recordOpponentRun(gameState, delta);
      if (newState.scoreOpponent === gameState.scoreOpponent) return;
      setIsSaving(true);
      try {
        await persistLineScore(newState);
        setGameState(newState);
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, isSaving, persistLineScore]
  );

  // ---- 相手の攻撃終了（攻守交代） ----
  const handleEndOpponentHalf = useCallback(async () => {
    if (!gameState || isSaving) return;
    // 3アウトで半イニング終了とみなして試合終了判定・次の半イニングへ
    const ended: LiveGameState = { ...gameState, outs: 3 };
    setIsSaving(true);
    try {
      if (isGameOver(ended)) {
        await handleGameEnd(ended);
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
        // 走者なし → そのまま確定
        confirmPlay(pendingResult, { fielding_sequence: fieldingSeq });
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

  // ---- 投球カウントボタン ----
  const handlePitch = useCallback(
    async (pitchResult: PitchResult) => {
      if (!gameState || isSaving) return;

      const newState = recordPitch(gameState, pitchResult);

      // バントファウル → 三振
      if (pitchResult === "bunt_foul" && newState.strikes >= 3) {
        setGameState({ ...newState, strikes: 2 });
        await handlePlayResult("strikeout_looking");
        return;
      }

      // ストライク自動三振
      if (newState.strikes >= 3) {
        setGameState({ ...newState, strikes: 2 });
        if (pitchResult === "swinging_strike") {
          await handlePlayResult("strikeout_swinging");
        } else {
          await handlePlayResult("strikeout_looking");
        }
        return;
      }

      // ボール自動四球
      if (newState.balls >= 4) {
        setGameState({ ...newState, balls: 3 });
        await handlePlayResult("walk");
        return;
      }

      setGameState(newState);
    },
    [gameState, isSaving, handlePlayResult]
  );

  // ---- 盗塁ハンドラ ----
  const handleStolenBase = useCallback(
    async (success: boolean) => {
      if (!gameState || !currentTeam || isSaving) return;
      const runnerId =
        gameState.runners.first ??
        gameState.runners.second ??
        gameState.runners.third ??
        null;
      if (!runnerId) return;

      setIsSaving(true);
      try {
        const newState = recordStolenBase(gameState, runnerId, success);
        setGameState(newState);

        const currentBatter =
          gameState.currentBattingOrder[
            gameState.currentBatterIndex % gameState.currentBattingOrder.length
          ];
        const play: Omit<PlayByPlay, "id" | "created_at"> = {
          game_id: gameId,
          team_id: currentTeam.id,
          inning: gameState.currentInning,
          inning_half: gameState.currentHalf,
          play_number: gameState.playNumber,
          batter_id: currentBatter?.player_id ?? "",
          pitcher_id: gameState.currentPitcherId,
          batting_order: currentBatter?.batting_order ?? 0,
          play_result: success ? "stolen_base" : "caught_stealing",
          balls_before: gameState.balls,
          strikes_before: gameState.strikes,
          outs_before: gameState.outs,
          runners_before: { ...gameState.runners },
          runners_after: newState.runners,
          outs_after: newState.outs,
          score_team_after: newState.scoreTeam,
          score_opponent_after: newState.scoreOpponent,
          rbis: 0,
          pitch_count: 0,
        };
        const savedPlay = await savePlayByPlay(play);
        setAllPlays((prev) => [...prev, savedPlay]);
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
      }
    },
    [gameState, currentTeam, gameId, isSaving]
  );

  // ---- Undo ----
  const handleUndo = useCallback(async () => {
    if (!gameState || allPlays.length === 0 || isSaving) return;
    const lastPlay = allPlays[allPlays.length - 1];
    if (!lastPlay.id) return;
    setIsSaving(true);
    try {
      await deletePlayByPlay(lastPlay.id);
      const newState = undoLastPlay(gameState, lastPlay);
      setGameState(newState);
      setAllPlays((prev) => prev.slice(0, -1));
      if (newState.scoreTeam !== gameState.scoreTeam) {
        await persistLineScore(newState).catch(() => {});
      }
    } catch (err) {
      setError(`取り消しに失敗しました。再試行してください。${describeSaveError(err)}`);
    } finally {
      setIsSaving(false);
    }
  }, [allPlays, gameState, isSaving, persistLineScore]);

  // ---- 選手交代ハンドラ ----
  const handleSubstitution = useCallback(
    async (sub: Omit<Substitution, "id" | "created_at">) => {
      if (!gameState) return;
      setIsSaving(true);
      try {
        await saveSubstitution(sub);
        const newState = recordSubstitution(gameState, {
          ...sub,
          id: undefined,
          created_at: undefined,
        });
        setGameState(newState);
        // 控えリストから除外
        setBenchPlayers((prev) => prev.filter((p) => p.id !== sub.player_in_id));
      } catch (err) {
        setError(`保存に失敗しました。再試行してください。${describeSaveError(err)}`);
      } finally {
        setIsSaving(false);
        setShowSubModal(false);
      }
    },
    [gameState]
  );

  // ---- 現在の打者情報 ----
  const activeLineup = gameState?.currentBattingOrder.filter((e) => e.is_active) ?? [];
  const currentBatter =
    activeLineup.length > 0
      ? activeLineup[gameState!.currentBatterIndex % activeLineup.length]
      : null;

  // ---- 走者名取得 ----
  const getRunnerName = (id: string | null): string => {
    if (!id) return "";
    return batingOrderMap.get(id)?.player_name ?? "走者";
  };

  // ---- アウト表示 ----
  const renderOuts = (outs: number) => {
    return Array.from({ length: 3 }, (_, i) => (
      <span
        key={i}
        className={`inline-block h-5 w-5 rounded-full border-2 ${
          i < outs ? "border-red-500 bg-red-500" : "border-gray-400 bg-transparent"
        }`}
        aria-label={i < outs ? "アウト" : "未"}
      />
    ));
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
        <ErrorDisplay message={error} onRetry={() => router.refresh()} />
      </div>
    );
  }
  if (!gameState) return <Loading className="min-h-screen" />;

  const opponent = gameData?.opponent_name ?? "相手";
  // 先攻（is_home=false）は表、後攻（is_home=true）は裏が自チームの攻撃
  const teamBatting = isTeamBatting(gameState.currentHalf, gameState.isHome);
  const halfRuns = getCurrentHalfRuns(gameState);

  return (
    <div className="flex min-h-screen flex-col bg-gray-50 pb-20">
      {/* ===== ヘッダー（固定） ===== */}
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white px-3 py-2">
        {/* イニング・スコア行 */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-gray-900">
              {gameState.currentInning}回{INNING_HALF_LABEL[gameState.currentHalf]}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                teamBatting
                  ? "bg-green-100 text-green-700"
                  : "bg-orange-100 text-orange-700"
              }`}
            >
              {teamBatting ? "自チームの攻撃" : "相手の攻撃"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-600">自チーム</span>
            <span className="text-2xl font-bold text-gray-900">{gameState.scoreTeam}</span>
            <span className="text-sm text-gray-400">-</span>
            <span className="text-2xl font-bold text-gray-900">{gameState.scoreOpponent}</span>
            <span className="text-sm font-medium text-gray-600">{opponent}</span>
          </div>
        </div>

        {/* カウント行（自チームの攻撃中のみ） */}
        {teamBatting && (
          <div className="mt-1.5 flex items-center gap-3">
            {/* アウト */}
            <div className="flex items-center gap-1">
              {renderOuts(gameState.outs)}
              <span className="ml-1 text-xs text-gray-500">{gameState.outs}アウト</span>
            </div>
            {/* カウント */}
            <span className="text-xs text-gray-600">
              B:{gameState.balls} S:{gameState.strikes}
            </span>
            {/* ダイヤモンド */}
            <div className="ml-auto">
              <Diamond runners={gameState.runners} />
            </div>
          </div>
        )}
      </header>

      {/* ===== 相手の攻撃パネル（相手の得点のみ簡易入力） ===== */}
      {!teamBatting && (
        <div className="flex-1 space-y-4 p-4">
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-center">
            <p className="text-sm font-bold text-orange-700">{opponent}の攻撃中</p>
            <p className="mt-1 text-xs text-gray-600">
              この回に相手が得点したら「＋」で記録し、3アウトになったら「攻守交代」を押してください
            </p>
            <div className="mt-4 flex items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => handleOpponentRun(-1)}
                disabled={isSaving || halfRuns.opponent === 0}
                aria-label="相手の得点を1点減らす"
                className="flex min-h-[56px] min-w-[56px] items-center justify-center rounded-full border border-gray-300 bg-white text-2xl font-bold text-gray-700 disabled:opacity-40"
              >
                −
              </button>
              <div>
                <div className="text-5xl font-bold text-gray-900" aria-live="polite">
                  {halfRuns.opponent}
                </div>
                <div className="text-xs text-gray-500">この回の相手得点</div>
              </div>
              <button
                type="button"
                onClick={() => handleOpponentRun(1)}
                disabled={isSaving}
                aria-label="相手の得点を1点増やす"
                className="flex min-h-[56px] min-w-[56px] items-center justify-center rounded-full bg-orange-500 text-2xl font-bold text-white disabled:opacity-40 active:bg-orange-600"
              >
                ＋
              </button>
            </div>
          </div>
          <Button
            onClick={handleEndOpponentHalf}
            disabled={isSaving}
            className="min-h-[48px] w-full bg-green-600 text-white hover:bg-green-700"
          >
            攻守交代（{gameState.currentInning}回{INNING_HALF_LABEL[gameState.currentHalf]}終了）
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
                <span className="ml-2 text-sm font-normal text-gray-500">
                  ({currentBatter.position})
                </span>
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
        </div>
      )}

      {/* ===== ボタンパネル（自チームの攻撃中のみ） ===== */}
      {teamBatting && (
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
                  disabled={isSaving}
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
                  disabled={isSaving}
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
                  disabled={isSaving}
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
                  disabled={isSaving}
                  className="min-h-[44px] rounded-lg bg-blue-50 text-sm font-medium text-blue-700 disabled:opacity-50 active:bg-blue-100"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* その他 */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-500">その他</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "sacrifice_bunt" as PlayResult, label: "犠打" },
                  { key: "sacrifice_fly" as PlayResult, label: "犠飛" },
                  { key: "error" as PlayResult, label: "エラー" },
                  { key: "fielders_choice" as PlayResult, label: "野選" },
                  { key: "dropped_third" as PlayResult, label: "振り逃げ" },
                  { key: "double_play" as PlayResult, label: "併殺打" },
                ] as Array<{ key: PlayResult; label: string }>
              ).map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => handlePlayResult(btn.key)}
                  disabled={isSaving}
                  className="min-h-[44px] rounded-lg bg-gray-100 text-sm font-medium text-gray-700 disabled:opacity-50 active:bg-gray-200"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===== フッターアクション（固定） ===== */}
      <div className="fixed bottom-0 left-0 right-0 z-10 border-t border-gray-200 bg-white px-3 py-2">
        <div className="grid grid-cols-4 gap-2">
          {/* 盗塁（自チームの攻撃中のみ） */}
          <div className="flex flex-col gap-1">
            <button
              onClick={() => handleStolenBase(true)}
              disabled={
                isSaving ||
                !teamBatting ||
                (!gameState.runners.first && !gameState.runners.second && !gameState.runners.third)
              }
              className="min-h-[44px] rounded-lg bg-green-600 text-xs font-bold text-white disabled:opacity-40"
            >
              盗塁
            </button>
            <button
              onClick={() => handleStolenBase(false)}
              disabled={
                isSaving ||
                !teamBatting ||
                (!gameState.runners.first && !gameState.runners.second && !gameState.runners.third)
              }
              className="min-h-[44px] rounded-lg bg-orange-500 text-xs font-bold text-white disabled:opacity-40"
            >
              盗塁死
            </button>
          </div>

          {/* 交代（守備交代・投手交代は相手の攻撃中にも行うため常に有効） */}
          <button
            onClick={() => setShowSubModal(true)}
            disabled={isSaving}
            className="min-h-[44px] rounded-lg bg-blue-600 text-sm font-bold text-white disabled:opacity-40"
          >
            交代
          </button>

          {/* 取消（自チームのプレー記録の取り消し。相手の攻撃中は「−」で得点を戻す） */}
          <button
            onClick={handleUndo}
            disabled={isSaving || !teamBatting || allPlays.length === 0}
            className="min-h-[44px] rounded-lg border border-gray-300 bg-white text-sm font-bold text-gray-700 disabled:opacity-40"
          >
            取消
          </button>

          <button
            onClick={() => setShowMenuModal(true)}
            disabled={isSaving}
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

      {showSubModal && currentTeam && (
        <SubstitutionModal
          lineup={gameState.currentBattingOrder}
          benchPlayers={benchPlayers}
          gameId={gameId}
          teamId={currentTeam.id}
          currentInning={gameState.currentInning}
          currentHalf={gameState.currentHalf}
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
          onTogglePublic={(val) => {
            setIsPublic(val);
            if (!val) setShareToken(undefined);
          }}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* セーブ中インジケータ */}
      {isSaving && (
        <div className="fixed bottom-20 right-4 z-20 rounded-full bg-green-600 px-3 py-1 text-xs text-white shadow-lg">
          保存中...
        </div>
      )}
    </div>
  );
}
