---
name: getSession vs getUser のパターン
description: クライアント側ではgetSession()でトークン取得が許容、サーバー側ではgetUser(token)が正しい
type: project
---

## 内容

`src/lib/notifications/send.ts` はクライアントサイドヘルパーであり、`supabase.auth.getSession()` で `access_token` を取得してAPIに送信するのは許容パターン。

サーバーサイドの `/api/notifications/line/route.ts` では受け取ったトークンを `supabase.auth.getUser(token)` で検証しており、これが正しい実装（getSessionはローカルキャッシュを信頼するためサーバーでは不適切）。

**Why:** Supabase 公式ドキュメントでは、サーバーサイドでのユーザー検証には必ず getUser(token) を使うよう推奨されている。getSession は JWT の署名を検証しないため、偽造トークンを見抜けない可能性がある。

**How to apply:** クライアント側の send.ts が getSession を使うのはトークン取得のみで問題なし。APIルート側で getUser(token) が使われていることを確認すること。

## 確認済みファイル（2026-05-02, commit 3482d5c）

- `src/lib/notifications/send.ts:27` — `supabase.auth.getSession()` でトークン取得（許容）
- `src/app/api/notifications/line/route.ts:66` — `supabase.auth.getUser(token)` でサーバー検証（正しい）
