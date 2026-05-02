---
name: 通知・ショップ実装パターン
description: sendNotification呼び出し・is_team_supply追加・ピン留めコメントのローカル変数退避パターン
type: project
---

## sendNotification の使い方

`src/lib/notifications/send.ts` の `sendNotification()` はクライアントサイドからLINE通知+アプリ内通知を送信する。
fire-and-forget（awaitしない）で呼ぶことでメイン処理を中断しない。

**Why:** fetch失敗でも主要なCRUD処理を止めないため。

**How to apply:** `router.push()` や `onUpdated()` の直前に配置する。stateをリセットした後に値が必要な場合はローカル変数に退避させること。

```typescript
// NG: setPinComment("") の後で pinComment を参照するとすでに空
setPinComment("");
sendNotification({ message_body: pinComment }); // ""になる

// OK: ローカル変数に退避
const commentText = pinComment.trim();
setPinComment("");
sendNotification({ message_body: commentText }); // 元の値
```

## is_team_supply の追加手順（2026-05-02）

1. `supabase/migrations/YYYYMMDDHHMMSS_shop_team_supply.sql` でALTER TABLE
2. `src/types/index.ts` の `ShopProduct` インターフェースに `is_team_supply: boolean;` 追加
3. `src/lib/supabase/queries/shop.ts` の `createShopProduct` と `updateShopProduct` の引数型に追加
4. `src/app/(main)/admin/shop/page.tsx` にstate・resetProductForm・handleSaveProduct・handleEditProduct・UI全て追加
5. `src/app/(main)/shop/page.tsx` と `src/app/(main)/shop/[productId]/page.tsx` にバッジ追加
