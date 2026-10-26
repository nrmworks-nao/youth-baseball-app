/**
 * LINE ログイン（/api/auth/line）で public.users に書き込む行と、書き込みが必要かの判定
 */

/** LINE ログインのたびに users に書き込む列（LINE のプロフィールで上書きする） */
export interface LineUserRow {
  id: string;
  line_id: string;
  line_display_name: string;
  line_picture_url: string | null;
  display_name: string;
}

/** users から読む、比較に使う列（select に渡す文字列と同じ並び） */
export const LINE_USER_ROW_COLUMNS =
  "id, line_id, line_display_name, line_picture_url, display_name";

/** LINE のプロフィールから users に書き込む行を作る */
export function buildLineUserRow(
  authUserId: string,
  lineUserId: string,
  displayName: string,
  pictureUrl?: string
): LineUserRow {
  return {
    id: authUserId,
    line_id: lineUserId,
    line_display_name: displayName,
    line_picture_url: pictureUrl || null,
    display_name: displayName,
  };
}

/**
 * 登録済みの行が、書き込む行と同じ内容か（同じなら書き込まない）。
 * 行が無い・本人の行でない・どれか 1 列でも違うときは false（今までどおり upsert する）
 */
export function isLineUserRowUpToDate(
  existing: Record<string, unknown> | null | undefined,
  row: LineUserRow
): boolean {
  if (!existing) return false;
  return (
    existing.id === row.id &&
    existing.line_id === row.line_id &&
    existing.line_display_name === row.line_display_name &&
    (existing.line_picture_url ?? null) === row.line_picture_url &&
    existing.display_name === row.display_name
  );
}
