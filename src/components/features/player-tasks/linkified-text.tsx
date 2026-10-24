"use client";

import { useEffect, useMemo, type MouseEvent } from "react";
import { splitTextWithUrls } from "@/lib/utils/linkify";
import {
  buildAndroidYouTubeIntentUrl,
  isYouTubeUrl,
  withOpenExternalBrowser,
} from "@/lib/utils/youtube-link";

type LiffModule = typeof import("@/lib/line/liff");

/**
 * LINE アプリ内ブラウザのときだけ読み込む LIFF モジュール。
 * @line/liff（約29KB）を課題画面のバンドルに含めないよう、静的に import しない。
 * ログイン画面・マイページで初期化済みならそのまま使い、未初期化（課題画面を直接開いた・再読み込みした）なら
 * ここで初期化する。初期化前・初期化失敗のあいだは isInLiffBrowser() が false になる
 */
let liffModule: LiffModule | null = null;

/** 読み込みと初期化の Promise。複数の LinkifiedText が同時にマウントされても 1 回だけ行う */
let liffSetup: Promise<void> | null = null;

function setUpLiff(): Promise<void> {
  liffSetup ??= import("@/lib/line/liff")
    .then(async (mod) => {
      liffModule = mod;
      if (!mod.isLiffInitialized()) await mod.initializeLiff();
    })
    .catch(() => {
      // 読み込み・初期化に失敗してもエラーは出さず、クリック時に openExternalBrowser=1 で開く
    });
  return liffSetup;
}

function isLineInAppBrowser(): boolean {
  return /\bLine\//i.test(navigator.userAgent);
}

/**
 * リンクのクリック時の開き先を決める
 * 1. LINE アプリ内ブラウザ: LIFF なら liff.openWindow(external) で外部ブラウザ・OS に渡す（YouTube はアプリが開く）。
 *    LIFF 経由で開けない（LIFF URL 以外から開いた・初期化前・初期化失敗）ときは
 *    openExternalBrowser=1 を付けた URL に遷移し、LINE に外部ブラウザで開かせる
 * 2. Android の YouTube: intent URL で YouTube アプリを開く（未インストール時はブラウザ）
 * 3. それ以外: target="_blank" の通常遷移（iOS はユニバーサルリンクで YouTube アプリが開く）
 */
function handleLinkClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (isLineInAppBrowser()) {
    e.preventDefault();
    if (liffModule?.isInLiffBrowser() && liffModule.openExternalUrl(href))
      return;
    window.location.href = withOpenExternalBrowser(href);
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
    if (!hasUrl || !isLineInAppBrowser()) return;
    void setUpLiff();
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
