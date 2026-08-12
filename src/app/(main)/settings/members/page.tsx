"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { supabase } from "@/lib/supabase/client";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import {
  getPendingMembers,
  approveMember,
  rejectMember,
  getTeamMembers,
  updateMemberRole,
  updateMemberAdmin,
  deactivateMember,
  countAdmins,
  getMemberChildren,
} from "@/lib/supabase/queries/members";
import {
  getPlayersWithGuardians,
  type PlayerWithGuardians,
} from "@/lib/supabase/queries/players";
import {
  canManagePlayersRole,
  getRoleLabel,
  ROLE_OPTIONS,
} from "@/lib/utils/roles";
import {
  GRADES,
  POSITION_OPTIONS,
  RELATIONSHIP_OPTIONS,
  PLAYER_NAME_MAX_LENGTH,
  PLAYER_NUMBER_MAX,
  PLAYER_NUMBER_MIN,
} from "@/lib/utils/player-options";
import type { TeamMember } from "@/types";

/** 選手管理APIの共通呼び出し（アクセストークンを付与する） */
async function callPlayerApi(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  body: Record<string, unknown>
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const res = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "処理に失敗しました");
  return data;
}

export default function MembersPage() {
  const { currentMembership } = useCurrentTeam();
  const { canManageMembersPage, canManagePlayers } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [currentMemberIsAdmin, setCurrentMemberIsAdmin] = useState(false);
  const [pendingMembers, setPendingMembers] = useState<TeamMember[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // 承認待ちメンバーの子供情報
  const [pendingChildren, setPendingChildren] = useState<
    Record<string, { name: string; number?: number }[]>
  >({});
  // 選手（子供）管理
  const [players, setPlayers] = useState<PlayerWithGuardians[]>([]);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [confirmDeletePlayerId, setConfirmDeletePlayerId] = useState<string | null>(null);

  const loadDataRef = useRef(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setError("ログインが必要です");
        setIsLoading(false);
        return;
      }
      const { data: memberData } = await supabase
        .from("team_members")
        .select("team_id, is_admin, permission_group")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .limit(1)
        .single();

      if (!memberData) {
        setError("チームに所属していません");
        setIsLoading(false);
        return;
      }

      const tId = memberData.team_id;
      setTeamId(tId);
      setCurrentMemberIsAdmin(memberData.is_admin ?? false);

      // 選手一覧は表示権限がある場合のみ取得する（条件は roles.ts に集約）
      const canSeePlayers = canManagePlayersRole(
        memberData.permission_group,
        memberData.is_admin === true
      );

      const [pending, active, teamPlayers] = await Promise.all([
        getPendingMembers(tId),
        getTeamMembers(tId),
        canSeePlayers ? getPlayersWithGuardians(tId) : Promise.resolve([]),
      ]);

      setPendingMembers(pending);
      setMembers(active);
      setPlayers(teamPlayers);

      // 承認待ちメンバーの子供情報を取得
      const childrenMap: Record<string, { name: string; number?: number }[]> =
        {};
      for (const pm of pending) {
        const children = await getMemberChildren(pm.user_id, tId);
        if (children) {
          childrenMap[pm.id] = children.map(
            (c: { players: { name: string; number?: number } }) => ({
              name: c.players?.name || "",
              number: c.players?.number,
            })
          );
        }
      }
      setPendingChildren(childrenMap);

      setIsLoading(false);
    } catch {
      setError("データの取得に失敗しました");
      setIsLoading(false);
    }
  });
  const loadData = () => loadDataRef.current();

  useEffect(() => {
    loadDataRef.current();
  }, []);

  const showMessage = (msg: string) => {
    setActionMessage(msg);
    setTimeout(() => setActionMessage(null), 2000);
  };

  const handleApprove = async (memberId: string) => {
    try {
      await approveMember(memberId);
      showMessage("承認しました");
      loadData();
    } catch {
      showMessage("承認に失敗しました");
    }
  };

  const handleReject = async (memberId: string) => {
    try {
      await rejectMember(memberId);
      showMessage("拒否しました");
      loadData();
    } catch {
      showMessage("拒否に失敗しました");
    }
  };

  const handleDeactivate = async (memberId: string) => {
    try {
      await deactivateMember(memberId);
      showMessage("退会処理が完了しました");
      setConfirmDeleteId(null);
      loadData();
    } catch {
      showMessage("退会処理に失敗しました");
    }
  };

  const handleToggleAdmin = async (member: TeamMember) => {
    if (!teamId) return;
    const newAdminState = !member.is_admin;

    // サイト管理者を解除する場合、最後の1人かチェック
    if (!newAdminState) {
      const adminCount = await countAdmins(teamId);
      if (adminCount <= 1) {
        showMessage("サイト管理者は最低1名必要です");
        return;
      }
    }

    try {
      await updateMemberAdmin(member.id, newAdminState);
      showMessage(newAdminState ? "サイト管理者に設定しました" : "サイト管理者を解除しました");
      loadData();
    } catch {
      showMessage("更新に失敗しました");
    }
  };

  const handleDeletePlayer = async (playerId: string) => {
    if (!teamId) return;
    try {
      await callPlayerApi("/api/teams/players", "DELETE", { teamId, playerId });
      showMessage("退団処理が完了しました");
      setConfirmDeletePlayerId(null);
      loadData();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "退団処理に失敗しました");
    }
  };

  if (isLoading) return <Loading className="min-h-screen" />;
  if (!canManageMembersPage()) return <ErrorDisplay message="権限がありません" />;
  if (error) return <ErrorDisplay message={error} />;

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
        <div className="mx-4 mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-600">
          {actionMessage}
        </div>
      )}

      <div className="space-y-4 p-3 sm:p-4 max-w-2xl w-full mx-auto">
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
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
                          onClick={() => handleApprove(pending.id)}
                        >
                          承認
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
                          onClick={() => handleReject(pending.id)}
                        >
                          拒否
                        </Button>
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
              {members.map((member) => (
                <div
                  key={member.id}
                  className="rounded-lg border border-gray-100 p-3"
                >
                  {editingId === member.id ? (
                    <MemberEditForm
                      member={member}
                      onClose={() => setEditingId(null)}
                      onSave={() => {
                        setEditingId(null);
                        showMessage("保存しました");
                        loadData();
                      }}
                      onError={(msg) => showMessage(msg)}
                    />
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
                            ⚙サイト管理者
                          </Badge>
                        )}
                      </div>
                      <div className="flex gap-1 flex-wrap">
                        {currentMemberIsAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-[44px] sm:min-h-0"
                            onClick={() => handleToggleAdmin(member)}
                          >
                            {member.is_admin ? "管理者解除" : "管理者設定"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-[44px] sm:min-h-0"
                          onClick={() => setEditingId(member.id)}
                        >
                          編集
                        </Button>
                        {confirmDeleteId === member.id ? (
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant="destructive"
                              className="min-h-[44px] sm:min-h-0"
                              onClick={() => handleDeactivate(member.id)}
                            >
                              確認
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

        {/* 選手一覧（director / サイト管理者のみ） */}
        {canManagePlayers() && teamId && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>選手一覧（{players.length}名）</CardTitle>
                {!showAddPlayer && (
                  <Button
                    size="sm"
                    className="min-h-[44px] sm:min-h-0"
                    onClick={() => {
                      setShowAddPlayer(true);
                      setEditingPlayerId(null);
                    }}
                  >
                    + 選手を追加
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {showAddPlayer && (
                <div className="mb-3 rounded-lg border border-green-200 bg-green-50/50 p-3">
                  <PlayerForm
                    teamId={teamId}
                    members={members}
                    onClose={() => setShowAddPlayer(false)}
                    onSaved={(message) => {
                      setShowAddPlayer(false);
                      showMessage(message ?? "選手を登録しました");
                      loadData();
                    }}
                    onError={showMessage}
                  />
                </div>
              )}

              {players.length === 0 && !showAddPlayer ? (
                <p className="py-4 text-center text-sm text-gray-400">
                  登録されている選手はいません
                </p>
              ) : (
                <div className="space-y-3">
                  {players.map((player) => (
                    <div
                      key={player.id}
                      className="rounded-lg border border-gray-100 p-3"
                    >
                      {editingPlayerId === player.id ? (
                        <PlayerForm
                          teamId={teamId}
                          player={player}
                          members={members}
                          onClose={() => setEditingPlayerId(null)}
                          onSaved={(message) => {
                            setEditingPlayerId(null);
                            showMessage(message ?? "保存しました");
                            loadData();
                          }}
                          onError={showMessage}
                        />
                      ) : (
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-medium text-gray-900">
                              {player.name}
                            </p>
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
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] sm:min-h-0"
                              onClick={() => {
                                setEditingPlayerId(player.id);
                                setShowAddPlayer(false);
                              }}
                            >
                              編集
                            </Button>
                            {confirmDeletePlayerId === player.id ? (
                              <div className="flex gap-1">
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="min-h-[44px] sm:min-h-0"
                                  onClick={() => handleDeletePlayer(player.id)}
                                >
                                  確認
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
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

/**
 * 選手の登録・編集フォーム
 * player が渡された場合は編集モード（保護者の追加・解除も行える）
 */
function PlayerForm({
  teamId,
  player,
  members,
  onClose,
  onSaved,
  onError,
}: {
  teamId: string;
  player?: PlayerWithGuardians;
  members: TeamMember[];
  onClose: () => void;
  /** 保存後に表示するメッセージ（省略時は「保存しました」） */
  onSaved: (message?: string) => void;
  onError: (msg: string) => void;
}) {
  const isEdit = !!player;
  // 追加フォームと編集フォームで id が衝突しないよう選手ごとに一意にする
  const formId = player ? `player-${player.id}` : "player-new";
  const [name, setName] = useState(player?.name ?? "");
  const [number, setNumber] = useState(player?.number?.toString() ?? "");
  const [grade, setGrade] = useState(player?.grade?.toString() ?? "");
  const [position, setPosition] = useState(player?.position ?? "");
  const [guardianUserId, setGuardianUserId] = useState("");
  const [relationship, setRelationship] = useState(RELATIONSHIP_OPTIONS[0].value);
  const [isSaving, setIsSaving] = useState(false);

  // 既に紐づいている保護者は選択肢から除外する
  const linkedUserIds = new Set(player?.user_children.map((g) => g.user_id) ?? []);
  const guardianCandidates = members.filter((m) => !linkedUserIds.has(m.user_id));

  const validate = (): string | null => {
    if (!name.trim()) return "選手名を入力してください";
    if (name.trim().length > PLAYER_NAME_MAX_LENGTH) {
      return `選手名は${PLAYER_NAME_MAX_LENGTH}文字以内で入力してください`;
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
      onError(validationError);
      return;
    }
    setIsSaving(true);
    try {
      const playerData = {
        name: name.trim(),
        number: number === "" ? null : Number(number),
        grade: grade === "" ? null : Number(grade),
        position: position || null,
      };

      if (isEdit) {
        await callPlayerApi("/api/teams/players", "PUT", {
          teamId,
          playerId: player!.id,
          data: playerData,
        });
        // 編集時は保護者欄が選択されていれば追加で紐づける。
        // 選手情報は保存済みなので、紐づけだけ失敗した場合は
        // 「全部失敗した」と誤解されないよう部分成功として伝え、一覧も再読込する
        if (guardianUserId) {
          try {
            await callPlayerApi("/api/teams/players/guardians", "POST", {
              teamId,
              playerId: player!.id,
              guardianUserId,
              relationship,
            });
          } catch (linkErr) {
            onSaved(
              `選手情報は保存しましたが、保護者の紐づけに失敗しました: ${
                linkErr instanceof Error ? linkErr.message : "不明なエラー"
              }`
            );
            return;
          }
        }
      } else {
        await callPlayerApi("/api/teams/players", "POST", {
          teamId,
          player: playerData,
          guardianUserId: guardianUserId || null,
          relationship: guardianUserId ? relationship : null,
        });
      }
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "保存に失敗しました");
      setIsSaving(false);
    }
  };

  const handleUnlinkGuardian = async (targetUserId: string) => {
    setIsSaving(true);
    try {
      await callPlayerApi("/api/teams/players/guardians", "DELETE", {
        teamId,
        playerId: player!.id,
        guardianUserId: targetUserId,
      });
      onSaved("紐づけを解除しました");
    } catch (err) {
      onError(err instanceof Error ? err.message : "紐づけ解除に失敗しました");
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-gray-900">
        {isEdit ? "選手情報を編集" : "選手を追加"}
      </p>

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

      {/* 既存の紐づけ（編集時のみ） */}
      {isEdit && player!.user_children.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-gray-600">紐づけ済みの保護者</p>
          <div className="space-y-1">
            {player!.user_children.map((g) => (
              <div
                key={g.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2"
              >
                <span className="text-sm text-gray-700">
                  {g.users?.display_name || "不明"}
                  {g.relationship && `（${g.relationship}）`}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-[44px] sm:min-h-0"
                  disabled={isSaving}
                  onClick={() => handleUnlinkGuardian(g.user_id)}
                >
                  解除
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Select
          id={`${formId}-guardian`}
          label={isEdit ? "保護者を追加（任意）" : "保護者（任意）"}
          value={guardianUserId}
          onChange={(e) => setGuardianUserId(e.target.value)}
        >
          <option value="">未選択</option>
          {guardianCandidates.map((m) => (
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

      <div className="flex gap-2">
        <Button
          size="sm"
          className="flex-1 min-h-[44px] sm:min-h-0"
          onClick={handleSave}
          disabled={isSaving || !name.trim()}
        >
          {isSaving ? "保存中..." : "保存"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1 min-h-[44px] sm:min-h-0"
          disabled={isSaving}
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
  onClose,
  onSave,
  onError,
}: {
  member: TeamMember;
  onClose: () => void;
  onSave: () => void;
  onError: (msg: string) => void;
}) {
  const [permissionGroup, setPermissionGroup] = useState(
    member.permission_group
  );
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateMemberRole(member.id, permissionGroup);
      onSave();
    } catch {
      onError("保存に失敗しました");
    }
    setIsSaving(false);
  };

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-gray-900">
        {member.users?.display_name || "不明"}
      </p>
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
      <div className="flex gap-2">
        <Button
          size="sm"
          className="flex-1 min-h-[44px] sm:min-h-0"
          onClick={handleSave}
          disabled={isSaving}
        >
          {isSaving ? "保存中..." : "保存"}
        </Button>
        <Button size="sm" variant="outline" className="flex-1 min-h-[44px] sm:min-h-0" onClick={onClose}>
          キャンセル
        </Button>
      </div>
    </div>
  );
}
