/**
 * 未ログイン訪問者向けランディングページ（/）の文言・画像の設定（Issue #137）
 *
 * 文言・機能紹介・スクリーンショットはここだけを直せば差し替えられる。
 * ページの見た目は src/components/features/landing/landing-page.tsx。
 */
import { LEGAL_SERVICE_NAME } from "@/lib/constants/legal";

/** CTA の遷移先（新規登録。登録後は既存の流れで /onboarding のチーム作成へ進む） */
export const LANDING_CTA_PATH = "/register";
export const LANDING_CTA_LABEL = "無料でチームを作成する";
export const LANDING_LOGIN_PATH = "/login";

/** キャッチコピーと説明 */
/** キャッチコピー（区切りごとに改行位置の候補になる。画面幅が足りないときは区切りの位置で折り返す） */
export const LANDING_CATCH_COPY_PARTS: readonly string[] = ["チームの連絡・出欠・記録を、", "ひとつに。"];
export const LANDING_CATCH_COPY = LANDING_CATCH_COPY_PARTS.join("");
export const LANDING_LEAD =
  "少年野球チームの監督・コーチ・保護者のためのチーム管理アプリです。予定と出欠、連絡、試合の記録、会計、写真を、スマホひとつでチーム全員と共有できます。";

/** title / meta description / OGP */
export const LANDING_TITLE = `${LEGAL_SERVICE_NAME} | 少年野球チーム管理アプリ（無料）`;
export const LANDING_DESCRIPTION =
  "少年野球チームの出欠・カレンダー、連絡、試合記録・スコアブック、会計、アルバムをまとめて管理できる無料のアプリです。LINE への共有にも対応しています。";

/**
 * OGP 画像（Facebook などでシェアしたときに出る画像）。
 * 差し替えるときは public/og-image.png を同じ大きさ（1200×630）の画像で上書きする
 */
export const LANDING_OG_IMAGE = {
  path: "/og-image.png",
  width: 1200,
  height: 630,
  alt: `${LEGAL_SERVICE_NAME} - 少年野球チーム管理アプリ`,
} as const;

/** 主な機能（icon は landing-page.tsx の FEATURE_ICONS のキー） */
export type LandingFeatureIcon =
  | "attendance"
  | "posts"
  | "games"
  | "accounting"
  | "albums"
  | "line";

export interface LandingFeature {
  icon: LandingFeatureIcon;
  title: string;
  description: string;
}

export const LANDING_FEATURES: readonly LandingFeature[] = [
  {
    icon: "attendance",
    title: "出欠管理・カレンダー",
    description:
      "練習や試合の予定をカレンダーで共有。出欠はスマホから回答でき、誰が参加するかをまとめて確認できます。",
  },
  {
    icon: "posts",
    title: "連絡掲示板",
    description:
      "連絡事項をチームのメンバーに掲示。誰が読んだかも確認できます。",
  },
  {
    icon: "games",
    title: "試合記録・スコアブック",
    description:
      "試合の結果と選手ごとの成績を記録。打撃・投手の成績を集計して見られます。",
  },
  {
    icon: "accounting",
    title: "会計",
    description:
      "会費の請求と入金の確認、収支の記録をまとめて管理できます。",
  },
  {
    icon: "albums",
    title: "アルバム",
    description:
      "試合や練習の写真をチームで共有。アルバムの写真はチームのメンバーだけが見られます。",
  },
  {
    icon: "line",
    title: "LINE 共有",
    description:
      "連絡や予定を LINE に共有できます。LINE アカウントでのログインにも対応しています。",
  },
];

/**
 * 画面スクリーンショット
 *
 * 差し替え方（どちらでもよい）:
 *   - public/landing/ の同じ名前のファイルを上書きする
 *   - 画像を public/landing/ に置き、下の src（と width / height）を書き換える
 * width / height は表示の基準にする大きさ（縦横比の計算に使う）。画像の実寸と同じ縦横比にする。
 * PNG / JPEG / WebP / SVG に対応。
 * 素材は開発環境の「テスト少年野球クラブ」の画面を使い、実在のチーム・個人の情報を写さないこと。
 * 枚数は増減できる（スマホ幅は横スクロール、PC 幅は 3 列で折り返して並ぶ）。
 * 現在の画像は 6 枚で、いずれも実寸 720×1280 の PNG（2026-12-10 に仮の画像から差し替え）。縦横比が同じため 360×640 を指定している。
 */
export interface LandingScreenshot {
  src: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
}

export const LANDING_SCREENSHOTS: readonly LandingScreenshot[] = [
  {
    src: "/landing/screenshot-calendar.png",
    alt: "カレンダーと出欠回答の画面",
    caption: "予定と出欠",
    width: 360,
    height: 640,
  },
  {
    src: "/landing/screenshot-posts.png",
    alt: "連絡掲示板の画面",
    caption: "連絡掲示板",
    width: 360,
    height: 640,
  },
  {
    src: "/landing/screenshot-games.png",
    alt: "試合記録の画面",
    caption: "試合記録",
    width: 360,
    height: 640,
  },
  {
    src: "/landing/screenshot-score.png",
    alt: "試合のライブスコア入力画面",
    caption: "ライブスコア入力",
    width: 360,
    height: 640,
  },
  {
    src: "/landing/screenshot-accounting.png",
    alt: "会計の収支と入金状況の画面",
    caption: "会計",
    width: 360,
    height: 640,
  },
  {
    src: "/landing/screenshot-kids.png",
    alt: "キッズ機能の画面",
    caption: "キッズ機能",
    width: 360,
    height: 640,
  },
];

/** 「無料」の案内 */
export const LANDING_FREE_HEADING = "利用料金は無料です";
export const LANDING_FREE_POINTS: readonly string[] = [
  "チームの作成は無料",
  "メンバー（指導者・保護者）の参加も無料",
  "紹介しているすべての機能を無料で使えます",
];

/** チーム作成までの流れ（登録 → チーム作成 → 招待） */
export const LANDING_STEPS: readonly string[] = [
  "アカウントを登録する",
  "チームを作成する",
  "招待リンクでメンバーを招待する",
];
