"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createReceiptOcr,
  type ReceiptOcr,
  type ReceiptOcrProgress,
} from "@/lib/ocr/receipt-ocr";
import { stripExif } from "@/lib/utils/image-resize";
import {
  clampReceiptBox,
  moveReceiptBox,
  resizeReceiptBox,
  type ReceiptBoxHandle,
} from "@/lib/utils/receipt-box";
import {
  detectReceiptRegions,
  parseReceiptRegions,
  RECEIPT_REGION_LABELS,
  type ReceiptBox,
  type ReceiptParseResult,
  type ReceiptRegionText,
  type ReceiptRegionType,
} from "@/lib/utils/receipt-parse";

/** レシート読取りの結果。parsed が null のときは読み取らずに画像だけを添付する */
export interface ReceiptScanResult {
  image: Blob;
  parsed: ReceiptParseResult | null;
}

interface ReceiptScannerProps {
  /** 撮影・選択した画像 */
  file: File;
  onComplete: (result: ReceiptScanResult) => void;
  onCancel: () => void;
}

/** 画面上で修整できる読取り枠（box は画像のピクセル単位） */
interface EditableRegion {
  id: string;
  type: ReceiptRegionType;
  box: ReceiptBox;
}

type Phase = "preparing" | "detecting" | "adjust" | "reading" | "failed";

const REGION_TYPES: readonly ReceiptRegionType[] = [
  "store",
  "date",
  "items",
  "total",
];

/** 枠の色（種類ごと。塗りは半透明） */
const REGION_STYLES: Record<
  ReceiptRegionType,
  { box: string; label: string; chip: string }
> = {
  store: {
    box: "border-blue-500 bg-blue-500/20",
    label: "bg-blue-600",
    chip: "border-blue-500 text-blue-700",
  },
  date: {
    box: "border-purple-500 bg-purple-500/20",
    label: "bg-purple-600",
    chip: "border-purple-500 text-purple-700",
  },
  items: {
    box: "border-green-500 bg-green-500/20",
    label: "bg-green-600",
    chip: "border-green-500 text-green-700",
  },
  total: {
    box: "border-red-500 bg-red-500/20",
    label: "bg-red-600",
    chip: "border-red-500 text-red-700",
  },
};

/** つまみの位置（枠の四隅・四辺の中央に、指で押しやすい大きさの当たり判定を置く） */
const HANDLE_POSITIONS: Record<ReceiptBoxHandle, string> = {
  nw: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  n: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize",
  ne: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  e: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  se: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
  s: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize",
  sw: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
  w: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
};
const CORNER_HANDLES: readonly ReceiptBoxHandle[] = ["nw", "ne", "se", "sw"];

/** 枠の最小の大きさ（画面上の px） */
const MIN_BOX_DISPLAY_SIZE = 24;
/** 辺のつまみを出す、枠の最小の大きさ（画面上の px。これより小さい枠は四隅のつまみだけにする） */
const EDGE_HANDLE_MIN_DISPLAY_SIZE = 72;

/** 画像の大きさ（ピクセル）を調べる */
function loadImageSize(
  url: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () =>
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("画像を読み込めませんでした"));
    img.src = url;
  });
}

/**
 * レシート読取り画面（全画面）。
 * 1. 画像全体を OCR して、店名・日付・明細・合計の読取り枠を自動で認識する
 * 2. 枠を半透明で画像に重ねて表示し、移動・大きさの変更・追加・削除・種類の変更ができる
 * 3. 「読み取る」で枠ごとに OCR し、結果を呼び出し元（登録フォーム）に渡す
 * OCR はブラウザ内で実行し、画像は外部に送信しない
 */
export function ReceiptScanner({
  file,
  onComplete,
  onCancel,
}: ReceiptScannerProps) {
  const [phase, setPhase] = useState<Phase>("preparing");
  const [image, setImage] = useState<{
    blob: Blob;
    url: string;
    width: number;
    height: number;
  } | null>(null);
  const [regions, setRegions] = useState<EditableRegion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ReceiptOcrProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [ocrReady, setOcrReady] = useState(false);
  /** 画像の表示幅（画面上の px）。画像のピクセルとの換算に使う */
  const [displayWidth, setDisplayWidth] = useState(0);

  const ocrRef = useRef<ReceiptOcr | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(1);
  const dragRef = useRef<{
    id: string;
    mode: "move" | ReceiptBoxHandle;
    pointerId: number;
    startX: number;
    startY: number;
    startBox: ReceiptBox;
  } | null>(null);

  const newRegionId = () => `region-${nextIdRef.current++}`;

  // 画像の準備 → OCR の準備 → 読取り枠の自動認識
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    let ocr: ReceiptOcr | null = null;

    (async () => {
      // EXIF（位置情報など）を除去し、長辺を縮小した JPEG にする
      const blob = await stripExif(file);
      if (blob.type !== "image/jpeg" && blob.type !== "image/png") {
        throw new Error(
          "この形式の画像は使えません。JPEG または PNG の画像を選んでください"
        );
      }
      objectUrl = URL.createObjectURL(blob);
      const size = await loadImageSize(objectUrl);
      if (cancelled) return;
      setImage({ blob, url: objectUrl, ...size });
      setPhase("detecting");

      try {
        ocr = await createReceiptOcr();
        if (cancelled) return;
        ocrRef.current = ocr;
        ocr.setProgressHandler((p) => {
          if (!cancelled) setProgress(p);
        });
        setOcrReady(true);
        const lines = await ocr.recognizeLines(blob);
        if (cancelled) return;
        const detected = detectReceiptRegions(lines, size.width, size.height);
        setRegions(
          detected.map((region) => ({
            id: `region-${nextIdRef.current++}`,
            ...region,
          }))
        );
        if (detected.length === 0) {
          setMessage(
            "読み取る場所を自動で認識できませんでした。下のボタンから枠を追加してください"
          );
        }
      } catch {
        if (cancelled) return;
        setMessage(
          ocrRef.current
            ? "読み取る場所を自動で認識できませんでした。下のボタンから枠を追加してください"
            : "文字の読み取りを準備できませんでした。通信状況を確認してやり直すか、読み取らずに画像だけ添付してください"
        );
      }
      if (cancelled) return;
      setProgress(null);
      setPhase("adjust");
    })().catch((err: unknown) => {
      if (cancelled) return;
      setMessage(
        err instanceof Error ? err.message : "画像を読み込めませんでした"
      );
      setPhase("failed");
    });

    return () => {
      cancelled = true;
      ocrRef.current = null;
      if (ocr) void ocr.terminate().catch(() => undefined);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  // 背面のページをスクロールさせない
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // 画像の表示幅を追う（画面の回転・リサイズに対応）
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => setDisplayWidth(stage.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [image]);

  /** 画面上の 1px が画像の何ピクセルにあたるか */
  const getScale = useCallback(() => {
    const stage = stageRef.current;
    if (!image || !stage || stage.clientWidth === 0) return 1;
    return image.width / stage.clientWidth;
  }, [image]);

  const handlePointerDown = (
    e: ReactPointerEvent<HTMLElement>,
    region: EditableRegion,
    mode: "move" | ReceiptBoxHandle
  ) => {
    if (phase !== "adjust") return;
    // 選択していない枠の上では画面のスクロールを優先し、タップで選択だけする（onClick）
    if (mode === "move" && selectedId !== region.id) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      id: region.id,
      mode,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startBox: region.box,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || !image || drag.pointerId !== e.pointerId) return;
    const scale = getScale();
    const dx = (e.clientX - drag.startX) * scale;
    const dy = (e.clientY - drag.startY) * scale;
    const box =
      drag.mode === "move"
        ? moveReceiptBox(drag.startBox, dx, dy, image.width, image.height)
        : resizeReceiptBox(
            drag.startBox,
            drag.mode,
            dx,
            dy,
            image.width,
            image.height,
            MIN_BOX_DISPLAY_SIZE * scale
          );
    setRegions((prev) =>
      prev.map((region) =>
        region.id === drag.id ? { ...region, box } : region
      )
    );
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
  };

  /** 枠を追加する（いま画面に見えている範囲の中央に置く） */
  const addRegion = (type: ReceiptRegionType) => {
    if (!image) return;
    const scale = getScale();
    const scroller = scrollRef.current;
    const visibleTop = (scroller?.scrollTop ?? 0) * scale;
    const visibleHeight = Math.min(
      (scroller?.clientHeight ?? 0) * scale || image.height,
      image.height
    );
    const width = image.width * 0.8;
    const height = Math.min(
      visibleHeight * (type === "items" ? 0.4 : 0.1),
      image.height
    );
    const box = clampReceiptBox(
      {
        x: (image.width - width) / 2,
        y: visibleTop + (visibleHeight - height) / 2,
        width,
        height,
      },
      image.width,
      image.height,
      MIN_BOX_DISPLAY_SIZE * scale
    );
    const id = newRegionId();
    setRegions((prev) => [...prev, { id, type, box }]);
    setSelectedId(id);
    setMessage(null);
  };

  const changeSelectedType = (type: ReceiptRegionType) => {
    setRegions((prev) =>
      prev.map((region) =>
        region.id === selectedId ? { ...region, type } : region
      )
    );
  };

  const deleteSelected = () => {
    setRegions((prev) => prev.filter((region) => region.id !== selectedId));
    setSelectedId(null);
  };

  /** 枠ごとに OCR して結果を返す */
  const handleRead = async () => {
    const ocr = ocrRef.current;
    if (!image || !ocr || regions.length === 0) return;
    setPhase("reading");
    setSelectedId(null);
    setMessage(null);
    try {
      // 上にある枠から順に読む（明細の枠が複数あるときに行の順番を保つ）
      const ordered = [...regions].sort((a, b) => a.box.y - b.box.y);
      const texts: ReceiptRegionText[] = [];
      for (let i = 0; i < ordered.length; i++) {
        ocr.setProgressHandler((p) =>
          setProgress({
            phase: "recognizing",
            progress:
              (i + (p.phase === "recognizing" ? p.progress : 0)) /
              ordered.length,
          })
        );
        const lines = await ocr.recognizeBox(image.blob, ordered[i].box);
        texts.push({ type: ordered[i].type, lines });
      }
      onComplete({ image: image.blob, parsed: parseReceiptRegions(texts) });
    } catch {
      setProgress(null);
      setMessage("読み取りに失敗しました。もう一度お試しください");
      setPhase("adjust");
    }
  };

  const selected = regions.find((region) => region.id === selectedId) ?? null;
  const displayScale =
    image && displayWidth > 0 ? displayWidth / image.width : 0;
  const isBusy =
    phase === "preparing" || phase === "detecting" || phase === "reading";
  const busyText =
    phase === "reading"
      ? "文字を読み取っています…"
      : phase === "detecting"
        ? progress?.phase === "recognizing"
          ? "読み取る場所を探しています…"
          : "読み取りの準備をしています…（初回は時間がかかります）"
        : "画像を準備しています…";
  const busyPercent =
    progress && (phase === "reading" || progress.phase === "recognizing")
      ? Math.round(progress.progress * 100)
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-gray-900"
      role="dialog"
      aria-modal="true"
      aria-label="レシートの読み取り"
    >
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <h2 className="text-base font-bold">レシートの読み取り</h2>
        <button
          type="button"
          onClick={onCancel}
          aria-label="閉じる"
          className="rounded-full p-1 hover:bg-white/10"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      {/* 画像と読取り枠 */}
      <div
        ref={scrollRef}
        className="relative flex-1 overflow-y-auto overscroll-contain bg-black"
      >
        {image && (
          <div
            ref={stageRef}
            className="relative mx-auto w-full max-w-2xl select-none"
            onClick={(e) => {
              if (
                e.target === e.currentTarget ||
                e.target instanceof HTMLImageElement
              )
                setSelectedId(null);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.url}
              alt="読み取るレシート"
              className="block w-full"
              draggable={false}
            />
            {displayScale > 0 &&
              regions.map((region) => {
                const isSelected = region.id === selectedId;
                const style = REGION_STYLES[region.type];
                const boxDisplayWidth = region.box.width * displayScale;
                const boxDisplayHeight = region.box.height * displayScale;
                const handles = CORNER_HANDLES.concat(
                  boxDisplayWidth >= EDGE_HANDLE_MIN_DISPLAY_SIZE
                    ? ["n", "s"]
                    : [],
                  boxDisplayHeight >= EDGE_HANDLE_MIN_DISPLAY_SIZE
                    ? ["e", "w"]
                    : []
                );
                const labelBelow = region.box.y * displayScale < 20;
                return (
                  <div
                    key={region.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${RECEIPT_REGION_LABELS[region.type]}の読取り枠${isSelected ? "（選択中）" : ""}`}
                    aria-pressed={isSelected}
                    className={`absolute border-2 ${style.box} ${
                      isSelected
                        ? "z-10 cursor-move touch-none ring-2 ring-white"
                        : "cursor-pointer"
                    }`}
                    style={{
                      left: `${(region.box.x / image.width) * 100}%`,
                      top: `${(region.box.y / image.height) * 100}%`,
                      width: `${(region.box.width / image.width) * 100}%`,
                      height: `${(region.box.height / image.height) * 100}%`,
                    }}
                    onClick={() => {
                      if (phase === "adjust") setSelectedId(region.id);
                    }}
                    onKeyDown={(e) => {
                      if (
                        (e.key === "Enter" || e.key === " ") &&
                        phase === "adjust"
                      ) {
                        e.preventDefault();
                        setSelectedId(region.id);
                      }
                    }}
                    onPointerDown={(e) => handlePointerDown(e, region, "move")}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerEnd}
                  >
                    <span
                      className={`pointer-events-none absolute left-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold leading-none text-white ${
                        style.label
                      } ${labelBelow ? "top-full mt-0.5" : "bottom-full mb-0.5"}`}
                    >
                      {RECEIPT_REGION_LABELS[region.type]}
                    </span>
                    {isSelected &&
                      handles.map((handle) => (
                        <span
                          key={handle}
                          className={`absolute flex h-9 w-9 touch-none items-center justify-center ${HANDLE_POSITIONS[handle]}`}
                          onPointerDown={(e) =>
                            handlePointerDown(e, region, handle)
                          }
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerEnd}
                          onPointerCancel={handlePointerEnd}
                        >
                          <span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-gray-900" />
                        </span>
                      ))}
                  </div>
                );
              })}
          </div>
        )}

        {isBusy && (
          <div
            className="pointer-events-none sticky bottom-4 mx-auto mt-4 w-fit max-w-[90%] rounded-full bg-black/80 px-4 py-2 text-center text-sm text-white"
            role="status"
            aria-live="polite"
          >
            {busyText}
            {busyPercent !== null && ` ${busyPercent}%`}
          </div>
        )}
      </div>

      {/* 操作パネル */}
      <div className="space-y-3 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {message && (
          <p
            className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800"
            role="alert"
          >
            {message}
          </p>
        )}

        {phase === "failed" ? (
          <Button className="w-full" variant="outline" onClick={onCancel}>
            閉じる
          </Button>
        ) : (
          <>
            {selected ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-500">選択中の枠:</span>
                {REGION_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => changeSelectedType(type)}
                    aria-pressed={selected.type === type}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      selected.type === type
                        ? `${REGION_STYLES[type].label} border-transparent text-white`
                        : `bg-white ${REGION_STYLES[type].chip}`
                    }`}
                  >
                    {RECEIPT_REGION_LABELS[type]}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="ml-auto inline-flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  削除
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-500">枠を追加:</span>
                {REGION_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => addRegion(type)}
                    disabled={phase !== "adjust"}
                    className={`inline-flex items-center gap-0.5 rounded-full border bg-white px-3 py-1 text-xs font-medium disabled:opacity-40 ${REGION_STYLES[type].chip}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {RECEIPT_REGION_LABELS[type]}
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500">
              枠をタップして選ぶと、ドラッグで移動、丸いつまみで大きさを変えられます。
            </p>
            <div className="flex gap-2">
              <Button
                className="flex-1"
                variant="outline"
                onClick={() =>
                  image && onComplete({ image: image.blob, parsed: null })
                }
                disabled={!image || phase === "reading"}
              >
                読み取らずに添付
              </Button>
              <Button
                className="flex-1"
                onClick={handleRead}
                disabled={
                  phase !== "adjust" || !ocrReady || regions.length === 0
                }
              >
                読み取る
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
