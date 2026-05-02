---
name: DOMPurify SSR時の挙動
description: DOMPurify は window がない SSR 環境で isSupported=false となり sanitize() は入力をそのまま返す
type: project
---

DOMPurify の `createDOMPurify()` は `window` が存在しない（`typeof window === 'undefined'`）環境では
`DOMPurify.isSupported = false` で返す。その状態で `sanitize()` を呼ぶと **入力をサニタイズせずそのまま返す**。

ただし Next.js App Router の "use client" コンポーネントで DOMPurify を使う場合、
`useState` の初期値が空（null / []）であることが多く、SSR 時点ではデータがないため
`dangerouslySetInnerHTML` の箇所に到達しない。

**検証ケース**: 3885f3c の shop/[productId]/page.tsx では
- `product` は `useState<ShopProduct | null>(null)` で初期値 null
- `!product` ガードで早期 return → `links.map()` に到達しない
- admin/shop/page.tsx の `productLinkForms` も `[]` 初期値でレンダリングされない

**Why:** SSR 時に dangerouslySetInnerHTML に到達しないため実害はないが、isSupported=false 時の挙動を認識しておく必要がある。

**How to apply:** DOMPurify を "use client" コンポーネントで使う場合、SSR 時にデータが空であることを確認すれば問題なし。SSR で実際にデータが存在するケース（Server Component からの props など）では isomorphic-dompurify の使用を推奨する。
