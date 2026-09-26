import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/**
 * 招待ページの一番上に出す、既存メンバー向けのログイン案内
 *
 * 招待リンクは LINE グループ等に残り続け、参加済みのメンバーがログインの入口として開くことがある。
 * 参加フォームへ迷い込まずにログインできるよう /login へ案内する。
 * /login は redirect パラメータを付けずに開くため、ログイン後はサーバーが所属に応じて決めた遷移先
 * （チームに在籍していれば /home、参加申請の承認待ちなら承認待ち画面）へ進み、招待ページには戻らない。
 */
export function MemberLoginNotice() {
  return (
    <div className="border-b border-green-100 bg-green-50 px-4 py-3">
      <p className="text-sm text-gray-700">すでにメンバーの方はこちらからログイン</p>
      <Link
        href="/login"
        className={buttonVariants({ variant: "outline", className: "mt-2 w-full" })}
      >
        ログイン画面へ
      </Link>
    </div>
  );
}
