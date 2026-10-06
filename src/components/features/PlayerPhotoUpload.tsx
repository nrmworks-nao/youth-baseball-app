"use client";

import { useRef, useState } from "react";
import { PlayerAvatar } from "./PlayerAvatar";
import { ImageCropper } from "@/components/ui/image-cropper";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { useSignedImageUrl } from "@/hooks/useSignedImageUrl";
import { ACCEPTED_TYPES } from "@/lib/supabase/storage";

interface PlayerPhotoUploadProps {
  player: {
    name: string;
    card_photo_url?: string | null;
    number?: number | null;
  };
  size?: "md" | "lg" | "xl";
  onUpload: (file: File) => Promise<void>;
  /** true のとき写真の変更（「写真を変更／設定」ボタン）を出さない。写真の拡大表示には影響しない */
  disabled?: boolean;
}

/**
 * 選手の顔写真（アバター）の表示と変更
 *
 * - 写真をタップすると全画面で拡大表示する（写真が未設定・表示できないときは何もしない）
 * - 写真の変更は下の「写真を変更／設定」ボタンからのみ行う（ファイル選択 → クロップ → アップロード）
 */
export function PlayerPhotoUpload({
  player,
  size = "lg",
  onUpload,
  disabled = false,
}: PlayerPhotoUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // クロップ待ちの選択ファイル（null = クロッパー非表示）
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);

  // avatars バケットの元の写真を署名URLへ解決する（解決中・失敗時は null）。
  // 拡大表示はサムネイル（next/image の縮小版）ではなくこの URL の画像をそのまま使う。
  // 署名URLは parseStorageUrl の対象外（/object/sign/）のため、PlayerAvatar に渡すと
  // 再署名されずそのまま表示される（同じ写真を二重に署名しない）
  const photoUrl = useSignedImageUrl(player.card_photo_url);
  const avatarPlayer = {
    name: player.name,
    number: player.number,
    card_photo_url: photoUrl,
  };

  const doUpload = async (file: File) => {
    setIsUploading(true);
    setError(null);
    try {
      await onUpload(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 同じファイルを選び直せるよう先にリセット
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (!file) return;
    setError(null);

    // カメラ起動のため accept="image/*" としており対応外の形式も選択され得る
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("JPEG / PNG / HEIC形式の画像を選択してください");
      return;
    }

    // HEIC/HEIF はブラウザの <img> で描画できずクロップ不可のためそのままアップロード
    if (file.type === "image/heic" || file.type === "image/heif") {
      await doUpload(file);
    } else {
      // アップロード前に正方形のクロッピング画面を挟む
      setPendingFile(file);
    }
  };

  const uploadingOverlay = isUploading && (
    <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
    </div>
  );

  return (
    <div className="flex flex-col items-center gap-2">
      {photoUrl ? (
        // 写真があるときだけタップで拡大表示（アップロード中は古い写真を見せないよう無効化）
        <button
          type="button"
          onClick={() => setIsViewerOpen(true)}
          disabled={isUploading}
          aria-label={`${player.name}の写真を拡大表示`}
          aria-haspopup="dialog"
          className="relative cursor-zoom-in rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 disabled:cursor-default"
        >
          <PlayerAvatar player={avatarPlayer} size={size} original />
          {uploadingOverlay}
        </button>
      ) : (
        // 写真が未設定（または表示できない）ときは操作できない表示のみ
        <div className="relative">
          <PlayerAvatar player={avatarPlayer} size={size} original />
          {uploadingOverlay}
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      {!disabled && !isUploading && (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          // 写真の変更はこのボタンだけが入口のため、タップ領域を 44px 以上確保する
          className="inline-flex min-h-11 items-center rounded-md px-3 text-sm text-green-600 hover:text-green-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
        >
          写真を{player.card_photo_url ? "変更" : "設定"}
        </button>
      )}
      {error && <p className="text-xs text-red-500">{error}</p>}

      {/* アップロード前のクロッピング（顔写真は正方形） */}
      {pendingFile && (
        <ImageCropper
          imageFile={pendingFile}
          aspectRatio={1}
          onCrop={(file) => {
            setPendingFile(null);
            void doUpload(file);
          }}
          onCancel={() => setPendingFile(null)}
        />
      )}

      {/* 写真の全画面表示（ウィンドウに収まるよう縦横比を保って表示） */}
      {isViewerOpen && photoUrl && (
        <ImageLightbox
          images={[photoUrl]}
          alt={`${player.name}の写真`}
          backdropClassName="bg-black"
          onClose={() => setIsViewerOpen(false)}
        />
      )}
    </div>
  );
}
