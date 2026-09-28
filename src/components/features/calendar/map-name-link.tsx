import { buildMapHref } from "@/lib/utils/map-link";
import { cn } from "@/lib/utils/cn";

/** 場所・集合場所の種類ごとの読み上げ名・ツールチップ */
const MAP_NAME_KIND_LABELS = {
  location: { label: "場所", title: "場所の地図を開く" },
  meeting: { label: "集合場所", title: "集合場所の地図を開く" },
} as const;

export type MapNameKind = keyof typeof MAP_NAME_KIND_LABELS;

/**
 * 場所名・集合場所名（地図リンク）の見た目
 *
 * 青字・下線でリンクと分かるようにする。行の高さは文字の高さ（text-xs の行の高さ 16px）のままにし、
 * タップの当たり判定だけを ::after（absolute）で上下に 2px ずつ広げる（レイアウトは広げない）。
 * - 2px の根拠: 一覧の各行は text-xs（文字 12px・行の高さ 16px）で、文字の上下に (16 - 12) / 2 = 2px の
 *   空きがある。隣の行（日時の行など）の文字に重ならないよう、はみ出しはその空きの 2px までにする。
 * - 場所名の行の直後に集合場所名の行が続くときは、2行の境目で互いの当たり判定が重ならないよう、
 *   場所名は下に、集合場所名は上にはみ出さない（境目は行の境界＝両方の文字のちょうど中間）。
 *   どちらにするかは呼び出し側が extendBottom / extendTop で指定する（CSS の :has() などに頼らず、
 *   LINE アプリ内ブラウザや古い Android の WebView でも同じ動作にするため）。
 * - 横方向はリンクの幅のまま（inset-x-0）。「集合 07:30 / 」の文字には重ならない。
 *
 * relative z-10 で行・カード全体を覆う詳細リンク（after:absolute）より上に重ねる。::after は
 * リンク自身の重なり（z-10）の中に描かれるため、詳細リンクより上に来る。
 * 長い名称でも 320px 幅に収まるよう、単語の途中でも折り返す。
 *
 * min-h-0! / min-w-0!: globals.css のタップ領域確保の全体指定（a { min-height: 44px; min-width: 44px }）を
 * 打ち消す。この全体指定は @layer の外にあるため、通常の Tailwind のクラス（@layer utilities）では
 * 上書きできず、!important 付きのクラスが必要。打ち消さないと block のリンクが 44px の高さになり、
 * 場所名・集合場所名の行が 16px ではなく 44px になって行の下に大きな空きができる。
 * タップの当たり判定は上の ::after（上下 2px）と、行全体を覆う詳細リンクとの分担で決めている。
 */
const MAP_NAME_LINK_CLASS =
  "relative z-10 block min-h-0! min-w-0! text-blue-600 underline underline-offset-2 [overflow-wrap:anywhere] hover:text-blue-700 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 after:absolute after:inset-x-0";

/**
 * 予定一覧（ホームの直近の予定・カレンダーのリスト）の場所名・集合場所名の行
 *
 * 名称の文字が地図を開くリンクになる（地図リンクがあればそれを、なければ名前で Google マップを検索）。
 * prefix（例: 「集合 07:30 / 」）は文字のまま名称の前に置き、タップしても地図は開かない。
 *
 * 一覧の行・カードは予定詳細へのリンクになっているため、呼び出し側はタイトルのリンクを
 * after:absolute after:inset-0 で行全体に広げ（行・カードは relative）、本コンポーネントの
 * 名称リンクは relative z-10 でその上に重ねる（<a> の入れ子を避けるため）。
 * 名称以外（prefix・右側の余白）のタップは下の詳細リンクに届く。
 */
export function MapNameLink({
  name,
  mapUrl,
  eventTitle,
  kind,
  prefix,
  extendTop = true,
  extendBottom = true,
  className,
}: {
  /** 場所名・集合場所名（表示する文字。地図リンクがないときの検索語） */
  name: string;
  mapUrl?: string | null;
  /** 予定名（一覧に同じ名称が並ぶため、読み上げ名で予定を区別する） */
  eventTitle: string;
  kind: MapNameKind;
  /** 名称の前に置く文字（リンクにしない） */
  prefix?: string;
  /** 当たり判定を上に 2px 広げるか（場所名の行の直後の集合場所名の行では false） */
  extendTop?: boolean;
  /** 当たり判定を下に 2px 広げるか（直後に集合場所名の行が続く場所名の行では false） */
  extendBottom?: boolean;
  /** 行（<p>）に足すクラス（例: prefix の文字色を画面の補足行に合わせる text-gray-500） */
  className?: string;
}) {
  const { label, title } = MAP_NAME_KIND_LABELS[kind];
  // 行の高さは文字の高さのまま（日時の行と同じ間隔）。当たり判定はリンクの ::after で広げる
  return (
    <p className={cn("flex items-start text-xs text-gray-400", className)}>
      {prefix && <span className="flex-shrink-0 whitespace-pre">{prefix}</span>}
      <a
        href={buildMapHref(name, mapUrl)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${eventTitle}の${label}「${name}」の地図を開く（新しいタブ）`}
        title={title}
        className={cn(
          MAP_NAME_LINK_CLASS,
          extendTop ? "after:-top-0.5" : "after:top-0",
          extendBottom ? "after:-bottom-0.5" : "after:bottom-0"
        )}
      >
        {name}
      </a>
    </p>
  );
}
