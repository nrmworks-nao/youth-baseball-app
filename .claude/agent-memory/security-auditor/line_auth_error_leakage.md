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

## 残存する別ファイルの err.message 漏洩（今回スコープ外・既存問題）

以下は今回の修正スコープ外だが同パターンが存在する。今後これらのファイルが変更されたとき確認すること。

- `src/app/api/users/profile/route.ts` line 82
- `src/app/api/teams/players/route.ts` line 52
- `src/app/api/teams/leave/route.ts` line 85
- `src/app/api/teams/create/route.ts` line 106
- `src/app/api/auth/email/route.ts` line 87
