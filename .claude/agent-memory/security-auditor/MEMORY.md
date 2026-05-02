# Security Auditor Memory Index

- [events_update_rls_pattern.md](events_update_rls_pattern.md) — events_update RLS WITH CHECK 欠落パターン（20260501解決済み）。UPDATE RLS レビュー時に必ず確認
- [permission_mismatch_pattern.md](permission_mismatch_pattern.md) — canCreateEvents と RLS events_insert の権限グループ不一致（20260501解決済み）。今後も変更時は並べて比較
- [recurrence_count_limit.md](recurrence_count_limit.md) — recurrenceCount の上限クリップとRRULE構文検証（20260501解決済み）
- [getEvent_no_teamid_filter.md](getEvent_no_teamid_filter.md) — getEvent は eventId のみで取得、team_id フィルタなし（RLS依存）
- [line_webhook_signature_bypass.md](line_webhook_signature_bypass.md) — LINE Webhook 署名検証が channelSecret/signature 両方あるときのみ実施。環境変数未設定でバイパス可能（Warning）
- [ssrf_no_url_validation.md](ssrf_no_url_validation.md) — imageUrls 等クライアント入力 URL を無検証で fetch する SSRF リスク（F-SCR-002で発見）。許可ホスト名リストを必ず実装
- [gemini_error_body_leakage.md](gemini_error_body_leakage.md) — callGemini の errorBody が err.message 経由でクライアントに漏洩するパターン（F-SCR-002で発見）
- [scorebook_rawtext_leakage.md](scorebook_rawtext_leakage.md) — JSON.parse 失敗時に rawText をクライアントに返す実装（F-SCR-002で発見）。本番環境では除去必須
- [storage_policy_team_id_regression.md](storage_policy_team_id_regression.md) — Storage INSERTポリシー修正時に team_id_from_path チェックを落とすリグレッション（F-SCR-002/2回目で発見）
- [notification_api_no_auth.md](notification_api_no_auth.md) — /api/notifications/line 全Warning解消済み（1b6c31a）。W-A: target_user_ids team membership 検証追加、W-B: err.message漏洩を固定メッセージに変更
- [pin_product_permission_mismatch.md](pin_product_permission_mismatch.md) — canPinProduct=director/coach に修正済み（3482d5c）。RLS team_pinned_products_insert=director/coach と整合
- [line_auth_error_leakage.md](line_auth_error_leakage.md) — api/auth/line/route.ts で signInError.message がクライアント漏洩（既存・未修正）。次回レビュー時に確認
- [postcss_build_vuln_residual.md](postcss_build_vuln_residual.md) — next/node_modules/postcss@8.4.31 の XSS 脆弱性が残存（ビルド時のみ影響・低リスク）。next アップグレード時に再確認
