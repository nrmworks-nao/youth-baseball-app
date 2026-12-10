import type { Metadata } from "next";
import { LandingPage } from "@/components/features/landing/landing-page";
import { LandingSessionRedirect } from "@/components/features/landing/landing-session-redirect";
import {
  LANDING_DESCRIPTION,
  LANDING_OG_IMAGE,
  LANDING_TITLE,
} from "@/lib/constants/landing";
import { LEGAL_SERVICE_NAME } from "@/lib/constants/legal";
import { getSiteUrl } from "@/lib/utils/site-url";

/**
 * ルート（/）= 未ログイン訪問者向けランディングページ（Issue #137）
 *
 * - 認証 Cookie がある人は Middleware が /home へ送る（このページには届かない）
 * - Cookie は無いがログイン画面で処理すべき人（LIFF で開いた人・ブラウザにセッションが残っている人）は
 *   LandingSessionRedirect がログイン画面へ送る
 */
export const metadata: Metadata = {
  // og:image などの相対パスを絶対 URL にする基準
  metadataBase: new URL(getSiteUrl()),
  title: LANDING_TITLE,
  description: LANDING_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "ja_JP",
    url: "/",
    siteName: LEGAL_SERVICE_NAME,
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
    images: [
      {
        url: LANDING_OG_IMAGE.path,
        width: LANDING_OG_IMAGE.width,
        height: LANDING_OG_IMAGE.height,
        alt: LANDING_OG_IMAGE.alt,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
    images: [LANDING_OG_IMAGE.path],
  },
};

export default function RootPage() {
  return (
    <>
      <LandingSessionRedirect />
      <LandingPage />
    </>
  );
}
