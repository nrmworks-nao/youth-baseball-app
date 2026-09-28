import { forwardRef } from "react";
import { cn } from "@/lib/utils/cn";
import { getBadgeIcon } from "@/lib/supabase/badges";
import {
  RANK_CHIP_BG,
  RANK_CONFIG,
} from "@/components/features/kids/card-rank-config";
import type { PlayerCardMeasurementItem } from "@/lib/utils/player-card-measurements";
import type { CardRank, PlayerBadge } from "@/types";

/** カード内に名前付きで並べるバッジの数（残りは「+N」） */
const MAX_VISIBLE_BADGES = 3;

interface TradingPlayerCardProps {
  name: string;
  number?: number | null;
  position?: string;
  grade?: number;
  cardRank: CardRank;
  /**
   * 写真の表示用 URL（data URL を渡す。画像化のときにクロスオリジンの取得が起きないようにするため）。
   * null なら背番号のプレースホルダーを出す
   */
  photoSrc: string | null;
  /** 写真を読み込み中（枠をスケルトン表示にする） */
  photoLoading?: boolean;
  badges?: PlayerBadge[];
  measurements: PlayerCardMeasurementItem[];
  className?: string;
}

/**
 * マイ選手カード（縦長のトレーディングカード型）。
 * 上部に 2:3 の写真、その下に名前・背番号・ポジション・学年・ランク、バッジ、測定結果。
 * カード要素全体を画像化（ダウンロード・共有）するため、ref はカードの枠の要素（外側のマージンなし）に付ける。
 */
export const TradingPlayerCard = forwardRef<
  HTMLDivElement,
  TradingPlayerCardProps
>(function TradingPlayerCard(
  {
    name,
    number,
    position,
    grade,
    cardRank,
    photoSrc,
    photoLoading = false,
    badges = [],
    measurements,
    className,
  },
  ref
) {
  const rank = RANK_CONFIG[cardRank];
  const visibleBadges = badges.slice(0, MAX_VISIBLE_BADGES);
  const hiddenBadgeCount = badges.length - visibleBadges.length;

  return (
    // 中央寄せ・幅の上限は外側のラッパーに持たせ、ref を付けるカード要素には外側のマージンを持たせない
    // （html-to-image は画像化する要素の計算済みマージンを複製に写すため、mx-auto だと広い画面で右にずれて切れる）
    <div className={cn("mx-auto w-full max-w-sm", className)}>
      <div
        ref={ref}
        className={cn(
          "relative w-full overflow-hidden rounded-2xl border-4 p-2.5 shadow-lg",
          rank.border,
          rank.bg
        )}
      >
        {/* 写真（2:3） */}
        <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border-2 border-white bg-gray-200 shadow-md">
          {photoSrc ? (
            // data URL をそのまま表示する（next/image の最適化を通すと画像化で取りこぼすため素の img）
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoSrc}
              alt={`${name}の写真`}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : photoLoading ? (
            <div
              className="absolute inset-0 animate-pulse bg-gray-200"
              aria-hidden="true"
            />
          ) : (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-gray-100 to-gray-300"
              aria-hidden="true"
            >
              <span className="text-7xl font-black text-gray-400">
                {number ?? "?"}
              </span>
            </div>
          )}

          {/* 光沢エフェクト */}
          <div
            className={cn(
              "pointer-events-none absolute -right-12 -top-12 h-40 w-40 rotate-45 bg-gradient-to-br opacity-60",
              rank.shine
            )}
          />

          {/* ランク */}
          <span
            className={cn(
              "absolute right-2 top-2 rounded-full px-2.5 py-1 text-xs font-bold shadow-sm",
              rank.text,
              RANK_CHIP_BG[cardRank]
            )}
          >
            {rank.label}
          </span>
        </div>

        {/* 名前・背番号・ポジション・学年 */}
        <div className="mt-2 flex items-center gap-2 px-0.5">
          {number != null && (
            <span
              className={cn(
                "flex h-10 min-w-10 flex-shrink-0 items-center justify-center rounded-lg bg-white/80 px-1.5 text-xl font-black shadow-sm",
                rank.text
              )}
            >
              {number}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-lg font-bold leading-tight text-gray-900">
              {name}
            </h3>
            {(position || grade) && (
              <div className="mt-0.5 flex flex-wrap gap-1">
                {position && (
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-gray-700 shadow-sm">
                    {position}
                  </span>
                )}
                {grade && (
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-gray-700 shadow-sm">
                    {grade}年生
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 獲得バッジ */}
        {visibleBadges.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1 px-0.5">
            {visibleBadges.map((pb) => (
              <span
                key={pb.id}
                className="flex max-w-full items-center gap-0.5 rounded-full bg-white/80 px-1.5 py-0.5 text-[11px] shadow-sm"
              >
                <span aria-hidden="true">
                  {getBadgeIcon(pb.badge?.category || "special")}
                </span>
                <span className="truncate font-medium text-gray-700">
                  {pb.badge?.name}
                </span>
              </span>
            ))}
            {hiddenBadgeCount > 0 && (
              <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 shadow-sm">
                +{hiddenBadgeCount}
              </span>
            )}
          </div>
        )}

        {/* 測定結果（身長・体重・体力測定。各項目の最新の値） */}
        <div className="mt-2 rounded-lg bg-white/60 p-1.5">
          <div className="mb-1 px-0.5 text-[11px] font-bold text-gray-700">
            測定結果
          </div>
          <dl className="grid grid-cols-3 gap-1">
            {measurements.map((item) => (
              <div
                key={item.key}
                className="min-w-0 rounded-md bg-white/80 px-1 py-1 text-center"
              >
                <dt className="truncate text-[10px] leading-tight text-gray-500">
                  {item.label}
                </dt>
                <dd className="truncate text-sm font-bold leading-tight text-gray-900">
                  {item.valueText}
                  {item.value != null && (
                    <span className="ml-0.5 text-[10px] font-normal text-gray-500">
                      {item.unit}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
});
