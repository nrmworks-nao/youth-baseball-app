"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { PlayerAvatar } from "@/components/features/PlayerAvatar";
import { cn } from "@/lib/utils/cn";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import {
  getEvent,
  getAttendances,
  getParentRelationships,
  countFathersByEvent,
} from "@/lib/supabase/queries/events";
import { getPlayers } from "@/lib/supabase/queries/players";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { isRoleEvent, usesSupportRoles, usesUmpireRoles } from "@/lib/utils/event-types";
import { isAttendingStatus } from "@/lib/utils/attendance-status";
import { compareAttendancePlayers } from "@/lib/utils/attendance-player-sort";
import { AVATAR_EAGER_COUNT } from "@/lib/utils/avatar-thumbnail";
import type { Event, Player } from "@/types";

type UIAttendanceStatus = "attending" | "absent" | "undecided";
/** 部員の表示ステータス（回答していない選手は「未回答」） */
type PlayerListStatus = UIAttendanceStatus | "no_response";

/** 「参加」以外の DB ステータス → UI ステータス（参加判定は attendance-status.ts に集約） */
const STATUS_MAP_FROM_DB: Record<string, UIAttendanceStatus> = {
  absent: "absent",
  pending: "undecided",
  late: "undecided",
};

function toUiStatus(status: string): UIAttendanceStatus {
  if (isAttendingStatus(status)) return "attending";
  return STATUS_MAP_FROM_DB[status] ?? "undecided";
}

const STATUS_CONFIG: Record<PlayerListStatus, { label: string; color: string; bgColor: string }> = {
  attending: { label: "参加", color: "text-green-700", bgColor: "bg-green-100" },
  absent: { label: "欠席", color: "text-red-700", bgColor: "bg-red-100" },
  undecided: { label: "未定", color: "text-yellow-700", bgColor: "bg-yellow-100" },
  no_response: { label: "未回答", color: "text-gray-600", bgColor: "bg-gray-100" },
};

interface AttendanceRow {
  id: string;
  event_id: string;
  player_id: string | null;
  user_id: string | null;
  status: string;
  note: string | null;
  can_help_setup: boolean | null;
  can_score: boolean | null;
  can_first_aid: boolean | null;
  can_pitch_count: boolean | null;
  can_plate_umpire: boolean | null;
  can_base_umpire: boolean | null;
  players: {
    name: string;
    number: number | null;
    grade?: number | null;
    card_photo_url?: string | null;
  } | null;
  users: { display_name: string; avatar_url: string | null } | null;
}

/** 部員カードの 1 行（出欠対象の選手 1 人。未回答なら attendance は null） */
interface PlayerListItem {
  key: string;
  name: string;
  number: number | null;
  grade: number | null;
  cardPhotoUrl: string | null;
  attendance: AttendanceRow | null;
  status: PlayerListStatus;
}

/**
 * 部員カードの行を組み立てる
 *
 * 出欠対象 = チームの在籍中の選手全員（targetPlayers）。回答がない選手は「未回答」。
 * 対象外（退団済み等）でも回答行がある選手は、回答の記録を残すため一覧に含める。
 * 並び順は 回答あり（参加・欠席・未定）→ 未回答 の順で、その中は学年の降順 → 名前の昇順
 * （メンバー画面の選手タブの既定と同じ比較）。回答ありの中では参加・欠席・未定の種類では並べ替えない。
 */
function buildPlayerList(
  targetPlayers: Player[],
  playerAttendances: AttendanceRow[]
): PlayerListItem[] {
  const attendanceByPlayerId = new Map<string, AttendanceRow>();
  for (const a of playerAttendances) {
    if (a.player_id !== null) attendanceByPlayerId.set(a.player_id, a);
  }

  const items: PlayerListItem[] = targetPlayers.map((p) => {
    const attendance = attendanceByPlayerId.get(p.id) ?? null;
    return {
      key: p.id,
      name: p.name,
      number: p.number ?? null,
      grade: p.grade ?? null,
      cardPhotoUrl: p.card_photo_url ?? null,
      attendance,
      status: attendance ? toUiStatus(attendance.status) : "no_response",
    };
  });

  const targetIds = new Set(targetPlayers.map((p) => p.id));
  for (const a of playerAttendances) {
    if (a.player_id === null || targetIds.has(a.player_id)) continue;
    items.push({
      key: a.player_id,
      name: a.players?.name || "不明",
      number: a.players?.number ?? null,
      grade: a.players?.grade ?? null,
      cardPhotoUrl: a.players?.card_photo_url ?? null,
      attendance: a,
      status: toUiStatus(a.status),
    });
  }

  return items.sort((a, b) =>
    compareAttendancePlayers(
      { ...a, hasResponse: a.status !== "no_response" },
      { ...b, hasResponse: b.status !== "no_response" }
    )
  );
}

function StatusBadge({ status, className }: { status: PlayerListStatus; className?: string }) {
  const config = STATUS_CONFIG[status];
  return (
    // 長いコメントで行が狭くなってもバッジの文字が折り返さないよう、縮めない
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        config.bgColor,
        config.color,
        className
      )}
    >
      {config.label}
    </span>
  );
}

function SummaryBar({
  attending,
  absent,
  undecided,
  noResponse,
}: {
  attending: number;
  absent: number;
  undecided: number;
  /** 未回答の人数（省略時は表示しない。保護者は回答者だけを表示するため省略） */
  noResponse?: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="font-medium text-green-600">参加 {attending}</span>
      <span className="font-medium text-red-600">欠席 {absent}</span>
      <span className="font-medium text-yellow-600">未定 {undecided}</span>
      {noResponse !== undefined && (
        <span className="font-medium text-gray-500">未回答 {noResponse}</span>
      )}
    </div>
  );
}

export default function MembersPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { isLoading: teamLoading } = useCurrentTeam();

  const [event, setEvent] = useState<Event | null>(null);
  const [attendances, setAttendances] = useState<AttendanceRow[]>([]);
  // 出欠対象の選手（チームの在籍中の選手全員。イベントに対象者を絞る設定はない）
  const [targetPlayers, setTargetPlayers] = useState<Player[]>([]);
  // 保護者の続柄（user_id → 父 / 母 など）。続柄バッジに使う
  const [relationshipMap, setRelationshipMap] = useState<Map<string, string>>(() => new Map());
  // 「参加」と回答した保護者のうち「父」の人数（カレンダー・イベント詳細と同じ countFathersByEvent で数える）
  const [fatherCount, setFatherCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [eventData, attendanceData] = await Promise.all([
        getEvent(eventId),
        getAttendances(eventId),
      ]);
      const rows = attendanceData as AttendanceRow[];
      // 保護者自身の回答行（player_id なし）の user_id から続柄を引く
      const parentUserIds = [
        ...new Set(
          rows
            .filter((a) => a.player_id === null)
            .map((a) => a.user_id)
            .filter((id): id is string => id !== null)
        ),
      ];
      // 続柄（バッジ用）・父の人数（カレンダー・イベント詳細と共通の判定）・出欠対象の選手を並列に取得する
      const [relationships, fathersByEvent, players] = await Promise.all([
        getParentRelationships(eventData.team_id, parentUserIds),
        countFathersByEvent(eventData.team_id, rows),
        getPlayers(eventData.team_id),
      ]);
      setEvent(eventData);
      setAttendances(rows);
      setTargetPlayers(players);
      setRelationshipMap(relationships);
      setFatherCount(fathersByEvent.get(eventData.id) ?? 0);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (!teamLoading) {
      fetchData();
    }
  }, [teamLoading, fetchData]);

  if (isLoading || teamLoading) {
    return <Loading text="参加者情報を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  if (!event) {
    return <ErrorDisplay title="イベントが見つかりません" message="指定されたイベントは存在しません。" />;
  }

  // 部員（player_id あり）と保護者（player_id なし）に分割
  const playerAttendances = attendances.filter((a) => a.player_id !== null);
  const parentAttendances = attendances.filter((a) => a.player_id === null && a.user_id !== null);

  // ステータス別に分類する関数
  const groupByStatus = (rows: AttendanceRow[]) => {
    const attending: AttendanceRow[] = [];
    const absent: AttendanceRow[] = [];
    const undecided: AttendanceRow[] = [];
    for (const row of rows) {
      const uiStatus = toUiStatus(row.status);
      if (uiStatus === "attending") attending.push(row);
      else if (uiStatus === "absent") absent.push(row);
      else undecided.push(row);
    }
    return { attending, absent, undecided };
  };

  const playerList = buildPlayerList(targetPlayers, playerAttendances);
  const playerCounts = { attending: 0, absent: 0, undecided: 0, no_response: 0 };
  for (const item of playerList) playerCounts[item.status]++;
  const parentGroups = groupByStatus(parentAttendances);

  return (
    <div className="space-y-4 p-4">
      {/* 戻るリンク */}
      <Link
        href={`/calendar/${eventId}`}
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
        </svg>
        イベント詳細に戻る
      </Link>

      <h1 className="text-lg font-bold text-gray-900">参加者リスト</h1>

      {/* 部員セクション */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">部員</CardTitle>
            <SummaryBar
              attending={playerCounts.attending}
              absent={playerCounts.absent}
              undecided={playerCounts.undecided}
              noResponse={playerCounts.no_response}
            />
          </div>
        </CardHeader>
        <CardContent>
          {playerList.length === 0 ? (
            <p className="py-4 text-center text-sm text-gray-400">対象の選手がいません</p>
          ) : (
            <div className="space-y-2">
              {/* 回答あり → 未回答 の順、その中は 学年 → 名前 の順に並べる（参加・欠席・未定の種類では並べ替えない） */}
              {playerList.map((item, index) => (
                <PlayerRow key={item.key} item={item} eager={index < AVATAR_EAGER_COUNT} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 保護者セクション */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">保護者</CardTitle>
              {parentAttendances.length > 0 && (
                <span className="whitespace-nowrap text-xs font-medium text-blue-600">
                  うち父 {fatherCount}人
                </span>
              )}
            </div>
            <SummaryBar
              attending={parentGroups.attending.length}
              absent={parentGroups.absent.length}
              undecided={parentGroups.undecided.length}
            />
          </div>
        </CardHeader>
        <CardContent>
          {parentAttendances.length === 0 ? (
            <p className="py-4 text-center text-sm text-gray-400">まだ回答がありません</p>
          ) : (
            <div className="space-y-2">
              {/* 参加 */}
              {parentGroups.attending.map((a) => (
                <ParentRow
                  key={a.id}
                  attendance={a}
                  status="attending"
                  eventType={event.event_type}
                  relationship={a.user_id !== null ? relationshipMap.get(a.user_id) : undefined}
                />
              ))}
              {/* 欠席 */}
              {parentGroups.absent.map((a) => (
                <ParentRow
                  key={a.id}
                  attendance={a}
                  status="absent"
                  eventType={event.event_type}
                  relationship={a.user_id !== null ? relationshipMap.get(a.user_id) : undefined}
                />
              ))}
              {/* 未定 */}
              {parentGroups.undecided.map((a) => (
                <ParentRow
                  key={a.id}
                  attendance={a}
                  status="undecided"
                  eventType={event.event_type}
                  relationship={a.user_id !== null ? relationshipMap.get(a.user_id) : undefined}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PlayerRow({
  item,
  eager,
}: {
  item: PlayerListItem;
  /** 写真を遅延読み込みにしない（最初に見える範囲の行） */
  eager: boolean;
}) {
  // 参加以外は薄く表示する。コメントは回答内容にかかわらず読めるよう、薄くするのは
  // アバター・名前の行・バッジだけ（行全体には opacity をかけない）
  const dimClass = item.status !== "attending" ? "opacity-50" : undefined;
  const displayName = item.name || "不明";

  return (
    <div className="flex items-start justify-between gap-2 rounded-lg px-2 py-1.5">
      {/* アイコンは縮めず行の上端にそろえる（長いコメントで細くつぶれないように） */}
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <div className={cn("h-8 w-8 shrink-0", dimClass)}>
          <PlayerAvatar
            player={{
              name: displayName,
              card_photo_url: item.cardPhotoUrl,
              number: item.number ?? undefined,
            }}
            size="sm"
            showNumber
            eager={eager}
          />
        </div>
        <div className="min-w-0">
          <div className={dimClass}>
            <span className="text-sm text-gray-700">{displayName}</span>
            {/* 学年（メンバー画面と同じ「N年」表記。未設定なら非表示） */}
            {item.grade ? <span className="ml-2 text-xs text-gray-500">{item.grade}年</span> : null}
            {item.number != null && (
              <span className="ml-1 text-xs text-gray-400">#{item.number}</span>
            )}
          </div>
          {/* 選手のコメント（選手の行の note。未入力なら非表示）。回答内容にかかわらず本文と同じ濃い色 */}
          {item.attendance?.note && (
            <p className="mt-0.5 break-words text-xs text-foreground">{item.attendance.note}</p>
          )}
        </div>
      </div>
      <StatusBadge status={item.status} className={dimClass} />
    </div>
  );
}

function ParentRow({
  attendance,
  status,
  eventType,
  relationship,
}: {
  attendance: AttendanceRow;
  status: UIAttendanceStatus;
  eventType: Event["event_type"];
  /** 続柄（user_children.relationship。未設定なら非表示） */
  relationship?: string;
}) {
  // 参加以外は薄く表示する。コメントは回答内容にかかわらず読めるよう、薄くするのは
  // アイコン・名前とバッジの行・回答バッジだけ（行全体には opacity をかけない）
  const dimClass = status !== "attending" ? "opacity-50" : undefined;
  const displayName = attendance.users?.display_name || "不明";
  // 準備・スコアラーは試合系イベント共通、救護・投球数は公式戦、球審・塁審は練習試合のみ
  const showCommonRoles = isRoleEvent(eventType);
  const showSupportRoles = usesSupportRoles(eventType);
  const showUmpireRoles = usesUmpireRoles(eventType);

  return (
    <div className="flex items-start justify-between gap-2 rounded-lg px-2 py-1.5">
      {/* アイコンは縮めず行の上端にそろえる（長いコメントで細くつぶれないように） */}
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <div
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-medium text-gray-600",
            dimClass
          )}
        >
          {displayName.charAt(0)}
        </div>
        <div className="min-w-0">
          <div className={cn("flex flex-wrap items-center gap-1", dimClass)}>
            <span className="text-sm text-gray-700">{displayName}</span>
            {/* 続柄バッジ（父 / 母 など。user_children.relationship が未設定なら出さない） */}
            {relationship && (
              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">
                {relationship}
              </span>
            )}
            {/* イベント種別に応じた役割だけバッジ表示（種別変更後に残った古いフラグは出さない） */}
            {showCommonRoles && attendance.can_help_setup && (
              <span className="text-xs text-orange-600" title="準備、荷物の運搬可能">
                🙋準備、運搬OK
              </span>
            )}
            {showCommonRoles && attendance.can_score && (
              <span className="text-xs text-blue-600" title="スコアラー">
                📋スコアラー
              </span>
            )}
            {showSupportRoles && attendance.can_first_aid && (
              <span className="text-xs text-red-600" title="救護係">
                🏥救護
              </span>
            )}
            {showSupportRoles && attendance.can_pitch_count && (
              <span className="text-xs text-purple-600" title="投球数カウント">
                🔢投球数
              </span>
            )}
            {showUmpireRoles && attendance.can_plate_umpire && (
              <span className="text-xs text-teal-700" title="球審">
                ⚖️球審
              </span>
            )}
            {showUmpireRoles && attendance.can_base_umpire && (
              <span className="text-xs text-indigo-600" title="塁審">
                🏁塁審
              </span>
            )}
          </div>
          {/* 保護者のコメント（保護者自身の行の note。未入力なら非表示）。回答内容にかかわらず本文と同じ濃い色 */}
          {attendance.note && (
            <p className="mt-0.5 break-words text-xs text-foreground">{attendance.note}</p>
          )}
        </div>
      </div>
      <StatusBadge status={status} className={dimClass} />
    </div>
  );
}
