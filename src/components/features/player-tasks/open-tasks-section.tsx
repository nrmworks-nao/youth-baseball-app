"use client";

import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { formatTaskPerson } from "@/lib/utils/player-tasks";
import { formatJstDateCompact } from "@/lib/utils/datetime";
import type { PlayerTask } from "@/types";

interface OpenTasksSectionProps {
  playerId: string;
  /** 未クリアの課題（新しい順）。null は取得中 */
  tasks: PlayerTask[] | null;
  /** 取得に失敗したときのメッセージ */
  error: string | null;
}

/** 選手ダッシュボードの「取り組み中の課題」セクション（監督・コーチ・サイト管理者・その選手の保護者のみに表示する） */
export function OpenTasksSection({ playerId, tasks, error }: OpenTasksSectionProps) {
  const tasksHref = `/players/${playerId}/tasks`;

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-2 pb-2">
        <CardTitle className="text-sm">取り組み中の課題</CardTitle>
        <Link
          href={tasksHref}
          className="flex min-h-[44px] items-center px-1 text-xs font-medium text-green-700"
        >
          すべて見る
        </Link>
      </CardHeader>
      <CardContent className="pt-0">
        {error ? (
          <p className="py-2 text-sm text-red-600">{error}</p>
        ) : tasks === null ? (
          <div className="space-y-2" aria-busy="true" aria-label="課題を読み込み中">
            {[0, 1].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-gray-100" />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <p className="py-2 text-sm text-gray-500">取り組み中の課題はありません</p>
        ) : (
          <ul className="space-y-2">
            {tasks.map((task) => (
              <li key={task.id}>
                <Link
                  href={`${tasksHref}#task-${task.id}`}
                  className="block min-h-[44px] rounded-lg border border-gray-100 bg-gray-50 p-3 hover:bg-gray-100"
                >
                  <p className="line-clamp-2 whitespace-pre-wrap break-words text-sm text-gray-900">
                    {task.content}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-gray-500">
                    <span>
                      {formatTaskPerson(task.creator, task.creator_role)}
                    </span>
                    <span>{formatJstDateCompact(task.created_at)}</span>
                    <span>コメント {task.comment_count ?? 0}件</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
