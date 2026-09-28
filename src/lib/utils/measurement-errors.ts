/**
 * 身体測定・体力測定の保存・削除のエラーメッセージ。
 * クエリ関数（src/lib/supabase/queries/players.ts）が投げ、画面はこの2つだけをそのまま表示する
 * （それ以外の DB エラーの原文は利用者に見せず、画面ごとの汎用メッセージにする）。
 */

/**
 * 修正・削除の対象が0行だったとき。RLS で対象外の行（権限がない・他チーム・退団済みなど）や、
 * 既に削除された行はエラーにならず0行になるため、エラーとして扱う。
 */
export const RECORD_NOT_CHANGED_MESSAGE = "記録が見つからないか、変更する権限がありません";

/** 体力測定で、同じ選手・同じ測定日の記録が既にある（一意制約違反 23505） */
export const FITNESS_DUPLICATE_DATE_MESSAGE = "同じ日の記録があります";

const KNOWN_MESSAGES: readonly string[] = [
  RECORD_NOT_CHANGED_MESSAGE,
  FITNESS_DUPLICATE_DATE_MESSAGE,
];

/** 既知のメッセージならそのまま、それ以外は fallback を返す */
export function toMeasurementErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && KNOWN_MESSAGES.includes(err.message)) return err.message;
  return fallback;
}

/** Supabase（PostgREST）のエラーが指定の SQLSTATE か */
export function hasErrorCode(err: unknown, code: string): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === code
  );
}
