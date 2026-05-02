# Code Reviewer Memory

- [プロジェクト概要](project_overview.md) — 少年野球チーム管理アプリ、Next.js 15 App Router、Supabase、TypeScript strict
- [繰り返しパターン: any型](recurring_any_type.md) — events.ts・posts.ts・shop.tsで広範にany型が使われている既知パターン
- [繰り返しパターン: 権限グループ不一致](recurring_permission_mismatch.md) — usePermission と API route の allowedGroups が乖離するパターン（F-SCR-002で初検出）
- [パターン: ObjectURL ライフサイクル管理の誤り](pattern_objecturl_lifecycle.md) — useEffect deps に state 配列を指定すると追加時に既存URLをrevokeするバグ、stripExif での revoke 漏れ（F-SCR-002 2回目で発見）
- [パターン: sendNotification の await 省略](pattern_send_notification_no_await.md) — sendNotification は「失敗許容」の設計のため意図的に await なしで呼び出す（calendar/shop/accounting で確認）
- [パターン: getSession vs getUser](pattern_get_session_vs_get_user.md) — クライアント側では getSession() でトークン取得が許容パターン、サーバー側では getUser(token) が正しい（3482d5c で確認）
- [パターン: usePermission 内の権限定義と UI 利用時の不一致](pattern_permission_definition_mismatch.md) — canManagePhotos は president/captain/coach を含むが hasPermission(["director","publicity"]) と直接書いた箇所で乖離（34fcffe で検出）
- [パターン: サイドバーと Menu ページの権限ガード非対称](pattern_sidebar_menu_permission_asymmetry.md) — Menu は visible() で権限ガードしているがサイドバーは SIDEBAR_ITEMS に visible プロパティがなく全員表示（c98b86d で確認）
- [パターン: ESLint 環境障害](pattern_eslint_env_failure.md) — eslint-config-next の ESM インポートパスに .js 拡張子がなくモジュール解決失敗。環境全体の既知障害（b8b1833 時点）
- [パターン: useCurrentTeam は Context 非使用・各呼び出しが独立フェッチ](pattern_use_current_team_independent_fetch.md) — useCurrentTeam は React Context / Provider を使わず各コンポーネントで独立してフェッチする設計。複数箇所での呼び出しは複数回クエリを発行する
- [パターン: INTER_TEAM_PERMISSION_GROUPS と MANAGEMENT_TIER_GROUPS の同値定数共存](pattern_dual_same_value_constants.md) — 意味的分離のため同一内容の定数を2つ定義する意図的設計（b8b1833 確定）
- [パターン: blob URL に unoptimized が必要](pattern_blob_url_unoptimized.md) — next/image で blob: URL を src に使う場合は unoptimized 必須（6adbb79 で invite/[code]/page.tsx の漏れを検出）
