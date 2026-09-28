import { buildMapHref } from "@/lib/utils/map-link";

/**
 * 地図を開くアイコンリンク（予定の詳細の「場所」「集合場所」の横に置く）
 *
 * 地図リンクがあればそれを、なければ名前で Google マップを検索するページを新しいタブで開く。
 * タップ領域は 44px 四方を確保する。
 */
export function MapLinkIcon({
  name,
  mapUrl,
  label,
}: {
  /** 場所名（地図リンクがないときの検索語） */
  name: string;
  mapUrl?: string | null;
  /** 読み上げ用のラベル（例: 「場所の地図を開く」） */
  label: string;
}) {
  return (
    <a
      href={buildMapHref(name, mapUrl)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="-my-3 inline-flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded-lg text-blue-500 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498 4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 0 0-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0Z" />
      </svg>
    </a>
  );
}
