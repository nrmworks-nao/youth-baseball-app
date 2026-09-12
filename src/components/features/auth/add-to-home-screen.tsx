"use client";

import { useCallback, useEffect, useState } from "react";
import type { BeforeInstallPromptEvent } from "@/types/pwa";
import { isIOSDevice, isIOSSafari, isStandaloneDisplayMode } from "@/lib/utils/pwa";

// ============================================================
// 手順ガイド用アイコン（iOS の共有・追加メニューを模したシンプルな SVG）
// ============================================================

/** iOS の共有ボタン（□から↑） */
function ShareIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 15V3" />
      <path d="m8 7 4-4 4 4" />
      <path d="M6 11v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8" />
    </svg>
  );
}

/** 共有メニューの「ホーム画面に追加」（□に＋） */
function AddToHomeIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

// ============================================================
// iOS 手順ガイドモーダル
// ============================================================

interface IOSGuideModalProps {
  /** Safari 以外（Chrome 等）のときは Safari で開くよう案内する */
  isSafari: boolean;
  onClose: () => void;
}

function IOSGuideModal({ isSafari, onClose }: IOSGuideModalProps) {
  // Esc キーで閉じる
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const steps: Array<{ illustration: React.ReactNode; text: React.ReactNode }> = [
    {
      illustration: <ShareIcon className="h-7 w-7 text-blue-600" />,
      text: (
        <>
          画面下部の共有ボタン
          <ShareIcon className="mx-1 inline-block h-4 w-4 align-text-bottom text-blue-600" />
          をタップ
        </>
      ),
    },
    {
      illustration: <AddToHomeIcon className="h-7 w-7 text-gray-700" />,
      text: (
        <>
          メニューの「<span className="font-semibold">ホーム画面に追加</span>」をタップ
          <span className="block text-xs text-gray-500">（下の方にあります）</span>
        </>
      ),
    },
    {
      illustration: (
        <span className="rounded-md bg-blue-50 px-2 py-1 text-sm font-semibold text-blue-600">
          追加
        </span>
      ),
      text: (
        <>
          右上の「<span className="font-semibold">追加</span>」をタップ
        </>
      ),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="a2hs-guide-title"
        className="w-full max-w-sm rounded-t-2xl bg-white p-6 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="a2hs-guide-title" className="text-lg font-bold text-gray-900">
          ホーム画面に追加する方法
        </h2>

        {isSafari ? (
          <ol className="mt-4 space-y-4">
            {steps.map((step, index) => (
              <li key={index} className="flex items-center gap-3">
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green-600 text-xs font-bold text-white"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50">
                  {step.illustration}
                </span>
                <p className="min-w-0 flex-1 text-sm text-gray-700">
                  <span className="sr-only">手順{index + 1}: </span>
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <div className="mt-4 rounded-lg bg-orange-50 p-3 text-sm text-orange-700">
            <p className="font-medium">Safari で開いてください</p>
            <p className="mt-1 text-xs">
              このブラウザでは「ホーム画面に追加」ができません。Safari でこのページを開き直してから、共有ボタン
              <ShareIcon className="mx-1 inline-block h-4 w-4 align-text-bottom" />
              →「ホーム画面に追加」の順にタップしてください。
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-6 flex min-h-[44px] w-full items-center justify-center rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
        >
          閉じる
        </button>
      </div>
    </div>
  );
}

// ============================================================
// ホーム画面に追加ボタン
// ============================================================

/**
 * ログイン画面下部の「ホーム画面に追加」ボタン
 * - Android（Chrome 等）: beforeinstallprompt を保持し、タップでネイティブのインストールダイアログを出す
 * - iOS: beforeinstallprompt が発火しないため、共有メニューの手順ガイドを表示する
 * - 既にホーム画面から起動している（standalone）場合とインストール完了後は表示しない
 */
export function AddToHomeScreenButton() {
  // SSR・初回描画では非表示にし、ブラウザ判定後に表示を決める（ちらつき防止）
  const [isStandalone, setIsStandalone] = useState(true);
  const [isIOS, setIsIOS] = useState(false);
  const [isSafari, setIsSafari] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  useEffect(() => {
    setIsStandalone(isStandaloneDisplayMode());
    setIsIOS(isIOSDevice());
    setIsSafari(isIOSSafari());

    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      // ブラウザの自動プロンプトを抑制し、ボタンタップ時に出す
      e.preventDefault();
      setInstallPrompt(e);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setIsInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const handleInstall = useCallback(async () => {
    if (!installPrompt || isInstalling) return;
    setIsInstalling(true);
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") setIsInstalled(true);
    } catch {
      // ダイアログを出せなかった場合は何もしない（ブラウザ側で再度 beforeinstallprompt が発火し得る）
    } finally {
      // prompt() は一度しか呼べない
      setInstallPrompt(null);
      setIsInstalling(false);
    }
  }, [installPrompt, isInstalling]);

  const openGuide = useCallback(() => setIsGuideOpen(true), []);
  const closeGuide = useCallback(() => setIsGuideOpen(false), []);

  const showInstallButton = !isStandalone && !isInstalled && (installPrompt !== null || isIOS);
  if (!showInstallButton) return null;

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={isIOS ? openGuide : handleInstall}
        disabled={isInstalling}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm transition-colors hover:bg-gray-50 disabled:opacity-60"
      >
        <span aria-hidden="true">📲</span>
        ホーム画面に追加
      </button>
      <p className="mt-1.5 text-xs text-gray-400">アプリのようにすぐ起動できます</p>

      {isGuideOpen && <IOSGuideModal isSafari={isSafari} onClose={closeGuide} />}
    </div>
  );
}
