"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type IntentPrefetchLinkProps = Omit<ComponentProps<typeof Link>, "href" | "prefetch"> & {
  href: string;
};

/**
 * 画面に入っただけでは先読み（プリフェッチ）せず、タップを始めたとき（onTouchStart）・
 * マウスを乗せたとき（onMouseEnter）にだけ先読みする Link。
 *
 * next/link の既定は「画面に入ったリンクを全部先読み」で、下部タブ・選手カードのように常に見えている
 * リンクが多い画面では、遅い回線で本来の通信と帯域を奪い合っていた。
 * prefetch={false} にすると next/link はマウスを乗せたときの先読みもしないため、ここで router.prefetch を呼ぶ。
 */
export function IntentPrefetchLink({ href, onMouseEnter, onTouchStart, ...props }: IntentPrefetchLinkProps) {
  const router = useRouter();
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onMouseEnter={(e) => {
        router.prefetch(href);
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        router.prefetch(href);
        onTouchStart?.(e);
      }}
    />
  );
}
