import { forwardRef } from "react";
import { cn } from "@/lib/utils/cn";
import { getBadgeIcon } from "@/lib/supabase/badges";
import { RANK_CHIP_BG, RANK_CONFIG } from "@/components/features/kids/card-rank-config";
import type { PlayerCardMeasurementItem } from "@/lib/utils/player-card-measurements";
import type { CardRank, PlayerBadge } from "@/types";

/** 写真の上にアイコンで並べるバッジの数（残りは「+N」） */
const MAX_VISIBLE_BADGES = 3;

/**
 * カードの幅（Tailwind の任意値クラス。Tailwind がクラスを検出できるよう文字列リテラルのまま書く）。
 * カードの高さが CSS 変数 --card-max-h（呼び出し側で「表示領域の高さ」を指定）に収まるよう、
 * 写真の 2:3 を保ったまま高さから幅を逆算する。
 *   カードの高さ = (幅 − 22px) × 1.5 + 167px
 *   → 幅 = (--card-max-h − 167px) / 1.5 + 22px
 * - 167px: カードの高さのうち写真以外の部分。枠線 3px×2・内側の余白 8px×2・名前の行・測定結果の表の合計。
 *   名前は1行（長い名前は省略）、ポジション・学年も1行、測定結果は3行固定のため、名前・バッジの有無や
 *   画面幅によらず一定（ヘッドレス Chrome で実測。表を短い名前で出す狭い幅では 164px で、その分は余裕になる）。
 *   スタイルを変えたら実測して合わせること
 * - 22px: カードの幅のうち写真以外の部分（枠線 3px×2 と内側の余白 8px×2）
 * - 1.5: 写真の高さ / 幅（2:3）
 * - 24rem（384px、max-w-sm と同じ）: 高さに余裕がある画面での上限。100%: 狭い画面では親の幅が上限
 * - 11.5rem（184px）: 下限。高さがとても低い画面（横向きのスマホ等）でも測定結果の値が省略されないよう、
 *   これより小さくしない（その場合はスクロールで見る）
 * - --card-max-h が未指定なら 100vh を使う
 */
const CARD_WIDTH_CLASS =
  "w-[min(100%,24rem,max(11.5rem,calc((var(--card-max-h,100vh)_-_167px)/1.5_+_22px)))]";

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
 * 上部に 2:3 の写真（右上にランク、左下に獲得バッジのアイコン）、その下に背番号・名前・ポジション・学年、測定結果。
 * 幅は --card-max-h の高さに収まるよう自動で決まる（CARD_WIDTH_CLASS）。
 * カード要素全体を画像化（ダウンロード・共有）するため、ref はカードの枠の要素（外側のマージンなし）に付ける。
 */
export const TradingPlayerCard = forwardRef<HTMLDivElement, TradingPlayerCardProps>(
  function TradingPlayerCard(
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
    const subLabel = [position, grade ? `${grade}年生` : null].filter(Boolean).join("・");

    return (
      // 中央寄せ・幅は外側のラッパーに持たせ、ref を付けるカード要素には外側のマージンを持たせない
      // （html-to-image は画像化する要素の計算済みマージンを複製に写すため、mx-auto だと広い画面で右にずれて切れる）
      <div className={cn("mx-auto", CARD_WIDTH_CLASS, className)}>
        <div
          ref={ref}
          className={cn(
            "relative w-full overflow-hidden rounded-xl border-[3px] p-2 shadow-lg",
            rank.border,
            rank.bg
          )}
        >
          {/* 写真（2:3） */}
          <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg border-2 border-white bg-gray-200 shadow-md">
            {photoSrc ? (
              // data URL をそのまま表示する（next/image の最適化を通すと画像化で取りこぼすため素の img）
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoSrc}
                alt={`${name}の写真`}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : photoLoading ? (
              <div className="absolute inset-0 animate-pulse bg-gray-200" aria-hidden="true" />
            ) : (
              <div
                className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-gray-100 to-gray-300"
                aria-hidden="true"
              >
                <span className="text-6xl font-black text-gray-400">{number ?? "?"}</span>
              </div>
            )}

            {/* 光沢エフェクト */}
            <div
              className={cn(
                "pointer-events-none absolute -right-12 -top-12 h-40 w-40 rotate-45 bg-gradient-to-br opacity-60",
                rank.shine
              )}
            />

            {/* 獲得バッジ（アイコン。名前は読み上げ用）。狭いカードでも右上のランクと重ならないよう左下に置く */}
            {visibleBadges.length > 0 && (
              <ul
                className="absolute bottom-1.5 left-1.5 flex items-center gap-0.5"
                aria-label="獲得バッジ"
              >
                {visibleBadges.map((pb) => (
                  <li
                    key={pb.id}
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-white/85 text-[11px] leading-none shadow-sm"
                    title={pb.badge?.name}
                  >
                    <span aria-hidden="true">{getBadgeIcon(pb.badge?.category || "special")}</span>
                    <span className="sr-only">{pb.badge?.name}</span>
                  </li>
                ))}
                {hiddenBadgeCount > 0 && (
                  <li className="flex h-5 items-center rounded-full bg-white/85 px-1.5 text-[10px] font-bold leading-none text-gray-700 shadow-sm">
                    <span aria-hidden="true">+{hiddenBadgeCount}</span>
                    <span className="sr-only">ほか {hiddenBadgeCount} 個</span>
                  </li>
                )}
              </ul>
            )}

            {/* ランク */}
            <span
              className={cn(
                "absolute right-1.5 top-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 shadow-sm",
                rank.text,
                RANK_CHIP_BG[cardRank]
              )}
            >
              {rank.label}
            </span>
          </div>

          {/* 背番号・名前・ポジション・学年（高さを一定にするため、名前・2行目とも1行で省略） */}
          <div className="mt-1.5 flex h-9 items-center gap-1.5">
            {number != null && (
              <span
                className={cn(
                  "flex h-8 min-w-8 flex-shrink-0 items-center justify-center rounded-md bg-white/80 px-1 text-lg font-black leading-none shadow-sm",
                  rank.text
                )}
              >
                {number}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[15px] font-bold leading-5 text-gray-900" title={name}>
                {name}
              </h3>
              <p className="truncate text-[11px] leading-4 text-gray-600">{subLabel || " "}</p>
            </div>
          </div>

          {/* 測定結果（身長・体重・体力測定。各項目の最新の値。3列×3行）。
              表の幅が 180px 未満（狭い画面でカードを小さく表示しているとき）は、項目名を短い名前にし、値の文字を詰める */}
          <div className="@container mt-1.5">
            <dl className="grid grid-cols-3 gap-0.5" aria-label="測定結果">
              {measurements.map((item) => (
                <div key={item.key} className="min-w-0 rounded bg-white/80 px-px py-0.5 text-center">
                  <dt className="truncate text-[10px] leading-3 text-gray-500">
                    <span className="@max-[180px]:hidden">{item.label}</span>
                    <span className="hidden @max-[180px]:inline" aria-hidden="true">
                      {item.shortLabel}
                    </span>
                  </dt>
                  <dd className="truncate text-xs font-bold leading-[14px] text-gray-900 @max-[180px]:text-[11px]">
                    {item.valueText}
                    {item.value != null && (
                      <span className="ml-px text-[10px] font-normal text-gray-500 @max-[180px]:ml-0">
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
  }
);
