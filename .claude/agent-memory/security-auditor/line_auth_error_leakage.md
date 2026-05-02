---
name: LINE Auth Route Error Message Leakage (Resolved) + Children/Join Residual (Resolved)
description: api/auth/line/route.ts・children/route.ts・join/route.ts の err.message 漏洩は全て解決済み
type: project
---

## 2026-05-02: LINE認証ルートの err.message クライアント漏洩 → 解決済み（affbc95）

`src/app/api/auth/line/route.ts` の以下の箇所が固定メッセージに修正された。

## 2026-05-02: children/route.ts・join/route.ts の err.message 漏洩 → 解決済み（反復4回目）

- `src/app/api/users/children/route.ts` POST catch → `"処理に失敗しました"`（line 197相当）
- `src/app/api/users/children/route.ts` PUT catch → `"処理に失敗しました"`（line 290相当）
- `src/app/api/teams/join/route.ts` POST catch → `"処理に失敗しました"`（line 296相当）

**Why:** affbc95 での横展開漏れが4回目の反復で全て修正された。

**How to apply:** 今後 catch (err) ブロックで err.message をレスポンスに含める実装が現れたら必ず指摘する（再発パターン）。

## 2026-05-02: 残存5ファイルの err.message 漏洩 → 解決済み（cafbf16）

以下の5ファイルの catch ブロックが固定メッセージに修正された。

- `src/app/api/users/profile/route.ts` → "プロフィール更新中にエラーが発生しました"
- `src/app/api/teams/players/route.ts` → "選手データの処理中にエラーが発生しました"
- `src/app/api/teams/leave/route.ts` → "チーム退会処理中にエラーが発生しました"
- `src/app/api/teams/create/route.ts` → "チーム作成中にエラーが発生しました"
- `src/app/api/auth/email/route.ts` → "認証処理中にエラーが発生しました"

全 API Route での `err.message` クライアント漏洩は解消済み（grep 確認済み）。
