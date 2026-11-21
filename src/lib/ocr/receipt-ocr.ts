import type { OcrLine, ReceiptBox } from "@/lib/utils/receipt-parse";

/** OCR の進み具合（loading: 準備中、recognizing: 文字の読取り中）。progress は 0〜1 */
export type ReceiptOcrProgress = {
  phase: "loading" | "recognizing";
  progress: number;
};

/** レシート読取り用の OCR（ブラウザ内で動く。画像は外部に送信しない） */
export interface ReceiptOcr {
  /** 画像全体を読み取り、行ごとの文字列と位置を返す（読取り枠の自動認識用） */
  recognizeLines(image: Blob): Promise<OcrLine[]>;
  /** 画像の指定した範囲だけを読み取り、行ごとの文字列を上から順に返す */
  recognizeBox(image: Blob, box: ReceiptBox): Promise<string[]>;
  /** 進み具合の通知先を差し替える */
  setProgressHandler(
    handler: ((progress: ReceiptOcrProgress) => void) | null
  ): void;
  /** OCR を終了してメモリを解放する */
  terminate(): Promise<void>;
}

/** 読取りに使う言語（日本語と英数字） */
const OCR_LANGUAGES = ["jpn", "eng"];
/** ページ分割モード: 1 つのまとまった文章として読む（品名と金額が離れていても同じ行として扱う） */
const PSM_SINGLE_BLOCK = "6";
/** OCR エンジン: LSTM のみ */
const OEM_LSTM_ONLY = 1;

/**
 * OCR を準備する。
 * tesseract.js はここで動的に読み込む（レシート読取りを使わない画面の読み込みを増やさないため）。
 * 言語データ・エンジンは初回だけ CDN から取得し、ブラウザにキャッシュされる
 */
export async function createReceiptOcr(): Promise<ReceiptOcr> {
  let progressHandler: ((progress: ReceiptOcrProgress) => void) | null = null;

  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(OCR_LANGUAGES, OEM_LSTM_ONLY, {
    logger: (message) => {
      if (!progressHandler) return;
      progressHandler({
        phase:
          message.status === "recognizing text" ? "recognizing" : "loading",
        progress: Math.min(1, Math.max(0, message.progress)),
      });
    },
  });
  await worker.setParameters({
    // tesseract.js の PSM は const でない enum のため、型だけを合わせて値を渡す
    tessedit_pageseg_mode: PSM_SINGLE_BLOCK as Parameters<
      typeof worker.setParameters
    >[0]["tessedit_pageseg_mode"],
    preserve_interword_spaces: "1",
  });

  return {
    async recognizeLines(image) {
      const { data } = await worker.recognize(
        image,
        {},
        { text: false, blocks: true }
      );
      const lines: OcrLine[] = [];
      for (const block of data.blocks ?? []) {
        for (const paragraph of block.paragraphs) {
          for (const line of paragraph.lines) {
            const text = line.text.trim();
            if (text === "") continue;
            lines.push({
              text,
              box: {
                x: line.bbox.x0,
                y: line.bbox.y0,
                width: line.bbox.x1 - line.bbox.x0,
                height: line.bbox.y1 - line.bbox.y0,
              },
            });
          }
        }
      }
      return lines;
    },

    async recognizeBox(image, box) {
      const rectangle = {
        left: Math.max(0, Math.floor(box.x)),
        top: Math.max(0, Math.floor(box.y)),
        width: Math.max(1, Math.ceil(box.width)),
        height: Math.max(1, Math.ceil(box.height)),
      };
      const { data } = await worker.recognize(
        image,
        { rectangle },
        { text: true }
      );
      return data.text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
    },

    setProgressHandler(handler) {
      progressHandler = handler;
    },

    async terminate() {
      progressHandler = null;
      await worker.terminate();
    },
  };
}
