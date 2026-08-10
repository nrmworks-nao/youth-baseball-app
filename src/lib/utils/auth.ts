/**
 * 認証まわりの共有定数・純粋関数
 *
 * サーバー（API Routes）・クライアント（"use client" コンポーネント）の
 * 両方から import されるため、環境依存のコードを含めないこと。
 */

/** LINEログイン用ダミーメールのドメイン（実在しないローカルドメイン） */
export const LINE_DUMMY_EMAIL_DOMAIN = "@line.youth-baseball.local";

/**
 * LINEログイン時に自動生成されるダミーメールかどうかを判定する
 * （ダミーメールのユーザーは「メールアドレス未設定」として扱う）
 */
export function isLineDummyEmail(email: string): boolean {
  return email.toLowerCase().endsWith(LINE_DUMMY_EMAIL_DOMAIN);
}

/**
 * LINE userId からダミーメールを生成する
 * （Supabase Auth はメール必須のため、LINEログインユーザーの初期値として使用）
 */
export function buildLineDummyEmail(lineUserId: string): string {
  return `line_${lineUserId}${LINE_DUMMY_EMAIL_DOMAIN}`;
}

/**
 * 自分でパスワードを設定・把握しているユーザーかを判定する
 *
 * update-credentials API の currentPassword 要求判定と、マイページの
 * ボタンラベル・現在パスワード欄の表示条件は、必ずこの関数に一本化する
 * （判定の二重実装を作らないこと）。
 *
 * 判定ルール:
 * 1. `app_metadata.password_set_at` があれば true。
 *    （update-credentials でのパスワード設定時、またはメール自己登録の
 *      signUp 直後に /api/auth/email が刻印する。app_metadata は admin API
 *      でのみ書き込めるため、本人・セッション奪取者による改ざんは不可）
 * 2. 刻印がない場合、「実メール（LINEダミーでない）を持ち、かつ
 *    `app_metadata.email_set_at` がない」なら true。
 *    根拠: email_set_at は update-credentials 経由のメール設定でのみ刻印される。
 *    それ無しで実メールを持つ = update-credentials を経ずに実メールを得た =
 *    メール自己登録（signUp 時に本人がパスワードを設定済み）と推論できる
 *    （password_set_at の刻印開始前に登録した既存メールユーザーの救済）。
 *    LINE ユーザーがメールだけ後設定したケースは email_set_at が刻印されるため
 *    false になり、決定的初期パスワード（本人は知り得ない）のままのユーザーを
 *    誤判定しない。
 */
export function hasOwnPassword(user: {
  email?: string | null;
  app_metadata?: Record<string, unknown>;
}): boolean {
  const passwordSetAt = user.app_metadata?.password_set_at;
  if (typeof passwordSetAt === "string" && passwordSetAt !== "") {
    return true;
  }
  const emailSetAt = user.app_metadata?.email_set_at;
  const hasEmailSetAt = typeof emailSetAt === "string" && emailSetAt !== "";
  const hasRealEmail = !!user.email && !isLineDummyEmail(user.email);
  return hasRealEmail && !hasEmailSetAt;
}
