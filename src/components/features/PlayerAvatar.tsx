"use client";

import Image from "next/image";
import { AvatarThumbnail } from "@/components/features/AvatarThumbnail";
import { useAvatarImageUrl } from "@/hooks/useAvatarImageUrls";
import { useSignedImageUrl } from "@/hooks/useSignedImageUrl";

interface PlayerAvatarProps {
  player: {
    name: string;
    card_photo_url?: string | null;
    number?: number | null;
  };
  size?: "sm" | "md" | "lg" | "xl";
  showNumber?: boolean;
  /**
   * true のとき元の写真を表示する（選手ページの写真など）。
   * 既定（false）は一覧表示用のサムネイル（ないときは元の写真）を使う
   */
  original?: boolean;
  /** true のとき一覧の写真を遅延読み込みにしない（最初に見える範囲の行） */
  eager?: boolean;
}

const sizeClasses = {
  sm: "w-8 h-8 text-xs",
  md: "w-12 h-12 text-sm",
  lg: "w-16 h-16 text-lg",
  xl: "w-24 h-24 text-2xl",
};

const sizePx = {
  sm: 32,
  md: 48,
  lg: 64,
  xl: 96,
};

const numberSizeClasses = {
  sm: "w-4 h-4 text-[8px] -bottom-0.5 -right-0.5",
  md: "w-5 h-5 text-xs -bottom-1 -right-1",
  lg: "w-6 h-6 text-xs -bottom-1 -right-1",
  xl: "w-7 h-7 text-sm -bottom-1 -right-1",
};

export function PlayerAvatar({
  player,
  size = "md",
  showNumber = false,
  original = false,
  eager = false,
}: PlayerAvatarProps) {
  const initial = player.name.charAt(0);
  // avatars バケットの URL は署名URLへ解決（解決中はイニシャル表示にフォールバック）。
  // 使わない方の写真を解決しないよう、URL を渡さない方のフックには null を渡す
  const photoUrl = useSignedImageUrl(original ? player.card_photo_url : null);
  const thumbnailSources = useAvatarImageUrl(original ? null : player.card_photo_url);
  const imageClassName = `${sizeClasses[size]} rounded-full object-cover border-2 border-gray-200`;

  return (
    <div className="relative flex-shrink-0">
      {thumbnailSources ? (
        <AvatarThumbnail
          sources={thumbnailSources}
          alt={player.name}
          size={sizePx[size]}
          className={imageClassName}
          eager={eager}
        />
      ) : photoUrl ? (
        <Image
          src={photoUrl}
          alt={player.name}
          width={sizePx[size]}
          height={sizePx[size]}
          className={imageClassName}
        />
      ) : (
        <div
          className={`${sizeClasses[size]} rounded-full bg-green-100 text-green-700 font-bold flex items-center justify-center border-2 border-gray-200`}
        >
          {initial}
        </div>
      )}
      {showNumber && player.number != null && (
        <span
          className={`absolute ${numberSizeClasses[size]} bg-gray-800 text-white rounded-full flex items-center justify-center font-bold`}
        >
          {player.number}
        </span>
      )}
    </div>
  );
}
