---
name: 通知API認証チェック不在 → 修正済み、残存 Warning 2件
description: /api/notifications/line の認証なし問題は修正済み。target_user_ids 検証と err.message 漏洩が残存 Warning
type: project
---

発見日: 2026-05-02 (F-SHOP-005レビュー)
修正確認日: 2026-05-02 (コミット 3482d5c)

## 修正済み（C-1）
`src/app/api/notifications/line/route.ts` に `supabase.auth.getUser(token)` + `team_members` team membership チェックが追加された。
service_role クライアントでも `auth.getUser(jwt)` で JWT 検証は機能する。
team_members クエリは `.eq("user_id", callerUser.id)` で明示フィルタリングしており正しい。

## W-A 修正確認済み（コミット 1b6c31a）
`target_user_ids` が指定された場合、`team_members` テーブルで `.eq("team_id", team_id).eq("is_active", true).in("user_id", target_user_ids)` で検証し、チーム外ユーザーIDを自動除外する実装に修正。

## W-B 修正確認済み（コミット 1b6c31a）
500 エラー応答を `{ error: "通知送信に失敗しました" }` の固定メッセージに変更。`err.message` 漏洩を解消。

## 全 Warning 解消 → APPROVE（2026-05-02）

**Why:** service_role クライアントは RLS をバイパスするため、認証チェックを自前で実装しなければならない。
**How to apply:** service_role クライアントを使う API Route では getUser + team membership の両方を確認。target_user_ids は team membership 検証必須。500 エラーは汎用メッセージのみ返す（このパターンを今後の雛形として活用）。
