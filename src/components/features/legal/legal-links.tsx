import Link from "next/link";
import { cn } from "@/lib/utils/cn";
import { PRIVACY_PATH, TERMS_PATH } from "@/lib/constants/legal";

/**
 * 利用規約・プライバシーポリシーへのリンク（ログイン画面・登録画面・メニュー等のフッター用）
 *
 * @param newTab 入力途中のフォームがある画面では true（別タブで開き、入力内容を失わせない）
 */
export function LegalLinks({
  className,
  newTab = false,
}: {
  className?: string;
  newTab?: boolean;
}) {
  const linkProps = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <nav
      aria-label="利用規約・プライバシーポリシー"
      className={cn(
        "flex items-center justify-center gap-4 text-xs text-gray-500",
        className
      )}
    >
      <Link href={TERMS_PATH} className="hover:underline" {...linkProps}>
        利用規約
      </Link>
      <Link href={PRIVACY_PATH} className="hover:underline" {...linkProps}>
        プライバシーポリシー
      </Link>
    </nav>
  );
}
