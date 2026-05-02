---
name: LINE Webhook 署名検証バイパス可能パターン（解決済み）
description: LINE Webhook の署名検証が条件分岐でバイパス可能だった問題。20260501のe9f06bfで必須化済み
type: project
---

`src/app/api/webhooks/line/route.ts` の署名検証は e9f06bf で修正済み。

**修正前（問題のあったコード）:**
`if (channelSecret && signature)` の条件分岐で、どちらかが欠如していれば署名検証をスキップしていた。

**修正後（現在のコード）:**
- `LINE_CHANNEL_SECRET` 環境変数が未設定の場合: 500 を返して即時終了
- `x-line-signature` ヘッダーが欠如または不一致の場合: 401 を返して即時終了
- `console.log` も合わせて削除済み

**残存する既存問題（別テーブルの課題）:**
`createServerClient()` が `SUPABASE_SERVICE_ROLE_KEY` を使用しており、Webhook 内の `team_line_config.update` は RLS をバイパスして全テナントに対して操作する。
`join` イベントで `.is("line_group_id", null)` に一致する全チームの `line_group_id` が上書きされるリスクがある。
これは今回の変更前から存在する既存問題であり、本変更スコープ外。

**Why:** 防御的プログラミングの観点から、署名検証は「設定されているとき」ではなく「常時必須」とすべき。この原則は修正で実現された。

**How to apply:** LINE Webhook 関連の変更時は署名検証が必須パスになっているか確認する。service_role クライアントを Webhook で使う場合は team_id フィルタの有無を必ず確認する。
