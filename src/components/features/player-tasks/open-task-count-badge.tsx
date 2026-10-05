import { cn } from "@/lib/utils/cn";

interface OpenTaskCountBadgeProps {
  /** 取り組み中（未クリア）の課題の件数 */
  count: number;
}

/**
 * メンバー画面の選手カードに出す、取り組み中の課題の件数バッジ（例:「課題 2」）。
 * 1 件以上は選手ダッシュボードの「課題」ボタンと同じアンバー系、0 件は灰色。
 * 名前の行（text-sm = 高さ 20px）に並べるため、高さが行を超えないよう leading-4 + 枠線で 18px に収める。
 */
export function OpenTaskCountBadge({ count }: OpenTaskCountBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex flex-shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0 text-[10px] font-medium leading-4",
        count > 0
          ? "border-amber-300 bg-amber-50 text-amber-700"
          : "border-gray-200 bg-gray-100 text-gray-500"
      )}
    >
      {/* span への aria-label は読み上げられないことがあるため、補足は sr-only の文字で付ける */}
      <span className="sr-only">取り組み中の</span>
      {`課題 ${count}`}
      <span className="sr-only">件</span>
    </span>
  );
}
