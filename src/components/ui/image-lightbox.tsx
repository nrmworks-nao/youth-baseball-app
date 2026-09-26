"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";

/** 拡大率の下限・上限 */
const MIN_SCALE = 1;
const MAX_SCALE = 5;
/** ダブルタップ / ダブルクリックで切り替える拡大率 */
const DOUBLE_TAP_SCALE = 2.5;
/** キーボード（＋ / −）1回あたりの拡大率 */
const KEY_ZOOM_STEP = 1.5;
/** ダブルタップと判定する間隔(ms)・距離(px) */
const DOUBLE_TAP_INTERVAL = 300;
const DOUBLE_TAP_DISTANCE = 30;
/** これ以上動いたらタップ（＝閉じる操作）とみなさない距離(px) */
const DRAG_THRESHOLD = 10;

type Point = { x: number; y: number };
/** 画像ラッパーに適用する変形（transform-origin は center 固定で offset により位置を制御する） */
type Transform = { scale: number; x: number; y: number };
/** 拡大・移動の計算に必要な実測値（ハンドラ内で1回だけ DOM から読み取る） */
type Metrics = {
  /** 表示領域の中心（クライアント座標） */
  centerX: number;
  centerY: number;
  /** 表示領域のサイズ */
  viewW: number;
  viewH: number;
  /** object-contain で実際に描画されている画像のサイズ（等倍時） */
  dispW: number;
  dispH: number;
};

const INITIAL_TRANSFORM: Transform = { scale: 1, x: 0, y: 0 };

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/**
 * 文字入力中の要素かどうか。
 * keydown は window で拾っているため、背面のフォームに入力中の
 * 「+ / - / 0」や矢印キーまでズーム・画像送りとして扱わないよう除外する。
 */
const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tagName = target.tagName;
  return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
};

/** 拡大した画像がビューポートから外れてしまわないよう移動量を制限する */
const clampTransform = (transform: Transform, metrics: Metrics): Transform => {
  const maxX = Math.max(0, (metrics.dispW * transform.scale - metrics.viewW) / 2);
  const maxY = Math.max(0, (metrics.dispH * transform.scale - metrics.viewH) / 2);
  return {
    scale: transform.scale,
    x: clamp(transform.x, -maxX, maxX),
    y: clamp(transform.y, -maxY, maxY),
  };
};

/**
 * prevFocal に写っていた画像上の点を nextFocal の位置に保ったまま拡大率を変更する。
 * focal は「表示領域の中心を原点とした座標」で渡す。
 */
const zoomAround = (
  prev: Transform,
  nextScaleRaw: number,
  prevFocal: Point,
  nextFocal: Point,
  metrics: Metrics
): Transform => {
  const scale = clamp(nextScaleRaw, MIN_SCALE, MAX_SCALE);
  const ratio = scale / prev.scale;
  return clampTransform(
    {
      scale,
      x: nextFocal.x - ratio * (prevFocal.x - prev.x),
      y: nextFocal.y - ratio * (prevFocal.y - prev.y),
    },
    metrics
  );
};

/**
 * 画像の拡大表示（ライトボックス）
 *
 * 外部ライブラリを使わない自前モーダル。オーバーレイの背景クリック・ESC キー・
 * 「×」ボタンで閉じる。複数画像は左右の矢印（← → キー対応）で切り替え。
 * ズーム操作は Pointer Events / WheelEvent を自前で処理する（ピンチ・ホイール・
 * ダブルタップで 1〜5倍、拡大中はドラッグでパン）。ブラウザ標準のピンチズームや
 * スクロールと競合しないよう、表示領域には touch-action: none を指定する。
 * 表示中は背面（body）のスクロールを止め、Tab フォーカスをモーダル内に閉じ込める。
 * 閉じたときは開く前にフォーカスしていた要素（拡大表示のトリガー）へフォーカスを戻す。
 */
export function ImageLightbox({
  images,
  initialIndex = 0,
  alt,
  backdropClassName = "bg-black/80",
  onClose,
}: {
  /** 表示する画像URLの配列 */
  images: string[];
  /** 最初に表示する画像のインデックス */
  initialIndex?: number;
  /** 画像の代替テキスト（省略時は「添付画像 n/総数」） */
  alt?: string;
  /** 背景（オーバーレイ）の Tailwind クラス。省略時は背面が少し透ける bg-black/80 */
  backdropClassName?: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(images.length - 1, 0))
  );
  const [transform, setTransform] = useState<Transform>(INITIAL_TRANSFORM);

  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  /** 開いた直後にフォーカスを移す先（背面のフォーカスをモーダル内へ引き込む） */
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  /** 読み込んだ画像の実寸（パン範囲の計算にのみ使うため state ではなく ref） */
  const naturalSizeRef = useRef<{ width: number; height: number } | null>(null);
  /** 現在触れているポインタの位置（ピンチ判定用） */
  const pointersRef = useRef(new Map<number, Point>());
  /** 直前のタップ（ダブルタップ判定用） */
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  /** ドラッグ・ピンチ・ダブルタップ直後のクリックで閉じないようにするフラグ */
  const suppressClickRef = useRef(false);
  /** ポインタを置いた場所が背景（画像・ボタン以外）だったか */
  const pressedOnBackdropRef = useRef(false);
  /** 1本指の押下情報（タップかドラッグかの判定用） */
  const pressRef = useRef<{ time: number; moved: number } | null>(null);

  const showPrev = useCallback(() => {
    setIndex((i) => (i - 1 + images.length) % images.length);
  }, [images.length]);
  const showNext = useCallback(() => {
    setIndex((i) => (i + 1) % images.length);
  }, [images.length]);

  /** 拡大・移動の計算に使う実測値を DOM から読み取る */
  const readMetrics = useCallback((): Metrics | null => {
    const container = containerRef.current;
    const wrapper = wrapperRef.current;
    if (!container || !wrapper) return null;
    const rect = container.getBoundingClientRect();
    // offsetWidth/Height は transform の影響を受けない素の枠サイズ
    const boxW = wrapper.offsetWidth;
    const boxH = wrapper.offsetHeight;
    let dispW = boxW;
    let dispH = boxH;
    const natural = naturalSizeRef.current;
    if (natural && natural.width > 0 && natural.height > 0) {
      // object-contain の実描画サイズ（読み込み前は枠サイズで代用）
      const ratio = Math.min(boxW / natural.width, boxH / natural.height);
      dispW = natural.width * ratio;
      dispH = natural.height * ratio;
    }
    return {
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
      viewW: rect.width,
      viewH: rect.height,
      dispW,
      dispH,
    };
  }, []);

  /** 表示領域の中心を基準にした拡大（キーボード操作用） */
  const zoomByStep = useCallback(
    (factor: number) => {
      const metrics = readMetrics();
      if (!metrics) return;
      const center: Point = { x: 0, y: 0 };
      setTransform((prev) =>
        zoomAround(prev, prev.scale * factor, center, center, metrics)
      );
    },
    [readMetrics]
  );

  // 開いた直後は閉じるボタンへフォーカスを移す
  // （キーボード操作の起点をモーダル内に置き、ESC / 矢印 / ズームキーを届かせる）。
  // 閉じたら開く前にフォーカスしていた要素へ戻す（キーボード利用者が元の位置を見失わないように）
  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => {
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  // 表示中は背面のスクロールを止める（キーボード・慣性スクロール等でページが動かないように）。
  // スクロールバーが消えて背面のレイアウトが横にずれないよう、その幅だけ右余白を足す
  useEffect(() => {
    const { body, documentElement } = document;
    const scrollbarWidth = window.innerWidth - documentElement.clientWidth;
    const prevOverflow = body.style.overflow;
    const prevPaddingRight = body.style.paddingRight;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      const basePaddingRight =
        parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${basePaddingRight + scrollbarWidth}px`;
    }
    return () => {
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPaddingRight;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Tab / Shift+Tab はモーダル内のボタンだけを巡回させる（背面へフォーカスを逃がさない）
      if (e.key === "Tab") {
        const container = containerRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>("button:not([disabled])")
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const isOutside = !container.contains(active);
        if (e.shiftKey && (isOutside || active === first)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (isOutside || active === last)) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      // 背面のフォーム等に入力中のキーは奪わない
      // （+ / - / 0 や矢印がズーム・画像送りとして発火してしまうのを防ぐ）
      if (isTypingTarget(e.target)) return;
      if (e.key === "Escape") onClose();
      if (images.length > 1 && e.key === "ArrowLeft") showPrev();
      if (images.length > 1 && e.key === "ArrowRight") showNext();
      // ポインタ操作に頼らずズームできるようキーボードでも拡大縮小・リセットを行う
      if (e.key === "+" || e.key === "=") zoomByStep(KEY_ZOOM_STEP);
      if (e.key === "-") zoomByStep(1 / KEY_ZOOM_STEP);
      if (e.key === "0") setTransform(INITIAL_TRANSFORM);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, showPrev, showNext, images.length, zoomByStep]);

  // 画像を切り替えたら拡大状態をリセットする
  useEffect(() => {
    setTransform(INITIAL_TRANSFORM);
    naturalSizeRef.current = null;
    pointersRef.current.clear();
    lastTapRef.current = null;
    pressRef.current = null;
  }, [index]);

  /** ホイールでカーソル位置を基準に拡大縮小（passive: false で登録しページスクロールを抑止） */
  const handleWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      const metrics = readMetrics();
      if (!metrics) return;
      // deltaMode: 0=ピクセル / 1=行 / 2=ページ
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? metrics.viewH : 1;
      const factor = clamp(Math.exp((-e.deltaY * unit) / 400), 0.5, 2);
      const focal: Point = {
        x: e.clientX - metrics.centerX,
        y: e.clientY - metrics.centerY,
      };
      setTransform((prev) =>
        zoomAround(prev, prev.scale * factor, focal, focal, metrics)
      );
    },
    [readMetrics]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  /** ダブルタップ / ダブルクリック: タップ位置を中心に 1x ↔ 2.5x をトグル */
  const toggleZoomAt = useCallback(
    (clientX: number, clientY: number) => {
      const metrics = readMetrics();
      if (!metrics) return;
      suppressClickRef.current = true;
      const focal: Point = {
        x: clientX - metrics.centerX,
        y: clientY - metrics.centerY,
      };
      setTransform((prev) =>
        prev.scale > MIN_SCALE
          ? INITIAL_TRANSFORM
          : zoomAround(prev, DOUBLE_TAP_SCALE, focal, focal, metrics)
      );
    },
    [readMetrics]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const onButton = target.closest("button") !== null;
    const onImage = wrapperRef.current?.contains(target) ?? false;
    // 閉じてよいのは背景を押したときだけ（画像・ボタンの上では閉じない）
    pressedOnBackdropRef.current = !onButton && !onImage;
    if (onButton) return;

    suppressClickRef.current = false;
    const pointers = pointersRef.current;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      pressRef.current = { time: Date.now(), moved: 0 };
    } else {
      // 2本目以降が触れたらタップ（＝閉じる操作）とはみなさない
      pressRef.current = null;
      suppressClickRef.current = true;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current;
    const prevPoint = pointers.get(e.pointerId);
    if (!prevPoint) return;
    const nextPoint: Point = { x: e.clientX, y: e.clientY };

    // 3本以上は位置の記録のみ（拡大・移動は行わない）
    if (pointers.size > 2) {
      pointers.set(e.pointerId, nextPoint);
      return;
    }

    const metrics = readMetrics();

    if (pointers.size === 1) {
      const dx = nextPoint.x - prevPoint.x;
      const dy = nextPoint.y - prevPoint.y;
      pointers.set(e.pointerId, nextPoint);
      const press = pressRef.current;
      if (press) {
        press.moved += Math.hypot(dx, dy);
        if (press.moved > DRAG_THRESHOLD) suppressClickRef.current = true;
      }
      if (!metrics) return;
      // 拡大中のみパンする（等倍のときは動かさない）
      setTransform((prev) =>
        prev.scale <= MIN_SCALE
          ? prev
          : clampTransform({ scale: prev.scale, x: prev.x + dx, y: prev.y + dy }, metrics)
      );
      return;
    }

    // 2本指: 指の間隔の変化で拡大率、中点の移動でパンを同時に処理する
    let other: Point | undefined;
    pointers.forEach((point, id) => {
      if (id !== e.pointerId) other = point;
    });
    pointers.set(e.pointerId, nextPoint);
    suppressClickRef.current = true;
    if (!other || !metrics) return;
    const prevDist = Math.hypot(prevPoint.x - other.x, prevPoint.y - other.y);
    const nextDist = Math.hypot(nextPoint.x - other.x, nextPoint.y - other.y);
    if (prevDist === 0 || nextDist === 0) return;
    const prevFocal: Point = {
      x: (prevPoint.x + other.x) / 2 - metrics.centerX,
      y: (prevPoint.y + other.y) / 2 - metrics.centerY,
    };
    const nextFocal: Point = {
      x: (nextPoint.x + other.x) / 2 - metrics.centerX,
      y: (nextPoint.y + other.y) / 2 - metrics.centerY,
    };
    const factor = nextDist / prevDist;
    setTransform((prev) =>
      zoomAround(prev, prev.scale * factor, prevFocal, nextFocal, metrics)
    );
  };

  const releasePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    releasePointer(e);
    const press = pressRef.current;
    pressRef.current = null;
    if (!press || press.moved > DRAG_THRESHOLD) return;

    // ほとんど動いていない場合はタップ扱い。直前のタップと近ければダブルタップ
    const now = Date.now();
    const last = lastTapRef.current;
    if (
      last &&
      now - last.time < DOUBLE_TAP_INTERVAL &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_TAP_DISTANCE
    ) {
      lastTapRef.current = null;
      toggleZoomAt(e.clientX, e.clientY);
      return;
    }
    lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    releasePointer(e);
    pressRef.current = null;
    suppressClickRef.current = true;
  };

  /**
   * 背景クリックで閉じる。
   * 拡大中・ドラッグ/ピンチ直後・画像やボタンの上での操作では閉じない
   * （ポインタキャプチャ中は click の target が変わり得るため、押下位置を ref で覚えておく）
   */
  const handleOverlayClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (transform.scale !== MIN_SCALE) return;
    if (!pressedOnBackdropRef.current) return;
    onClose();
  };

  if (images.length === 0) return null;

  const isZoomed = transform.scale > MIN_SCALE;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="画像の拡大表示"
      className={`fixed inset-0 z-50 flex touch-none select-none items-center justify-center overflow-hidden ${backdropClassName}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClick={handleOverlayClick}
    >
      {/* 画像本体（画面に収まるサイズで中央表示。ピンチ／ホイール／ダブルタップで拡大） */}
      <div
        ref={wrapperRef}
        className={`relative h-[90vh] w-[90vw] ${isZoomed ? "cursor-grab" : "cursor-zoom-in"}`}
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          transformOrigin: "center",
          willChange: "transform",
        }}
        onDragStart={(e) => e.preventDefault()}
      >
        <Image
          src={images[index]}
          alt={alt ?? `添付画像 ${index + 1}/${images.length}`}
          fill
          unoptimized
          sizes="100vw"
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            naturalSizeRef.current = {
              width: img.naturalWidth,
              height: img.naturalHeight,
            };
          }}
          className="object-contain"
        />
      </div>

      {/* 閉じるボタン */}
      <button
        ref={closeButtonRef}
        type="button"
        aria-label="閉じる"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-2xl leading-none text-white hover:bg-black/70"
      >
        ×
      </button>

      {/* 複数画像の切り替え矢印 */}
      {images.length > 1 && (
        <>
          <button
            type="button"
            aria-label="前の画像"
            onClick={(e) => {
              e.stopPropagation();
              showPrev();
            }}
            className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="次の画像"
            onClick={(e) => {
              e.stopPropagation();
              showNext();
            }}
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
          </button>
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-xs text-white">
            {index + 1} / {images.length}
          </p>
        </>
      )}
    </div>
  );
}
