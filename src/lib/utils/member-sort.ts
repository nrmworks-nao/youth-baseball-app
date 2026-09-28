/**
 * メンバーの表示名（users.display_name）による並び替え
 *
 * users に読み（ふりがな）の列はないため、表示名の文字列だけで並べる
 * （漢字の名前は読みの順にはならない）。並び順:
 *   1. 先頭の文字がひらがな・カタカナ・漢字の名前（Intl.Collator("ja") で比較）
 *   2. それ以外（ローマ字など）の名前（大文字小文字を区別しないアルファベット順）
 *   3. 表示名が空・null の人（画面では「不明」と表示される）
 * 先頭の記号・空白は、グループ判定と比較の両方で無視する（例: 「⭐︎NOZO⭐︎」は N の位置）。
 * 比較結果が同じ場合は 0 を返すため、Array.prototype.sort（安定ソート）と組み合わせると
 * 元の順序（created_at 順）が保たれる。
 */

// Collator の生成はコストが高いため、モジュールで 1 回だけ生成する
const JA_COLLATOR = new Intl.Collator("ja");
// sensitivity: "accent" で大文字小文字を区別しない（アクセント記号の違いは区別する）
const LATIN_COLLATOR = new Intl.Collator("en", {
  sensitivity: "accent",
  numeric: true,
});

// 先頭の記号・句読点・空白・結合文字（異体字セレクタ等）・制御文字
const LEADING_IGNORABLE = /^[\p{P}\p{S}\p{Z}\p{M}\p{C}\s]+/u;
const JAPANESE_FIRST_CHAR = /^[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

const GROUP_JAPANESE = 0;
const GROUP_OTHER = 1;
const GROUP_EMPTY = 2;

type SortKey = { group: number; key: string };

function toSortKey(displayName: string | null | undefined): SortKey {
  const trimmed = (displayName ?? "").trim();
  if (trimmed === "") return { group: GROUP_EMPTY, key: "" };
  // 記号だけの名前は先頭を除くと空になるため、元の文字列で比較する
  const key = trimmed.replace(LEADING_IGNORABLE, "") || trimmed;
  const group = JAPANESE_FIRST_CHAR.test(key) ? GROUP_JAPANESE : GROUP_OTHER;
  return { group, key };
}

/** 表示名の比較関数（Array.prototype.sort に渡す想定） */
export function compareMemberDisplayName(
  a: string | null | undefined,
  b: string | null | undefined
): number {
  const ka = toSortKey(a);
  const kb = toSortKey(b);
  if (ka.group !== kb.group) return ka.group - kb.group;
  if (ka.group === GROUP_JAPANESE) return JA_COLLATOR.compare(ka.key, kb.key);
  if (ka.group === GROUP_OTHER) return LATIN_COLLATOR.compare(ka.key, kb.key);
  return 0;
}
