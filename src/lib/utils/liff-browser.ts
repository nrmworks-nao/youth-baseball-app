/**
 * LINE アプリ内で LIFF アプリとして開かれているか（LIFF ブラウザか）を User-Agent から判定する。
 *
 * LIFF ブラウザの User-Agent には「LIFF」が含まれる。LINE のトークで URL をタップしたときに開く
 * 通常のアプリ内ブラウザ（「Line/x.y.z」だけを含む）は LIFF ブラウザではない。
 */
export function isLiffBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return /\bLIFF\b/.test(userAgent);
}
