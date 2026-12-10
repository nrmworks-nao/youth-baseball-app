import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ClipboardList,
  Images,
  Megaphone,
  Share2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  LANDING_CATCH_COPY_PARTS,
  LANDING_CTA_LABEL,
  LANDING_CTA_PATH,
  LANDING_FEATURES,
  LANDING_FREE_HEADING,
  LANDING_FREE_POINTS,
  LANDING_LEAD,
  LANDING_LOGIN_PATH,
  LANDING_SCREENSHOTS,
  LANDING_STEPS,
  type LandingFeatureIcon,
} from "@/lib/constants/landing";
import {
  LEGAL_CONTACT_EMAIL,
  LEGAL_OPERATOR_NAME,
  LEGAL_SERVICE_NAME,
  PRIVACY_PATH,
  TERMS_PATH,
} from "@/lib/constants/legal";
import { cn } from "@/lib/utils/cn";

const FEATURE_ICONS: Record<LandingFeatureIcon, LucideIcon> = {
  attendance: CalendarCheck,
  posts: Megaphone,
  games: ClipboardList,
  accounting: Wallet,
  albums: Images,
  line: Share2,
};

/** CTA ボタン（新規登録へ）。ランディングページは未ログインの人だけが見るため色は固定の緑にする */
function CtaLink({ className }: { className?: string }) {
  return (
    <Link
      href={LANDING_CTA_PATH}
      className={cn(
        "inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-green-600 px-7 py-3 text-base font-bold text-white shadow-sm transition-colors hover:bg-green-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2",
        className
      )}
    >
      {LANDING_CTA_LABEL}
      <ArrowRight className="h-5 w-5" aria-hidden="true" />
    </Link>
  );
}

/**
 * 未ログイン訪問者向けランディングページ（Issue #137）
 *
 * 文言・機能紹介・スクリーンショットの差し替えは src/lib/constants/landing.ts で行う。
 * 構成: キャッチコピー → 主な機能 → 画面スクリーンショット → 「無料」の明示 → CTA → フッター
 */
export function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="border-b border-gray-100">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Image
              src="/app-icon.png"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 shrink-0"
              priority
            />
            <span className="truncate text-sm font-bold">{LEGAL_SERVICE_NAME}</span>
          </div>
          <Link
            href={LANDING_LOGIN_PATH}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-3 text-sm font-medium text-green-700 hover:bg-green-50"
          >
            ログイン
          </Link>
        </div>
      </header>

      <main>
        {/* キャッチコピー */}
        <section className="bg-gradient-to-b from-green-50 to-white">
          <div className="mx-auto w-full max-w-5xl px-4 pb-14 pt-12 text-center sm:pb-20 sm:pt-20">
            <p className="inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-bold text-green-700 ring-1 ring-green-200">
              少年野球チーム管理アプリ・無料
            </p>
            <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight sm:text-5xl sm:leading-tight">
              {LANDING_CATCH_COPY_PARTS.map((part) => (
                <span key={part} className="inline-block">
                  {part}
                </span>
              ))}
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-gray-600 sm:text-lg">
              {LANDING_LEAD}
            </p>
            <div className="mt-8 flex flex-col items-center gap-3">
              <CtaLink className="w-full max-w-sm sm:w-auto" />
              <p className="text-sm text-gray-500">
                アカウントをお持ちの方は
                <Link
                  href={LANDING_LOGIN_PATH}
                  className="ml-1 font-medium text-green-700 underline-offset-2 hover:underline"
                >
                  ログイン
                </Link>
              </p>
            </div>
          </div>
        </section>

        {/* 主な機能 */}
        <section aria-labelledby="landing-features" className="mx-auto w-full max-w-5xl px-4 py-14">
          <h2 id="landing-features" className="text-center text-2xl font-bold sm:text-3xl">
            主な機能
          </h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {LANDING_FEATURES.map((feature) => {
              const Icon = FEATURE_ICONS[feature.icon];
              return (
                <li
                  key={feature.title}
                  className="rounded-2xl border border-gray-200 bg-white p-5"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-100 text-green-700">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-bold">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">
                    {feature.description}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>

        {/* 画面スクリーンショット（画像の差し替えは src/lib/constants/landing.ts の LANDING_SCREENSHOTS） */}
        <section aria-labelledby="landing-screens" className="bg-gray-50 py-14">
          <div className="mx-auto w-full max-w-5xl px-4">
            <h2 id="landing-screens" className="text-center text-2xl font-bold sm:text-3xl">
              画面イメージ
            </h2>
            <p className="mt-3 text-center text-sm text-gray-600">
              スマホのブラウザでそのまま使えます。
            </p>
          </div>
          {/* スマホ幅は横スクロール、sm 以上は 3 列で折り返す（枚数が増えても左端が切れないようにする） */}
          <ul className="mx-auto mt-8 flex w-full max-w-5xl snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:grid sm:max-w-4xl sm:snap-none sm:grid-cols-3 sm:justify-items-center sm:gap-x-4 sm:gap-y-8 sm:overflow-visible">
            {LANDING_SCREENSHOTS.map((shot) => (
              <li key={shot.src} className="w-56 shrink-0 snap-center sm:w-full sm:max-w-64">
                <figure>
                  <Image
                    src={shot.src}
                    alt={shot.alt}
                    width={shot.width}
                    height={shot.height}
                    sizes="(min-width: 640px) 256px, 224px"
                    className="h-auto w-full rounded-2xl border border-gray-200 bg-white shadow-sm"
                  />
                  <figcaption className="mt-3 text-center text-sm font-medium text-gray-700">
                    {shot.caption}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </section>

        {/* 「無料」の明示 */}
        <section aria-labelledby="landing-free" className="mx-auto w-full max-w-3xl px-4 py-14">
          <div className="rounded-3xl border-2 border-green-600 bg-white p-6 sm:p-10">
            <h2 id="landing-free" className="text-center text-2xl font-bold sm:text-3xl">
              {LANDING_FREE_HEADING}
            </h2>
            <ul className="mx-auto mt-6 max-w-md space-y-3">
              {LANDING_FREE_POINTS.map((point) => (
                <li key={point} className="flex items-start gap-3 text-base">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green-600 text-white">
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* CTA */}
        <section aria-labelledby="landing-cta" className="bg-green-700 py-14 text-white">
          <div className="mx-auto w-full max-w-3xl px-4 text-center">
            <h2 id="landing-cta" className="text-2xl font-bold sm:text-3xl">
              <span className="inline-block">チームを作成して、</span>
              <span className="inline-block">はじめましょう</span>
            </h2>
            <ol className="mx-auto mt-6 flex max-w-2xl flex-col gap-3 text-left sm:flex-row sm:text-center">
              {LANDING_STEPS.map((step, index) => (
                <li
                  key={step}
                  className="flex flex-1 items-center gap-3 rounded-xl bg-white/10 px-4 py-3 text-sm sm:flex-col sm:gap-2"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-green-700">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-8">
              <Link
                href={LANDING_CTA_PATH}
                className="inline-flex min-h-[52px] w-full max-w-sm items-center justify-center gap-2 rounded-full bg-white px-7 py-3 text-base font-bold text-green-700 shadow-sm transition-colors hover:bg-green-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-green-700 sm:w-auto"
              >
                {LANDING_CTA_LABEL}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-100 bg-white">
        <div className="mx-auto w-full max-w-5xl px-4 py-8 text-center text-sm text-gray-600">
          <nav aria-label="利用規約・プライバシーポリシー" className="flex items-center justify-center gap-6">
            <Link href={TERMS_PATH} className="hover:underline">
              利用規約
            </Link>
            <Link href={PRIVACY_PATH} className="hover:underline">
              プライバシーポリシー
            </Link>
          </nav>
          <p className="mt-4">
            お問い合わせ:{" "}
            <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="text-green-700 hover:underline">
              {LEGAL_CONTACT_EMAIL}
            </a>
          </p>
          <p className="mt-2 text-xs text-gray-500">運営: {LEGAL_OPERATOR_NAME}</p>
        </div>
      </footer>
    </div>
  );
}
