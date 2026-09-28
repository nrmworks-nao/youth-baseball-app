import { buildMapHref } from "@/lib/utils/map-link";

/**
 * 予定一覧（ホーム「直近の予定」・カレンダーのリスト表示）の地図ボタン
 *
 * 「場所」「集合場所」それぞれの地図を新しいタブで開く。地図リンクがあればそれを、
 * なければ名前で Google マップを検索する。どちらもなければ何も表示しない。
 *
 * 一覧の行は予定詳細へのリンクになっているため、呼び出し側は行全体を覆うリンク
 * （after:absolute after:inset-0）を使い、本コンポーネントは relative z-10 で
 * その上に重ねる（<a> の入れ子を避けるため）。
 */
export function EventMapLinks({
  eventTitle,
  location,
  locationMapUrl,
  meetingPlace,
  meetingPlaceMapUrl,
}: {
  /** 予定名（一覧に同じボタンが並ぶため、読み上げ名で予定を区別する） */
  eventTitle: string;
  location?: string | null;
  locationMapUrl?: string | null;
  /** 練習なしなど集合場所を表示しない予定では渡さない */
  meetingPlace?: string | null;
  meetingPlaceMapUrl?: string | null;
}) {
  // 狭い画面（320px のホーム）でも1行に収まるよう、見た目のラベルは地図ピンのアイコン＋「場所」「集合場所」と短くし、
  // ツールチップには「〜の地図を開く」、読み上げには予定名と新しいタブで開くことを付ける
  const links: { key: string; label: string; title: string; href: string }[] = [];
  if (location) {
    links.push({
      key: "location",
      label: "場所",
      title: "場所の地図を開く",
      href: buildMapHref(location, locationMapUrl),
    });
  }
  if (meetingPlace) {
    links.push({
      key: "meeting",
      label: "集合場所",
      title: "集合場所の地図を開く",
      href: buildMapHref(meetingPlace, meetingPlaceMapUrl),
    });
  }
  if (links.length === 0) return null;

  return (
    <div className="relative z-10 mt-1 flex flex-wrap gap-2">
      {links.map((link) => (
        <a
          key={link.key}
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${eventTitle}の${link.title}（新しいタブ）`}
          title={link.title}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <svg className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
          </svg>
          {link.label}
        </a>
      ))}
    </div>
  );
}
