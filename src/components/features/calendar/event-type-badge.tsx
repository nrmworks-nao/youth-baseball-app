import { cn } from "@/lib/utils/cn";
import { EVENT_TYPE_COLORS, EVENT_TYPE_LABELS } from "@/lib/utils/event-types";

/**
 * 予定の種別バッジ
 *
 * カレンダー（月表示・リスト表示）と同じ EVENT_TYPE_COLORS の配色で、
 * ホーム「直近の予定」・予定の詳細でも同じ見た目にする。
 * 文字サイズなどの調整は className で上書きする。
 */
export function EventTypeBadge({
  type,
  className,
}: {
  type: string;
  className?: string;
}) {
  const label = EVENT_TYPE_LABELS[type] || "その他";
  const colors = EVENT_TYPE_COLORS[type] || EVENT_TYPE_COLORS.other;
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium",
        colors.bg,
        colors.text,
        className
      )}
    >
      {label}
    </span>
  );
}
