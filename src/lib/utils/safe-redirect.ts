/**
 * ログイン後の戻り先（サイト内パス）の検証と遷移先の決定
 *
 * URL クエリ（?redirect=）由来・Cookie 由来のどちらの戻り先も、必ず getSafeRedirectPath を通す。
 * DOM や Cookie に触れない純粋関数だけを置く（Cookie の読み書きは login-return-path.ts）。
 */

import {
  ONBOARDING_PATH,
  PENDING_APPROVAL_PATH,
} from "@/lib/utils/invite-membership";

/** 戻り先として受け付けるパスの最大長（異常に長い値を Cookie・URL に載せないため） */
const MAX_REDIRECT_PATH_LENGTH = 2048;

/** 検証用の仮のオリジン（相対パスを解決して、別オリジンに化けないかを確かめる） */
const VALIDATION_BASE_ORIGIN = "https://redirect-check.invalid";

/** 招待ページのパスの接頭辞 */
const INVITE_PATH_PREFIX = "/invite/";

/** 戻り先もサーバーの指定もないときの遷移先 */
const DEFAULT_LOGIN_DESTINATION = "/home";

/** 制御文字（C0・DEL）を含むか。URL パーサはタブ・改行を取り除くため "/\t/evil.com" が "//evil.com" になる */
function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * サイト内の相対パスだけを戻り先として受け付ける（オープンリダイレクト防止）
 *
 * - "/" で始まり "//" で始まらないこと（"//evil.com" はプロトコル相対 URL になる）
 * - バックスラッシュを含まないこと（"/\\evil.com" はブラウザで "//evil.com" と解釈される）
 * - 制御文字を含まないこと
 * - 念のため URL として解決し、オリジンが変わらないこと
 * @returns 安全なパス。受け付けない値は null
 */
export function getSafeRedirectPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > MAX_REDIRECT_PATH_LENGTH) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (value.includes("\\")) return null;
  if (hasControlCharacter(value)) return null;
  try {
    const resolved = new URL(value, VALIDATION_BASE_ORIGIN);
    if (resolved.origin !== VALIDATION_BASE_ORIGIN) return null;
  } catch {
    return null;
  }
  return value;
}

/** 招待ページ（/invite/{code}）へのパスか */
export function isInvitePath(path: string): boolean {
  return (
    path.startsWith(INVITE_PATH_PREFIX) &&
    path.length > INVITE_PATH_PREFIX.length
  );
}

/**
 * サーバーが指定した遷移先ごとに、戻り先より優先するかを決める規則。
 * 規則のない遷移先（/home 等）は、戻り先があれば戻り先を優先する。
 * サーバーの遷移先が増えたらここに規則を追加する。
 */
type ServerDestinationRule = (returnTo: string | null) => string;

const SERVER_DESTINATION_RULES: ReadonlyMap<string, ServerDestinationRule> =
  new Map<string, ServerDestinationRule>([
    // チーム未所属の新規ユーザー。招待ページから来た場合はチームに参加できるよう招待ページへ戻し、
    // それ以外の戻り先（チーム所属が前提の画面）ではチーム作成へ進める
    [
      ONBOARDING_PATH,
      (returnTo) =>
        returnTo !== null && isInvitePath(returnTo) ? returnTo : ONBOARDING_PATH,
    ],
    // 在籍中のチームがなく参加申請の承認待ち。チーム所属が前提の画面へ戻しても承認待ち画面へ
    // 送り直されるだけなので、承認待ち画面へ直接進める。招待ページから来た場合は招待ページへ戻す
    // （招待ページもそのチームの承認待ちなら承認待ちの表示を出し、別チームへの招待なら参加フォームを出す）
    [
      PENDING_APPROVAL_PATH,
      (returnTo) =>
        returnTo !== null && isInvitePath(returnTo)
          ? returnTo
          : PENDING_APPROVAL_PATH,
    ],
  ]);

/**
 * ログイン後の遷移先を決める
 * @param serverRedirectTo ログイン API がチーム所属に応じて返した遷移先
 * @param returnTo ログイン前にいたページ（URL クエリまたは Cookie から得た値。未検証でもよい）
 */
export function resolveLoginDestination(
  serverRedirectTo: string | null | undefined,
  returnTo: string | null | undefined
): string {
  const safeReturnTo = getSafeRedirectPath(returnTo);
  const safeServerRedirectTo = getSafeRedirectPath(serverRedirectTo);

  if (safeServerRedirectTo !== null) {
    const rule = SERVER_DESTINATION_RULES.get(safeServerRedirectTo);
    if (rule) return rule(safeReturnTo);
  }
  return safeReturnTo ?? safeServerRedirectTo ?? DEFAULT_LOGIN_DESTINATION;
}
