/**
 * ログイン後の戻り先の保存・取り出し（ブラウザ専用）
 *
 * ログイン画面の ?redirect= は、LINE の認証画面を経由すると liff.login の redirectUri（/login 固定）に
 * 含まれないため失われる。LINE の認証画面へ移る直前に戻り先を短命の Cookie に保存し、
 * 戻ってきたログイン画面で取り出す。値は保存時・取り出し時とも getSafeRedirectPath で検証する。
 */

import { getSafeRedirectPath, resolveLoginDestination } from "@/lib/utils/safe-redirect";

/** 戻り先を保存する Cookie 名 */
const LOGIN_RETURN_PATH_COOKIE = "login_return_path";

/** Cookie の有効期限（秒）。LINE の認証画面での操作が終わるまでの間だけ保持する */
const LOGIN_RETURN_PATH_MAX_AGE_SECONDS = 600;

/** ログイン画面の URL クエリで戻り先を受け取るパラメータ名 */
const REDIRECT_QUERY_PARAM = "redirect";

/** 本番（HTTPS）では Secure 属性を付ける。ローカルの http では付けると保存されないため付けない */
function secureAttribute(): string {
  return window.location.protocol === "https:" ? "; Secure" : "";
}

/** 現在の URL の ?redirect= を検証して返す */
function getRedirectQueryPath(): string | null {
  return getSafeRedirectPath(
    new URLSearchParams(window.location.search).get(REDIRECT_QUERY_PARAM)
  );
}

/** Cookie に保存した戻り先を検証して返す */
function getCookieReturnPath(): string | null {
  const prefix = `${LOGIN_RETURN_PATH_COOKIE}=`;
  const entry = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!entry) return null;
  try {
    return getSafeRedirectPath(decodeURIComponent(entry.slice(prefix.length)));
  } catch {
    // 不正なエンコード（decodeURIComponent の URIError）は戻り先なしとして扱う
    return null;
  }
}

/** 保存した戻り先を消す（ログイン完了時は成功・失敗とも呼ぶ） */
export function clearLoginReturnPath(): void {
  document.cookie = `${LOGIN_RETURN_PATH_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureAttribute()}`;
}

/**
 * LINE の認証画面へ移る直前に、現在の ?redirect= を Cookie に保存する。
 * ?redirect= が無い・不正な場合は、以前の保存値が残らないよう消す。
 */
export function rememberLoginReturnPathForLineLogin(): void {
  const path = getRedirectQueryPath();
  if (path === null) {
    clearLoginReturnPath();
    return;
  }
  document.cookie = `${LOGIN_RETURN_PATH_COOKIE}=${encodeURIComponent(path)}; Max-Age=${LOGIN_RETURN_PATH_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secureAttribute()}`;
}

/**
 * ログイン成功時の遷移先を決め、保存した戻り先を消す。
 * 戻り先は URL クエリ（?redirect=）を優先し、無ければ Cookie（LINE の認証画面を経由した場合）を使う。
 * @param serverRedirectTo ログイン API がチーム所属に応じて返した遷移先
 */
export function consumeLoginDestination(
  serverRedirectTo: string | null | undefined
): string {
  const returnTo = getRedirectQueryPath() ?? getCookieReturnPath();
  clearLoginReturnPath();
  return resolveLoginDestination(serverRedirectTo, returnTo);
}
