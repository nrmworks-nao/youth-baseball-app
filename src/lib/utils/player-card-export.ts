/**
 * マイ選手カードの画像化（PNG）・ダウンロード・共有（Web Share API）。
 *
 * 子供の写真を公開 URL にしないため、LIFF の shareTargetPicker や URL の共有は使わず、
 * 端末内で作った PNG ファイルを OS の共有シート（LINE を選べる）に渡す。
 */

/** 画像化の解像度（CSS px に対する倍率） */
const CARD_EXPORT_PIXEL_RATIO = 2;

/** ファイル名に使えない文字（Windows / macOS / iOS 共通で避ける文字と制御文字） */
const INVALID_FILE_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;

/** 選手カード画像のファイル名（例: 「山田太郎_選手カード.png」）。名前が空なら「選手カード.png」 */
export function buildPlayerCardFileName(playerName: string): string {
  const safeName = playerName.replace(INVALID_FILE_NAME_CHARS, "_").trim();
  return safeName ? `${safeName}_選手カード.png` : "選手カード.png";
}

/** 要素内の <img> のデコード完了を待つ（読み込めない画像は待たずに進む） */
async function waitForImages(element: HTMLElement): Promise<void> {
  const images = Array.from(element.querySelectorAll("img"));
  await Promise.all(
    images.map((img) => {
      if (img.complete && img.naturalWidth > 0) {
        return img.decode().catch(() => undefined);
      }
      return new Promise<void>((resolve) => {
        const done = () => {
          img.removeEventListener("load", done);
          img.removeEventListener("error", done);
          resolve();
        };
        img.addEventListener("load", done);
        img.addEventListener("error", done);
      }).then(() => img.decode().catch(() => undefined));
    })
  );
}

/**
 * カード要素を PNG の Blob にする（html-to-image の toBlob）。
 *
 * - 写真は表示の時点で data URL にしてある前提（html-to-image は data URL の <img> を再取得しない）
 * - 画像化の前に <img> のデコード完了を待つ
 * - Safari（WebKit）は SVG（foreignObject）内の画像を初回の描画で取りこぼすことがあるため、
 *   1 回目の結果は捨てて 2 回目の結果を使う
 * - アプリのフォントはシステムフォントのみのため、Web フォントの埋め込みは行わない（skipFonts）
 * - 要素の外側のマージンは画像に含めない（style.margin を 0 にする）
 */
export async function renderCardToPngBlob(element: HTMLElement): Promise<Blob> {
  await waitForImages(element);
  if (typeof document !== "undefined" && document.fonts) {
    await document.fonts.ready;
  }

  const { toBlob } = await import("html-to-image");
  const options = {
    pixelRatio: CARD_EXPORT_PIXEL_RATIO,
    skipFonts: true,
    cacheBust: false,
    // 複製したカードに外側のマージンが写ると、画像の中で位置がずれて切れるため打ち消す
    style: { margin: "0" },
  };

  await toBlob(element, options);
  const blob = await toBlob(element, options);
  if (!blob) throw new Error("カード画像の作成に失敗しました");
  return blob;
}

/** Blob をファイルとして保存する（<a download>） */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // すぐに revoke すると一部のブラウザで保存が始まらないため、少し待ってから解放する
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 共有の結果 */
export type ShareCardResult =
  /** 共有シートで送った */
  | "shared"
  /** ユーザーが共有シートを閉じた（エラー扱いしない） */
  | "cancelled"
  /** Web Share API（ファイル共有）が使えず、ダウンロードに切り替えた */
  | "downloaded"
  /** 画像を作っている間にタップの有効時間が切れ、共有シートを開けなかった（もう一度タップで開ける） */
  | "needs-retap";

/** 例外が指定の name のエラーか（navigator.share は DOMException で失敗する。DOMException は Error を継承） */
function hasErrorName(err: unknown, name: string): boolean {
  return err instanceof Error && err.name === name;
}

/**
 * PNG を OS の共有シートに渡す（Web Share API のファイル共有）。
 * ファイル共有に対応していない環境ではダウンロードに切り替える。
 */
export async function shareCardImage(blob: Blob, fileName: string): Promise<ShareCardResult> {
  const file = new File([blob], fileName, { type: "image/png" });
  const canShareFiles =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] });

  if (!canShareFiles) {
    downloadBlob(blob, fileName);
    return "downloaded";
  }

  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (err) {
    if (hasErrorName(err, "AbortError")) return "cancelled";
    // 画像化に時間がかかりユーザー操作の有効時間が切れた（主に Safari）。
    // 作った画像を呼び出し側で保持し、次のタップですぐ共有シートを開く
    if (hasErrorName(err, "NotAllowedError")) return "needs-retap";
    throw err;
  }
}
