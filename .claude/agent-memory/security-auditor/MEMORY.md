# Security Auditor Memory Index

## 未解決（要フォロー）
- [repo_root_prod_dump_pii.md](repo_root_prod_dump_pii.md) — 本番ダンプ+児童写真がリポジトリ直下に残存（.gitignore 済で公開経路は解消、ローカル残存は継続）
- [is_active_as_newness_proxy.md](is_active_as_newness_proxy.md) — 「is_active=false = 新規作成」の代理指標問題（20260830000002 の left_at + player_has_records で解決。判定が join の INSERT 順序に依存する点は要ウォッチ）
- [profile_api_body_userid_no_auth.md](profile_api_body_userid_no_auth.md) — 無認証 service_role API が body userId を信頼。leave は解決、**/api/users/profile PUT と /api/teams/create POST** が未修正
- [rls_policy_reapply_regression.md](rls_policy_reapply_regression.md) — 旧マイグレーションの同名ポリシー再作成。4本中3本解消、20260331000002 のみ残（再適用は 42710 で fail-loud）
- [line_webhook_signature_bypass.md](line_webhook_signature_bypass.md) — LINE Webhook 署名検証が channelSecret/signature 両方あるときのみ実施。環境変数未設定でバイパス可能（Warning）
- [storage_albums_delete_stale_role.md](storage_albums_delete_stale_role.md) — 残存ウォッチ: legacy 選手写真の移行スクリプト/手順は完備（8061872）。本番実行完了まで public 継続
- [rls_privileged_branch_no_is_active.md](rls_privileged_branch_no_is_active.md) — director 枝 RLS 48箇所すべて is_active なし + 退団時 permission_group 非降格の体系的問題（未解決・スキーマ横断）
- [postcss_build_vuln_residual.md](postcss_build_vuln_residual.md) — next/node_modules/postcss@8.4.31 の XSS 脆弱性が残存（ビルド時のみ影響・低リスク）。next アップグレード時に再確認

- [last_site_admin_invariant.md](last_site_admin_invariant.md) — 最後のサイト管理者ガード。deactivateMember 側は解決済み、残差はクライアント側ガードのみ（TOCTOU / PostgREST 直叩き）
- [team_members_select_rls_recursion.md](team_members_select_rls_recursion.md) — team_members SELECT は SubLink 禁止（42P17）。修正で users の email/phone が同チームに波及＋承認UI が初稼働

- [post_images_public_bucket_gaps.md](post_images_public_bucket_gaps.md) — post-images: C-1/W-1 は 2af9d96 で解決。残: public 継続・HEIC パススルー・孤児画像（Suggestion 級）。「死んでいた機能の RLS 修正=機能有効化」審査パターンあり

## 再発パターン（レビュー時に毎回確認）
- [upsert_as_update_regrants_access.md](upsert_as_update_regrants_access.md) — 「属性変更」UI が upsert API を流用 → 削除済み権限行が復活しアクセス権が再付与（POST を insert 専用化＋PATCH 分離で解決・雛形あり）
- [internal_api_client_token_scope.md](internal_api_client_token_scope.md) — Bearer 付き共通 fetch ラッパーは path を `/api/` 前方一致に制限（callApi が雛形・バイパス評価済み）
- [partial_reload_skips_permission_gate.md](partial_reload_skips_permission_gate.md) — 部分リロードがフルローダーの権限ゲートを落とす（解消済み・onError/onLinksError 分離が雛形）
- [team_scope_split_permission_vs_data.md](team_scope_split_permission_vs_data.md) — 権限判定チームとデータ取得チームが別ソース（members ページで解消・雛形あり）
- [signout_error_unchecked.md](signout_error_unchecked.md) — signOut() は throw せず {error} 返却で silent fail（558c7a0 解決済み・admin.signOut(jwt) の参考実装あり）
- [unauth_post_csrf_samesite_lax.md](unauth_post_csrf_samesite_lax.md) — sameSite=lax は Cookie 不要の認証なし POST を守らない。Origin チェック参考実装 /api/auth/logout（558c7a0、コメント正確化 20b7328）
- [user_metadata_self_writable.md](user_metadata_self_writable.md) — user_metadata は本人が updateUser({data}) で書換可能。セキュリティ判定フラグは app_metadata に置く（update-credentials で発見）
- [events_update_rls_pattern.md](events_update_rls_pattern.md) — UPDATE RLS で「書き換え可能な列を制約しない」危険（players の team_id 付替 / team_members の is_admin 昇格・left_at 偽装で実証）
- [permission_mismatch_pattern.md](permission_mismatch_pattern.md) — アプリ側権限チェックと RLS の権限グループ不一致（20260501解決済み）。変更時は並べて比較
- [storage_policy_team_id_regression.md](storage_policy_team_id_regression.md) — Storage ポリシー修正時に team_id_from_path チェックを落とすリグレッション（F-SCR-002で発見）
- [storage_upsert_requires_update_policy.md](storage_upsert_requires_update_policy.md) — upsert:true は UPDATE ポリシー必須。ポリシー網羅性はアプリの storage 操作と突き合わせる
- [line_auth_error_leakage.md](line_auth_error_leakage.md) — err.message のクライアント漏洩（cafbf16 で全解消済み）。catch ブロックで再発検出
- [ssrf_no_url_validation.md](ssrf_no_url_validation.md) — クライアント入力 URL の無検証 fetch（SSRF、F-SCR-002で発見）。許可ホスト名リスト必須
- [gemini_error_body_leakage.md](gemini_error_body_leakage.md) — callGemini の errorBody が err.message 経由で漏洩するパターン（F-SCR-002で発見）
- [scorebook_rawtext_leakage.md](scorebook_rawtext_leakage.md) — JSON.parse 失敗時に rawText をクライアントに返す実装（F-SCR-002で発見）
- [dompurify_xss_sanitize_pattern.md](dompurify_xss_sanitize_pattern.md) — href への javascript: プロトコルインジェクション。https?:// チェック必須
- [public_rls_status_restriction.md](public_rls_status_restriction.md) — 公開SELECTポリシーの status 制限（20260502000006解決済み）。新テーブル追加時に同パターン必須
- [recurrence_count_limit.md](recurrence_count_limit.md) — recurrenceCount の上限クリップとRRULE構文検証（解決済み）
- [getEvent_no_teamid_filter.md](getEvent_no_teamid_filter.md) — getEvent は eventId のみで取得、team_id フィルタなし（RLS依存）

## 解決済みの参考実装
- [rejectmember_rls_mismatch_orphan.md](rejectmember_rls_mismatch_orphan.md) — 拒否フローの service_role API 化（claim-first・申請者の uc のみ削除・件数検証）で解決した雛形
- [players_get_unauth_removed.md](players_get_unauth_removed.md) — GET /api/teams/players の member/invite 2段階認可+列分岐（d034290で解決）。invite枝への実名追加は Blocker
- [line_auth_method3_takeover.md](line_auth_method3_takeover.md) — 方式3（lineUserId 直送）乗っ取りは 61d7246 で完全撤去・解決。方式1の access_token channel_id 未検証が Suggestion として残存
- [inter_team_calendar_permission_gap.md](inter_team_calendar_permission_gap.md) — service_role API に RLS 同等の権限グループチェック+冪等性を実装した雛形（e6e88ee で解決）
- [cron_secret_fail_open.md](cron_secret_fail_open.md) — CRON fail-closed 化（f64583f で解決）。line/webhook の同型は未解決
- [notification_api_no_auth.md](notification_api_no_auth.md) — /api/notifications/line の getUser + team membership 検証（service_role API 認証の雛形）
- [pin_product_permission_mismatch.md](pin_product_permission_mismatch.md) — canPinProduct=director/coach に修正済み。RLS と整合
- [share_token_rls_gap.md](share_token_rls_gap.md) — share_token .or() クエリ削除・is_public=true 単純クエリに統一（解消済み）
- [user_children_insert_self_link.md](user_children_insert_self_link.md) — uc 自己紐づけ枝削除（20260810000007 で解決）。RLS アンカーテーブル保護の参考事例
- [storage_is_active_write_gap.md](storage_is_active_write_gap.md) — avatars 退団者遮断は 24c2e05 で実質解消。残存は Suggestion 2点のみ

<!-- 2026-08-10: 実体ファイルが存在しない6エントリ（public_api_rls_no_anon_policy / games_update_no_with_check / share_token_no_server_verify / show_player_names_not_enforced / game_play_by_play_missing_migration / middleware_public_prefix_broad）を索引から削除。全て解消済み案件。WITH CHECK パターンは events_update_rls_pattern.md がカバー -->
