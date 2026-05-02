---
name: DOMPurify sanitize と href javascript: プロトコルインジェクション
description: dangerouslySetInnerHTML に DOMPurify を適用したが、URLモードのリンクは href に直接代入されており javascript: プロトコルインジェクションが可能（Warning）
type: project
---

## 2026-05-02 (2回目): 5c33064 で href javascript: 制限が実装済み・解消確認

- `href={/^https?:\/\//i.test(link.url) ? link.url : "#"}` が shop/[productId]/page.tsx line 295 に実装済み
- `data:`, `vbscript:`, `javascript:` 等は正規表現非マッチ → `"#"` にフォールバック（XSS なし）
- `rel="noopener noreferrer"` も維持されており、`target="_blank"` のタブナビゲーション攻撃もブロック
- **Status: RESOLVED**

## notifications/page.tsx の href チェック実装（2026-05-02）

- `isSafeLink()` 関数が追加され `javascript:`, `vbscript:`, `data:` を正しくブロック
- `new URL(url)` は Node.js では `//evil.com` をパースできず例外 → catch で false を返し安全
  - ただしブラウザ環境では `new URL("//evil.com", location.origin)` ではなく `new URL("//evil.com")` でパース失敗が確認済み
- **Blocker: `url.startsWith("/")` が `//evil.com`（プロトコル相対URL）を許可してしまう**
  - `"//evil.com".startsWith("/")` === true のため isSafeLink が true を返す
  - ブラウザは `<a href="//evil.com">` を現在のプロトコル（https）で補完し外部遷移させる
  - 認証済みチームメンバーが API に `link: "//evil.com"` を POST → DB 保存 → 他メンバークリックでフィッシング（オープンリダイレクト）
- **修正案:**
  ```typescript
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  ```
- **Status: RESOLVED（8f33b25 で修正確認済み、2026-05-02）**

## 2026-05-02: shop ページへの DOMPurify 追加レビュー

### DOMPurify.sanitize() のデフォルト設定（確認済み）

- `script` / `iframe` / `noscript` / `style` は `DEFAULT_FORBID_CONTENTS` に含まれ除去される
- `onerror=` 等のインラインイベントハンドラは ALLOWED_ATTR に含まれないため除去される
- `IS_ALLOWED_URI` 正規表現: `/^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|...)/i`
  → `javascript:` は正規表現にマッチしないため除去される
- v3.4.2 に npm audit で既知の CVE なし
- 両ファイルとも `"use client"` ディレクティブ付き → サーバーサイドで document undefined になるリスクなし

### Warning: URLモードの href に javascript: プロトコルインジェクション可能

`src/app/(main)/shop/[productId]/page.tsx` line 295:
```
href={link.url}
```
`link.url` は DB から取得され、`trimStart().startsWith("<")` で HTML/URL を分岐。
URL モードの場合、DOMPurify を通さず直接 `href` に代入。
`javascript:alert(1)` 等を管理者（is_admin）が DB に保存すると、クリック時にスクリプト実行される。

**信頼境界の考察:**
- shop_product_links の INSERT/UPDATE は `is_admin = true` のみ許可（RLS 確認済み）
- 管理者は意図的に悪意コードを挿入できる立場にある（自爆/内部不正）
- 管理者が複数存在するチームや将来的な権限付与で問題になりうる

**修正案:**
```tsx
href={/^https?:\/\//i.test(link.url) ? link.url : '#'}
```
または DOMPurify.sanitize(link.url, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) で URI チェックのみ実施。

**Why:** is_admin は複数存在しうる。内部不正や管理者アカウント侵害時に他メンバーへ XSS 攻撃が可能。

**How to apply:** 今後 href に DB 由来の URL を代入する実装が現れたら必ず https?:// チェックを要求する。
