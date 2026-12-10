"use client";

import { useEffect } from "react";
import { supabase } from "@/lib/supabase/client";
import { LANDING_LOGIN_PATH } from "@/lib/constants/landing";
import { isLiffBrowser } from "@/lib/utils/liff-browser";

/**
 * ランディングページ（/）を開いた人のうち、ログイン画面へ送るべき人を送る（何も表示しない）。
 *
 * Middleware は認証 Cookie がある人を /home へ送るが、次の人は Cookie が無いままランディングページに届く。
 * ランディングページの新設前は「/ → /home → /login」と進み、ログイン画面が処理していたため、同じ結果になるよう
 * ログイン画面へ送る（Issue #137「既存の認証済みフローは壊さない」）。
 *
 *   1. LINE アプリ内で LIFF アプリとして開いた人: ログイン画面が LIFF を初期化して自動でログインする。
 *      LIFF が URL に付けた情報（? と # 以降）を失わないよう、そのまま引き継ぐ
 *   2. 認証 Cookie（7日）だけが切れ、ブラウザにセッションが残っている人: ログイン画面が Cookie を張り直して
 *      ホームなどへ進める
 *
 * どちらでもない人（初めての訪問者など）は何もせず、ランディングページを表示したままにする。
 */
export function LandingSessionRedirect() {
  useEffect(() => {
    let cancelled = false;

    const forwardToLogin = (suffix: string) => {
      if (!cancelled) window.location.replace(`${LANDING_LOGIN_PATH}${suffix}`);
    };

    if (isLiffBrowser(window.navigator.userAgent)) {
      forwardToLogin(`${window.location.search}${window.location.hash}`);
      return;
    }

    supabase.auth
      .getSession()
      .then(({ data: { session }, error }) => {
        if (!error && session) forwardToLogin("");
      })
      .catch(() => {
        // セッションを確認できないときは、ランディングページを表示したままにする
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
