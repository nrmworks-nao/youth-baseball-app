import type { ReactNode } from "react";
import Link from "next/link";
import {
  LEGAL_IS_DRAFT,
  LEGAL_OPERATOR_NAME,
  LEGAL_SERVICE_NAME,
  LEGAL_UPDATED_LABEL,
  PRIVACY_PATH,
  TERMS_PATH,
} from "@/lib/constants/legal";

/** 規約・ポリシーの1つの条（見出しと本文） */
export interface LegalSection {
  heading: string;
  body: ReactNode;
}

/**
 * 利用規約・プライバシーポリシーの共通レイアウト（未ログインでも閲覧できる公開ページ）
 */
export function LegalDocument({
  title,
  lead,
  sections,
}: {
  title: string;
  lead: ReactNode;
  sections: readonly LegalSection[];
}) {
  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-100 px-4 py-3">
        <div className="mx-auto w-full max-w-2xl">
          <p className="text-xs text-gray-500">{LEGAL_SERVICE_NAME}</p>
          <h1 className="text-lg font-bold text-gray-900">{title}</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 py-6">
        {LEGAL_IS_DRAFT && (
          <p
            role="note"
            className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
          >
            この文面は公開準備中の案です。内容は運営者の確認後に変更されることがあります。
          </p>
        )}

        <div className="space-y-3 text-sm leading-relaxed text-gray-700">{lead}</div>

        <div className="mt-6 space-y-6">
          {sections.map((section, index) => (
            <section key={section.heading}>
              <h2 className="text-base font-bold text-gray-900">
                第{index + 1}条　{section.heading}
              </h2>
              <div className="mt-2 space-y-2 text-sm leading-relaxed text-gray-700">
                {section.body}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-8 border-t border-gray-100 pt-4 text-sm text-gray-600">
          <p>制定日・最終改定日: {LEGAL_UPDATED_LABEL}</p>
          <p>運営者: {LEGAL_OPERATOR_NAME}</p>
        </div>

        <nav
          aria-label="関連ページ"
          className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm"
        >
          <Link href={TERMS_PATH} className="text-green-600 hover:underline">
            利用規約
          </Link>
          <Link href={PRIVACY_PATH} className="text-green-600 hover:underline">
            プライバシーポリシー
          </Link>
          <Link href="/login" className="text-green-600 hover:underline">
            ログイン画面へ
          </Link>
        </nav>
      </main>
    </div>
  );
}

/** 条の本文で使う箇条書き */
export function LegalList({ items }: { items: readonly ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}
