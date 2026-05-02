---
name: href スキームチェックは表示側のみ・入力側バリデーション欠如
description: shop/notifications の href にスキームチェックを追加したが admin/shop の入力フォームにはスキーム検証がない非対称状態
type: project
---

## 実装済みの表示側スキームチェック

### 5c33064 (shop/[productId]/page.tsx)
正規表現 `/^https?:\/\//i` で http(s) のみ許可。相対パスは通さない点に注意。

### 433f71c (notifications/page.tsx) — isSafeLink() 関数（初版）
`new URL()` + protocol チェック方式。相対パス（`/` 始まり）も許可。
`//evil.com` は URL() で例外になるため事実上ブロックされていたが、`startsWith("/")` 分岐が `//` を通してしまう脆弱性があった（ブラウザが `//evil.com` を有効な URL として解釈するため Open Redirect になりうる）。

### 8f33b25 (notifications/page.tsx) — isSafeLink() プロトコル相対URL修正
`startsWith("/") && !startsWith("//")` に変更し `//evil.com` を明示的にブロック。

```typescript
function isSafeLink(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
```

カバレッジ（全エッジケース検証済み 2026-05-02）:
- `javascript:alert(1)` → BLOCK（protocol = "javascript:"）
- `data:text/html,...` → BLOCK
- `vbscript:...` → BLOCK
- `//evil.com` → BLOCK（startsWith("//") 分岐で除外）
- `/home` → PASS（startsWith("/") かつ !startsWith("//")）
- `https://example.com` → PASS
- 空文字列 / 不正文字列 → BLOCK

## 未対応の入力側バリデーション
管理側 `src/app/(main)/admin/shop/page.tsx` の URL 入力フォームには、保存時・入力時ともにスキームバリデーションがなく、悪意ある管理者が `javascript:` を保存できる状態（shop のみ、notifications は発生しない構造）。

**Why:** 表示側の防御は追加されたが、入力側での制限がないと defense-in-depth にならない。DBに悪意ある URL が入り込むリスクは残る。

**How to apply:** 次回の shop 関連レビューで admin/shop の URL バリデーション実装状況を確認する。Warning として指摘するが、admin 機能は権限保持者のみアクセスできる前提のため Blocker ではない。
