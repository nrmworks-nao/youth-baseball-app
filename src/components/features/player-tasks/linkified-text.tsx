"use client";

import { useEffect, useMemo, type MouseEvent } from "react";
import { splitTextWithUrls } from "@/lib/utils/linkify";
import {
  buildAndroidYouTubeIntentUrl,
  isYouTubeUrl,
} from "@/lib/utils/youtube-link";

type LiffModule = typeof import("@/lib/line/liff");

/**
 * LINE アプリ内ブラウザのときだけ読み込む LIFF モジュール。
 * @line/liff（約29KB）を課題画面のバンドルに含めないよう、静的に import しない。
 * ログイン画面で初期化済みのモジュールと同じインスタンスになるため isInLiffBrowser() で判定できる
 */
let liffModule: LiffModule | null = null;

function isLineInAppBrowser(): boolean {
  return /\bLine\//i.test(navigator.userAgent);
}

/**
 * リンクのクリック時の開き先を決める
 * 1. LINE アプリ内（LIFF）: 外部ブラウザ・OS に渡す（YouTube はアプリが開く）
 * 2. Android の YouTube: intent URL で YouTube アプリを開く（未インストール時はブラウザ）
 * 3. それ以外: target="_blank" の通常遷移（iOS はユニバーサルリンクで YouTube アプリが開く）
 */
function handleLinkClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (liffModule?.isInLiffBrowser() && liffModule.openExternalUrl(href)) {
    e.preventDefault();
    return;
  }
  if (isYouTubeUrl(href) && /Android/i.test(navigator.userAgent)) {
    e.preventDefault();
    window.location.href = buildAndroidYouTubeIntentUrl(href);
  }
}

/** テキスト中の http(s) URL をリンクにして表示する（改行・空白はそのまま） */
export function LinkifiedText({ text }: { text: string }) {
  const segments = useMemo(() => splitTextWithUrls(text), [text]);
  const hasUrl = segments.some((segment) => segment.type === "url");

  useEffect(() => {
    if (!hasUrl || liffModule || !isLineInAppBrowser()) return;
    void import("@/lib/line/liff")
      .then((mod) => {
        liffModule = mod;
      })
      .catch(() => {
        // 読み込めなくても通常のリンク遷移で開ける
      });
  }, [hasUrl]);

  return (
    <>
      {segments.map((segment, i) =>
        segment.type === "url" ? (
          <a
            key={i}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => handleLinkClick(e, segment.href)}
            className="break-all text-blue-600 underline underline-offset-2 hover:text-blue-700"
          >
            {segment.value}
          </a>
        ) : (
          <span key={i}>{segment.value}</span>
        )
      )}
    </>
  );
}
