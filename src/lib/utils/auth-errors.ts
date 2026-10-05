/**
 * メール・パスワードの新規登録とログインの結果を、画面に出す案内に振り分ける（純粋関数）
 *
 * Supabase Auth（GoTrue）のエラーは文言ではなくエラーコード（AuthError.code）で判定する。
 * 英語の生メッセージは画面に出さない。
 */

/** 登録済みのメールアドレスで新規登録したときのエラーコード */
const ALREADY_REGISTERED_ERROR_CODES: ReadonlySet<string> = new Set([
  // 「Confirm email」オフで確認済みの利用者と同じメールアドレスを signUp したとき（HTTP 422）
  "user_already_exists",
  // 管理 API・メールアドレス変更などで同じメールアドレスが使われているとき（HTTP 422）
  "email_exists",
]);

/** メールアドレスの確認が済んでいない利用者がログインしたときのエラーコード（HTTP 400） */
const EMAIL_NOT_CONFIRMED_ERROR_CODE = "email_not_confirmed";

export const SIGN_UP_MESSAGES = {
  alreadyRegistered:
    "このメールアドレスはすでに登録されています。ログイン画面からログインしてください",
  completedNeedsLogin: "登録は完了しました。ログイン画面からログインしてください",
  failed: "アカウント作成に失敗しました。再度お試しください。",
} as const;

export const EMAIL_LOGIN_MESSAGES = {
  emailNotConfirmed:
    "メールアドレスの確認が済んでいません。チームの管理者にお問い合わせください",
  invalidCredentials: "メールアドレスまたはパスワードが正しくありません",
} as const;

/** supabase-js の AuthError のうち判定に使う部分 */
interface AuthErrorLike {
  code?: string;
}

/** signUp の戻り値のうち判定に使う部分 */
export interface SignUpResultLike {
  error: AuthErrorLike | null;
  hasSession: boolean;
  /**
   * 返された user の identities の件数（user が無い・identities が無い場合は null）。
   * 「Confirm email」オンでは登録済みのメールアドレスでもエラーにならず、
   * identities が空の偽の user が返る（メールアドレスの存在を漏らさないための GoTrue の仕様）
   */
  identityCount: number | null;
}

export type SignUpOutcome =
  /** セッションが返った。/api/auth/email へ進む */
  | { kind: "signed_in" }
  /** 画面に案内を出して止まる */
  | {
      kind: "notice";
      message: string;
      /** エラーではなく完了の案内か（表示色を変える） */
      isSuccess: boolean;
      /** ログイン画面へのリンクを出すか */
      showLoginLink: boolean;
    };

export function classifySignUpResult(result: SignUpResultLike): SignUpOutcome {
  if (result.error) {
    if (
      result.error.code !== undefined &&
      ALREADY_REGISTERED_ERROR_CODES.has(result.error.code)
    ) {
      return {
        kind: "notice",
        message: SIGN_UP_MESSAGES.alreadyRegistered,
        isSuccess: false,
        showLoginLink: true,
      };
    }
    return {
      kind: "notice",
      message: SIGN_UP_MESSAGES.failed,
      isSuccess: false,
      showLoginLink: false,
    };
  }

  if (result.hasSession) return { kind: "signed_in" };

  // ここから下は「Confirm email」が誤ってオンに戻された場合の保険
  if (result.identityCount === 0) {
    return {
      kind: "notice",
      message: SIGN_UP_MESSAGES.alreadyRegistered,
      isSuccess: false,
      showLoginLink: true,
    };
  }
  return {
    kind: "notice",
    message: SIGN_UP_MESSAGES.completedNeedsLogin,
    isSuccess: true,
    showLoginLink: true,
  };
}

/** signInWithPassword が失敗したときに出す案内 */
export function getEmailLoginErrorMessage(error: AuthErrorLike): string {
  if (error.code === EMAIL_NOT_CONFIRMED_ERROR_CODE) {
    return EMAIL_LOGIN_MESSAGES.emailNotConfirmed;
  }
  return EMAIL_LOGIN_MESSAGES.invalidCredentials;
}

/**
 * ログイン画面のパス。戻り先（検証済み）があれば ?redirect= で引き継ぐ
 * （ログイン画面は ?redirect= を getSafeRedirectPath で検証して、ログイン後にそこへ戻す）
 */
export function buildLoginPath(redirectTo: string | null): string {
  return redirectTo
    ? `/login?redirect=${encodeURIComponent(redirectTo)}`
    : "/login";
}
