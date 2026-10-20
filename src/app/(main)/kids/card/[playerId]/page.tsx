"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams } from "next/navigation";
import { TradingPlayerCard } from "@/components/features/kids/trading-player-card";
import { Button } from "@/components/ui/button";
import { ImageCropper } from "@/components/ui/image-cropper";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { supabase } from "@/lib/supabase/client";
import { getAuthUser } from "@/lib/supabase/my-data";
import { resolveSignedImageUrl } from "@/hooks/useSignedImageUrl";
import { getPlayerBadges } from "@/lib/supabase/queries/kids";
import {
  getPlayer,
  getMyChildren,
  getPlayerMeasurements,
  getPlayerFitnessRecords,
} from "@/lib/supabase/queries/players";
import {
  ACCEPTED_TYPES,
  CardImageError,
  fetchImageAsDataUrl,
  uploadPlayerCardImage,
} from "@/lib/supabase/storage";
import { CARD_IMAGE_ASPECT_RATIO } from "@/lib/utils/card-image-resize";
import { buildPlayerCardMeasurements } from "@/lib/utils/player-card-measurements";
import {
  buildPlayerCardFileName,
  downloadBlob,
  renderCardToPngBlob,
  shareCardImage,
} from "@/lib/utils/player-card-export";
import type { Player, PlayerBadge, PlayerFitnessRecord, PlayerMeasurement } from "@/types";

/** 完了メッセージ（トースト）を表示しておく時間（ミリ秒） */
const TOAST_DURATION_MS = 3000;

/**
 * カードの高さの上限（CSS 変数 --card-max-h）。カード全体がスクロールなしで1画面に収まるようにする。
 * - モバイル（lg 未満）: 画面の高さ − 固定ヘッダー 108px − 下部タブ 65px − このページの見出し 49px
 *   − 上の余白 16px − 下のすき間 8px。ヘッダーは (main)/layout.tsx の TeamBrandingHeader
 *   （バナー h-20 = 80px ＋ ユーザー名の行 28px。行がまだ出ていないときは 80px で、その分は余裕になる）、
 *   下部タブは h-16 = 64px ＋ 上の枠線 1px
 * - lg 以上: ヘッダー・下部タブはなく左のサイドバーのため、画面の高さ − 見出し 49px − 上の余白 16px − 下のすき間 8px
 * 画面の高さは 100dvh（アドレスバーの表示・非表示に追従）。dvh に対応していないブラウザでは 100vh にする。
 * カスタムプロパティは値を検証しないため、vh 版と dvh 版を並べると dvh 非対応でも dvh 版が勝ち、
 * 使う側（幅の calc）で無効になってしまう。そのため dvh 版は @supports (height: 100dvh) の中だけで指定する。
 * レイアウトのヘッダー・下部タブの高さを変えたら、ここも合わせること。
 */
const CARD_MAX_HEIGHT_CLASS =
  "[--card-max-h:calc(100vh_-_246px)] supports-[height:100dvh]:[--card-max-h:calc(100dvh_-_246px)] lg:[--card-max-h:calc(100vh_-_73px)] lg:supports-[height:100dvh]:[--card-max-h:calc(100dvh_-_73px)]";

/** 画像化・共有の処理中の種類 */
type ExportAction = "download" | "share";

export default function PlayerCardPage() {
  const params = useParams();
  const playerId = params.playerId as string;
  const [player, setPlayer] = useState<Player | null>(null);
  const [badges, setBadges] = useState<PlayerBadge[]>([]);
  const [bodyRecords, setBodyRecords] = useState<PlayerMeasurement[]>([]);
  const [fitnessRecords, setFitnessRecords] = useState<PlayerFitnessRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);

  // カード写真（data URL）。画像化で写真が欠けないよう、署名URLの画像を取得してページ内に取り込む
  const [photoState, setPhotoState] = useState<{ url: string; dataUrl: string | null } | null>(
    null
  );

  // カード写真のアップロード
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // 切り抜き待ちの選択ファイル（null = 切り抜き画面を出さない）
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);

  // 画像化・ダウンロード・共有
  const cardRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState<ExportAction | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // 共有シートを開けなかった（タップの有効時間切れ）ときに作った画像。次のタップですぐ共有する
  const [pendingShareBlob, setPendingShareBlob] = useState<Blob | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [playerData, badgesData, bodyData, fitnessData] = await Promise.all([
        getPlayer(playerId),
        getPlayerBadges(playerId),
        getPlayerMeasurements(playerId),
        getPlayerFitnessRecords(playerId),
      ]);
      setPlayer(playerData);
      setBadges(badgesData);
      setBodyRecords(bodyData);
      setFitnessRecords(fitnessData);

      // 編集権限チェック
      const user = await getAuthUser();
      if (user) {
        const { data: myMember } = await supabase
          .from("team_members")
          .select("permission_group, is_admin")
          .eq("user_id", user.id)
          .eq("team_id", playerData.team_id)
          .eq("is_active", true)
          .single();

        const isAdmin =
          myMember?.is_admin === true ||
          myMember?.permission_group === "vice_president";

        const myChildren = await getMyChildren(user.id, playerData.team_id);
        const isMyChild = myChildren.some(
          (c) => c.players?.id === playerId || c.player_id === playerId
        );
        setCanEdit(isAdmin || isMyChild);
      }
    } catch {
      setError("選手カードの取得に失敗しました");
    } finally {
      setLoading(false);
    }
  }, [playerId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const cardImageUrl = player?.card_image_url ?? null;

  // カード写真を署名URL経由で取得し data URL にする（url が変わったら取り直す）
  useEffect(() => {
    if (!cardImageUrl) return;
    let cancelled = false;
    fetchImageAsDataUrl(resolveSignedImageUrl, cardImageUrl)
      .then((dataUrl) => {
        if (!cancelled) setPhotoState({ url: cardImageUrl, dataUrl });
      })
      .catch(() => {
        if (!cancelled) setPhotoState({ url: cardImageUrl, dataUrl: null });
      });
    return () => {
      cancelled = true;
    };
  }, [cardImageUrl]);

  // 表示中の url の取得結果だけを使う（写真の変更直後に古い写真を出さない）
  const currentPhoto = cardImageUrl && photoState?.url === cardImageUrl ? photoState : null;
  const photoSrc = currentPhoto?.dataUrl ?? null;
  const photoLoading = cardImageUrl != null && currentPhoto == null;
  // 写真は設定済みだが取得できなかった（カードには背番号のプレースホルダーが出る）
  const photoError = currentPhoto != null && currentPhoto.dataUrl == null;

  const measurements = useMemo(
    () => buildPlayerCardMeasurements(bodyRecords, fitnessRecords),
    [bodyRecords, fitnessRecords]
  );

  // カードの内容が変わったら、共有待ちの画像は古くなるので捨てる
  useEffect(() => {
    setPendingShareBlob(null);
  }, [player, badges, measurements, photoSrc]);

  // 完了メッセージは一定時間で消す
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  /** 切り抜き済み（または HEIC/HEIF の元ファイル）のカード写真をアップロードする */
  const uploadCardImage = async (file: File) => {
    if (!player) return;
    setIsUploading(true);
    setUploadError(null);
    try {
      const url = await uploadPlayerCardImage(file, player.team_id, player.id);
      setPlayer((prev) => (prev ? { ...prev, card_image_url: url } : prev));
    } catch (err) {
      // 画像の形式・変換のエラーはその内容を、Storage / DB のエラーは一般的な文言を出す
      setUploadError(
        err instanceof CardImageError ? err.message : "カード写真のアップロードに失敗しました"
      );
    } finally {
      setIsUploading(false);
    }
  };

  // アイコン画像の PlayerPhotoUpload と同じ流れ: ファイル選択 → 切り抜き画面（2:3）→ 確定でアップロード
  const handleCardImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 同じファイルを選び直せるよう先にリセット（キャンセル後の選び直しも含む）
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file || !player) return;
    setUploadError(null);

    // カメラ起動のため accept="image/*" としており対応外の形式も選択され得る
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setUploadError("JPEG / PNG / HEIC形式の画像を選択してください");
      return;
    }

    // HEIC/HEIF はブラウザの <img> で描画できず切り抜き画面を出せないため、そのままアップロードする
    // （uploadPlayerCardImage が描き直せない環境ではエラーにする。カードの枠では中央が表示される）
    if (file.type === "image/heic" || file.type === "image/heif") {
      await uploadCardImage(file);
    } else {
      setPendingCropFile(file);
    }
  };

  /** カード要素を PNG にする（写真の読み込み待ちの間は呼ばれない） */
  const renderCard = async (): Promise<Blob> => {
    if (!cardRef.current) throw new Error("カードが表示されていません");
    return renderCardToPngBlob(cardRef.current);
  };

  const handleDownload = async () => {
    if (!player || !canEdit) return;
    setExporting("download");
    setExportError(null);
    try {
      const blob = await renderCard();
      downloadBlob(blob, buildPlayerCardFileName(player.name));
      setToastMessage("カード画像を保存しました");
    } catch {
      setExportError("カード画像の作成に失敗しました。もう一度お試しください");
    } finally {
      setExporting(null);
    }
  };

  const handleShare = async () => {
    if (!player || !canEdit) return;
    setExporting("share");
    setExportError(null);
    try {
      const fileName = buildPlayerCardFileName(player.name);
      const retrying = pendingShareBlob != null;
      const blob = pendingShareBlob ?? (await renderCard());
      const result = await shareCardImage(blob, fileName);
      if (result === "needs-retap" && retrying) {
        // 作った画像ですぐ共有しても開けない環境では、ダウンロードに切り替える
        setPendingShareBlob(null);
        downloadBlob(blob, fileName);
        setToastMessage("画像を保存しました。LINE で送ってください");
        return;
      }
      if (result === "needs-retap") {
        setPendingShareBlob(blob);
        setToastMessage("画像の準備ができました。もう一度「LINEで共有」を押してください");
        return;
      }
      setPendingShareBlob(null);
      if (result === "downloaded") {
        setToastMessage("画像を保存しました。LINE で送ってください");
      }
    } catch {
      setExportError("カード画像の共有に失敗しました。「ダウンロード」から保存してください");
    } finally {
      setExporting(null);
    }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorDisplay message={error} onRetry={loadData} />;
  if (!player) return <EmptyState title="選手が見つかりません" />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">マイ選手カード</h2>
      </div>

      <div className="space-y-4 p-4">
        {/* メインカード（縦長のトレーディングカード。この要素全体を画像化する） */}
        <TradingPlayerCard
          ref={cardRef}
          className={CARD_MAX_HEIGHT_CLASS}
          name={player.name}
          number={player.number}
          position={player.position}
          grade={player.grade}
          cardRank={player.card_rank ?? "bronze"}
          photoSrc={photoSrc}
          photoLoading={photoLoading}
          badges={badges}
          measurements={measurements}
        />

        {photoError && (
          <p className="text-center text-xs text-amber-700" role="status">
            カード写真を読み込めませんでした。ページを開き直してください
          </p>
        )}

        {/* カード写真の変更 */}
        {canEdit && (
          <div className="flex flex-col items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleCardImageChange}
            />
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
            >
              {isUploading ? (
                <>
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent"
                    aria-hidden="true"
                  />
                  アップロード中...
                </>
              ) : (
                `カード写真を${player.card_image_url ? "変更" : "設定"}`
              )}
            </Button>
            {uploadError && (
              <p className="text-center text-xs text-red-500" role="alert">
                {uploadError}
              </p>
            )}

            {/* アップロード前の切り抜き（カード写真は縦長 2:3）。キャンセルなら写真も DB も変わらない */}
            {pendingCropFile && (
              <ImageCropper
                imageFile={pendingCropFile}
                aspectRatio={CARD_IMAGE_ASPECT_RATIO}
                onCrop={(file) => {
                  setPendingCropFile(null);
                  void uploadCardImage(file);
                }}
                onCancel={() => setPendingCropFile(null)}
              />
            )}
          </div>
        )}

        {/* プロフィール情報 */}
        {(player.favorite_pro_player || player.favorite_play || player.dream) && (
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <h3 className="mb-3 text-sm font-bold text-gray-900">プロフィール</h3>
            <div className="space-y-2">
              {player.favorite_pro_player && (
                <div className="flex items-start gap-2">
                  <span className="flex-shrink-0 text-xs text-gray-500">
                    好きなプロ野球選手
                  </span>
                  <span className="text-sm font-medium text-gray-900">
                    {player.favorite_pro_player}
                  </span>
                </div>
              )}
              {player.favorite_play && (
                <div className="flex items-start gap-2">
                  <span className="flex-shrink-0 text-xs text-gray-500">
                    得意なプレー
                  </span>
                  <span className="text-sm font-medium text-gray-900">
                    {player.favorite_play}
                  </span>
                </div>
              )}
              {player.dream && (
                <div className="flex items-start gap-2">
                  <span className="flex-shrink-0 text-xs text-gray-500">
                    将来の夢
                  </span>
                  <span className="text-sm font-medium text-gray-900">
                    {player.dream}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* アクションボタン（子供の写真を端末の外へ出す操作のため、その子の保護者・管理者だけ） */}
        {canEdit && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={handleDownload}
                disabled={exporting !== null || photoLoading || isUploading}
              >
                <svg className="mr-1.5 h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                {exporting === "download" ? "作成中..." : "ダウンロード"}
              </Button>
              <Button
                variant="line"
                className="flex-1"
                onClick={handleShare}
                disabled={exporting !== null || photoLoading || isUploading}
              >
                <svg className="mr-1.5 h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z" />
                </svg>
                {exporting === "share" ? "作成中..." : "LINEで共有"}
              </Button>
            </div>
            <p className="text-center text-[11px] text-gray-500">
              保存されない場合は、LINE などのアプリ内ではなく Safari や Chrome でこのページを開いてお試しください
            </p>
            {exportError && (
              <p className="text-center text-xs text-red-500" role="alert">
                {exportError}
              </p>
            )}
          </div>
        )}

        {/* ランクアップ条件 */}
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <h3 className="mb-3 text-sm font-bold text-gray-900">
            ランクアップ条件
          </h3>
          <div className="space-y-2">
            {[
              { rank: "シルバー", condition: "試合出場5回以上", done: true },
              { rank: "ゴールド", condition: "バッジ5個以上獲得", done: badges.length >= 5 },
              { rank: "プラチナ", condition: "打率.300以上 + バッジ10個", done: badges.length >= 10 },
            ].map((item) => (
              <div
                key={item.rank}
                className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`text-sm ${item.done ? "text-green-600" : "text-gray-400"}`}
                  >
                    {item.done ? "✓" : "○"}
                  </span>
                  <span className="text-xs font-medium text-gray-700">
                    {item.rank}
                  </span>
                </div>
                <span className="text-xs text-gray-500">{item.condition}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 完了メッセージ（トースト） */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-[70] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2 text-center text-sm text-white shadow-lg lg:bottom-6"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
