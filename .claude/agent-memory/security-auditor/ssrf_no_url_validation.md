---
name: SSRF リスク - 外部 URL の入力検証なし（F-SCR-002）
description: API Route で imageUrls を受け取り無検証で fetch するパターン。内部ネットワーク・メタデータエンドポイントへの SSRF リスク
type: project
---

`src/app/api/scorebook/analyze/route.ts` は `imageUrls` をクライアントから受け取り、`fetchImageAsBase64(url)` で fetch するが、URL のプロトコル・ホスト名の検証を一切行っていない。

攻撃者が `http://169.254.169.254/...` （EC2 メタデータ）や `http://localhost/...` などを送信すると、サーバーサイドから内部エンドポイントにリクエストが飛ぶ（SSRF）。

**推奨修正:**
```typescript
const ALLOWED_HOSTNAME = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname;
for (const url of imageUrls) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== ALLOWED_HOSTNAME) {
    return NextResponse.json({ error: "無効な画像URLです" }, { status: 400 });
  }
}
```

**Why:** Vercel サーバーレス環境でも内部 HTTP リクエストが通る可能性があり、クラウドメタデータエンドポイントへのアクセスに悪用される。

**How to apply:** クライアント入力の URL をサーバーサイドで fetch する実装を見たら必ず SSRF 対策（許可ホスト名リスト）を確認する。
