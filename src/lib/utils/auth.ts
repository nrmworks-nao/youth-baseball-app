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
