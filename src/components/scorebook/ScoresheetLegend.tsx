import { PLAY_RESULTS, type PlayResultKey } from "@/lib/constants/baseball";

/**
 * 凡例に載せる打席結果（PLAY_RESULTS の short を使う。打席結果ではない走者のプレー〔盗塁・盗塁死・牽制死・暴投・捕逸・
 * 牽制悪送球〕と相手投手交代は除く。暴投・捕逸・牽制死・牽制悪送球の記号は「ダイヤの線と数字」に載せる）
 */
const RESULT_KEYS: PlayResultKey[] = [
  "single",
  "double",
  "triple",
  "homerun",
  "walk",
  "intentional_walk",
  "hit_by_pitch",
  "strikeout_swinging",
  "strikeout_looking",
  "dropped_third",
  "sacrifice_bunt",
  "sacrifice_fly",
  "fielders_choice",
  "error",
  "double_play",
  "groundout",
  "flyout",
  "lineout",
  "popout",
];

/**
 * スコアシート（早稲田式）の記号の凡例
 *
 * 記号は PLAY_RESULTS の short、線の色・数字の位置は DiamondCell の描画に合わせている。
 */
export default function ScoresheetLegend() {
  return (
    <section className="rounded-lg bg-gray-50 p-4" aria-labelledby="scoresheet-legend-title">
      <h3 id="scoresheet-legend-title" className="mb-2 text-sm font-bold text-gray-700">
        記号の説明
      </h3>

      <p className="mb-1 text-[11px] font-medium text-gray-500">打席結果（ダイヤの中央）</p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-gray-600 sm:grid-cols-3">
        {RESULT_KEYS.map((key) => (
          <div key={key} className="flex gap-1.5">
            <dt className="min-w-[2.5em] font-bold text-gray-800">{PLAY_RESULTS[key].short}</dt>
            <dd>{PLAY_RESULTS[key].label}</dd>
          </div>
        ))}
        <div className="col-span-2 flex gap-1.5 sm:col-span-3">
          <dt className="min-w-[2.5em] font-bold text-gray-800">数字</dt>
          <dd>
            ゴロ・フライ・ライナーは処理した守備番号（1=投 2=捕 3=一 4=二 5=三 6=遊 7=左 8=中 9=右）。
            「6-3」は遊撃から一塁への送球でアウト
          </dd>
        </div>
      </dl>

      <p className="mb-1 mt-3 text-[11px] font-medium text-gray-500">ダイヤの線と数字</p>
      <dl className="grid grid-cols-1 gap-y-1 text-xs text-gray-600 sm:grid-cols-2 sm:gap-x-6">
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-red-600">赤い線</dt>
          <dd>安打・野選・振り逃げで到達した塁まで</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-blue-600">青い線</dt>
          <dd>四球・敬遠・死球での出塁</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-green-600">緑の線</dt>
          <dd>エラーでの出塁</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-red-600">赤い塗り</dt>
          <dd>本塁打（本塁の赤丸は生還）</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-gray-500">下の数字</dt>
          <dd>結果が出たときのカウント（ボール-ストライク）</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-red-600">右下の数字</dt>
          <dd>打点</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-red-600">左上の WP・PB</dt>
          <dd>出塁した後に暴投（WP）・捕逸（PB）で進塁（「WP×2」は2回）</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-green-600">塁の KE</dt>
          <dd>
            出塁した後に牽制悪送球で進塁（進んだ塁の位置に表示。「KE1E-3」の数字は守備経過で、E は失策した野手）
          </dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-gray-800">右上の牽</dt>
          <dd>
            出塁した後に牽制死（「牽1-3」の数字は守備経過、下の Ⅰ・Ⅱ・Ⅲ はその回の何アウト目か）
          </dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-gray-800">①②</dt>
          <dd>同じイニングに2回以上打席が回ったときの打席の順番</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="min-w-[4em] font-bold text-blue-600">↓</dt>
          <dd>途中出場（上の選手と同じ打順に入った選手。出場前と退場後のイニングは灰色の空欄）</dd>
        </div>
      </dl>
    </section>
  );
}
