/**
 * PWA（ホーム画面アプリ）関連の環境判定
 * すべてブラウザ専用。SSR 中は false を返す
 */

/** ホーム画面に追加した PWA（standalone）で開いているか（iOS Safari は navigator.standalone） */
export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/** iOS 端末か（iPadOS 13 以降は Mac の UA を名乗るため、タッチ対応の Mac も iOS として扱う） */
export function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/**
 * iOS の Safari か（Chrome / Firefox / Edge / Opera / LINE・Facebook・Instagram のアプリ内ブラウザを除く）
 * 「ホーム画面に追加」の共有メニュー手順は Safari を前提に案内する
 */
export function isIOSSafari(): boolean {
  if (!isIOSDevice()) return false;
  const ua = navigator.userAgent;
  return (
    /Safari\//.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|Line\/|FBAN|FBAV|Instagram|GSA\//.test(ua)
  );
}
