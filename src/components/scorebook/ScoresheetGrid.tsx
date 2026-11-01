"use client";

import DiamondCell, { type PickoffErrorMark } from "./DiamondCell";
import type { GameLineup } from "@/types";
import type { PlayByPlay, RunnerState, Substitution } from "@/types/scorebook";
import { PLAY_RESULTS, formatPositionShort } from "@/lib/constants/baseball";
import {
  buildPositionHistory,
  formatPositionHistory,
  type PositionStint,
} from "@/lib/scorebook/fielding-timeline";
import { isAtBatContinuingResult, isWildPitchResult } from "@/lib/scorebook/play-kinds";

/**
 * スコアシートが使う出場登録の列（GameLineup の一部）
 * 公開ページでも渡せるよう、選手の背番号は未登録（null）を許す
 */
export type ScoresheetLineupEntry = Pick<
  GameLineup,
  "player_id" | "batting_order" | "position" | "is_starter" | "game_number"
> & {
  players?: { name: string; number: number | null; position?: string | null } | null;
};

interface ScoresheetGridProps {
  lineup: ScoresheetLineupEntry[];
  plays: PlayByPlay[];
  totalInnings: number;
  /**
   * 交代記録（時系列）。渡すと途中出場した選手を、交代した選手と同じ打順の下に
   * 「↓」付きの行として表示する（早稲田式の慣例）。省略時はスタメンのみ
   */
  substitutions?: Substitution[];
  /**
   * 選手ごとの守備位置の変遷（公開ページのように交代記録を渡さない場合に、サーバー側で求めたものを渡す）。
   * 省略時は lineup と substitutions から求める
   */
  positionHistory?: ReadonlyMap<string, PositionStint[]>;
}

/** スコアシートの1行（スタメン、または途中出場の選手） */
interface ScoresheetRow {
  player_id: string;
  battingOrder: number;
  name: string;
  number: number | null;
  position: string | null;
  /** 途中出場ならその情報（入ったイニングと、退いた選手の名前）。スタメンは null */
  entry: { inning: number; replacedName: string } | null;
  /** 交代で退いたならそのイニング（再出場したら null に戻す） */
  exitInning: number | null;
}

/** 「芝野 嘉依二」→「芝野」（姓名がスペース区切りなら姓だけ。区切りがなければそのまま） */
function familyName(name: string): string {
  return name.split(/[ \u3000]/)[0] || name;
}

/** 半イニングの並び（表 → 裏） */
const HALF_ORDER = { top: 0, bottom: 1 } as const;

/**
 * 表示する行を組み立てる
 *
 * - スタメン（is_starter かつ打順あり）を打順順に並べる
 * - 交代記録を時系列に追い、入った選手を「退いた選手の打順」の下に追加する
 *   （代打→さらに交代のように連鎖しても同じ打順に並ぶ）。退いた選手には退いたイニングを記録する
 * - 交代記録に現れないが打順を持つ登録行（旧データ）は、その打順の末尾に補う
 */
function buildRows(lineup: ScoresheetLineupEntry[], substitutions: Substitution[]): ScoresheetRow[] {
  const lineupByPlayer = new Map(lineup.map((l) => [l.player_id, l]));
  const toRow = (
    l: ScoresheetLineupEntry,
    battingOrder: number,
    entry: ScoresheetRow["entry"],
    position?: string | null
  ): ScoresheetRow => ({
    player_id: l.player_id,
    battingOrder,
    name: l.players?.name ?? "不明",
    number: l.game_number ?? l.players?.number ?? null,
    // この試合の守備位置（game_lineups.position）を優先し、無ければ選手の登録ポジション
    position: position ?? l.position ?? l.players?.position ?? null,
    entry,
    exitInning: null,
  });

  // 打順ごとの行（スタメン → 途中出場の順）と、選手 → 行
  const rowsBySlot = new Map<number, ScoresheetRow[]>();
  const rowByPlayer = new Map<string, ScoresheetRow>();
  const pushRow = (row: ScoresheetRow) => {
    const list = rowsBySlot.get(row.battingOrder) ?? [];
    list.push(row);
    rowsBySlot.set(row.battingOrder, list);
    rowByPlayer.set(row.player_id, row);
  };

  for (const l of lineup) {
    if (!l.is_starter || l.batting_order == null) continue;
    pushRow(toRow(l, l.batting_order, null));
  }

  // 選手 → 現在の打順（交代の連鎖を追う）
  const slotByPlayer = new Map<string, number>();
  for (const l of lineup) {
    if (l.is_starter && l.batting_order != null) slotByPlayer.set(l.player_id, l.batting_order);
  }

  const orderedSubs = [...substitutions].sort(
    (a, b) =>
      a.inning - b.inning ||
      HALF_ORDER[a.inning_half] - HALF_ORDER[b.inning_half] ||
      (a.created_at ?? "").localeCompare(b.created_at ?? "")
  );
  for (const sub of orderedSubs) {
    if (sub.substitution_type === "position_swap") continue;
    const slot = slotByPlayer.get(sub.player_out_id) ?? sub.batting_order;
    if (slot == null) continue;
    slotByPlayer.set(sub.player_in_id, slot);

    // 退いた選手: 退いたイニングを記録
    const outRow = rowByPlayer.get(sub.player_out_id);
    if (outRow && outRow.exitInning === null) outRow.exitInning = sub.inning;
    const replacedName =
      outRow?.name ?? lineupByPlayer.get(sub.player_out_id)?.players?.name ?? "不明";

    // 入った選手: 既に行があれば再出場（退いた印を消す）、無ければ同じ打順の下に行を追加
    const existing = rowByPlayer.get(sub.player_in_id);
    if (existing) {
      existing.exitInning = null;
      continue;
    }
    const l = lineupByPlayer.get(sub.player_in_id);
    const entry = { inning: sub.inning, replacedName };
    pushRow(
      l
        ? toRow(l, slot, entry, sub.position)
        : {
            player_id: sub.player_in_id,
            battingOrder: slot,
            name: "不明",
            number: null,
            position: sub.position ?? null,
            entry,
            exitInning: null,
          }
    );
  }

  // 交代記録がないのに打順を持つ登録行（旧データ・手動登録）はその打順の末尾に補う
  for (const l of lineup) {
    if (rowByPlayer.has(l.player_id) || l.batting_order == null) continue;
    pushRow(toRow(l, l.batting_order, null));
  }

  return Array.from(rowsBySlot.keys())
    .sort((a, b) => a - b)
    .flatMap((slot) => rowsBySlot.get(slot) ?? []);
}

const WALK_RESULTS = ["walk", "intentional_walk", "hit_by_pitch"] as const;
type WalkResult = (typeof WALK_RESULTS)[number];

function isWalkResult(result: string): result is WalkResult {
  return (WALK_RESULTS as readonly string[]).includes(result);
}

/** 出塁した打席のマスに添える走者のプレー（暴投・捕逸による進塁の回数、牽制悪送球による進塁、牽制死） */
interface RunnerMarks {
  wildPitches: number;
  passedBalls: number;
  /** 牽制悪送球による進塁（進塁した塁と守備経過。プレー順） */
  pickoffErrors: PickoffErrorMark[];
  /** 牽制死（守備経過と、そのイニングの何アウト目か）。なければ null */
  pickedOff: { fieldingSequence?: string; outNumber: number } | null;
}

/** 進塁先の読み上げ用の名前 */
const ADVANCE_BASE_NAMES: Record<2 | 3 | 4, string> = { 2: "2塁", 3: "3塁", 4: "本塁" };

/**
 * 走者のプレーで走者が進んだ塁（2・3、本塁に生還なら 4）
 * プレー前に塁にいなかった（走者状況が記録されていない）場合は null
 */
function findAdvanceBase(
  runnerId: string,
  before: RunnerState,
  after: RunnerState
): 2 | 3 | 4 | null {
  const wasOnBase =
    before.first === runnerId || before.second === runnerId || before.third === runnerId;
  if (!wasOnBase) return null;
  if (after.third === runnerId) return 3;
  if (after.second === runnerId) return 2;
  if (after.first === runnerId) return null; // 進塁していない（通常は記録されない）
  return 4;
}

/** 走者のプレーの読み上げ用の補足（「 暴投で進塁1回 捕逸で進塁1回 牽制悪送球で3塁へ（1E-3） 牽制死」） */
function describeRunnerMarks(marks: RunnerMarks | undefined): string {
  if (!marks) return "";
  const parts: string[] = [];
  if (marks.wildPitches > 0) parts.push(`暴投で進塁${marks.wildPitches}回`);
  if (marks.passedBalls > 0) parts.push(`捕逸で進塁${marks.passedBalls}回`);
  for (const ke of marks.pickoffErrors) {
    const where =
      ke.toBase === null ? "牽制悪送球で進塁" : ke.toBase === 4 ? "牽制悪送球で生還" : `牽制悪送球で${ADVANCE_BASE_NAMES[ke.toBase]}へ`;
    parts.push(`${where}${ke.fieldingSequence ? `（${ke.fieldingSequence}）` : ""}`);
  }
  if (marks.pickedOff) {
    const seq = marks.pickedOff.fieldingSequence;
    const out = marks.pickedOff.outNumber;
    parts.push(
      `牽制死${seq ? `（${seq}）` : ""}${out >= 1 && out <= 3 ? ` ${out}アウト目` : ""}`
    );
  }
  return parts.map((p) => ` ${p}`).join("");
}

/** 同一イニングに複数打席がある場合の副列ラベル（①②③…。20を超えたら数字） */
function atBatIndexLabel(index: number): string {
  return index < 20 ? String.fromCodePoint(0x2460 + index) : String(index + 1);
}

/** スコアシートの列（イニングと、そのイニング内で何打席目か） */
interface InningColumn {
  inning: number;
  /** 0 始まり */
  atBatIndex: number;
  /** そのイニングの列数（最大打席数） */
  atBatCount: number;
}

function EmptyDiamond({ size }: { size: number }) {
  const h = size * 1.2;
  const cx = size / 2;
  const cy = h / 2;
  const r = size * 0.38;

  return (
    <svg
      width={size}
      height={h}
      viewBox={`0 0 ${size} ${h}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <polygon
        points={`${cx},${cy + r} ${cx + r},${cy} ${cx},${cy - r} ${cx - r},${cy}`}
        fill="transparent"
        stroke="#D1D5DB"
        strokeWidth={0.5}
      />
    </svg>
  );
}

export default function ScoresheetGrid({
  lineup,
  plays,
  totalInnings,
  substitutions = [],
  positionHistory,
}: ScoresheetGridProps) {
  // 表示する行（スタメンを打順順に、途中出場は同じ打順の下に）
  const rows = buildRows(lineup, substitutions);
  // 守備位置の変遷（"1投→8中(4回)"）。変遷がない選手は行の守備位置（番号付き）
  const history = positionHistory ?? buildPositionHistory(lineup, substitutions);
  const positionText = (row: ScoresheetRow): string => {
    const stints = history.get(row.player_id);
    return stints && stints.length > 0
      ? formatPositionHistory(stints, "short")
      : formatPositionShort(row.position);
  };

  // イニング一覧（規定イニングと、プレー記録の最大イニング〔延長回〕の大きいほうまで）
  const lastInning = plays.reduce((max, p) => Math.max(max, p.inning), totalInnings);
  const innings = Array.from({ length: lastInning }, (_, i) => i + 1);

  // plays をインデックス化: batter_id → inning → PlayByPlay[]（そのイニングの全打席を時系列で保持）
  // 打順が一巡して同じイニングに2打席目が回った場合も表示するため、最初の打席だけに絞らない。
  // 走者のプレー（盗塁・盗塁死・牽制死・暴投・捕逸）・opponent_pitcher_change（特殊プレー）・
  // 相手の打席はスキップ（走者のプレーを打者の打席欄に描くと、走者の打席として誤って表示されるため）
  const playMap = new Map<string, Map<number, PlayByPlay[]>>();

  for (const play of plays) {
    if (isAtBatContinuingResult(play.play_result)) {
      continue;
    }
    // 相手チームの打席（batter_id は自チーム投手のプレースホルダ）は除外
    if (play.is_opponent_play) continue;
    const batterMap = playMap.get(play.batter_id) ?? new Map<number, PlayByPlay[]>();
    const atBats = batterMap.get(play.inning) ?? [];
    atBats.push(play);
    batterMap.set(play.inning, atBats);
    playMap.set(play.batter_id, batterMap);
  }
  // 同一イニング内の打席は play_number 順に並べる（取得順が不定でも打席の順序を保つ）
  for (const batterMap of playMap.values()) {
    for (const atBats of batterMap.values()) {
      atBats.sort((a, b) => a.play_number - b.play_number);
    }
  }

  // 暴投（WP）・捕逸（PB）・牽制悪送球（KE）による進塁と牽制死（batter_id は走者）を、その走者が出塁した打席のマスに添える
  // （早稲田式の記号）。出塁した打席 = 同じイニングで、そのプレーより前（play_number が小さい）の直近の打席。
  // 打者一巡で同じイニングに2打席ある場合も、そのプレーより前の最後の打席に付く。
  // 打席のない走者（代走など）は表示しない。盗塁・盗塁死は従来どおり表示しない
  const runnerMarksByPlay = new Map<PlayByPlay, RunnerMarks>();
  for (const play of plays) {
    if (play.is_opponent_play) continue;
    const isWildPitch = isWildPitchResult(play.play_result);
    const isPassedBall = play.play_result === "passed_ball";
    const isPickedOff = play.play_result === "picked_off";
    const isPickoffError = play.play_result === "pickoff_error";
    if (!isWildPitch && !isPassedBall && !isPickedOff && !isPickoffError) continue;
    const atBats = playMap.get(play.batter_id)?.get(play.inning);
    if (!atBats) continue;
    let reachedAtBat: PlayByPlay | undefined;
    for (const atBat of atBats) {
      if (atBat.play_number < play.play_number) reachedAtBat = atBat;
    }
    if (!reachedAtBat) continue;
    const marks = runnerMarksByPlay.get(reachedAtBat) ?? {
      wildPitches: 0,
      passedBalls: 0,
      pickoffErrors: [],
      pickedOff: null,
    };
    if (isWildPitch) marks.wildPitches += 1;
    if (isPassedBall) marks.passedBalls += 1;
    if (isPickoffError) {
      marks.pickoffErrors.push({
        toBase: findAdvanceBase(play.batter_id, play.runners_before, play.runners_after),
        fieldingSequence: play.fielding_sequence,
      });
    }
    if (isPickedOff) {
      marks.pickedOff = {
        fieldingSequence: play.fielding_sequence,
        outNumber: play.outs_after,
      };
    }
    runnerMarksByPlay.set(reachedAtBat, marks);
  }

  // 各イニングの最大打席数（打順表の選手のうち、そのイニングで最も多く打席に立った回数。最低 1）
  const maxAtBatsPerInning = new Map<number, number>();
  for (const inning of innings) {
    let max = 1;
    for (const row of rows) {
      const count = playMap.get(row.player_id)?.get(inning)?.length ?? 0;
      if (count > max) max = count;
    }
    maxAtBatsPerInning.set(inning, max);
  }

  // 列の構成: 最大打席数が2以上のイニングは打席数分の列に分割する
  const inningColumns: InningColumn[] = innings.flatMap((inning) => {
    const atBatCount = maxAtBatsPerInning.get(inning) ?? 1;
    return Array.from({ length: atBatCount }, (_, atBatIndex) => ({
      inning,
      atBatIndex,
      atBatCount,
    }));
  });
  // 分割されたイニングが1つでもあればヘッダーを2段（イニング / 打席番号）にする
  const hasSplitInning = inningColumns.some((col) => col.atBatCount > 1);

  // モバイルサイズ判定（単純にデフォルトサイズ使用、CSS側でレスポンシブ対応）
  const cellSize = 52;

  return (
    <div className="overflow-x-auto">
      <table className="scoresheet-grid border-collapse text-xs">
        <thead>
          <tr>
            <th
              scope="col"
              rowSpan={hasSplitInning ? 2 : undefined}
              className="sticky left-0 z-10 min-w-[80px] border border-gray-300 bg-white px-1 py-1 text-left text-xs font-medium text-gray-600"
            >
              選手
            </th>
            {innings.map((inning) => {
              const atBatCount = maxAtBatsPerInning.get(inning) ?? 1;
              return (
                <th
                  key={inning}
                  scope={atBatCount > 1 ? "colgroup" : "col"}
                  colSpan={atBatCount > 1 ? atBatCount : undefined}
                  rowSpan={hasSplitInning && atBatCount === 1 ? 2 : undefined}
                  className="sticky top-0 z-10 min-w-[56px] border border-gray-300 bg-white px-0.5 py-1 text-center text-xs font-medium text-gray-600"
                >
                  {inning}回
                </th>
              );
            })}
          </tr>
          {hasSplitInning && (
            <tr>
              {/* 分割したイニングだけ打席番号（①②…）の副見出しを出す。それ以外は上段が rowSpan で占める */}
              {inningColumns
                .filter((col) => col.atBatCount > 1)
                .map((col) => (
                  <th
                    key={`${col.inning}-${col.atBatIndex}`}
                    scope="col"
                    className="min-w-[56px] border border-gray-300 bg-white px-0.5 py-0.5 text-center text-[10px] font-medium text-gray-500"
                  >
                    {atBatIndexLabel(col.atBatIndex)}
                  </th>
                ))}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map((row) => {
            const batterPlayMap = playMap.get(row.player_id);

            return (
              <tr key={row.player_id}>
                <td className="sticky left-0 z-10 min-w-[80px] border border-gray-300 bg-white px-1 py-1">
                  <div className="flex flex-col gap-0.5">
                    {row.entry ? (
                      // 途中出場: 打順の代わりに「↓」を付けて、上の選手と同じ打順であることを示す
                      <span className="font-medium text-gray-900">
                        <span className="text-blue-600" aria-hidden="true">↓ </span>
                        <span className="sr-only">途中出場 </span>
                        <span className="text-xs">{row.name}</span>
                      </span>
                    ) : (
                      <span className="font-medium text-gray-900">
                        {row.battingOrder}. <span className="text-xs">{row.name}</span>
                      </span>
                    )}
                    {(row.number != null || positionText(row) || row.exitInning !== null) && (
                      <span className="text-[10px] text-gray-400">
                        {row.number != null && `#${row.number}`}
                        {positionText(row) && ` ${positionText(row)}`}
                        {/* 退いた選手: 退いたイニング */}
                        {row.exitInning !== null && (
                          <span className="ml-1 text-gray-500">({row.exitInning}回退)</span>
                        )}
                      </span>
                    )}
                    {row.entry && (
                      <span className="text-[10px] text-blue-600">
                        {row.entry.inning}回〜 ({familyName(row.entry.replacedName)}と交代)
                      </span>
                    )}
                  </div>
                </td>
                {inningColumns.map((col) => {
                  const play = batterPlayMap?.get(col.inning)?.[col.atBatIndex];
                  const columnKey = `${col.inning}-${col.atBatIndex}`;
                  // 分割したイニングは「3回 2打席目」のように読み上げる
                  const columnLabel =
                    col.atBatCount > 1
                      ? `${col.inning}回 ${col.atBatIndex + 1}打席目`
                      : `${col.inning}回`;

                  // 出場前（途中出場の選手）と退場後（交代で退いた選手）のイニングは空欄（ダイヤなし）にする。
                  // 退いたイニング自体はその前に打席がありうるので通常表示
                  const beforeEntry = row.entry !== null && col.inning < row.entry.inning;
                  const afterExit = row.exitInning !== null && col.inning > row.exitInning;
                  if (beforeEntry || afterExit) {
                    return (
                      <td
                        key={columnKey}
                        className="diamond-cell border border-gray-200 bg-gray-50 p-0.5"
                        aria-label={`${columnLabel} ${beforeEntry ? "出場前" : "退場後"}`}
                      />
                    );
                  }

                  if (!play) {
                    return (
                      <td
                        key={columnKey}
                        className="diamond-cell border border-gray-200 p-0.5"
                        aria-label={`${columnLabel} 未打席`}
                      >
                        <EmptyDiamond size={cellSize} />
                      </td>
                    );
                  }

                  const resultInfo =
                    PLAY_RESULTS[play.play_result as keyof typeof PLAY_RESULTS];
                  const bases = resultInfo?.bases ?? 0;
                  // homerun のみ scored=true（全塁到達）
                  const scored = play.play_result === "homerun";
                  const isWalk = isWalkResult(play.play_result);
                  const isError =
                    play.play_result === "error" || play.error_by != null;
                  const marks = runnerMarksByPlay.get(play);

                  return (
                    <td
                      key={columnKey}
                      className="diamond-cell border border-gray-200 p-0.5"
                      aria-label={`${columnLabel} ${resultInfo?.label ?? play.play_result}${describeRunnerMarks(marks)}`}
                    >
                      <DiamondCell
                        result={play.play_result}
                        fieldingSequence={play.fielding_sequence}
                        basesReached={bases}
                        scored={scored}
                        rbi={play.rbis}
                        balls={play.balls_before}
                        strikes={play.strikes_before}
                        isError={isError}
                        isWalk={isWalk}
                        wildPitchAdvances={marks?.wildPitches ?? 0}
                        passedBallAdvances={marks?.passedBalls ?? 0}
                        pickoffErrors={marks?.pickoffErrors}
                        pickedOff={marks?.pickedOff ?? undefined}
                        size={cellSize}
                      />
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={inningColumns.length + 1}
                className="border border-gray-200 py-6 text-center text-xs text-gray-400"
              >
                ラインナップデータがありません
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
