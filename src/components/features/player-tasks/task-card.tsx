"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CharCounter } from "@/components/features/player-tasks/char-counter";
import { LinkifiedText } from "@/components/features/player-tasks/linkified-text";
import { PLAYER_TASK_MAX_LENGTH } from "@/lib/supabase/queries/player-tasks";
import { formatTaskPerson } from "@/lib/utils/player-tasks";
import { formatJstDateTimeCompact } from "@/lib/utils/datetime";
import type { PlayerTask } from "@/types";

interface TaskCardProps {
  task: PlayerTask;
  /** 監督・コーチ・サイト管理者（コメント追加・クリアができる）か。クリア済みの課題では使わない */
  canManage: boolean;
  /** ログイン中のユーザーが登録者本人で、編集（未クリアのみ）・削除ができるか */
  isOwner: boolean;
  /** 本文の編集中か */
  isEditing: boolean;
  /** 別の課題の本文を編集中か（編集は同時に 1 件だけ。入力中の内容を失わないよう編集ボタンを押せなくする） */
  isAnotherTaskEditing: boolean;
  /** 編集中の本文 */
  editDraft: string;
  onEditDraftChange: (value: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onEditSubmit: () => void;
  isEditSubmitting: boolean;
  onRequestDelete: () => void;
  isDeleting: boolean;
  /** 入力中のコメント */
  commentDraft: string;
  onCommentDraftChange: (value: string) => void;
  onCommentSubmit: () => void;
  isCommentSubmitting: boolean;
  /** この課題の操作（コメント追加・クリア・編集・削除）の失敗メッセージ */
  actionError: string | null;
  onRequestClear: () => void;
  isClearing: boolean;
  /** 操作中は他の操作を受け付けない */
  disabled: boolean;
}

/** 課題画面の 1 件分のカード（取り組み中・クリア済み共通） */
export function TaskCard({
  task,
  canManage,
  isOwner,
  isEditing,
  isAnotherTaskEditing,
  editDraft,
  onEditDraftChange,
  onStartEdit,
  onCancelEdit,
  onEditSubmit,
  isEditSubmitting,
  onRequestDelete,
  isDeleting,
  commentDraft,
  onCommentDraftChange,
  onCommentSubmit,
  isCommentSubmitting,
  actionError,
  onRequestClear,
  isClearing,
  disabled,
}: TaskCardProps) {
  const isCleared = task.cleared_at !== null;
  const showActions = canManage && !isCleared;
  // 編集は未クリアの課題のみ。削除はクリア済みも可（どちらも登録者本人のみ）
  const canEdit = isOwner && !isCleared;
  const canDelete = isOwner;
  // 本文の編集中は、同じ課題のコメント追加・クリア・削除を受け付けない
  const actionsDisabled = disabled || isEditing;
  const comments = task.comments ?? [];
  const trimmedDraft = commentDraft.trim();
  const canSubmitComment =
    trimmedDraft.length > 0 && trimmedDraft.length <= PLAYER_TASK_MAX_LENGTH && !actionsDisabled;
  const commentInputId = `task-comment-${task.id}`;
  const trimmedEditDraft = editDraft.trim();
  const canSubmitEdit =
    trimmedEditDraft.length > 0 &&
    trimmedEditDraft.length <= PLAYER_TASK_MAX_LENGTH &&
    trimmedEditDraft !== task.content &&
    !disabled;
  const editInputId = `task-edit-${task.id}`;

  // 編集を終えたら（保存・キャンセル）「編集」ボタンにフォーカスを戻す。
  // 保存直後は再読み込みが終わるまでボタンが disabled（フォーカスできない）ため、押せるようになるまで待つ。
  // クリア済み・削除済みになってボタンが無いときは何もしない
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditingRef = useRef(isEditing);
  const pendingEditFocusRef = useRef(false);
  useEffect(() => {
    if (wasEditingRef.current && !isEditing) pendingEditFocusRef.current = true;
    wasEditingRef.current = isEditing;
    if (isEditing) {
      pendingEditFocusRef.current = false;
      return;
    }
    if (pendingEditFocusRef.current && !disabled && editButtonRef.current) {
      editButtonRef.current.focus();
      pendingEditFocusRef.current = false;
    }
  }, [isEditing, disabled]);

  return (
    <article
      id={`task-${task.id}`}
      className={`scroll-mt-32 rounded-xl border bg-white p-4 shadow-sm lg:scroll-mt-4 ${
        isCleared ? "border-green-200" : "border-gray-200"
      }`}
    >
      {isCleared && task.cleared_at && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Badge variant="primary" className="gap-1">
            <svg
              className="h-3.5 w-3.5"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2.5}
              stroke="currentColor"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
            </svg>
            クリア
          </Badge>
          <span className="text-[11px] text-gray-500">
            クリア: {formatTaskPerson(task.clearer, task.clearer_role)}{" "}
            {formatJstDateTimeCompact(task.cleared_at)}
          </span>
        </div>
      )}

      {isEditing ? (
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmitEdit) onEditSubmit();
          }}
        >
          <label htmlFor={editInputId} className="sr-only">
            課題の本文
          </label>
          <textarea
            id={editInputId}
            value={editDraft}
            onChange={(e) => onEditDraftChange(e.target.value)}
            maxLength={PLAYER_TASK_MAX_LENGTH}
            rows={4}
            disabled={disabled}
            // 「編集」を押した直後にそのまま入力できるようにする
            autoFocus
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
          />
          <div className="flex justify-end">
            <CharCounter length={editDraft.length} />
          </div>
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              className="min-h-[44px] flex-1"
              disabled={!canSubmitEdit}
            >
              {isEditSubmitting ? "保存中..." : "保存"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px] flex-1"
              onClick={onCancelEdit}
              disabled={disabled}
            >
              キャンセル
            </Button>
          </div>
        </form>
      ) : (
        <p className="whitespace-pre-wrap break-words text-sm text-gray-900">
          <LinkifiedText text={task.content} />
        </p>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2">
        <p className="text-[11px] text-gray-500">
          登録: {formatTaskPerson(task.creator, task.creator_role)}{" "}
          {formatJstDateTimeCompact(task.created_at)}
          {task.updated_at && "（編集済み）"}
        </p>
        {!isEditing && (canEdit || canDelete) && (
          <div className="flex items-center gap-1">
            {canEdit && (
              <Button
                ref={editButtonRef}
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-[44px] px-3 text-xs text-gray-600"
                onClick={onStartEdit}
                disabled={disabled || isAnotherTaskEditing}
              >
                編集
              </Button>
            )}
            {canDelete && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-[44px] px-3 text-xs text-red-600 hover:bg-red-50"
                onClick={onRequestDelete}
                disabled={disabled}
              >
                {isDeleting ? "削除中..." : "削除"}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* コメント（古い順） */}
      <div className="mt-3 border-t border-gray-100 pt-3">
        <p className="text-xs font-medium text-gray-500">コメント {comments.length}件</p>
        {comments.length > 0 && (
          <ul className="mt-2 space-y-2">
            {comments.map((comment) => (
              <li key={comment.id} className="rounded-lg bg-gray-50 p-2">
                <p className="whitespace-pre-wrap break-words text-sm text-gray-800">
                  <LinkifiedText text={comment.content} />
                </p>
                <p className="mt-1 text-[11px] text-gray-500">
                  {formatTaskPerson(comment.creator, comment.creator_role)}{" "}
                  {formatJstDateTimeCompact(comment.created_at)}
                </p>
              </li>
            ))}
          </ul>
        )}

        {showActions && (
          <form
            className="mt-3 space-y-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmitComment) onCommentSubmit();
            }}
          >
            <label htmlFor={commentInputId} className="sr-only">
              コメント
            </label>
            <textarea
              id={commentInputId}
              value={commentDraft}
              onChange={(e) => onCommentDraftChange(e.target.value)}
              maxLength={PLAYER_TASK_MAX_LENGTH}
              rows={2}
              placeholder="途中経過のコメントを入力"
              disabled={actionsDisabled}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
            />
            <div className="flex items-center justify-between gap-2">
              <CharCounter length={commentDraft.length} />
              <Button
                type="submit"
                size="sm"
                className="min-h-[44px]"
                disabled={!canSubmitComment}
              >
                {isCommentSubmitting ? "追加中..." : "コメントを追加"}
              </Button>
            </div>
          </form>
        )}
      </div>

      {actionError && (
        <p className="mt-2 text-xs text-red-600" role="alert">
          {actionError}
        </p>
      )}

      {showActions && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <Button
            type="button"
            variant="outline"
            className="min-h-[44px] w-full border-green-600 text-green-700 hover:bg-green-50"
            onClick={onRequestClear}
            disabled={actionsDisabled}
          >
            {isClearing ? "処理中..." : "クリアにする"}
          </Button>
        </div>
      )}
    </article>
  );
}
