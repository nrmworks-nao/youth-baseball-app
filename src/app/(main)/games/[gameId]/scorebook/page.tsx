"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { useSignedImageUrls } from "@/hooks/useSignedImageUrl";
import { supabase } from "@/lib/supabase/client";
import {
  getScorebookImages,
  deleteScorebookImage,
  upsertPlayerGameStats,
} from "@/lib/supabase/queries/games";
import { getPlayers } from "@/lib/supabase/queries/players";
import { matchAnalyzedPlayers } from "@/lib/utils/player-matching";
import { stripExif } from "@/lib/utils/image-resize";
import { cn } from "@/lib/utils/cn";
import type { ScorebookImage, Player } from "@/types";
import type {
  ScorebookAnalysisResult,
  MatchedPlayerStats,
} from "@/types/scorebook-analysis";

const MAX_IMAGES = 20;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/heic"];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

const POSITION_SHORT_MAP: Record<string, string> = {
  P: "投",
  C: "捕",
  "1B": "一",
  "2B": "二",
  "3B": "三",
  SS: "遊",
  LF: "左",
  CF: "中",
  RF: "右",
};

const STATS_FIELDS = [
  "at_bats",
  "hits",
  "rbis",
  "walks",
  "strikeouts",
  "stolen_bases",
] as const;

type StatsField = (typeof STATS_FIELDS)[number];

interface PreviewImage {
  id: string;
  file: File;
  previewUrl: string;
}

function AnalysisResultTable({
  matchedStats,
  players,
  onUpdateMatch,
  onUpdateStats,
}: {
  matchedStats: MatchedPlayerStats[];
  players: Player[];
  onUpdateMatch: (index: number, playerId: string) => void;
  onUpdateStats: (index: number, field: StatsField, value: number) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b text-left text-gray-500">
            <th scope="col" className="px-1 py-1">打順</th>
            <th scope="col" className="px-1 py-1">AI読取</th>
            <th scope="col" className="px-1 py-1">選手</th>
            <th scope="col" className="px-1 py-1">守備</th>
            <th scope="col" className="px-1 py-1">打</th>
            <th scope="col" className="px-1 py-1">安</th>
            <th scope="col" className="px-1 py-1">点</th>
            <th scope="col" className="px-1 py-1">四</th>
            <th scope="col" className="px-1 py-1">三</th>
            <th scope="col" className="px-1 py-1">盗</th>
          </tr>
        </thead>
        <tbody>
          {matchedStats.map((ms, i) => (
            <tr
              key={`${ms.batting_order}-${ms.raw_name}`}
              className={cn(
                "border-b",
                ms.match_type === "unmatched" && "bg-yellow-50"
              )}
            >
              <td className="px-1 py-1 font-mono">{ms.batting_order}</td>
              <td className="px-1 py-1 text-gray-400">{ms.raw_name}</td>
              <td className="px-1 py-1">
                {ms.match_type === "unmatched" ? (
                  <select
                    className="min-h-[36px] w-20 rounded border px-1 text-xs"
                    value={ms.player_id}
                    onChange={(e) => onUpdateMatch(i, e.target.value)}
                  >
                    <option value="">-- 選択 --</option>
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.number ? ` #${p.number}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="flex items-center gap-0.5">
                    <span className="text-green-500">&#10003;</span>
                    {ms.player_name}
                  </span>
                )}
              </td>
              <td className="px-1 py-1">
                {POSITION_SHORT_MAP[ms.position] ?? ms.position}
              </td>
              {STATS_FIELDS.map((field) => (
                <td key={field} className="px-1 py-1">
                  <input
                    type="number"
                    inputMode="numeric"
                    className="min-h-[36px] w-8 rounded border px-0.5 text-center text-xs"
                    value={ms.stats[field]}
                    onChange={(e) =>
                      onUpdateStats(i, field, parseInt(e.target.value) || 0)
                    }
                    min={0}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ScorebookPage() {
  const params = useParams();
  const gameId = params.gameId as string;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { currentTeam, currentMembership, isLoading: teamLoading } =
    useCurrentTeam();
  const { canManageScorebook } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [existingImages, setExistingImages] = useState<ScorebookImage[]>([]);
  const [newImages, setNewImages] = useState<PreviewImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // ライトボックスで表示中の画像ID（位置は lightboxIndexById から都度算出する）
  const [lightboxImageId, setLightboxImageId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  // AI解析用state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] =
    useState<ScorebookAnalysisResult | null>(null);
  const [matchedStats, setMatchedStats] = useState<MatchedPlayerStats[]>([]);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [players, setPlayers] = useState<Player[]>([]);

  // HEIC ファイル警告 state
  const [heicWarning, setHeicWarning] = useState(false);

  // インラインUI用state（confirm/alert 置き換え）
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<ScorebookImage | null>(null);
  const [saveSuccessCount, setSaveSuccessCount] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showUnmatchedConfirm, setShowUnmatchedConfirm] = useState(false);
  const [pendingUnmatchedCount, setPendingUnmatchedCount] = useState(0);

  const canManage = canManageScorebook();

  // アンマウント時に最新の newImages にアクセスするための ref
  const newImagesRef = useRef(newImages);
  newImagesRef.current = newImages;

  useEffect(() => {
    const load = async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) setUserId(user.id);

        const images = await getScorebookImages(gameId);
        setExistingImages(images);
      } catch {
        setError("画像データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [gameId]);

  // 選手データを取得（currentTeam が確定してから）
  useEffect(() => {
    if (!currentTeam) return;
    getPlayers(currentTeam.id)
      .then(setPlayers)
      .catch(() => {
        setError("選手データの取得に失敗しました");
      });
  }, [currentTeam]);

  // newImages の previewUrl をアンマウント時に一括 revoke（ref 経由で最新値にアクセス）
  useEffect(() => {
    return () => {
      newImagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, []);

  const totalImages = existingImages.length + newImages.length;

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const files = e.target.files;
    if (!files) return;

    const fileArray = Array.from(files);

    if (totalImages + fileArray.length > MAX_IMAGES) {
      setError(`アップロード上限は${MAX_IMAGES}枚です`);
      return;
    }

    for (const file of fileArray) {
      if (!ACCEPTED_TYPES.includes(file.type) && !file.name.endsWith(".heic")) {
        setError("JPEG、PNG、HEIC形式の画像のみアップロードできます");
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        setError("ファイルサイズは10MB以下にしてください");
        return;
      }
    }

    // HEIC/HEIF ファイルが含まれる場合は EXIF 削除不可の警告を表示
    const hasHeic = fileArray.some(
      (file) =>
        file.type === "image/heic" ||
        file.type === "image/heif" ||
        file.name.toLowerCase().endsWith(".heic")
    );
    if (hasHeic) {
      setHeicWarning(true);
    }

    const previews: PreviewImage[] = fileArray.map((file, i) => ({
      id: `new-${Date.now()}-${i}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));

    setNewImages((prev) => [...prev, ...previews]);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const removeNewImage = (id: string) => {
    setNewImages((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const remaining = prev.filter((img) => img.id !== id);
      if (remaining.length === 0) setHeicWarning(false);
      return remaining;
    });
  };

  const handleUpload = async () => {
    if (newImages.length === 0 || !currentTeam || !userId) return;
    setUploading(true);
    setError(null);

    try {
      for (let i = 0; i < newImages.length; i++) {
        const img = newImages[i];
        const ext = img.file.name.split(".").pop() || "jpg";
        const filePath = `${currentTeam.id}/${gameId}/${Date.now()}-${i}.${ext}`;

        const strippedBlob = await stripExif(img.file);
        const { error: uploadError } = await supabase.storage
          .from("scorebooks")
          .upload(filePath, strippedBlob);

        if (uploadError) throw uploadError;

        // 注意: scorebooks バケットは private のため、この public URL 形式の文字列自体では
        // 画像を取得できない。「バケット+パスの識別子」として image_url に保存し、
        // 表示側（useSignedImageUrls）が署名URLへ解決する。
        const { data: urlData } = supabase.storage
          .from("scorebooks")
          .getPublicUrl(filePath);

        await supabase.from("game_scorebook_images").insert({
          game_id: gameId,
          team_id: currentTeam.id,
          image_url: urlData.publicUrl,
          sort_order: existingImages.length + i,
          uploaded_by: userId,
        });
      }

      // リロード（アップロード済み画像の ObjectURL を解放してからクリア）
      newImagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl));
      const images = await getScorebookImages(gameId);
      setExistingImages(images);
      setNewImages([]);
    } catch {
      setError("アップロードに失敗しました");
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteImage = async (image: ScorebookImage) => {
    setDeleteConfirmTarget(image);
  };

  const confirmDeleteImage = async () => {
    if (!deleteConfirmTarget) return;
    const image = deleteConfirmTarget;
    setDeleteConfirmTarget(null);
    try {
      // Storage上のファイルも削除
      const urlParts = image.image_url.split("/scorebooks/");
      if (urlParts.length > 1) {
        await supabase.storage.from("scorebooks").remove([urlParts[1]]);
      }

      await deleteScorebookImage(image.id);
      setExistingImages((prev) => prev.filter((img) => img.id !== image.id));
    } catch {
      setError("画像の削除に失敗しました");
    }
  };

  const handleAiAnalyze = async () => {
    if (existingImages.length === 0) {
      setAnalysisError(
        "解析する画像がありません。先にスコアブック画像をアップロードしてください。"
      );
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError(null);
    setAnalysisResult(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error("ログインセッションが無効です");
      }

      const response = await fetch("/api/scorebook/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          gameId,
          teamId: currentTeam!.id,
          imageUrls: existingImages.map((img) => img.image_url),
        }),
        signal: controller.signal,
      });

      const data = (await response.json()) as {
        result?: ScorebookAnalysisResult;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error ?? "AI解析に失敗しました");
      }

      if (!data.result) {
        throw new Error("AI解析の結果が取得できませんでした");
      }

      setAnalysisResult(data.result);
      const matched = matchAnalyzedPlayers(data.result.players, players);
      setMatchedStats(matched);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setAnalysisError(
          "AI解析がタイムアウトしました（60秒）。画像枚数を減らして再度お試しください。"
        );
      } else {
        setAnalysisError(
          err instanceof Error ? err.message : "AI解析中にエラーが発生しました"
        );
      }
    } finally {
      clearTimeout(timeoutId);
      setIsAnalyzing(false);
    }
  };

  const handleUpdateMatch = (index: number, playerId: string) => {
    setMatchedStats((prev) =>
      prev.map((ms, i) => {
        if (i !== index) return ms;
        const player = players.find((p) => p.id === playerId);
        return {
          ...ms,
          player_id: playerId,
          player_name: player?.name ?? "",
          match_type: playerId
            ? ("manual" as const)
            : ("unmatched" as const),
        } satisfies MatchedPlayerStats;
      })
    );
  };

  const handleUpdateStats = (
    index: number,
    field: StatsField,
    value: number
  ) => {
    setMatchedStats((prev) =>
      prev.map((ms, i) => {
        if (i !== index) return ms;
        return { ...ms, stats: { ...ms.stats, [field]: value } };
      })
    );
  };

  const doSaveStats = async () => {
    setShowUnmatchedConfirm(false);
    setIsSaving(true);
    setSaveError(null);
    try {
      const statsToSave = matchedStats.filter((ms) => ms.player_id);

      for (const ms of statsToSave) {
        await upsertPlayerGameStats({
          game_id: gameId,
          team_id: currentTeam!.id,
          player_id: ms.player_id,
          at_bats: ms.stats.at_bats,
          hits: ms.stats.hits,
          doubles: ms.stats.doubles,
          triples: ms.stats.triples,
          home_runs: ms.stats.home_runs,
          rbis: ms.stats.rbis,
          walks: ms.stats.walks,
          strikeouts: ms.stats.strikeouts,
          stolen_bases: ms.stats.stolen_bases,
          sacrifice_hits: ms.stats.sacrifice_hits,
          putouts: ms.stats.putouts,
          assists: ms.stats.assists,
          errors: ms.stats.errors,
          innings_pitched: ms.pitching?.innings_pitched ?? 0,
          hits_allowed: ms.pitching?.hits_allowed ?? 0,
          earned_runs: ms.pitching?.earned_runs ?? 0,
          walks_allowed: ms.pitching?.walks_allowed ?? 0,
          strikeouts_pitched: ms.pitching?.strikeouts_pitched ?? 0,
        });
      }

      setSaveSuccessCount(statsToSave.length);
      setAnalysisResult(null);
      setMatchedStats([]);
    } catch (err) {
      setSaveError(
        `成績の登録に失敗しました: ${err instanceof Error ? err.message : "不明なエラー"}`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmStats = async () => {
    const unmatchedCount = matchedStats.filter(
      (ms) => ms.match_type === "unmatched" || !ms.player_id
    ).length;

    if (unmatchedCount > 0) {
      setPendingUnmatchedCount(unmatchedCount);
      setShowUnmatchedConfirm(true);
      return;
    }

    await doSaveStats();
  };

  // 登録済み画像の URL を署名URLへ一括解決（scorebooks バケットは private）
  // ※ AI解析（/api/scorebook/analyze）へ渡す imageUrls は保存形式のままとし、変換しない
  const imageUrlMap = useSignedImageUrls(
    existingImages.map((img) => img.image_url)
  );

  // ライトボックスへ渡す画像一覧。表示順（existingImages の順）を保ったまま
  // 署名URLが解決済みのものだけを並べ、画像IDからその配列内の位置を引けるようにする
  // （未解決分をスキップしてもタップした画像とインデックスがズレないようにするため）
  const { lightboxImages, lightboxIndexById } = useMemo(() => {
    const urls: string[] = [];
    const indexById = new Map<string, number>();
    for (const img of existingImages) {
      const url = imageUrlMap[img.image_url];
      if (!url) continue;
      indexById.set(img.id, urls.length);
      urls.push(url);
    }
    return { lightboxImages: urls, lightboxIndexById: indexById };
  }, [existingImages, imageUrlMap]);

  // 開く時点の位置ではなく ID を保持し、署名URLの解決状況が変わっても
  // 別の画像を指してしまわないようにする（該当画像が消えた場合は自動的に閉じる）
  const lightboxIndex =
    lightboxImageId === null ? undefined : lightboxIndexById.get(lightboxImageId);

  const openLightbox = (imageId: string) => {
    if (!lightboxIndexById.has(imageId)) return;
    setLightboxImageId(imageId);
  };

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (!canManage) return <ErrorDisplay message="権限がありません" />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link href={`/games/${gameId}`} className="flex h-10 w-10 items-center justify-center rounded-full">
          <svg
            className="h-5 w-5 text-gray-600"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 19.5 8.25 12l7.5-7.5"
            />
          </svg>
        </Link>
        <h2 className="text-base font-bold text-gray-900">スコアブック</h2>
      </div>

      <div className="space-y-4 p-4">
        {/* アップロードエリア（試合の状態・成績登録の有無に関わらず常に表示。上限枚数のみで制限する） */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">画像登録</CardTitle>
              <span className="text-xs text-gray-400">
                {totalImages}/{MAX_IMAGES}枚
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div
              role="button"
              tabIndex={0}
              aria-label="スコアブック画像を選択（JPEG/PNG/HEIC、最大10MB）"
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 py-8 transition-colors hover:border-green-400 hover:bg-green-50"
            >
              <svg
                className="mb-2 h-8 w-8 text-gray-400"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.41a2.25 2.25 0 013.182 0l2.909 2.91m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z"
                />
              </svg>
              <span className="text-sm font-medium text-gray-600">
                タップして画像を選択
              </span>
              <span className="mt-1 text-xs text-gray-400">
                JPEG / PNG / HEIC（最大10MB）
              </span>
              <span className="mt-1 text-[11px] text-gray-400">
                スコア登録後も追加できます
              </span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFileSelect}
            />
            {error && (
              <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600">
                {error}
              </div>
            )}
            {heicWarning && (
              <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700">
                HEIC形式の画像はEXIF（位置情報等）の自動削除に対応していません。
                必要に応じてJPEGに変換してからアップロードしてください。
                <button
                  className="ml-2 underline"
                  onClick={() => setHeicWarning(false)}
                >
                  閉じる
                </button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 新規プレビュー */}
        {newImages.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                新規画像（{newImages.length}枚）
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-2">
                {newImages.map((img) => (
                  <div key={img.id} className="relative">
                    <Image
                      src={img.previewUrl}
                      alt="プレビュー"
                      width={400}
                      height={128}
                      unoptimized
                      className="h-32 w-full rounded-lg object-cover"
                    />
                    <button
                      onClick={() => removeNewImage(img.id)}
                      className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white"
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={2}
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                    <div className="mt-1 truncate text-[10px] text-gray-500">
                      {img.file.name}
                    </div>
                  </div>
                ))}
              </div>
              <Button
                className="mt-3 w-full"
                onClick={handleUpload}
                disabled={uploading}
              >
                {uploading ? "アップロード中..." : "アップロード"}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* 既存画像 */}
        {existingImages.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                登録済み画像（{existingImages.length}枚）
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-2">
                {existingImages.map((img) => (
                  <div key={img.id} className="relative">
                    {imageUrlMap[img.image_url] ? (
                      <Image
                        src={imageUrlMap[img.image_url]}
                        alt={`スコアブック ${img.sort_order + 1}`}
                        width={400}
                        height={128}
                        className="h-32 w-full cursor-pointer rounded-lg object-cover"
                        role="button"
                        tabIndex={0}
                        onClick={() => openLightbox(img.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openLightbox(img.id);
                          }
                        }}
                      />
                    ) : (
                      // 署名URL解決中のプレースホルダー
                      <div className="h-32 w-full animate-pulse rounded-lg bg-gray-200" />
                    )}
                    {(canManage || img.uploaded_by === userId) && (
                      <button
                        onClick={() => handleDeleteImage(img)}
                        className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-red-500/80 text-white"
                      >
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          strokeWidth={2}
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M6 18L18 6M6 6l12 12"
                          />
                        </svg>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 削除確認ダイアログ */}
        {deleteConfirmTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-confirm-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          >
            <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
              <h3 id="delete-confirm-title" className="mb-2 text-sm font-bold text-gray-900">画像を削除しますか？</h3>
              <p className="mb-4 text-xs text-gray-500">この操作は元に戻せません。</p>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setDeleteConfirmTarget(null)}>
                  キャンセル
                </Button>
                <Button className="flex-1 bg-red-500 hover:bg-red-600" onClick={confirmDeleteImage}>
                  削除
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* 画像の拡大表示（ピンチ・ホイール・ダブルタップでズーム可能） */}
        {lightboxIndex !== undefined && (
          <ImageLightbox
            // 署名URLの遅延解決で lightboxImages の構成が変わっても
            // 内部の index がズレないよう、対象画像ごとにマウントし直す
            key={lightboxImageId}
            images={lightboxImages}
            initialIndex={lightboxIndex}
            onClose={() => setLightboxImageId(null)}
          />
        )}

        {/* AI解析 */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">AI解析</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* 解析ボタン（解析中でないとき表示） */}
            {!isAnalyzing && !analysisResult && (
              <Button
                className="w-full"
                onClick={handleAiAnalyze}
                disabled={existingImages.length === 0 || uploading}
              >
                AI解析を実行
              </Button>
            )}

            {existingImages.length === 0 && !isAnalyzing && !analysisResult && (
              <p className="text-center text-xs text-gray-400">
                スコアブック画像をアップロードしてから解析してください
              </p>
            )}

            {/* 登録成功通知（成績確定後は解析結果をクリアするため、解析結果ブロックの外で表示する） */}
            {saveSuccessCount !== null && (
              <div role="status" className="rounded-lg bg-green-50 p-3 text-xs text-green-700">
                {saveSuccessCount}人の成績を登録しました。スコアブック写真は登録後も追加・削除できます。
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={() => setSaveSuccessCount(null)}
                >
                  閉じる
                </Button>
              </div>
            )}

            {/* エラー表示 */}
            {analysisError && (
              <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600">
                {analysisError}
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={handleAiAnalyze}
                >
                  再試行
                </Button>
              </div>
            )}

            {/* 解析中のプログレス表示 */}
            {isAnalyzing && (
              <div className="rounded-lg bg-blue-50 p-4">
                <div className="mb-2 flex items-center gap-2">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
                  <span className="text-sm font-medium text-blue-700">
                    スコアブックを解析中...
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-blue-100">
                  <div className="h-full w-[60%] animate-pulse rounded-full bg-blue-500" />
                </div>
                <p className="mt-2 text-xs text-blue-500">
                  画像の読み取りと解析には最大60秒かかります
                </p>
              </div>
            )}

            {/* 解析結果表示 */}
            {analysisResult && matchedStats.length > 0 && (
              <div className="space-y-3">
                {/* 信頼度と注意事項 */}
                <div className="rounded-lg bg-green-50 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-green-700">
                      解析完了
                    </span>
                    <span className="text-xs text-green-600">
                      信頼度: {Math.round(analysisResult.confidence * 100)}%
                    </span>
                  </div>
                  {analysisResult.notes && (
                    <p className="mt-1 text-xs text-green-600">
                      {analysisResult.notes}
                    </p>
                  )}
                </div>

                {/* 解析結果テーブル */}
                <AnalysisResultTable
                  matchedStats={matchedStats}
                  players={players}
                  onUpdateMatch={handleUpdateMatch}
                  onUpdateStats={handleUpdateStats}
                />

                {/* 未マッチ選手確認ダイアログ */}
                {showUnmatchedConfirm && (
                  <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3">
                    <p className="mb-2 text-xs font-medium text-yellow-800">
                      {pendingUnmatchedCount}人の選手がまだマッチングされていません。
                    </p>
                    <p className="mb-3 text-xs text-yellow-700">マッチング済みの選手のみ登録しますか？</p>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" className="flex-1" onClick={() => setShowUnmatchedConfirm(false)}>
                        戻る
                      </Button>
                      <Button size="sm" className="flex-1" onClick={doSaveStats}>
                        マッチング済みのみ登録
                      </Button>
                    </div>
                  </div>
                )}

                {/* 登録エラー */}
                {saveError && (
                  <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600">
                    {saveError}
                  </div>
                )}

                {/* アクションボタン */}
                {!showUnmatchedConfirm && saveSuccessCount === null && (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setAnalysisResult(null);
                        setMatchedStats([]);
                        setAnalysisError(null);
                      }}
                    >
                      キャンセル
                    </Button>
                    <Button
                      className="flex-1"
                      onClick={handleConfirmStats}
                      disabled={isSaving}
                    >
                      {isSaving ? "保存中..." : "成績を確定する"}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
