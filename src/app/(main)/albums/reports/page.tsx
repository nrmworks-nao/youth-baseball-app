"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { useSignedImageUrls } from "@/hooks/useSignedImageUrl";
import {
  getPhotoReports,
  resolvePhotoReport,
} from "@/lib/supabase/queries/albums";
import type { PhotoReport } from "@/types";

const STATUS_LABELS: Record<string, string> = {
  resolved_deleted: "削除済み",
  resolved_dismissed: "却下",
};

export default function PhotoReportsPage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { hasPermission } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );

  const [reports, setReports] = useState<PhotoReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  // 削除確認
  const [deleteTarget, setDeleteTarget] = useState<PhotoReport | null>(null);

  const canManage = hasPermission(["director"]);

  const loadData = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getPhotoReports(currentTeam.id);
      setReports(data);
    } catch (err) {
      console.error("報告一覧の取得エラー:", err);
      setError("報告一覧の取得に失敗しました");
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    loadData();
  }, [teamLoading, currentTeam, loadData]);

  const handleResolve = async (
    report: PhotoReport,
    action: "resolved_deleted" | "resolved_dismissed"
  ) => {
    setResolvingId(report.id);
    setError(null);
    try {
      await resolvePhotoReport(report.id, action);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      console.error("報告対応エラー:", err);
      setError("報告への対応に失敗しました");
    } finally {
      setResolvingId(null);
    }
  };

  // 報告写真の URL を署名URLへ一括解決（albums バケットは private）
  const photoUrlMap = useSignedImageUrls(
    reports.flatMap((r) => (r.photo ? [r.photo.photo_url] : []))
  );

  if (teamLoading || isLoading) return <Loading text="報告を読み込み中..." />;
  if (!canManage) return <ErrorDisplay message="権限がありません" />;

  const pending = reports.filter((r) => r.status === "pending");
  const resolved = reports.filter((r) => r.status !== "pending");

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href="/albums"
          className="-ml-2 flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-400"
        >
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
        <div>
          <h2 className="text-base font-bold text-gray-900">写真の報告一覧</h2>
          <p className="text-xs text-gray-500">未対応 {pending.length}件</p>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-2 rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      <div className="space-y-3 p-4">
        {pending.length === 0 ? (
          <EmptyState
            title="未対応の報告はありません"
            description="報告が届くとここに表示されます"
          />
        ) : (
          pending.map((report) => (
            <Card key={report.id}>
              <CardContent className="p-3">
                <div className="flex items-start gap-3">
                  {/* 写真サムネイル */}
                  <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-lg bg-gray-100">
                    {report.photo && photoUrlMap[report.photo.photo_url] ? (
                      <Image
                        src={photoUrlMap[report.photo.photo_url]}
                        alt="報告された写真"
                        fill
                        className="object-cover"
                        sizes="80px"
                      />
                    ) : report.photo ? (
                      // 署名URL解決中のプレースホルダー
                      <div className="absolute inset-0 animate-pulse bg-gray-200" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-gray-400">
                        削除済み
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900">
                      {report.reason}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      報告者: {report.reporter_name} ・{" "}
                      {new Date(report.created_at).toLocaleDateString("ja-JP", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </p>
                    {report.photo && (
                      <Link
                        href={`/albums/${report.photo.album_id}`}
                        className="mt-1 inline-block text-xs text-green-600 underline"
                      >
                        アルバムを開く
                      </Link>
                    )}
                    <div className="mt-2 flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setDeleteTarget(report)}
                        disabled={resolvingId === report.id || !report.photo}
                      >
                        写真を削除
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleResolve(report, "resolved_dismissed")}
                        disabled={resolvingId === report.id}
                      >
                        {resolvingId === report.id ? "処理中..." : "却下"}
                      </Button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}

        {/* 対応済み履歴（折りたたみ） */}
        {resolved.length > 0 && (
          <div>
            <button
              onClick={() => setShowResolved((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-lg bg-gray-50 px-3 text-sm text-gray-600"
            >
              <span>対応済みの報告（{resolved.length}件）</span>
              <span>{showResolved ? "▲" : "▼"}</span>
            </button>
            {showResolved && (
              <div className="mt-2 space-y-2">
                {resolved.map((report) => (
                  <Card key={report.id} className="bg-gray-50">
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm text-gray-700">
                            {report.reason}
                          </p>
                          <p className="mt-0.5 text-xs text-gray-400">
                            報告者: {report.reporter_name} ・{" "}
                            {report.resolved_at &&
                              new Date(report.resolved_at).toLocaleDateString(
                                "ja-JP"
                              )}
                          </p>
                        </div>
                        <span className="flex-shrink-0 rounded-full bg-gray-200 px-2 py-0.5 text-[10px] text-gray-600">
                          {STATUS_LABELS[report.status] ?? report.status}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 削除確認ダイアログ */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-delete-title"
            className="mx-4 w-full max-w-sm rounded-xl bg-white p-6"
          >
            <h3
              id="report-delete-title"
              className="text-base font-bold text-gray-900"
            >
              報告された写真を削除しますか？
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              この操作は取り消せません。写真は完全に削除され、この写真への報告もクローズされます。
            </p>
            <div className="mt-4 flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setDeleteTarget(null)}
                disabled={resolvingId !== null}
              >
                キャンセル
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                onClick={() => handleResolve(deleteTarget, "resolved_deleted")}
                disabled={resolvingId !== null}
              >
                {resolvingId ? "削除中..." : "削除する"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
