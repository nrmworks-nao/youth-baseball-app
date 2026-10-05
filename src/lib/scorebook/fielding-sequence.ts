/**
 * 守備経過（fielding_sequence）の解析
 *
 * 守備経過は守備番号（1〜9）を "-" でつないだ文字列（"6-4-3" など）。
 * 失策した野手には番号の後ろに "E" を付ける（"1E-3" は投手の悪送球、"4-3E" は一塁手の捕球ミス）。
 * 成績集計・入力画面の検証・DB からの読み戻しで同じ解析を使うため、ここに集約する。
 * React・Supabase に依存しない。
 */

/** 守備経過の1要素（守備番号と、その野手が失策したか） */
export interface FieldingToken {
  /** 守備番号（1〜9） */
  position: number;
  /** この野手が失策した（"E" 付き） */
  isError: boolean;
}

/** 守備経過の形式（"6-4-3"・"1E-3"・"4-3E" など。守備番号は 1〜9、E は番号の直後に1つだけ） */
const FIELDING_SEQUENCE_PATTERN = /^[1-9]E?(-[1-9]E?)*$/;

/** 守備経過の形式として正しいか（E の有無は問わない） */
export function isValidFieldingSequence(sequence: string): boolean {
  return FIELDING_SEQUENCE_PATTERN.test(sequence);
}

/**
 * 失策を含む守備経過として正しいか（形式が正しく、E の付いた野手が1人以上いる）
 * 牽制悪送球（pickoff_error）の守備経過の必須チェックに使う
 */
export function isValidErrorFieldingSequence(sequence: string): boolean {
  return isValidFieldingSequence(sequence) && sequence.includes("E");
}

/** 守備経過を要素に分ける（形式が正しくない部分は無視する） */
export function tokenizeFieldingSequence(sequence: string): FieldingToken[] {
  const tokens: FieldingToken[] = [];
  for (const part of sequence.split("-")) {
    const match = /^\s*(\d+)\s*(E?)\s*$/i.exec(part);
    if (!match) continue;
    const position = parseInt(match[1], 10);
    if (Number.isNaN(position)) continue;
    tokens.push({ position, isError: match[2] !== "" });
  }
  return tokens;
}

/** 要素を守備経過の文字列に戻す（"1E-3" など） */
export function formatFieldingSequence(tokens: readonly FieldingToken[]): string {
  return tokens.map((t) => `${t.position}${t.isError ? "E" : ""}`).join("-");
}

/**
 * 守備経過から刺殺・補殺・失策の野手（守備番号）を求める
 *
 * - 失策（E）がない: 最後の野手が刺殺、それより前の野手が補殺（"6-4-3" → 補殺 6・4、刺殺 3）
 * - 失策（E）がある: アウトは成立していないので刺殺はなし。E の付いた野手に失策。
 *   最初の失策より前の野手は補殺（後の失策がなければアウトにできた送球。"4-3E" → 補殺 4、失策 3。
 *   "1E-3" → 失策 1 のみ）
 * - 同じ野手が複数回出てきても、補殺・失策はそれぞれ1回分として返す（重複を除く）
 */
export function parseFieldingSequence(sequence: string): {
  /** 刺殺の野手（守備番号）。なければ null */
  putout: number | null;
  assists: number[];
  errors: number[];
} {
  const tokens = tokenizeFieldingSequence(sequence);
  if (tokens.length === 0) return { putout: null, assists: [], errors: [] };

  const firstErrorIndex = tokens.findIndex((t) => t.isError);
  if (firstErrorIndex === -1) {
    return {
      putout: tokens[tokens.length - 1].position,
      assists: unique(tokens.slice(0, -1).map((t) => t.position)),
      errors: [],
    };
  }
  return {
    putout: null,
    assists: unique(tokens.slice(0, firstErrorIndex).map((t) => t.position)),
    errors: unique(tokens.filter((t) => t.isError).map((t) => t.position)),
  };
}

function unique(values: number[]): number[] {
  return Array.from(new Set(values));
}
