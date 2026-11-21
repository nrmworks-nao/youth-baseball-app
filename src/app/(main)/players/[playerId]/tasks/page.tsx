"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorDisplay } from "@/components/ui/error-display";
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
import { TaskCard } from "@/components/features/player-tasks/task-card";
import { CharCounter } from "@/components/features/player-tasks/char-counter";
import { usePermission } from "@/hooks/usePermission";
import { useSiteAdmin } from "@/hooks/useSiteAdmin";
import { getAuthUser } from "@/lib/supabase/my-data";
import { getPlayer } from "@/lib/supabase/queries/players";
import { isOpenPlayerTask } from "@/lib/utils/player-task-status";
import { canViewPlayerTasksRole } from "@/lib/utils/roles";
import {
  PLAYER_TASK_MAX_LENGTH,
  addPlayerTaskComment,
  clearPlayerTask,
  createPlayerTask,
  deletePlayerTask,
  getMyPlayerTaskAccess,
  getPlayerTasks,
  toPlayerTaskErrorMessage,
  updatePlayerTask,
  type PlayerTaskAccess,
} from "@/lib/supabase/queries/player-tasks";
import type { Player, PlayerTask } from "@/types";

type TaskTab = "open" | "cleared";

/** 完了通知の表示時間（ms） */
const TOAST_DURATION_MS = 3000;

/** URL の #task-<id> から課題 ID を取り出す */
function getTaskIdFromHash(): string | null {
  if (typeof window === "undefined") return null;
  const match = /^#task-(.+)$/.exec(window.location.hash);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // 不正なエスケープ（例: #task-%E0）はスクロール対象なしとして扱う
    return null;
  }
}

/** 課題の一覧を、取り組み中（登録の新しい順）とクリア済み（クリアの新しい順）に分ける */
function splitTasks(tasks: PlayerTask[]): { open: PlayerTask[]; cleared: PlayerTask[] } {
  const open = tasks.filter(isOpenPlayerTask);
  const cleared = tasks
    .filter((t) => !isOpenPlayerTask(t))
    .sort((a, b) => (b.cleared_at ?? "").localeCompare(a.cleared_at ?? ""));
  return { open, cleared };
}

export default function PlayerTasksPage() {
  const params = useParams();
  const playerId = params.playerId as string;

  const [player, setPlayer] = useState<Player | null>(null);
  // ログイン中のユーザー（課題の登録者本人かどうかの判定に使う）
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [access, setAccess] = useState<PlayerTaskAccess | null>(null);
  const [tasks, setTasks] = useState<PlayerTask[] | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [isPageLoading, setIsPageLoading] = useState(true);
  // 登録・コメント・クリアは成功したが、そのあとの再読み込みに失敗したときのメッセージ
  const [reloadError, setReloadError] = useState<string | null>(null);
  const [tab, setTab] = useState<TaskTab>("open");
  // #task-<id> で開いたときにスクロールする課題
  const [scrollTargetId, setScrollTargetId] = useState<string | null>(null);

  // 新規登録フォーム
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [newContent, setNewContent] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // コメント・クリア・編集・削除
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"comment" | "clear" | "edit" | "delete" | null>(
    null
  );
  const [clearTarget, setClearTarget] = useState<PlayerTask | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlayerTask | null>(null);
  // 本文を編集中の課題（同時に 1 件だけ）
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  // サイト管理者（platform_admins）も、選手のチームに在籍していれば監督・コーチと同じ権限を持つ
  const { isSiteAdmin, isLoading: isSiteAdminLoading } = useSiteAdmin();
  const { canManagePlayerTasks } = usePermission(
    access?.permissionGroup ?? null,
    access?.isAdmin ?? false,
    isSiteAdmin
  );
  const canManage = access !== null && canManagePlayerTasks();
  // 閲覧は在籍中のメンバー全員（登録・コメント・クリアは監督・コーチ・サイト管理者のまま）
  const canView = access !== null && canViewPlayerTasksRole(access.permissionGroup);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const user = await getAuthUser();
        if (!user) {
          if (!cancelled) setPageError("ログインが必要です");
          return;
        }
        const playerData = await getPlayer(playerId);
        const myAccess = await getMyPlayerTaskAccess(user.id, playerId, playerData.team_id);
        if (cancelled) return;
        setPlayer(playerData);
        setCurrentUserId(user.id);
        setAccess(myAccess);
      } catch {
        if (!cancelled) setPageError("データの取得に失敗しました");
      } finally {
        if (!cancelled) setIsPageLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [playerId]);

  // 閲覧権限があれば課題を取得する。#task-<id> があれば該当のタブに切り替えてスクロールする
  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    getPlayerTasks(playerId)
      .then((data) => {
        if (cancelled) return;
        setTasks(data);
        const targetId = getTaskIdFromHash();
        const target = targetId ? data.find((t) => t.id === targetId) : undefined;
        if (target) {
          setTab(isOpenPlayerTask(target) ? "open" : "cleared");
          setScrollTargetId(target.id);
        }
      })
      .catch(() => {
        if (!cancelled) setPageError("課題の取得に失敗しました");
      });
    return () => {
      cancelled = true;
    };
  }, [canView, playerId]);

  // タブ切り替えの描画後に該当カードへスクロールする（スマホの固定ヘッダーの分は TaskCard の scroll-mt-32 で空ける）
  useEffect(() => {
    if (!scrollTargetId || tasks === null) return;
    document.getElementById(`task-${scrollTargetId}`)?.scrollIntoView({ block: "start" });
    setScrollTargetId(null);
  }, [scrollTargetId, tasks, tab]);

  // 完了通知は一定時間で消す
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  /** 登録・コメント・クリアのあとに読み込み直す。失敗しても操作は成功しているので別のメッセージを出す */
  const refreshTasks = useCallback(async () => {
    try {
      const data = await getPlayerTasks(playerId);
      setTasks(data);
      // 編集中の課題が別の人の操作でクリア済み・削除済みになっていたら、編集フォームを閉じる
      setEditingTaskId((current) => {
        if (current === null) return current;
        const editing = data.find((t) => t.id === current);
        return editing && isOpenPlayerTask(editing) ? current : null;
      });
      setReloadError(null);
    } catch {
      setReloadError("最新の課題を読み込めませんでした。ページを開き直してください。");
    }
  }, [playerId]);

  const setTaskError = (taskId: string, message: string | null) => {
    setActionErrors((prev) => {
      const next = { ...prev };
      if (message) next[taskId] = message;
      else delete next[taskId];
      return next;
    });
  };

  const handleCreate = async () => {
    if (!player || !canManage || isCreating) return;
    const content = newContent.trim();
    if (content.length === 0) {
      setCreateError("課題を入力してください");
      return;
    }
    if (content.length > PLAYER_TASK_MAX_LENGTH) {
      setCreateError(`課題は${PLAYER_TASK_MAX_LENGTH}文字以内で入力してください`);
      return;
    }
    setIsCreating(true);
    setCreateError(null);
    try {
      await createPlayerTask({ team_id: player.team_id, player_id: player.id, content });
    } catch (err) {
      setCreateError(toPlayerTaskErrorMessage(err, "create"));
      setIsCreating(false);
      return;
    }
    setNewContent("");
    setIsFormOpen(false);
    setTab("open");
    setToast("課題を登録しました");
    await refreshTasks();
    setIsCreating(false);
  };

  const handleAddComment = async (task: PlayerTask) => {
    if (!canManage || busyTaskId) return;
    const content = (commentDrafts[task.id] ?? "").trim();
    if (content.length === 0 || content.length > PLAYER_TASK_MAX_LENGTH) return;
    setBusyTaskId(task.id);
    setBusyAction("comment");
    setTaskError(task.id, null);
    try {
      await addPlayerTaskComment({ team_id: task.team_id, task_id: task.id, content });
      setCommentDrafts((prev) => ({ ...prev, [task.id]: "" }));
      setToast("コメントを追加しました");
      await refreshTasks();
    } catch (err) {
      setTaskError(task.id, toPlayerTaskErrorMessage(err, "comment"));
    } finally {
      setBusyTaskId(null);
      setBusyAction(null);
    }
  };

  const handleStartEdit = (task: PlayerTask) => {
    if (busyTaskId || (editingTaskId !== null && editingTaskId !== task.id)) return;
    setEditingTaskId(task.id);
    setEditDraft(task.content);
    setTaskError(task.id, null);
  };

  const handleCancelEdit = () => {
    setEditingTaskId(null);
    setEditDraft("");
  };

  const handleSaveEdit = async (task: PlayerTask) => {
    if (!canManage || busyTaskId || task.created_by !== currentUserId) return;
    const content = editDraft.trim();
    if (content.length === 0) {
      setTaskError(task.id, "課題を入力してください");
      return;
    }
    if (content.length > PLAYER_TASK_MAX_LENGTH) {
      setTaskError(task.id, `課題は${PLAYER_TASK_MAX_LENGTH}文字以内で入力してください`);
      return;
    }
    setBusyTaskId(task.id);
    setBusyAction("edit");
    setTaskError(task.id, null);
    try {
      await updatePlayerTask(task.id, content);
      setEditingTaskId(null);
      setEditDraft("");
      setToast("課題を保存しました");
      await refreshTasks();
    } catch (err) {
      setTaskError(task.id, toPlayerTaskErrorMessage(err, "edit"));
    } finally {
      setBusyTaskId(null);
      setBusyAction(null);
    }
  };

  const handleDelete = async (task: PlayerTask) => {
    if (!canManage || busyTaskId || task.created_by !== currentUserId) return;
    setBusyTaskId(task.id);
    setBusyAction("delete");
    setTaskError(task.id, null);
    try {
      await deletePlayerTask(task.id);
      if (editingTaskId === task.id) handleCancelEdit();
      setCommentDrafts((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
      setToast("課題を削除しました");
      await refreshTasks();
    } catch (err) {
      setTaskError(task.id, toPlayerTaskErrorMessage(err, "delete"));
    } finally {
      setBusyTaskId(null);
      setBusyAction(null);
    }
  };

  const handleClear = async (task: PlayerTask) => {
    if (!canManage || busyTaskId) return;
    setBusyTaskId(task.id);
    setBusyAction("clear");
    setTaskError(task.id, null);
    try {
      await clearPlayerTask(task.id);
      setToast("課題をクリアにしました");
      await refreshTasks();
    } catch (err) {
      setTaskError(task.id, toPlayerTaskErrorMessage(err, "clear"));
    } finally {
      setBusyTaskId(null);
      setBusyAction(null);
    }
  };

  const backLink = (
    <Link
      href={`/players/${playerId}`}
      className="flex min-h-[44px] min-w-[44px] items-center justify-center"
      aria-label="成長ダッシュボードに戻る"
    >
      <svg
        className="h-5 w-5 text-gray-600"
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={2}
        stroke="currentColor"
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
      </svg>
    </Link>
  );

  if (pageError) return <ErrorDisplay message={pageError} />;
  if (!isPageLoading && !canView) {
    return <ErrorDisplay message="権限がありません" />;
  }

  const { open, cleared } = tasks ? splitTasks(tasks) : { open: [], cleared: [] };
  const visibleTasks = tab === "open" ? open : cleared;
  const tabs: { key: TaskTab; label: string; count: number }[] = [
    { key: "open", label: "取り組み中", count: open.length },
    { key: "cleared", label: "クリア済み", count: cleared.length },
  ];

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-2 py-1">
        {backLink}
        <h2 className="min-w-0 flex-1 truncate text-base font-bold text-gray-900">
          {player ? `${player.name} の課題` : "課題"}
        </h2>
      </div>

      <div className="space-y-4 p-4">
        {/* 新規登録（監督・コーチのみ） */}
        {canManage &&
          (isFormOpen ? (
            <Card>
              <CardContent className="space-y-2 p-4">
                <label htmlFor="new-task-content" className="block text-sm font-medium text-gray-700">
                  課題
                </label>
                <textarea
                  id="new-task-content"
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  maxLength={PLAYER_TASK_MAX_LENGTH}
                  rows={4}
                  placeholder="例: 打つときに目線がぶれないようにする"
                  disabled={isCreating}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                />
                <div className="flex justify-end">
                  <CharCounter length={newContent.length} />
                </div>
                {createError && (
                  <p className="text-xs text-red-600" role="alert">
                    {createError}
                  </p>
                )}
                <div className="flex gap-2">
                  <Button
                    className="min-h-[44px] flex-1"
                    onClick={handleCreate}
                    disabled={isCreating || newContent.trim().length === 0}
                  >
                    {isCreating ? "登録中..." : "登録"}
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-[44px] flex-1"
                    onClick={() => {
                      setIsFormOpen(false);
                      setNewContent("");
                      setCreateError(null);
                    }}
                    disabled={isCreating}
                  >
                    キャンセル
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Button className="min-h-[44px] w-full" onClick={() => setIsFormOpen(true)}>
              + 課題を登録
            </Button>
          ))}

        {reloadError && (
          <p className="rounded-lg bg-yellow-50 p-3 text-xs text-yellow-800" role="alert">
            {reloadError}
          </p>
        )}

        {/* タブ */}
        <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="課題の状態">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`min-h-[44px] rounded-full px-4 text-sm font-medium transition-colors ${
                tab === t.key
                  ? "bg-green-600 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {t.label}
              {tasks !== null && `（${t.count}）`}
            </button>
          ))}
        </div>

        {/* 一覧 */}
        {isPageLoading || isSiteAdminLoading || tasks === null ? (
          <div className="space-y-3" aria-busy="true" aria-label="課題を読み込み中">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-gray-100" />
            ))}
          </div>
        ) : visibleTasks.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">
            {tab === "open" ? "取り組み中の課題はありません" : "クリア済みの課題はありません"}
          </p>
        ) : (
          <div className="space-y-3" role="tabpanel">
            {visibleTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                canManage={canManage}
                isOwner={canManage && currentUserId !== null && task.created_by === currentUserId}
                isEditing={editingTaskId === task.id}
                isAnotherTaskEditing={editingTaskId !== null && editingTaskId !== task.id}
                editDraft={editingTaskId === task.id ? editDraft : ""}
                onEditDraftChange={setEditDraft}
                onStartEdit={() => handleStartEdit(task)}
                onCancelEdit={handleCancelEdit}
                onEditSubmit={() => handleSaveEdit(task)}
                isEditSubmitting={busyTaskId === task.id && busyAction === "edit"}
                onRequestDelete={() => setDeleteTarget(task)}
                isDeleting={busyTaskId === task.id && busyAction === "delete"}
                commentDraft={commentDrafts[task.id] ?? ""}
                onCommentDraftChange={(value) =>
                  setCommentDrafts((prev) => ({ ...prev, [task.id]: value }))
                }
                onCommentSubmit={() => handleAddComment(task)}
                isCommentSubmitting={busyTaskId === task.id && busyAction === "comment"}
                actionError={actionErrors[task.id] ?? null}
                onRequestClear={() => setClearTarget(task)}
                isClearing={busyTaskId === task.id && busyAction === "clear"}
                disabled={busyTaskId !== null}
              />
            ))}
          </div>
        )}
      </div>

      {/* クリアの確認 */}
      <AlertDialog
        open={clearTarget !== null}
        onOpenChange={(open) => {
          if (!open) setClearTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>課題をクリアにする</AlertDialogTitle>
            <AlertDialogDescription>
              この課題をクリアにしますか？クリア後はコメントを追加できません。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px]">キャンセル</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-[44px]"
              onClick={() => {
                const target = clearTarget;
                setClearTarget(null);
                if (target) handleClear(target);
              }}
            >
              クリアにする
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 削除の確認 */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>課題を削除する</AlertDialogTitle>
            <AlertDialogDescription>
              この課題を削除しますか？コメントも一緒に削除され、元に戻せません。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px]">キャンセル</AlertDialogCancel>
            <AlertDialogAction
              className={`${buttonVariants({ variant: "destructive" })} min-h-[44px]`}
              onClick={() => {
                const target = deleteTarget;
                setDeleteTarget(null);
                if (target) handleDelete(target);
              }}
            >
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 完了通知 */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-gray-900/90 px-4 py-2 text-sm text-white shadow-lg lg:bottom-8"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
