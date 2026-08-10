"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { useSignedImageUrls } from "@/hooks/useSignedImageUrl";
import {
  getAlbums,
  getStorageUsage,
  getPendingReportCount,
} from "@/lib/supabase/queries/albums";
import type { Album } from "@/types";

type AlbumWithMeta = Album & { event_title: string | null; photo_count: number };
type ViewMode = "event" | "month";

// ストレージ使用量の目安上限（Supabase 無料枠 1GB）
const STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;

function formatMonth(monthStr: string) {
  const [year, month] = monthStr.split("-");
  return `${year}年${parseInt(month)}月`;
}

function getMonth(dateStr: string) {
  return dateStr.slice(0, 7); // "2026-03"
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AlbumsPage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canUploadPhotos, hasPermission } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [viewMode, setViewMode] = useState<ViewMode>("event");
  const [albums, setAlbums] = useState<AlbumWithMeta[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ストレージ使用量（director / is_admin のみ表示、取得結果はページ滞在中キャッシュ）
  const canViewUsage = hasPermission(["director"]);
  const [usage, setUsage] = useState<{ totalBytes: number; fileCount: number } | null>(null);
  const [usageLoaded, setUsageLoaded] = useState(false);

  // 未対応の写真報告件数（director / is_admin のみ、F-ALB-003）
  const [pendingReports, setPendingReports] = useState(0);

  useEffect(() => {
    if (!currentTeam || !canViewUsage) return;
    let cancelled = false;
    getPendingReportCount(currentTeam.id)
      .then((count) => {
        if (!cancelled) setPendingReports(count);
      })
      .catch((err) => {
        console.error("報告件数の取得に失敗しました:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTeam, canViewUsage]);

  useEffect(() => {
    if (!currentTeam || !canViewUsage || usageLoaded) return;
    let cancelled = false;
    const loadUsage = async () => {
      try {
        const result = await getStorageUsage(currentTeam.id);
        if (!cancelled) setUsage(result);
      } catch (err) {
        // 使用量の取得失敗はアルバム一覧の表示に影響させない
        console.error("ストレージ使用量の取得に失敗しました:", err);
      } finally {
        if (!cancelled) setUsageLoaded(true);
      }
    };
    loadUsage();
    return () => {
      cancelled = true;
    };
  }, [currentTeam, canViewUsage, usageLoaded]);

  const fetchAlbums = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getAlbums(currentTeam.id);
      setAlbums(data);
    } catch (err) {
      console.error("アルバム取得エラー:", err);
      setError("アルバムの読み込みに失敗しました");
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (!teamLoading) {
      fetchAlbums();
    }
  }, [teamLoading, fetchAlbums]);

  // カバー写真の URL を署名URLへ一括解決（albums バケットは private）
  const coverUrlMap = useSignedImageUrls(
    albums.flatMap((a) => (a.cover_photo_url ? [a.cover_photo_url] : []))
  );

  // 月別グルーピング
  const albumsByMonth = albums.reduce<Record<string, AlbumWithMeta[]>>(
    (acc, album) => {
      const key = getMonth(album.created_at);
      if (!acc[key]) acc[key] = [];
      acc[key].push(album);
      return acc;
    },
    {}
  );

  // イベント別
  const eventAlbums = albums.filter((a) => a.event_id);
  const otherAlbums = albums.filter((a) => !a.event_id);

  if (teamLoading || isLoading) {
    return <Loading text="アルバムを読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchAlbums} />;
  }

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">アルバム</h2>
        {canUploadPhotos() && (
          <Link href="/albums/upload">
            <Button size="sm">+ アップロード</Button>
          </Link>
        )}
      </div>

      {/* 報告一覧へのリンク（F-ALB-003: director / is_admin のみ） */}
      {canViewUsage && (
        <Link
          href="/albums/reports"
          className="flex min-h-[44px] items-center justify-between border-b border-gray-100 bg-white px-4 py-2"
        >
          <span className="text-xs font-medium text-gray-700">
            写真の報告一覧
          </span>
          <span className="flex items-center gap-1.5">
            {pendingReports > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                {pendingReports}
              </span>
            )}
            <svg
              className="h-4 w-4 text-gray-400"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m8.25 4.5 7.5 7.5-7.5 7.5"
              />
            </svg>
          </span>
        </Link>
      )}

      {/* ストレージ使用量（F-ALB-003: director / is_admin のみ） */}
      {canViewUsage && usage && (() => {
        const percent = Math.min(100, (usage.totalBytes / STORAGE_LIMIT_BYTES) * 100);
        const barColor =
          percent > 90
            ? "bg-red-500"
            : percent > 80
              ? "bg-yellow-500"
              : "bg-green-500";
        return (
          <div className="border-b border-gray-100 bg-white px-4 py-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-gray-700">ストレージ使用量</span>
              <span className="text-gray-500">
                {formatBytes(usage.totalBytes)} / 1 GB ・ {usage.fileCount}枚
              </span>
            </div>
            <div
              className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-gray-100"
              role="progressbar"
              aria-valuenow={Math.round(percent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="ストレージ使用率"
            >
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${percent}%` }}
              />
            </div>
            {percent > 80 && (
              <p className={`mt-1 text-[10px] ${percent > 90 ? "text-red-600" : "text-yellow-600"}`}>
                {percent > 90
                  ? "ストレージ容量が残りわずかです。不要な写真の削除を検討してください。"
                  : "ストレージ使用量が80%を超えています。"}
              </p>
            )}
          </div>
        );
      })()}

      {/* 表示切替 */}
      <div className="flex gap-2 bg-white px-4 py-2">
        <button
          onClick={() => setViewMode("event")}
          className={`flex min-h-[44px] items-center rounded-full px-4 text-xs font-medium transition-colors ${
            viewMode === "event"
              ? "bg-green-600 text-white"
              : "bg-gray-100 text-gray-600"
          }`}
        >
          イベント別
        </button>
        <button
          onClick={() => setViewMode("month")}
          className={`flex min-h-[44px] items-center rounded-full px-4 text-xs font-medium transition-colors ${
            viewMode === "month"
              ? "bg-green-600 text-white"
              : "bg-gray-100 text-gray-600"
          }`}
        >
          月別
        </button>
      </div>

      {/* アルバム一覧 */}
      <div className="p-4">
        {albums.length === 0 ? (
          <EmptyState
            icon={
              <svg
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Z"
                />
              </svg>
            }
            title="アルバムがありません"
            description="写真をアップロードして最初のアルバムを作りましょう"
          />
        ) : viewMode === "event" ? (
          <div className="space-y-4">
            {eventAlbums.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-gray-500">
                  イベント
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {eventAlbums.map((album) => (
                    <AlbumCard
                      key={album.id}
                      album={album}
                      coverUrl={
                        album.cover_photo_url
                          ? (coverUrlMap[album.cover_photo_url] ?? null)
                          : null
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            {otherAlbums.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-gray-500">
                  その他
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {otherAlbums.map((album) => (
                    <AlbumCard
                      key={album.id}
                      album={album}
                      coverUrl={
                        album.cover_photo_url
                          ? (coverUrlMap[album.cover_photo_url] ?? null)
                          : null
                      }
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(albumsByMonth)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([month, monthAlbums]) => (
                <div key={month}>
                  <h3 className="mb-2 text-xs font-semibold text-gray-500">
                    {formatMonth(month)}
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    {monthAlbums.map((album) => (
                      <AlbumCard
                        key={album.id}
                        album={album}
                        coverUrl={
                          album.cover_photo_url
                            ? (coverUrlMap[album.cover_photo_url] ?? null)
                            : null
                        }
                      />
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AlbumCard({
  album,
  coverUrl,
}: {
  album: AlbumWithMeta;
  /** 署名URL解決済みのカバー写真URL（解決中は null） */
  coverUrl: string | null;
}) {
  return (
    <Link href={`/albums/${album.id}`}>
      <Card className="overflow-hidden transition-colors hover:bg-gray-50">
        {/* サムネイル */}
        <div className="relative flex h-28 items-center justify-center bg-gray-100">
          {coverUrl ? (
            <Image
              src={coverUrl}
              alt={album.title}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 50vw, 200px"
            />
          ) : album.cover_photo_url ? (
            // 署名URL解決中のプレースホルダー
            <div className="absolute inset-0 animate-pulse bg-gray-200" />
          ) : (
            <svg
              className="h-10 w-10 text-gray-300"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Z"
              />
            </svg>
          )}
        </div>
        <div className="p-2">
          <p className="truncate text-sm font-medium text-gray-900">
            {album.title}
          </p>
          <div className="mt-1 flex items-center gap-2">
            {album.event_title && (
              <Badge variant="practice" className="text-[10px]">
                {album.event_title}
              </Badge>
            )}
            <span className="text-xs text-gray-400">
              {album.photo_count}枚
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
