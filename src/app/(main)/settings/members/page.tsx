"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { callApi } from "@/lib/supabase/api-client";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { useIsWideDesktop } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils/cn";
import { DISPLAY_NAME_MAX_LENGTH } from "@/lib/utils/member-profile";
import {
  getPendingMembers,
  approveMember,
  rejectMember,
  getTeamMembers,
  updateMemberRole,
  updateUserDisplayName,
  updateMemberAdminManual,
  deactivateMember,
  countAdmins,
  getMemberChildren,
} from "@/lib/supabase/queries/members";
import {
  getPlayersWithGuardians,
  type PlayerWithGuardians,
} from "@/lib/supabase/queries/players";
import {
  PlayerGuardianLinks,
  MemberChildLinks,
  getPlayerLinkState,
  type MessageHandler,
} from "@/components/features/members/guardian-links";
import {
  canManagePlayersRole,
  getRoleLabel,
  isOfficerRole,
  ROLE_OPTIONS,
} from "@/lib/utils/roles";
import {
  GRADES,
  POSITION_OPTIONS,
  RELATIONSHIP_OPTIONS,
  PLAYER_NAME_MAX_LENGTH,
  PLAYER_NUMBER_MAX,
  PLAYER_NUMBER_MIN,
  SEX_OPTIONS,
  isPlayerSex,
} from "@/lib/utils/player-options";
import { compareMemberDisplayName } from "@/lib/utils/member-sort";
import type { TeamMember } from "@/types";

/**
 * 拒否確認時の説明文を組み立てる。
 * API の実挙動（新規作成選手のみ削除、既存選手・他の保護者に紐づく選手は温存）に
 * 合わせた一般文を常に表示し、対象になる可能性がある選手名がわかれば併記する。
 */
function buildRejectConfirmMessage(children?: { name: string }[]): string {
  const base =
    "この申請で新しく登録された選手のデータは削除されます（元に戻せません）。すでに在籍している選手、他の保護者にも紐づいている選手、記録のある選手は残ります。";
  if (!children || children.length === 0) return base;
  return `${base}\n対象になる可能性がある選手: ${children.map((c) => c.name).join("、")}`;
}

/**
 * メンバー一覧表示用に、そのメンバー（保護者）に紐づく選手一覧のラベルを組み立てる
 *
 * 在籍・退団を問わず全 players を対象にする（退団済み選手への紐づけも
 * アクセス権として現存するため、一覧上で隠さず「退団済み」と明記する）。
 * 承認待ちの参加申請で新規作成された選手（is_active = false だが退団済みではない）
 * は getPlayerLinkState で判別し、「退団済み」ではなく「承認待ち」と明記する。
 */
function buildMemberChildrenLabel(
  member: TeamMember,
  players: PlayerWithGuardians[],
  pendingUserIds: ReadonlySet<string>
): string {
  const children = players.filter((p) =>
    p.user_children.some((uc) => uc.user_id === member.user_id)
  );
  if (children.length === 0) return "未紐づけ";
  return children
    .map((p) => {
      const link = p.user_children.find((uc) => uc.user_id === member.user_id);
      const state = getPlayerLinkState(p, pendingUserIds);
      const stateNote = state === "pending" ? "承認待ち" : state === "retired" ? "退団済み" : null;
      const notes = [link?.relationship, stateNote].filter(
        (v): v is string => !!v
      );
      return notes.length > 0 ? `${p.name}（${notes.join("・")}）` : p.name;
    })
    .join("、");
}

export default function MembersPage() {
  const { currentMembership, isLoading: isTeamLoading } = useCurrentTeam();
  const { canManageMembersPage, canManagePlayers } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  // useEffect の依存配列を currentMembership オブジェクト自体にすると参照が毎回変わり
  // 無限ループしうるため、必要な値をローカル変数に取り出して個別に依存させる
  const currentTeamId = currentMembership?.team.id ?? null;
  const currentPermissionGroup = currentMembership?.permission_group ?? null;
  const currentIsAdmin = currentMembership?.is_admin ?? false;
  // PC（xl以上）でリスト-詳細パターンにする。lg では左カラムがスマホより
  // 狭くなってしまうため、xl 未満は従来どおり行内のインライン編集にする。
  const isWideDesktop = useIsWideDesktop();
  const [pendingMembers, setPendingMembers] = useState<TeamMember[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<
    { text: string; kind: "success" | "error"; persistent: boolean } | null
  >(null);
  const messageTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);
  // 承認・拒否のいずれかの処理中のメンバーID（両方で共用する）
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const confirmRejectButtonRef = useRef<HTMLButtonElement | null>(null);
  // 拒否トリガーボタンの参照（確認解除時にフォーカスを戻すため、メンバーごとに保持）
  const rejectTriggerButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevConfirmRejectIdRef = useRef<string | null>(null);
  // 承認待ちメンバーの子供情報
  const [pendingChildren, setPendingChildren] = useState<
    Record<string, { name: string; number?: number }[]>
  >({});
  // 選手（子供）管理
  const [players, setPlayers] = useState<PlayerWithGuardians[]>([]);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [confirmDeletePlayerId, setConfirmDeletePlayerId] = useState<string | null>(null);
  // 退団済み選手に残った紐づけの最後の1件を解除して、その選手のカード（見出しごと）が
  // 丸ごと消えた場合のフォーカス移動先。PlayerGuardianLinks 内部の見出しは自身の
  // アンマウントとともに消えるため、ここ（ページ側）で生存する見出しへ退避させる。
  const retiredSectionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const playerListHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const prevRetiredWithLinksCountRef = useRef(0);
  // 詳細ペインの見出し（編集を開いた時のフォーカス移動先）
  const paneHeadingRef = useRef<HTMLSpanElement | null>(null);
  // 「編集」「+ 選手を追加」トリガーボタンの参照。編集を閉じた時にフォーカスを
  // 戻すため、キー（member-${id} / player-${id} / add-player）ごとに保持する。
  const editTriggerButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevEditorKeyRef = useRef<string | null>(null);
  // 承認待ちメンバーの user_id 集合。players.is_active = false が「退団済み」なのか
  // 「承認待ちの申請で新規作成された選手」なのかを判別するために guardian-links 側へ渡す
  const pendingUserIds = useMemo(
    () => new Set(pendingMembers.map((m) => m.user_id)),
    [pendingMembers]
  );
  // 在籍メンバー一覧の表示順（表示名順）。取得側（getTeamMembers）は会計画面とも
  // 共用しているため、並べ替えはこの画面の一覧表示に限定する。
  // members は created_at 順のまま保持し、安定ソートで同名時はその順を保つ。
  const sortedMembers = useMemo(
    () =>
      [...members].sort((a, b) =>
        compareMemberDisplayName(a.users?.display_name, b.users?.display_name)
      ),
    [members]
  );

  const loadDataRef = useRef(async (tId: string, canSeePlayers: boolean) => {
    try {
      const [pending, active, teamPlayers] = await Promise.all([
        getPendingMembers(tId),
        getTeamMembers(tId),
        canSeePlayers ? getPlayersWithGuardians(tId) : Promise.resolve([]),
      ]);

      setPendingMembers(pending);
      setMembers(active);
      setPlayers(teamPlayers);

      // 承認待ちメンバーの子供情報を取得（メンバーごとに並列取得する）
      const childrenEntries = await Promise.all(
        pending.map(async (pm) => {
          const children = await getMemberChildren(pm.user_id, tId);
          return [pm.id, children] as const;
        })
      );
      const childrenMap: Record<string, { name: string; number?: number }[]> =
        {};
      for (const [memberId, children] of childrenEntries) {
        if (children) {
          childrenMap[memberId] = children.map(
            (c: { players: { name: string; number?: number } }) => ({
              name: c.players?.name || "",
              number: c.players?.number,
            })
          );
        }
      }
      setPendingChildren(childrenMap);

      // 初回ロード後に reloadAll/reloadPlayers 経由の再取得が成功した場合、
      // 以前のロード失敗によるエラー画面のまま復帰不能にならないよう解除する
      setError(null);
      setIsLoading(false);
    } catch {
      setError("データの取得に失敗しました");
      setIsLoading(false);
    }
  });

  useEffect(() => {
    if (isTeamLoading) return;
    if (!currentTeamId) {
      setError("チームに所属していません");
      setIsLoading(false);
      return;
    }
    loadDataRef.current(
      currentTeamId,
      canManagePlayersRole(currentPermissionGroup, currentIsAdmin)
    );
  }, [isTeamLoading, currentTeamId, currentPermissionGroup, currentIsAdmin]);

  /** メンバー・選手・承認待ちを全て再取得する */
  const reloadAll = () => {
    if (!currentTeamId) return;
    loadDataRef.current(currentTeamId, canManagePlayers());
  };

  /**
   * 選手一覧（保護者紐づけ含む）だけを再取得する
   *
   * 続柄変更・解除・追加のような紐づけ変更後は、承認待ち一覧やメンバー一覧まで
   * 再取得する必要はないため、selectors 側の負荷を抑えるために選手データのみ更新する。
   * reloadAll と同じ不変条件として、選手管理権限がないメンバー（例: 役割保存に失敗した
   * president/vice_president）が誤って呼び出しても選手データの取得を行わないようにする。
   * メッセージ表示は呼び出し側（reloadPlayersAndNotify）に委ね、ここでは成否のみ返す
   * （元のメッセージを上書きしないようにするため）。
   */
  const reloadPlayers = async (): Promise<boolean> => {
    if (!currentTeamId || !canManagePlayers()) return false;
    try {
      setPlayers(await getPlayersWithGuardians(currentTeamId));
      return true;
    } catch {
      return false;
    }
  };

  /**
   * 選手一覧を再取得し、結果に応じたメッセージを表示する。
   *
   * 再取得に失敗した場合、元のメッセージ（成功文言・エラー文言のいずれでも）を
   * 上書きせず末尾に追記する。上書きすると、例えば紐づけ解除自体は成功したのに
   * 再読込失敗の汎用メッセージだけが表示され、操作結果が利用者に伝わらなくなるため。
   */
  const reloadPlayersAndNotify = async (message: string, kind: "success" | "error") => {
    const reloaded = await reloadPlayers();
    if (reloaded) {
      showMessage(message, kind);
    } else {
      showMessage(`${message}（選手一覧の再読込にも失敗しました）`, "error");
    }
  };

  /**
   * 選手データに依存するフォーム（選手登録・編集、メンバー編集内の紐づけ操作）の
   * エラー表示。紐づけ変更の失敗（例: 別の管理者が直前に解除した紐づけへの404）で
   * players state が古いままになっている可能性があるため、エラー表示と同時に
   * 選手一覧を再取得して自己修復する。
   */
  const handlePlayersRelatedFormError = (msg: string) => {
    // 呼び出し側（guardian-links.tsx）は await onError(...) で完了を待つため、
    // void で切り離さず Promise をそのまま返す
    return reloadPlayersAndNotify(msg, "error");
  };

  // 拒否の確認状態に入ったら「拒否を確定」ボタンへフォーカスを移し、
  // 確認状態が解除されたら直前の対象メンバーの「拒否」トリガーボタンへ戻す
  // （キーボード操作でのフォーカス喪失防止。行が既に消えている場合は何もしない）
  useEffect(() => {
    if (confirmRejectId) {
      confirmRejectButtonRef.current?.focus();
    } else if (prevConfirmRejectIdRef.current) {
      rejectTriggerButtonsRef.current.get(prevConfirmRejectIdRef.current)?.focus();
    }
    prevConfirmRejectIdRef.current = confirmRejectId;
  }, [confirmRejectId]);

  // アンマウント時に自動消去タイマーが残らないようにする
  useEffect(() => {
    return () => {
      if (messageTimeoutRef.current) clearTimeout(messageTimeoutRef.current);
    };
  }, []);

  const showMessage = (
    text: string,
    kind: "success" | "error" = "success",
    options?: { persistent?: boolean; durationMs?: number }
  ) => {
    if (messageTimeoutRef.current) {
      clearTimeout(messageTimeoutRef.current);
      messageTimeoutRef.current = null;
    }
    // エラーは常に持続表示にする（利用者が気づく前に自動で消えないように）
    const persistent = kind === "error" || options?.persistent === true;
    setActionMessage({ text, kind, persistent });
    if (!persistent) {
      const durationMs = options?.durationMs ?? 2000;
      messageTimeoutRef.current = setTimeout(() => {
        setActionMessage(null);
        messageTimeoutRef.current = null;
      }, durationMs);
    }
  };

  const dismissMessage = () => {
    if (messageTimeoutRef.current) {
      clearTimeout(messageTimeoutRef.current);
      messageTimeoutRef.current = null;
    }
    setActionMessage(null);
  };

  const handleApprove = async (memberId: string) => {
    if (!currentTeamId || busyMemberId) return;
    setBusyMemberId(memberId);
    try {
      const { activatedPlayers, playersActivationFailed } = await approveMember(
        currentTeamId,
        memberId
      );
      if (playersActivationFailed) {
        showMessage(
          "承認しましたが、選手の有効化に失敗しました。監督またはチーム管理者に選手一覧の確認を依頼してください。",
          "error",
          { persistent: true }
        );
      } else {
        showMessage(
          activatedPlayers > 0
            ? `承認しました（選手 ${activatedPlayers} 名を有効化しました）`
            : "承認しました"
        );
      }
      reloadAll();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "承認に失敗しました", "error");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleReject = async (memberId: string) => {
    if (!currentTeamId || busyMemberId) return;
    setBusyMemberId(memberId);
    try {
      const { deletedPlayers, keptPlayers, orphanedPlayers, failedPlayers, cleanupFailed } =
        await rejectMember(currentTeamId, memberId);
      if (cleanupFailed) {
        showMessage(
          "申請は取り消しましたが、保護者と選手の紐づけの整理に失敗しました。監督またはチーム管理者に確認を依頼してください。",
          "error"
        );
      } else if (failedPlayers > 0) {
        showMessage(
          `拒否しましたが、選手 ${failedPlayers} 名のデータ削除に失敗しました。監督またはチーム管理者に選手一覧の確認を依頼してください。`,
          "error"
        );
      } else {
        const lines = [
          deletedPlayers > 0
            ? `拒否しました。申請時に登録された選手 ${deletedPlayers} 名のデータを削除しました。`
            : "拒否しました。",
        ];
        if (keptPlayers > 0) {
          lines.push(
            `${keptPlayers} 名の選手データは残しました（他の保護者に紐づく・既存・記録ありのため）。`
          );
        }
        if (orphanedPlayers > 0) {
          lines.push(
            `保護者のいない選手が ${orphanedPlayers} 名います。監督またはチーム管理者に選手一覧の確認を依頼してください。`
          );
        }
        showMessage(
          lines.join("\n"),
          "success",
          orphanedPlayers > 0 || keptPlayers > 0 ? { persistent: true } : undefined
        );
      }
      setConfirmRejectId(null);
      reloadAll();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "拒否に失敗しました", "error");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleDeactivate = async (memberId: string) => {
    if (!currentTeamId) return;
    try {
      await deactivateMember(currentTeamId, memberId);
      showMessage("退会処理が完了しました");
      setConfirmDeleteId(null);
      reloadAll();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "退会処理に失敗しました", "error");
    }
  };

  const handleToggleAdminManual = async (member: TeamMember) => {
    if (!currentTeamId) return;
    // 役員は自動付与のため個別に解除できない（ボタンも出さない）
    if (isOfficerRole(member.permission_group)) return;
    const next = !member.is_admin_manual;

    try {
      // 解除する場合、最後の1人かチェック（DB トリガでも拒否されるが、事前に分かりやすく通知する）
      if (!next) {
        const adminCount = await countAdmins(currentTeamId);
        if (adminCount <= 1) {
          showMessage("チーム管理者は最低1名必要です", "error");
          return;
        }
      }
      await updateMemberAdminManual(member.id, next);
      showMessage(next ? "チーム管理者に設定しました" : "チーム管理者を解除しました");
      reloadAll();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "更新に失敗しました", "error");
    }
  };

  const handleDeletePlayer = async (playerId: string) => {
    if (!currentTeamId) return;
    try {
      await callApi(
        "/api/teams/players",
        "DELETE",
        { teamId: currentTeamId, playerId },
        "退団処理に失敗しました"
      );
      showMessage("退団処理が完了しました");
      setConfirmDeletePlayerId(null);
      reloadAll();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "退団処理に失敗しました", "error");
    }
  };

  // 選手一覧カード（件数・一覧・新規登録/編集フォーム）は在籍中の選手のみ対象にする。
  // players state 自体は退団済みも含む（メンバー一覧の「紐づけ選手」表示・下記の
  // retiredWithLinks で必要なため）。
  const activePlayers = players.filter((p) => p.is_active);
  // 退団済みだが保護者との紐づけ（＝アクセス権）が残っている選手。
  // メンバー一覧の入口は在籍メンバーのみのため、退会済み保護者×退団済み選手の
  // 組み合わせはこのサブセクションでしか解除できない。承認待ちの参加申請で
  // 新規作成された選手（is_active = false だが退団済みではない）は
  // getPlayerLinkState で除外する（承認・拒否は上部の「承認待ち」で行う）。
  const retiredWithLinks = players.filter(
    (p) => getPlayerLinkState(p, pendingUserIds) === "retired" && p.user_children.length > 0
  );

  // retiredWithLinks の件数が減った（＝どこかの退団済み選手カードの紐づけが
  // 全て解除されカードごと消えた）かつフォーカスが body に落ちている場合、
  // 生存する見出し（退団済みサブセクション見出し。それも消えていれば選手一覧見出し）
  // へフォーカスを退避させる。カード内で行だけが消えた通常のケースは
  // PlayerGuardianLinks 自身の useRowConfirmFocus が処理するため、ここでは
  // フォーカスが本当に見失われた場合のみ介入する。
  useEffect(() => {
    const prevCount = prevRetiredWithLinksCountRef.current;
    prevRetiredWithLinksCountRef.current = retiredWithLinks.length;
    if (retiredWithLinks.length < prevCount && document.activeElement === document.body) {
      (retiredSectionHeadingRef.current ?? playerListHeadingRef.current)?.focus();
    }
  }, [retiredWithLinks.length]);

  // 開いている編集対象を一意に表すキー（フォーカス制御に使う）
  const activeEditorKey = editingId
    ? `member-${editingId}`
    : editingPlayerId
      ? `player-${editingPlayerId}`
      : showAddPlayer
        ? "add-player"
        : null;

  /** 「編集」「+ 選手を追加」ボタンの参照をキーごとに保持する ref コールバック */
  const setEditTriggerRef =
    (key: string) => (el: HTMLButtonElement | null) => {
      if (el) {
        editTriggerButtonsRef.current.set(key, el);
      } else {
        editTriggerButtonsRef.current.delete(key);
      }
    };

  // 編集を開いた（切り替えた）時は詳細ペインの見出しへ、閉じた時は元のトリガー
  // ボタンへフォーカスを移す。トリガーが消えている場合のみ選手一覧見出しへ退避。
  useEffect(() => {
    const prevKey = prevEditorKeyRef.current;
    prevEditorKeyRef.current = activeEditorKey;
    if (prevKey === activeEditorKey) return;
    if (activeEditorKey) {
      // インライン編集（xl未満）はフォームが行内に現れるため介入しない
      if (isWideDesktop) paneHeadingRef.current?.focus();
      return;
    }
    if (!prevKey) return;
    const trigger = editTriggerButtonsRef.current.get(prevKey);
    if (trigger) {
      trigger.focus();
    } else if (document.activeElement === document.body) {
      playerListHeadingRef.current?.focus();
    }
  }, [activeEditorKey, isWideDesktop]);

  // 編集対象は排他にする（メンバー編集・選手編集・選手追加のいずれか1つのみ開く）。
  // モバイルでも常に排他だが、同時に2つ開くユースケースがないため問題ない。
  const openMemberEdit = (id: string) => {
    setEditingId(id);
    setEditingPlayerId(null);
    setShowAddPlayer(false);
  };
  const openPlayerEdit = (id: string) => {
    setEditingPlayerId(id);
    setEditingId(null);
    setShowAddPlayer(false);
  };
  const openAddPlayer = () => {
    setShowAddPlayer(true);
    setEditingId(null);
    setEditingPlayerId(null);
  };
  const closeEditors = () => {
    setEditingId(null);
    setEditingPlayerId(null);
    setShowAddPlayer(false);
  };

  // PC（lg以上）の詳細ペインに表示する編集対象（該当が消えていれば null 扱い）
  const editingMember = members.find((m) => m.id === editingId) ?? null;
  const editingPlayer = activePlayers.find((p) => p.id === editingPlayerId) ?? null;
  const paneTitle = editingMember
    ? "メンバーを編集"
    : editingPlayer
      ? "選手情報を編集"
      : showAddPlayer
        ? "選手を追加"
        : "編集";

  // インライン（モバイル）・詳細ペイン（PC）の両方から呼べるようフォーム描画を共通化する
  const renderMemberEditForm = (member: TeamMember) => (
    <MemberEditForm
      member={member}
      teamId={currentTeamId}
      players={players}
      pendingUserIds={pendingUserIds}
      showChildLinks={canManagePlayers()}
      onClose={closeEditors}
      onSave={() => {
        closeEditors();
        showMessage("保存しました");
        reloadAll();
      }}
      onError={(msg) => showMessage(msg, "error")}
      onLinksChanged={(message) => reloadPlayersAndNotify(message, "success")}
      onLinksError={handlePlayersRelatedFormError}
    />
  );

  const renderPlayerForm = (
    teamId: string,
    player?: PlayerWithGuardians,
    // 詳細ペインではペイン見出しと重複するため、フォーム内の見出しを隠す
    hideHeading?: boolean
  ) => {
    if (player) {
      return (
        <PlayerForm
          teamId={teamId}
          player={player}
          hideHeading={hideHeading}
          members={members}
          pendingUserIds={pendingUserIds}
          onClose={closeEditors}
          onSaved={() => {
            closeEditors();
            showMessage("保存しました");
            reloadAll();
          }}
          onLinksChanged={(message) => reloadPlayersAndNotify(message, "success")}
          onLinksError={handlePlayersRelatedFormError}
          onError={(msg) => showMessage(msg, "error")}
        />
      );
    }
    return (
      <PlayerForm
        teamId={teamId}
        hideHeading={hideHeading}
        members={members}
        pendingUserIds={pendingUserIds}
        onClose={closeEditors}
        onSaved={() => {
          closeEditors();
          showMessage("選手を登録しました");
          reloadAll();
        }}
        onError={(msg) => showMessage(msg, "error")}
      />
    );
  };

  if (isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;
  if (!canManageMembersPage()) return <ErrorDisplay message="権限がありません" />;

  return (
    <div className="flex flex-col min-w-0">
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link href="/settings" className="text-gray-400">
          <svg
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 19.5 8.25 12l7.5-7.5"
            />
          </svg>
        </Link>
        <h2 className="text-base font-bold text-gray-900">メンバー管理</h2>
      </div>

      {actionMessage && (
        <div
          role={actionMessage.kind === "error" ? "alert" : "status"}
          className={`mx-4 mt-4 flex items-start gap-2 rounded-lg p-3 text-sm lg:mx-6 ${
            actionMessage.kind === "error"
              ? "bg-red-50 text-red-800"
              : "bg-green-50 text-green-800"
          }`}
        >
          <span aria-hidden="true">
            {actionMessage.kind === "error" ? "⚠" : "✓"}
          </span>
          <p className="flex-1 whitespace-pre-line">
            {actionMessage.kind === "error"
              ? `エラー: ${actionMessage.text}`
              : actionMessage.text}
          </p>
          <button
            type="button"
            onClick={dismissMessage}
            aria-label="メッセージを閉じる"
            className="min-h-[44px] shrink-0 px-2 text-xs font-medium underline"
          >
            閉じる
          </button>
        </div>
      )}

      <div className="p-3 sm:p-4 max-w-2xl w-full mx-auto lg:max-w-3xl lg:p-6 xl:max-w-none xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:items-start xl:gap-6">
      <div className="space-y-4">
        {/* 参加承認待ち */}
        {pendingMembers.length > 0 && (
          <Card className="border-l-4 border-l-orange-400">
            <CardHeader>
              <CardTitle>承認待ち（{pendingMembers.length}件）</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {pendingMembers.map((pending) => (
                  <div
                    key={pending.id}
                    className="rounded-lg border border-gray-100 p-3"
                  >
                    <div className="flex flex-col gap-2">
                      <div>
                        <p className="text-sm font-medium text-gray-900">
                          {pending.users?.display_name || "不明"}
                        </p>
                        <p className="text-xs text-gray-400">
                          申請日:{" "}
                          {new Date(pending.created_at).toLocaleDateString(
                            "ja-JP"
                          )}
                        </p>
                        {pendingChildren[pending.id]?.map((child, i) => (
                          <p key={i} className="text-xs text-gray-500">
                            選手: {child.name}
                            {child.number != null && ` (#${child.number})`}
                          </p>
                        ))}
                      </div>
                      {confirmRejectId === pending.id && (
                        <p
                          id={`reject-desc-${pending.id}`}
                          className="whitespace-pre-line rounded bg-red-50 p-2 text-sm text-red-700"
                        >
                          {buildRejectConfirmMessage(pendingChildren[pending.id])}
                        </p>
                      )}
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
                          onClick={() => handleApprove(pending.id)}
                          disabled={confirmRejectId === pending.id || busyMemberId !== null}
                          aria-busy={busyMemberId === pending.id}
                        >
                          {busyMemberId === pending.id ? "処理中" : "承認"}
                        </Button>
                        {confirmRejectId === pending.id ? (
                          <div className="flex gap-1 flex-1 sm:flex-none">
                            <Button
                              ref={confirmRejectButtonRef}
                              size="sm"
                              variant="destructive"
                              className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
                              onClick={() => handleReject(pending.id)}
                              disabled={busyMemberId !== null}
                              aria-busy={busyMemberId === pending.id}
                              aria-describedby={`reject-desc-${pending.id}`}
                            >
                              {busyMemberId === pending.id ? "処理中" : "拒否を確定"}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
                              onClick={() => setConfirmRejectId(null)}
                              disabled={busyMemberId !== null}
                            >
                              戻る
                            </Button>
                          </div>
                        ) : (
                          <Button
                            ref={(el) => {
                              if (el) {
                                rejectTriggerButtonsRef.current.set(pending.id, el);
                              } else {
                                rejectTriggerButtonsRef.current.delete(pending.id);
                              }
                            }}
                            size="sm"
                            variant="outline"
                            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
                            onClick={() => setConfirmRejectId(pending.id)}
                            disabled={busyMemberId !== null}
                          >
                            拒否
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* メンバー一覧 */}
        <Card>
          <CardHeader>
            <CardTitle>メンバー一覧（{members.length}名）</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {sortedMembers.map((member) => (
                <div
                  key={member.id}
                  className={cn(
                    "rounded-lg border border-gray-100 p-3",
                    editingId === member.id && isWideDesktop && "ring-2 ring-green-500"
                  )}
                >
                  {editingId === member.id && !isWideDesktop ? (
                    renderMemberEditForm(member)
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-medium text-gray-900">
                          {member.users?.display_name || "不明"}
                        </p>
                        <Badge variant="primary">
                          {getRoleLabel(member.permission_group)}
                        </Badge>
                        {member.is_admin && (
                          <Badge variant="secondary">
                            ⚙チーム管理者
                          </Badge>
                        )}
                      </div>
                      {canManagePlayers() && (
                        <p className="text-xs text-gray-500 break-words">
                          選手: {buildMemberChildrenLabel(member, players, pendingUserIds)}
                        </p>
                      )}
                      <div className="flex gap-1 flex-wrap">
                        {currentIsAdmin &&
                          (isOfficerRole(member.permission_group) ? (
                            <span className="inline-flex items-center min-h-[44px] sm:min-h-0 px-2 text-xs text-gray-500">
                              管理者（役員のため自動）
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] sm:min-h-0"
                              onClick={() => handleToggleAdminManual(member)}
                            >
                              {member.is_admin_manual ? "管理者解除" : "管理者設定"}
                            </Button>
                          ))}
                        <Button
                          ref={setEditTriggerRef(`member-${member.id}`)}
                          size="sm"
                          variant="outline"
                          className="min-h-[44px] sm:min-h-0"
                          onClick={() => openMemberEdit(member.id)}
                          aria-current={
                            isWideDesktop && editingId === member.id ? "true" : undefined
                          }
                        >
                          {isWideDesktop && editingId === member.id
                            ? "編集中"
                            : "編集"}
                        </Button>
                        {confirmDeleteId === member.id ? (
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant="destructive"
                              className="min-h-[44px] sm:min-h-0"
                              onClick={() => handleDeactivate(member.id)}
                            >
                              退会を確定
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] sm:min-h-0"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              戻る
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-[44px] sm:min-h-0"
                            onClick={() => setConfirmDeleteId(member.id)}
                          >
                            退会
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* 選手一覧（director / チーム管理者のみ） */}
        {canManagePlayers() && currentTeamId && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>
                  {/* retiredWithLinks の最後の1件解除でフォーカスが行き場を失った場合の
                      フォールバック先。CardTitle 自体は ref を転送しないため、内側に
                      フォーカス可能な span を置く */}
                  <span
                    ref={playerListHeadingRef}
                    tabIndex={-1}
                    className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
                  >
                    選手一覧（{activePlayers.length}名）
                  </span>
                </CardTitle>
                {!showAddPlayer && (
                  <Button
                    ref={setEditTriggerRef("add-player")}
                    size="sm"
                    className="min-h-[44px] sm:min-h-0"
                    onClick={openAddPlayer}
                  >
                    + 選手を追加
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {showAddPlayer && !isWideDesktop && (
                <div className="mb-3 rounded-lg border border-green-200 bg-green-50/50 p-3">
                  {renderPlayerForm(currentTeamId)}
                </div>
              )}

              {activePlayers.length === 0 && (!showAddPlayer || isWideDesktop) ? (
                <p className="py-4 text-center text-sm text-gray-500">
                  登録されている選手はいません
                </p>
              ) : (
                <div className="space-y-3">
                  {activePlayers.map((player) => (
                    <div
                      key={player.id}
                      className={cn(
                        "rounded-lg border border-gray-100 p-3",
                        editingPlayerId === player.id &&
                          isWideDesktop &&
                          "ring-2 ring-green-500"
                      )}
                    >
                      {editingPlayerId === player.id && !isWideDesktop ? (
                        renderPlayerForm(currentTeamId, player)
                      ) : (
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div>
                              <p className="text-sm font-medium text-gray-900">
                                {player.name}
                              </p>
                              {player.name_kana && (
                                <p className="text-[10px] text-gray-400">
                                  {player.name_kana}
                                </p>
                              )}
                            </div>
                            {player.number != null && (
                              <Badge variant="primary">#{player.number}</Badge>
                            )}
                            {player.grade != null && (
                              <span className="text-xs text-gray-500">
                                {player.grade}年生
                              </span>
                            )}
                            {player.position && (
                              <span className="text-xs text-gray-500">
                                {player.position}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500">
                            保護者:{" "}
                            {player.user_children.length === 0
                              ? "未紐づけ"
                              : player.user_children
                                  .map(
                                    (g) =>
                                      `${g.users?.display_name || "不明"}${
                                        g.relationship ? `（${g.relationship}）` : ""
                                      }`
                                  )
                                  .join("、")}
                          </p>
                          <div className="flex gap-1 flex-wrap">
                            <Button
                              ref={setEditTriggerRef(`player-${player.id}`)}
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] sm:min-h-0"
                              onClick={() => openPlayerEdit(player.id)}
                              aria-current={
                                isWideDesktop && editingPlayerId === player.id
                                  ? "true"
                                  : undefined
                              }
                            >
                              {isWideDesktop && editingPlayerId === player.id
                                ? "編集中"
                                : "編集"}
                            </Button>
                            {confirmDeletePlayerId === player.id ? (
                              <div className="flex gap-1">
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="min-h-[44px] sm:min-h-0"
                                  onClick={() => handleDeletePlayer(player.id)}
                                >
                                  退団を確定
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="min-h-[44px] sm:min-h-0"
                                  onClick={() => setConfirmDeletePlayerId(null)}
                                >
                                  戻る
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-[44px] sm:min-h-0"
                                onClick={() => setConfirmDeletePlayerId(player.id)}
                              >
                                退団
                              </Button>
                            )}
                          </div>
                          {confirmDeletePlayerId === player.id && (
                            <p className="text-xs text-gray-500">
                              一覧から外します。成績・記録データは保持されます。
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {retiredWithLinks.length > 0 && (
                <div className="mt-4 border-t border-gray-100 pt-3">
                  <h4
                    ref={retiredSectionHeadingRef}
                    tabIndex={-1}
                    className="rounded text-sm font-semibold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
                  >
                    退団済み選手に残っている保護者の紐づけ（選手{retiredWithLinks.length}名）
                  </h4>
                  <p className="mb-2 text-xs text-gray-500">
                    退団した選手に残っている紐づけです。解除すると、その保護者は選手情報の編集・顔写真の差し替えができなくなります。
                  </p>
                  <div className="space-y-3">
                    {retiredWithLinks.map((player) => (
                      <div
                        key={player.id}
                        className="rounded-lg border border-gray-100 p-3"
                      >
                        <div className="mb-2 flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-medium text-gray-900">
                            {player.name}
                          </p>
                          {player.number != null && (
                            <Badge variant="primary">#{player.number}</Badge>
                          )}
                          <Badge variant="default">退団済み</Badge>
                        </div>
                        <PlayerGuardianLinks
                          teamId={currentTeamId}
                          player={player}
                          members={members}
                          pendingUserIds={pendingUserIds}
                          readOnly
                          heading={`${player.name} の保護者`}
                          onChanged={(message) => reloadPlayersAndNotify(message, "success")}
                          onError={handlePlayersRelatedFormError}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* PC（xl以上）: 詳細ペイン（sticky）。編集対象のメンバー・選手の編集フォーム、
          または選手追加フォームを表示する。ビューポートより高い場合でも保存・キャンセル
          に到達できるよう、ペイン単体でスクロールさせる。 */}
      <div className="hidden xl:block xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:overflow-y-auto">
        {isWideDesktop && (
          <Card>
            <CardHeader>
              <CardTitle>
                {/* 編集を開いた時のフォーカス移動先。CardTitle は ref を転送しないため
                    内側にフォーカス可能な span を置く */}
                <span
                  ref={paneHeadingRef}
                  tabIndex={-1}
                  className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
                >
                  {paneTitle}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {editingMember
                ? renderMemberEditForm(editingMember)
                : editingPlayer && currentTeamId
                  ? renderPlayerForm(currentTeamId, editingPlayer, true)
                  : showAddPlayer && currentTeamId
                    ? renderPlayerForm(currentTeamId, undefined, true)
                    : (
                        <p className="py-8 text-center text-sm text-gray-500">
                          {canManagePlayers()
                            ? "左の一覧から「編集」または「+ 選手を追加」を選ぶと、ここに編集フォームが表示されます"
                            : "左の一覧から「編集」を選ぶと、ここに編集フォームが表示されます"}
                        </p>
                      )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
    </div>
  );
}

type PlayerFormBaseProps = {
  teamId: string;
  /** 詳細ペインのようにフォーム外に見出しがある場合、フォーム内の見出しを隠す */
  hideHeading?: boolean;
  members: TeamMember[];
  /** 承認待ちメンバーの user_id 集合。保護者紐づけセクションの承認待ち判定に使う */
  pendingUserIds: ReadonlySet<string>;
  onClose: () => void;
  /** 保存に成功した時に呼ばれる */
  onSaved: () => void;
  /** フォーム自身のバリデーション・保存失敗時のエラー通知（再読込は行わない） */
  onError: MessageHandler;
};

/**
 * player を渡す場合は onLinksChanged / onLinksError も必須にする判別可能ユニオン。
 * どちらか片方だけ渡し忘れると型エラーになり、保護者紐づけセクションが
 * 無音で表示されなくなる事故を防ぐ。
 */
type PlayerFormProps =
  | (PlayerFormBaseProps & {
      /** 編集対象の選手。指定時は編集モードになり、保護者の追加・解除も行える */
      player: PlayerWithGuardians;
      /** 保護者紐づけの変更（続柄変更・解除・追加）が成功した時に呼ばれる */
      onLinksChanged: MessageHandler;
      /**
       * 保護者紐づけの変更が失敗した時に呼ばれる（フォーム自身の onError とは分離。
       * 紐づけ失敗は players state が古いままの可能性があるため再読込を伴う）
       */
      onLinksError: MessageHandler;
    })
  | (PlayerFormBaseProps & {
      player?: undefined;
      onLinksChanged?: undefined;
      onLinksError?: undefined;
    });

/**
 * 選手の登録・編集フォーム
 * player が渡された場合は編集モード（保護者の追加・解除も行える）
 */
function PlayerForm({
  teamId,
  player,
  hideHeading,
  members,
  pendingUserIds,
  onClose,
  onSaved,
  onLinksChanged,
  onLinksError,
  onError,
}: PlayerFormProps) {
  const isEdit = !!player;
  // 追加フォームと編集フォームで id が衝突しないよう選手ごとに一意にする
  const formId = player ? `player-${player.id}` : "player-new";
  const [name, setName] = useState(player?.name ?? "");
  const [nameKana, setNameKana] = useState(player?.name_kana ?? "");
  // 性別（任意）。空文字は未選択
  const [sex, setSex] = useState<string>(player?.sex ?? "");
  const [number, setNumber] = useState(player?.number?.toString() ?? "");
  const [grade, setGrade] = useState(player?.grade?.toString() ?? "");
  const [position, setPosition] = useState(player?.position ?? "");
  // 新規登録モードでのみ使用（作成と同時に一括で紐づける）
  const [guardianUserId, setGuardianUserId] = useState("");
  // 選び忘れによる誤った続柄の既定登録を防ぐため、初期値は「未設定」にする
  const [relationship, setRelationship] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  // 保護者紐づけ操作（続柄変更・解除・追加）が処理中の間は保存・キャンセルを無効化する
  const [linksBusy, setLinksBusy] = useState(false);

  const validate = (): string | null => {
    if (!name.trim()) return "選手名を入力してください";
    if (name.trim().length > PLAYER_NAME_MAX_LENGTH) {
      return `選手名は${PLAYER_NAME_MAX_LENGTH}文字以内で入力してください`;
    }
    if (nameKana.trim().length > PLAYER_NAME_MAX_LENGTH) {
      return `フリガナは${PLAYER_NAME_MAX_LENGTH}文字以内で入力してください`;
    }
    if (number !== "") {
      const parsed = Number(number);
      if (
        !Number.isInteger(parsed) ||
        parsed < PLAYER_NUMBER_MIN ||
        parsed > PLAYER_NUMBER_MAX
      ) {
        return `背番号は${PLAYER_NUMBER_MIN}〜${PLAYER_NUMBER_MAX}の整数で入力してください`;
      }
    }
    return null;
  };

  const handleSave = async () => {
    const validationError = validate();
    if (validationError) {
      await onError(validationError);
      return;
    }
    setIsSaving(true);
    try {
      const playerData = {
        name: name.trim(),
        name_kana: nameKana.trim() || null,
        sex: isPlayerSex(sex) ? sex : null,
        number: number === "" ? null : Number(number),
        grade: grade === "" ? null : Number(grade),
        position: position || null,
      };

      if (isEdit && player) {
        await callApi(
          "/api/teams/players",
          "PUT",
          { teamId, playerId: player.id, data: playerData },
          "保存に失敗しました"
        );
        // 保護者の紐づけは PlayerGuardianLinks で個別に即時反映するため、
        // ここでは選手情報のみ保存する
      } else {
        await callApi(
          "/api/teams/players",
          "POST",
          {
            teamId,
            player: playerData,
            guardianUserId: guardianUserId || null,
            relationship: guardianUserId && relationship ? relationship : null,
          },
          "保存に失敗しました"
        );
      }
      onSaved();
    } catch (err) {
      await onError(err instanceof Error ? err.message : "保存に失敗しました");
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {!hideHeading && (
        <h4 className="text-sm font-semibold text-gray-900">
          {isEdit ? "選手情報を編集" : "選手を追加"}
        </h4>
      )}

      <div>
        <label
          htmlFor={`${formId}-name`}
          className="mb-1 block text-xs font-medium text-gray-600"
        >
          名前<span className="ml-1 text-red-500">*</span>
        </label>
        <input
          id={`${formId}-name`}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
          placeholder="選手の名前"
          maxLength={PLAYER_NAME_MAX_LENGTH}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor={`${formId}-name-kana`}
          className="mb-1 block text-xs font-medium text-gray-600"
        >
          フリガナ
        </label>
        <input
          id={`${formId}-name-kana`}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
          placeholder="センシュノナマエ"
          maxLength={PLAYER_NAME_MAX_LENGTH}
          value={nameKana}
          onChange={(e) => setNameKana(e.target.value)}
        />
      </div>

      <div>
        <Select
          id={`${formId}-sex`}
          label="性別"
          value={sex}
          onChange={(e) => setSex(e.target.value)}
        >
          {SEX_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
        <p className="mt-1 text-[11px] text-gray-500">
          体力測定の得点（新体力テストの得点表）の換算に使います
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={`${formId}-number`}
            className="mb-1 block text-xs font-medium text-gray-600"
          >
            背番号
          </label>
          <input
            id={`${formId}-number`}
            type="number"
            inputMode="numeric"
            min={PLAYER_NUMBER_MIN}
            max={PLAYER_NUMBER_MAX}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
        </div>
        <div>
          <Select
            id={`${formId}-grade`}
            label="学年"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
          >
            <option value="">未選択</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {g}年生
              </option>
            ))}
          </Select>
        </div>
      </div>

      <Select
        id={`${formId}-position`}
        label="ポジション"
        value={position}
        onChange={(e) => setPosition(e.target.value)}
      >
        {POSITION_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </Select>

      {/* 保護者の紐づけ（編集時: 個別に即時反映） */}
      {player && onLinksChanged && onLinksError && (
        <>
          <p className="text-xs text-gray-500">
            紐づけの変更は即時反映されます（保存ボタンは選手情報の変更にのみ使います）。
          </p>
          <PlayerGuardianLinks
            teamId={teamId}
            player={player}
            members={members}
            pendingUserIds={pendingUserIds}
            disabled={isSaving}
            onChanged={onLinksChanged}
            onError={onLinksError}
            onBusyChange={setLinksBusy}
          />
        </>
      )}

      {/* 保護者の紐づけ（新規登録時: 作成と同時に一括で紐づける） */}
      {!isEdit && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Select
              id={`${formId}-guardian`}
              label="保護者（任意）"
              value={guardianUserId}
              onChange={(e) => setGuardianUserId(e.target.value)}
            >
              <option value="">未選択</option>
              {members.map((m) => (
                <option key={m.id} value={m.user_id}>
                  {m.users?.display_name || "不明"}
                </option>
              ))}
            </Select>
            <Select
              id={`${formId}-relationship`}
              label="続柄"
              value={relationship}
              disabled={!guardianUserId}
              onChange={(e) => setRelationship(e.target.value)}
            >
              <option value="">未設定</option>
              {RELATIONSHIP_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
          <p className="text-xs text-gray-500">
            保護者は後から紐づけることもできます。
          </p>
        </>
      )}

      <div className="flex gap-2">
        <Button
          size="sm"
          className="flex-1 min-h-[44px] sm:min-h-0"
          onClick={handleSave}
          disabled={isSaving || linksBusy || !name.trim()}
        >
          {isSaving ? "保存中..." : "保存"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1 min-h-[44px] sm:min-h-0"
          disabled={isSaving || linksBusy}
          onClick={onClose}
        >
          キャンセル
        </Button>
      </div>
    </div>
  );
}

function MemberEditForm({
  member,
  teamId,
  players,
  pendingUserIds,
  showChildLinks,
  onClose,
  onSave,
  onLinksChanged,
  onLinksError,
  onError,
}: {
  member: TeamMember;
  teamId: string | null;
  players: PlayerWithGuardians[];
  /** 承認待ちメンバーの user_id 集合。紐づけ選手セクションの承認待ち判定に使う */
  pendingUserIds: ReadonlySet<string>;
  /** 紐づけ選手セクションを表示するか（選手管理権限があるメンバーのみ） */
  showChildLinks: boolean;
  onClose: () => void;
  onSave: () => void;
  /** 選手紐づけの変更（続柄変更・解除・追加）が成功した時に呼ばれる */
  onLinksChanged: MessageHandler;
  /**
   * 選手紐づけの変更が失敗した時に呼ばれる（役割保存の onError とは分離。
   * 役割保存の失敗だけで選手一覧を再読込しないようにするため）
   */
  onLinksError: MessageHandler;
  /** フォーム自身（役割保存）のエラー通知（再読込は行わない） */
  onError: MessageHandler;
}) {
  const [permissionGroup, setPermissionGroup] = useState(
    member.permission_group
  );
  const [displayName, setDisplayName] = useState(member.users?.display_name || "");
  const [isSaving, setIsSaving] = useState(false);
  // 保護者紐づけ操作（続柄変更・解除・追加）が処理中の間は保存・キャンセルを無効化する
  const [linksBusy, setLinksBusy] = useState(false);

  const handleSave = async () => {
    const trimmedName = displayName.trim();
    if (trimmedName.length === 0) {
      await onError("名前を入力してください");
      return;
    }
    if (trimmedName.length > DISPLAY_NAME_MAX_LENGTH) {
      await onError(`名前は${DISPLAY_NAME_MAX_LENGTH}文字以内で入力してください`);
      return;
    }
    setIsSaving(true);
    try {
      // 役割の更新
      await updateMemberRole(member.id, permissionGroup);
      // 名前の更新（変更があるときだけ。列限定の service_role API を経由する）
      if (trimmedName !== (member.users?.display_name ?? "")) {
        await updateUserDisplayName(member.team_id, member.user_id, trimmedName);
      }
      onSave();
    } catch (err) {
      await onError(err instanceof Error ? err.message : "保存に失敗しました");
    }
    setIsSaving(false);
  };

  return (
    <div className="space-y-3">
      <Input
        id={`member-display-name-${member.id}`}
        label="名前"
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        placeholder="表示名"
        maxLength={DISPLAY_NAME_MAX_LENGTH}
        disabled={isSaving}
      />
      <Select
        label="役割"
        value={permissionGroup}
        onChange={(e) => setPermissionGroup(e.target.value as typeof permissionGroup)}
      >
        {ROLE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </Select>
      {showChildLinks && teamId && (
        <>
          <p className="text-xs text-gray-500">
            紐づけの変更は即時反映されます（保存ボタンは名前と役割の変更に使います）。
          </p>
          <MemberChildLinks
            teamId={teamId}
            member={member}
            players={players}
            pendingUserIds={pendingUserIds}
            disabled={isSaving}
            onChanged={onLinksChanged}
            onError={onLinksError}
            onBusyChange={setLinksBusy}
          />
        </>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          className="flex-1 min-h-[44px] sm:min-h-0"
          onClick={handleSave}
          disabled={isSaving || linksBusy}
        >
          {isSaving ? "保存中..." : "保存"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1 min-h-[44px] sm:min-h-0"
          disabled={isSaving || linksBusy}
          onClick={onClose}
        >
          キャンセル
        </Button>
      </div>
    </div>
  );
}
