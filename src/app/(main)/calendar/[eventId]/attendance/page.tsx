"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { cn } from "@/lib/utils/cn";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import {
  getEvent,
  getAttendances,
  getMyChildren,
  upsertPlayerAttendance,
  upsertUserAttendance,
} from "@/lib/supabase/queries/events";
import { supabase } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { isRoleEvent, usesSupportRoles, usesUmpireRoles } from "@/lib/utils/event-types";
import { isAttendingStatus } from "@/lib/utils/attendance-status";
import { toAttendanceNote } from "@/lib/utils/attendance-note";
import type { Event } from "@/types";

type UIAttendanceStatus = "attending" | "absent" | "undecided";

const STATUS_MAP_TO_DB: Record<UIAttendanceStatus, string> = {
  attending: "present",
  absent: "absent",
  undecided: "pending",
};

/** 「参加」以外の DB ステータス → UI ステータス（参加判定は attendance-status.ts に集約） */
const STATUS_MAP_FROM_DB: Record<string, UIAttendanceStatus> = {
  absent: "absent",
  pending: "undecided",
  late: "undecided",
};

/** 既存回答の復元用。旧データの attend / attending も「参加」として復元する */
function toUiStatus(status: string): UIAttendanceStatus {
  if (isAttendingStatus(status)) return "attending";
  return STATUS_MAP_FROM_DB[status] ?? "undecided";
}

const STATUS_CONFIG: Record<UIAttendanceStatus, { label: string }> = {
  attending: { label: "参加" },
  absent: { label: "欠席" },
  undecided: { label: "未定" },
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
  players: { name: string; number: number | null } | null;
  users: { display_name: string; avatar_url: string | null } | null;
}

export default function AttendancePage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const { currentTeam, isLoading: teamLoading } = useCurrentTeam();

  const [event, setEvent] = useState<Event | null>(null);
  const [children, setChildren] = useState<{ player_id: string; players: { id: string; name: string; number: number | null } }[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 保護者自身の出欠（ローカルstate）
  const [myLocalStatus, setMyLocalStatus] = useState<UIAttendanceStatus | null>(null);
  // 保護者自身のコメント（保護者自身の行の note）
  const [myNote, setMyNote] = useState("");
  const [myCanHelpSetup, setMyCanHelpSetup] = useState(false);
  // 保護者の役割チェック（試合系イベントで「参加」のときだけ選択可）
  const [myCanScore, setMyCanScore] = useState(false);
  const [myCanFirstAid, setMyCanFirstAid] = useState(false);
  const [myCanPitchCount, setMyCanPitchCount] = useState(false);
  // 審判役割チェック（練習試合でのみ選択可）
  const [myCanPlateUmpire, setMyCanPlateUmpire] = useState(false);
  const [myCanBaseUmpire, setMyCanBaseUmpire] = useState(false);

  // 子供の出欠（ローカルstate）
  const [childLocalStatuses, setChildLocalStatuses] = useState<Record<string, UIAttendanceStatus | null>>({});
  // 子供ごとの回答済みフラグ（別の保護者による回答も含む）
  const [childAnswered, setChildAnswered] = useState<Record<string, boolean>>({});
  // 子供ごとのコメント（その選手の行の note。別の保護者が入力した分も復元する）
  const [childNotes, setChildNotes] = useState<Record<string, string>>({});

  // 送信状態
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("ログインが必要です");
      setUserId(user.id);

      const [eventData, attendanceData] = await Promise.all([
        getEvent(eventId),
        getAttendances(eventId),
      ]);

      setEvent(eventData);

      let childData: typeof children = [];
      if (currentTeam) {
        childData = await getMyChildren(user.id, currentTeam.id) as typeof children;
        setChildren(childData);
      }

      // 保護者自身の既存出欠情報を復元
      const myAttendance = (attendanceData as AttendanceRow[]).find(
        (a) => a.user_id === user.id && !a.player_id
      );
      if (myAttendance) {
        setMyLocalStatus(toUiStatus(myAttendance.status));
        setMyNote(myAttendance.note || "");
        setMyCanHelpSetup(myAttendance.can_help_setup || false);
        setMyCanScore(myAttendance.can_score || false);
        setMyCanFirstAid(myAttendance.can_first_aid || false);
        setMyCanPitchCount(myAttendance.can_pitch_count || false);
        setMyCanPlateUmpire(myAttendance.can_plate_umpire || false);
        setMyCanBaseUmpire(myAttendance.can_base_umpire || false);
      } else {
        setMyLocalStatus(null);
      }

      // 子供の既存出欠情報を復元（他の保護者が回答した分もプリフィルする）
      if (childData.length > 0) {
        const statuses: Record<string, UIAttendanceStatus | null> = {};
        const answered: Record<string, boolean> = {};
        const notes: Record<string, string> = {};
        for (const child of childData) {
          if (!child.players) continue;
          const att = (attendanceData as AttendanceRow[]).find(
            (a) => a.player_id === child.players.id
          );
          statuses[child.players.id] = att ? toUiStatus(att.status) : null;
          answered[child.players.id] = att != null;
          notes[child.players.id] = att?.note || "";
        }
        setChildLocalStatuses(statuses);
        setChildAnswered(answered);
        setChildNotes(notes);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [eventId, currentTeam]);

  useEffect(() => {
    if (!teamLoading) {
      fetchData();
    }
  }, [teamLoading, fetchData]);

  // 回答が1つでも選択されているかチェック
  const hasAnySelection = myLocalStatus !== null || Object.values(childLocalStatuses).some((s) => s !== null);

  // 準備手伝いトグルは試合系イベント（練習試合・公式戦）のみ表示
  const isSetupEvent = event != null && isRoleEvent(event.event_type);
  // 出欠を「参加」にしたときのみ操作可能（不参加・未回答時はグレーアウト）
  const canToggleSetup = myLocalStatus === "attending";
  // 練習試合は審判もチーム内で分担するため、役割の選択肢をイベント種別で出し分ける
  const showUmpireRoles = event != null && usesUmpireRoles(event.event_type);
  const showSupportRoles = event != null && usesSupportRoles(event.event_type);
  // 準備手伝いと役割チェックのチェックボックス（表示順）
  const roleOptions: Array<{
    key: string;
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
  }> = [
    { key: "setup", label: "🙋 準備、荷物の運搬可能", checked: myCanHelpSetup, onChange: setMyCanHelpSetup },
    { key: "score", label: "📋 スコアラー", checked: myCanScore, onChange: setMyCanScore },
    ...(showUmpireRoles
      ? [
          { key: "plate_umpire", label: "⚖️ 球審", checked: myCanPlateUmpire, onChange: setMyCanPlateUmpire },
          { key: "base_umpire", label: "🏁 塁審", checked: myCanBaseUmpire, onChange: setMyCanBaseUmpire },
        ]
      : []),
    ...(showSupportRoles
      ? [
          { key: "first_aid", label: "🏥 救護係", checked: myCanFirstAid, onChange: setMyCanFirstAid },
          { key: "pitch_count", label: "🔢 投球数カウント", checked: myCanPitchCount, onChange: setMyCanPitchCount },
        ]
      : []),
  ];

  // まとめて回答を登録
  const handleSubmitAll = async () => {
    if (!userId || !currentTeam) return;
    // 役割フラグを true にできる条件（「参加」かつ役割UIを表示している種別のときだけ）
    const canSetRoles = myLocalStatus === "attending" && isSetupEvent;
    setIsSubmitting(true);
    try {
      const promises: Promise<unknown>[] = [];

      // 保護者自身の出欠
      if (myLocalStatus) {
        promises.push(
          upsertUserAttendance({
            event_id: eventId,
            team_id: currentTeam.id,
            user_id: userId,
            status: STATUS_MAP_TO_DB[myLocalStatus],
            // 保護者自身のコメント（空にしたら保存済みのコメントを消す）
            note: toAttendanceNote(myNote),
            // 参加以外に変えた場合は手伝い・役割フラグを落とす（集計の不整合防止）
            // 併せて、イベント種別で表示していない役割も必ず false にする
            can_help_setup: canSetRoles && myCanHelpSetup,
            can_score: canSetRoles && myCanScore,
            can_first_aid: canSetRoles && showSupportRoles && myCanFirstAid,
            can_pitch_count: canSetRoles && showSupportRoles && myCanPitchCount,
            can_plate_umpire: canSetRoles && showUmpireRoles && myCanPlateUmpire,
            can_base_umpire: canSetRoles && showUmpireRoles && myCanBaseUmpire,
          })
        );
      }

      // 子供の出欠
      for (const [playerId, status] of Object.entries(childLocalStatuses) as [string, UIAttendanceStatus | null][]) {
        if (status) {
          promises.push(
            upsertPlayerAttendance({
              event_id: eventId,
              team_id: currentTeam.id,
              player_id: playerId,
              status: STATUS_MAP_TO_DB[status],
              // 選手のコメント（空にしたら保存済みのコメントを消す）
              note: toAttendanceNote(childNotes[playerId]),
              responded_by: userId,
            })
          );
        }
      }

      await Promise.all(promises);
      // 再取得・メッセージ表示による再レンダリング（ちらつき）を避け、即座にイベント詳細へ戻る
      // （更新後の出欠状況は遷移先で確認できる）
      router.push(`/calendar/${eventId}`);
    } catch (err) {
      alert(getErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || teamLoading) {
    return <Loading text="出欠情報を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  if (!event) {
    return <ErrorDisplay title="イベントが見つかりません" message="指定されたイベントは存在しません。" />;
  }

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

      <h1 className="text-lg font-bold text-gray-900">出欠回答</h1>

      {/* 出欠回答フォーム */}
      <Card>
        <CardContent className="space-y-5 pt-4">
          {/* 保護者自身の出欠 */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-900">保護者の出欠回答</h3>
            <div className="flex gap-2">
              {(["attending", "absent", "undecided"] as const).map((status) => (
                <Button
                  key={status}
                  variant={myLocalStatus === status ? "default" : "outline"}
                  className={cn(
                    "flex-1",
                    myLocalStatus === status && status === "attending" && "bg-green-600 hover:bg-green-700",
                    myLocalStatus === status && status === "absent" && "bg-red-600 hover:bg-red-700",
                    myLocalStatus === status && status === "undecided" && "bg-yellow-500 hover:bg-yellow-600"
                  )}
                  onClick={() => setMyLocalStatus(status)}
                >
                  {STATUS_CONFIG[status].label}
                </Button>
              ))}
            </div>

            {/* 準備手伝い・役割チェック（練習試合・公式戦のみ） */}
            {isSetupEvent && (
              <div className="space-y-1 rounded-lg bg-gray-50 p-3">
                {roleOptions.map((opt) => (
                  <label
                    key={opt.key}
                    className={cn(
                      "flex min-h-[32px] items-center gap-2 text-sm",
                      canToggleSetup ? "text-gray-700" : "text-gray-400"
                    )}
                  >
                    <input
                      type="checkbox"
                      className="rounded border-gray-300"
                      checked={opt.checked}
                      onChange={(e) => opt.onChange(e.target.checked)}
                      disabled={!canToggleSetup}
                    />
                    {opt.label}
                  </label>
                ))}
                {!canToggleSetup && (
                  <p className="pl-6 text-xs text-gray-400">
                    出欠を「参加」にすると選択できます
                  </p>
                )}
              </div>
            )}

            <textarea
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder:text-gray-400 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
              rows={2}
              placeholder="保護者のコメント（任意）"
              aria-label="保護者のコメント"
              value={myNote}
              onChange={(e) => setMyNote(e.target.value)}
            />
          </div>

          {/* 子供の出欠登録 */}
          {children.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-gray-900">お子さんの出欠回答</h3>
              {children.map((child) => {
                const player = child.players;
                if (!player) return null;
                const childStatus = childLocalStatuses[player.id] ?? null;
                return (
                  <div key={player.id} className="space-y-2">
                    <p className="text-sm font-medium text-gray-700">
                      {player.name}
                      {player.number != null && (
                        <span className="ml-1 text-xs text-gray-400">（背番号{player.number}）</span>
                      )}
                      {childAnswered[player.id] && (
                        <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700">
                          回答済み
                        </span>
                      )}
                    </p>
                    <div className="flex gap-2">
                      {(["attending", "absent", "undecided"] as const).map((status) => (
                        <Button
                          key={status}
                          variant={childStatus === status ? "default" : "outline"}
                          size="sm"
                          className={cn(
                            "flex-1",
                            childStatus === status && status === "attending" && "bg-green-600 hover:bg-green-700",
                            childStatus === status && status === "absent" && "bg-red-600 hover:bg-red-700",
                            childStatus === status && status === "undecided" && "bg-yellow-500 hover:bg-yellow-600"
                          )}
                          onClick={() =>
                            setChildLocalStatuses((prev) => ({ ...prev, [player.id]: status }))
                          }
                        >
                          {STATUS_CONFIG[status].label}
                        </Button>
                      ))}
                    </div>
                    {/* 選手ごとのコメント（参加者リストの選手のカードに表示） */}
                    <textarea
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder:text-gray-400 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                      rows={2}
                      placeholder={`${player.name}のコメント（任意）`}
                      aria-label={`${player.name}のコメント`}
                      value={childNotes[player.id] ?? ""}
                      onChange={(e) =>
                        setChildNotes((prev) => ({ ...prev, [player.id]: e.target.value }))
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 登録ボタン */}
          <div className="space-y-2">
            <Button
              className="w-full bg-green-600 hover:bg-green-700"
              onClick={handleSubmitAll}
              disabled={isSubmitting || !hasAnySelection}
            >
              {isSubmitting ? "登録中..." : "回答を登録"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
