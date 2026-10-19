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
  getMyChildren,
  getFamilyGuardians,
  insertFamilyAttendance,
  FamilyAttendanceAlreadyAnsweredError,
  upsertPlayerAttendance,
  upsertUserAttendance,
} from "@/lib/supabase/queries/events";
import { getEventDetail, invalidateEventDetail } from "@/lib/supabase/queries/event-detail";
import { getAuthUser } from "@/lib/supabase/my-data";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  isRoleEvent,
  isTentative,
  usesSupportRoles,
  usesUmpireRoles,
} from "@/lib/utils/event-types";
import { isAttendingStatus } from "@/lib/utils/attendance-status";
import { toAttendanceNote } from "@/lib/utils/attendance-note";
import type { FamilyGuardian } from "@/lib/utils/family-guardians";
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

/** 家族（同じ選手に紐づく他の保護者）ごとの回答（ローカルstate） */
interface FamilyAnswer {
  status: UIAttendanceStatus | null;
  note: string;
  canHelpSetup: boolean;
  canScore: boolean;
  canFirstAid: boolean;
  canPitchCount: boolean;
  /** 家族本人の行が既にある（回答済みは代理入力不可・読み取り専用） */
  answered: boolean;
}

type FamilyRoleKey = "canHelpSetup" | "canScore" | "canFirstAid" | "canPitchCount";

interface RoleOption {
  key: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const COMMENT_TEXTAREA_CLASS =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder:text-gray-400 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20 disabled:bg-gray-50 disabled:text-gray-500";

/** 参加・欠席・未定の選択ボタン */
function StatusButtons({
  value,
  onChange,
  size,
  disabled = false,
}: {
  value: UIAttendanceStatus | null;
  onChange: (status: UIAttendanceStatus) => void;
  size?: "sm";
  disabled?: boolean;
}) {
  return (
    <div className="flex gap-2">
      {(["attending", "absent", "undecided"] as const).map((status) => (
        <Button
          key={status}
          variant={value === status ? "default" : "outline"}
          size={size}
          className={cn(
            "flex-1",
            value === status && status === "attending" && "bg-green-600 hover:bg-green-700",
            value === status && status === "absent" && "bg-red-600 hover:bg-red-700",
            value === status && status === "undecided" && "bg-yellow-500 hover:bg-yellow-600"
          )}
          onClick={() => onChange(status)}
          disabled={disabled}
        >
          {STATUS_CONFIG[status].label}
        </Button>
      ))}
    </div>
  );
}

/** 準備手伝い・役割チェック（練習試合・公式戦のみ表示。「参加」のときだけ操作可） */
function RoleCheckboxes({
  options,
  enabled,
  hint = "出欠を「参加」にすると選択できます",
}: {
  options: RoleOption[];
  enabled: boolean;
  /** 操作できないときの案内（null なら表示しない） */
  hint?: string | null;
}) {
  return (
    <div className="space-y-1 rounded-lg bg-gray-50 p-3">
      {options.map((opt) => (
        <label
          key={opt.key}
          className={cn(
            "flex min-h-[32px] items-center gap-2 text-sm",
            enabled ? "text-gray-700" : "text-gray-400"
          )}
        >
          <input
            type="checkbox"
            className="rounded border-gray-300"
            checked={opt.checked}
            onChange={(e) => opt.onChange(e.target.checked)}
            disabled={!enabled}
          />
          {opt.label}
        </label>
      ))}
      {!enabled && hint && <p className="pl-6 text-xs text-gray-400">{hint}</p>}
    </div>
  );
}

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

  // 家族（同じ選手に紐づく他の保護者）と、家族ごとの回答（ローカルstate）
  const [familyGuardians, setFamilyGuardians] = useState<FamilyGuardian[]>([]);
  const [familyAnswers, setFamilyAnswers] = useState<Record<string, FamilyAnswer>>({});

  // 送信状態
  const [isSubmitting, setIsSubmitting] = useState(false);

  // reuse: 予定詳細から移動してきたときは、予定詳細で取得した結果を使う（再読み込み・登録後は取り直す）
  const fetchData = useCallback(async (reuse = false) => {
    setIsLoading(true);
    setError(null);
    try {
      const user = await getAuthUser();
      if (!user) throw new Error("ログインが必要です");
      setUserId(user.id);

      // 予定と出欠の全行を 1 回の取得で受け取る（get_event_detail）
      const detail = await getEventDetail(eventId, { reuse, includeDayOffAttendance: true });
      const attendanceData: AttendanceRow[] = detail.attendance?.rows ?? [];

      setEvent(detail.event);

      let childData: typeof children = [];
      let familyData: FamilyGuardian[] = [];
      if (currentTeam) {
        const [childResult, familyResult] = await Promise.all([
          getMyChildren(user.id, currentTeam.id),
          // 家族一覧の取得に失敗しても本人・子供の出欠は回答できるよう、家族なしとして続ける
          getFamilyGuardians(user.id, currentTeam.id).catch((): FamilyGuardian[] => []),
        ]);
        childData = childResult as typeof children;
        familyData = familyResult;
        setChildren(childData);
      }
      setFamilyGuardians(familyData);

      // 家族の既存出欠情報を復元（行があれば回答済み＝読み取り専用）
      const answers: Record<string, FamilyAnswer> = {};
      for (const family of familyData) {
        const att = attendanceData.find(
          (a) => a.user_id === family.user_id && !a.player_id
        );
        answers[family.user_id] = {
          status: att ? toUiStatus(att.status) : null,
          note: att?.note || "",
          canHelpSetup: att?.can_help_setup || false,
          canScore: att?.can_score || false,
          canFirstAid: att?.can_first_aid || false,
          canPitchCount: att?.can_pitch_count || false,
          answered: att != null,
        };
      }
      setFamilyAnswers(answers);

      // 保護者自身の既存出欠情報を復元
      const myAttendance = attendanceData.find(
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
          const att = attendanceData.find(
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
      fetchData(true);
    }
  }, [teamLoading, fetchData]);

  // 仮予定は保護者自身の参加可否だけを集める（子供の出欠・準備手伝い・役割チェックは出さず、送信もしない）
  const tentative = event != null && isTentative(event.event_type);

  // 回答が1つでも選択されているかチェック
  const hasAnySelection =
    myLocalStatus !== null ||
    (!tentative && Object.values(childLocalStatuses).some((s) => s !== null)) ||
    Object.values(familyAnswers).some((a) => !a.answered && a.status !== null);

  // 準備手伝いトグルは試合系イベント（練習試合・公式戦）のみ表示
  const isSetupEvent = event != null && isRoleEvent(event.event_type);
  // 出欠を「参加」にしたときのみ操作可能（不参加・未回答時はグレーアウト）
  const canToggleSetup = myLocalStatus === "attending";
  // 練習試合は審判もチーム内で分担するため、役割の選択肢をイベント種別で出し分ける
  const showUmpireRoles = event != null && usesUmpireRoles(event.event_type);
  const showSupportRoles = event != null && usesSupportRoles(event.event_type);
  // 準備手伝いと役割チェックのチェックボックス（表示順）
  const roleOptions: RoleOption[] = [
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

  // 家族1人分の回答を部分更新する
  const updateFamilyAnswer = (familyUserId: string, patch: Partial<FamilyAnswer>) => {
    setFamilyAnswers((prev) => {
      const current = prev[familyUserId];
      if (!current || current.answered) return prev;
      return { ...prev, [familyUserId]: { ...current, ...patch } };
    });
  };

  // 家族分の準備手伝い・役割チェック（本人分と同じ表示条件。審判役割は対象外）
  const familyRoleOptions = (familyUserId: string, answer: FamilyAnswer): RoleOption[] => {
    const option = (key: FamilyRoleKey, label: string): RoleOption => ({
      key,
      label,
      checked: answer[key],
      onChange: (checked) => updateFamilyAnswer(familyUserId, { [key]: checked }),
    });
    return [
      option("canHelpSetup", "🙋 準備、荷物の運搬可能"),
      option("canScore", "📋 スコアラー"),
      ...(showSupportRoles
        ? [option("canFirstAid", "🏥 救護係"), option("canPitchCount", "🔢 投球数カウント")]
        : []),
    ];
  };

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

      // 子供の出欠（仮予定では送信しない）
      for (const [playerId, status] of Object.entries(childLocalStatuses) as [string, UIAttendanceStatus | null][]) {
        if (status && !tentative) {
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

      // 家族分の出欠（未回答の家族のみ。家族本人の行に INSERT のみで登録する）
      // promises の何番目がどの家族か（成功した家族を回答済みに切り替えるため）
      const familyPromiseIndex = new Map<number, string>();
      for (const family of familyGuardians) {
        const answer = familyAnswers[family.user_id];
        if (!answer || answer.answered || !answer.status) continue;
        // 役割フラグは「参加」かつ役割UIを表示している種別のときだけ true にできる
        const canSetFamilyRoles = answer.status === "attending" && isSetupEvent;
        familyPromiseIndex.set(promises.length, family.user_id);
        promises.push(
          insertFamilyAttendance({
            event_id: eventId,
            team_id: currentTeam.id,
            user_id: family.user_id,
            responded_by: userId,
            status: STATUS_MAP_TO_DB[answer.status],
            note: toAttendanceNote(answer.note) ?? undefined,
            can_help_setup: canSetFamilyRoles && answer.canHelpSetup,
            can_score: canSetFamilyRoles && answer.canScore,
            can_first_aid: canSetFamilyRoles && showSupportRoles && answer.canFirstAid,
            can_pitch_count: canSetFamilyRoles && showSupportRoles && answer.canPitchCount,
          })
        );
      }

      // 一部が失敗しても他の登録の完了を待ってから結果を判定する（再取得が古い状態にならないように）
      const results = await Promise.allSettled(promises);
      // 一部でも登録できていれば出欠が変わっているため、予定詳細・参加者リストでは取り直す
      invalidateEventDetail(eventId);
      const errors = results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => r.reason as unknown);
      if (errors.length === 0) {
        // 再取得・メッセージ表示による再レンダリング（ちらつき）を避け、即座にイベント詳細へ戻る
        // （更新後の出欠状況は遷移先で確認できる）
        router.push(`/calendar/${eventId}`);
        return;
      }

      const alreadyAnsweredIds = errors
        .filter((e): e is FamilyAttendanceAlreadyAnsweredError => e instanceof FamilyAttendanceAlreadyAnsweredError)
        .map((e) => e.userId);
      const otherErrors = errors.filter((e) => !(e instanceof FamilyAttendanceAlreadyAnsweredError));
      if (alreadyAnsweredIds.length === 0) {
        // 登録できた家族分は回答済み（読み取り専用）にする。未回答のまま再送すると
        // 自分が入力した分に「既に回答済み」と誤って案内されるため（本人分などの入力は残す）
        const insertedFamilyIds = results.flatMap((r, i) => {
          const familyUserId = familyPromiseIndex.get(i);
          return r.status === "fulfilled" && familyUserId ? [familyUserId] : [];
        });
        if (insertedFamilyIds.length > 0) {
          setFamilyAnswers((prev) => {
            const next = { ...prev };
            for (const id of insertedFamilyIds) {
              if (next[id]) next[id] = { ...next[id], answered: true };
            }
            return next;
          });
        }
        alert(getErrorMessage(otherErrors[0]));
        return;
      }
      const names = familyGuardians
        .filter((f) => alreadyAnsweredIds.includes(f.user_id))
        .map((f) => `${f.display_name}さん`)
        .join("、");
      const messages = [
        `${names}の出欠は既に回答済みのため登録できませんでした。最新の回答内容を表示します。`,
        ...(otherErrors.length > 0 ? [getErrorMessage(otherErrors[0])] : []),
      ];
      alert(messages.join("\n"));
      // 画面遷移せず、回答済みになった家族の内容を読み取り専用で表示し直す
      await fetchData();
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
    return <ErrorDisplay message={error} onRetry={() => fetchData()} />;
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

      {tentative && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          仮予定です。保護者の方が参加できるかどうかを回答してください（お子さんの出欠は予定が確定してから回答できます）。
        </p>
      )}

      {/* 出欠回答フォーム */}
      <Card>
        <CardContent className="space-y-5 pt-4">
          {/* 保護者自身の出欠 */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-900">保護者の出欠回答</h3>
            <StatusButtons value={myLocalStatus} onChange={setMyLocalStatus} />

            {/* 準備手伝い・役割チェック（練習試合・公式戦のみ） */}
            {isSetupEvent && <RoleCheckboxes options={roleOptions} enabled={canToggleSetup} />}

            <textarea
              className={COMMENT_TEXTAREA_CLASS}
              rows={2}
              placeholder="保護者のコメント（任意）"
              aria-label="保護者のコメント"
              value={myNote}
              onChange={(e) => setMyNote(e.target.value)}
            />
          </div>

          {/* ご家族（同じ選手に紐づく他の保護者）の出欠代理入力。回答済みの家族は読み取り専用 */}
          {familyGuardians.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-gray-900">ご家族の出欠回答</h3>
              {familyGuardians.map((family) => {
                const answer = familyAnswers[family.user_id];
                if (!answer) return null;
                const readOnly = answer.answered;
                return (
                  <div key={family.user_id} className="space-y-2">
                    <p className="text-sm font-medium text-gray-700">
                      {family.display_name}
                      {readOnly && (
                        <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700">
                          回答済み
                        </span>
                      )}
                    </p>
                    <StatusButtons
                      value={answer.status}
                      onChange={(status) => updateFamilyAnswer(family.user_id, { status })}
                      disabled={readOnly}
                    />
                    {isSetupEvent && (
                      <RoleCheckboxes
                        options={familyRoleOptions(family.user_id, answer)}
                        enabled={!readOnly && answer.status === "attending"}
                        hint={readOnly ? null : undefined}
                      />
                    )}
                    <textarea
                      className={COMMENT_TEXTAREA_CLASS}
                      rows={2}
                      placeholder={`${family.display_name}のコメント（任意）`}
                      aria-label={`${family.display_name}のコメント`}
                      value={answer.note}
                      onChange={(e) => updateFamilyAnswer(family.user_id, { note: e.target.value })}
                      disabled={readOnly}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 子供の出欠登録（仮予定では出さない） */}
          {!tentative && children.length > 0 && (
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
                    <StatusButtons
                      value={childStatus}
                      size="sm"
                      onChange={(status) =>
                        setChildLocalStatuses((prev) => ({ ...prev, [player.id]: status }))
                      }
                    />
                    {/* 選手ごとのコメント（参加者リストの選手のカードに表示） */}
                    <textarea
                      className={COMMENT_TEXTAREA_CLASS}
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
