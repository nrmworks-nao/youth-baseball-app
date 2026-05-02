---
name: sendNotification の await 省略パターン
description: sendNotification は「失敗許容」設計のため await なしで呼ぶのが正しいパターン
type: project
---

## 内容

`src/lib/notifications/send.ts` の `sendNotification` 関数は、コメントで「失敗してもエラーを投げない（メイン処理を中断しない）」と明記されている。

そのため `calendar/[eventId]/page.tsx`、`shop/[productId]/page.tsx`、`accounting/invoices/create/page.tsx` などで `await` を付けずに呼び出しているのは **意図的な設計**。

**Why:** LINE通知の失敗によってメインの業務処理（イベント保存・ピン留め・請求作成）がロールバックしないようにするため。

**How to apply:** `sendNotification(...)` に await がなくても Warning として指摘しない。ただし try-catch の外に出てしまっている（通知失敗がメイン処理のエラーハンドリングを汚染する）場合は別途指摘する。

## 確認済みファイル（2026-05-02）

- `src/app/(main)/calendar/[eventId]/page.tsx:166`
- `src/app/(main)/shop/[productId]/page.tsx:89`
- `src/app/(main)/accounting/invoices/create/page.tsx:133`
