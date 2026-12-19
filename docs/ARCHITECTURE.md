# Youth Baseball Team Hub — アーキテクチャ設計書

> 最終更新: 2026-11-21 第41弾（会計期間〔期〕の設定と期ごとの収支、会費設定の「期ごと」と学年別の金額、期会費の請求〔選手ごとに学年別の金額、保護者 1 人あて、兄弟は 1 通〕。`accounting_periods`・`fee_setting_grade_amounts`、関数 `set_accounting_periods`・`save_fee_setting`・`create_period_invoices`〔SECURITY INVOKER〕。`20261121000003`、本番適用済み。ADR-0117）
> 2026-11-21 第39弾（収支台帳のレシート読取り: ブラウザ内の OCR〔Tesseract.js、動的 import〕で読取り枠を自動認識し、枠を修整してから枠ごとに読み取る。明細は `ledger_entry_items`、登録は関数 `create_ledger_entry_with_items`〔SECURITY INVOKER〕、画像は private バケット `receipts`。`20261121000001`、本番適用済み。ADR-0115）
> 2026-11-02 第38弾（ヘッダーの未読件数の Realtime をやめ、未読通知・未読連絡を Postgres 関数 `get_unread_counts`〔SECURITY INVOKER〕の 1 回で取得する。ページの読み込み・アプリに戻ったとき・既読にした直後・表示中の 60 秒ごと。Realtime 用のトリガ・ポリシー・publication は `20261102000002` で削除。どちらも本番適用済み。ADR-0113 改訂）
> 2026-10-26 第34弾（一覧の写真のサムネイルを 1 回だけ取得してタブのメモリに blob URL で持つ〔`avatarThumbnailCache`、キーはバケット＋パス＋?t=、上限 300 枚〕。DB 変更なし。ADR-0114）
> 2026-10-26 第33弾（ヘッダーの未読件数を Supabase Realtime で更新: 通知は postgres_changes〔notifications を publication に追加〕、連絡は posts のトリガからの private Broadcast〔`team-posts:{team_id}`〕。SUBSCRIBED の間は 5 分ごと、それ以外は 60 秒ごとに念のため取得。`20261026000001`、本番適用済み。ADR-0113）
> 2026-10-26 第32弾（ログイン API: users の本人の行と team_members を `getLoginUserState` の 1 回で取り、行が無いか内容が変わったときだけ users に書き込む。遷移先も同じ読み取りで決める。DB 変更なし。ADR-0112）
> 2026-10-26 第31弾（アバター共有署名URLの API: 保存済みの URL を返すだけなら getClaims、書き込むときだけ getUser。保存先をパスごとに 1 行の `avatar_signed_urls`〔関数 `get_avatar_signed_urls`、`20261025000001`〕にし、作り直しは 1 回の upsert。ADR-0111）
> 2026-10-25 第30弾（課題の本文・コメントの URL をリンクにした〔`LinkifiedText`・`linkify.ts`・`youtube-link.ts`〕。LINE 内では LIFF を必要なときだけ読み込み・初期化して外部で開く。DB 変更なし。ADR-0110）
> 2026-10-20 第29弾（カレンダー画面の取得を Postgres 関数 `get_calendar_data`〔SECURITY INVOKER〕の 1 回にまとめた〔`20261020000004`、本番適用済み〕。ADR-0109）。前回更新 2026-10-20 第28弾（アプリ起動時の自分の所属チーム・プロフィール・子供を Postgres 関数 `get_my_context`〔SECURITY INVOKER〕の 1 回にまとめ、my-data.ts のキャッシュで共有〔`20261020000003`、本番適用済み〕。ADR-0108）。前回更新 2026-10-20 第27弾（avatars の署名URLをサーバーが画像ごとに 1 つだけ発行して全員で共有する API `/api/storage/avatar-urls` と保存テーブル `shared_signed_urls`〔`20261020000002`、本番適用済み〕。画像最適化のキャッシュ時間を 1 日に。ADR-0107）。前回更新 2026-10-20 第26弾（ホーム画面の取得を Postgres 関数 `get_home_summary`〔SECURITY INVOKER〕の 1 回にまとめた〔`20261020000001`、本番適用済み〕。ADR-0106）。前回更新 2026-10-15 第25弾（予定詳細の取得を Postgres 関数 `get_event_detail`〔SECURITY INVOKER〕の 1 回にまとめ、参加者リスト・出欠回答では予定詳細の取得結果を 60 秒間使い回す〔`20261015000001`、本番適用済み〕。ADR-0105）。前回更新 2026-10-10 第20弾（本番の `event_attendances_update` を `20260501000002` の定義〔captain あり・在籍中のみ・WITH CHECK あり〕に作り直した〔`20261010000002`、本番適用済み〕）。前回更新 2026-10-10 第19弾（家族〔同じ選手に紐づく他の保護者〕の出欠代理入力。`event_attendances_insert` に SECURITY DEFINER 関数 `is_family_guardian` による家族分の保護者行の INSERT を追加し、UPDATE は変更なし〔`20261010000001`、本番適用済み〕。ADR-0102）。前々回更新 2026-10-06 第8弾（メンバー画面の選手カードの課題の件数を、件数だけを返す SECURITY DEFINER 関数 `get_open_player_task_counts` で取得し、在籍中のメンバー全員に表示するようにした〔`20261006000003`、作成済み・本番未適用〕。`player_tasks` の RLS は変更なし。ADR-0092）。前回更新 2026-10-06 第6弾（試合登録を在籍中のメンバー全員〔役割を問わない〕ができるようにした。RLS の保護者用ポリシーを在籍中メンバー用の `games_insert_member`・`game_lineups_insert_member` に置き換え〔`20261006000002`、作成済み・本番未適用〕。`canCreateGame` を在籍中メンバー全員に。ADR-0090）
> 2026-10-06 第4弾（試合登録を保護者もできるようにした。RLS に保護者用の `games_insert_parent`・`game_lineups_insert_parent` を追加〔`20261006000001`、作成済み・本番未適用〕。`usePermission` に `canCreateGame` を追加。ADR-0089）
> 2026-10-06（成長ダッシュボードの体力測定カードで、ソフトボール投げを新体力テストの得点・レーダーチャート〔7軸〕に追加。`src/lib/utils/fitness-score.ts` の得点表に `softball_throw` を追加。DB 変更なし、ADR-0088）
> 2026-10-05（プレー種別に牽制悪送球 `pickoff_error` を追加。守備経過〔E 付き〕の解析を `src/lib/scorebook/fielding-sequence.ts` に集約し、E の野手を失策として集計。エンジンに `recordPickoffErrorAdvances` を追加。DB 変更なし、ADR-0087）
> 2026-10-05（プレー種別に捕逸 `passed_ball`・暴投 `wild_pitch`・牽制死 `picked_off` を追加。分類を `src/lib/scorebook/play-kinds.ts` に集約し、エンジンに `recordPitchAdvances`・`recordPickoff`・`recordOpponentRunnerPlay` を追加。DB 変更なし、ADR-0086）
> 2026-10-05 第4弾（体力測定にソフトボール投げ `player_fitness_records.softball_throw` を追加し、既存の遠投の値を移行〔`20261005000005`、ADR-0085〕。ランキングの体力測定の指標にソフトボール投げを追加）
> 2026-10-05 第3弾（連絡・イベントの追加／修正後の「LINEで共有」ダイアログ〔LINE の URL スキーム。`src/lib/line/share.ts`・`src/components/features/share/line-share-dialog.tsx`、ADR-0084〕、単体テストの仕組み〔Vitest・`npm test`〕を追加、イベント編集で場所・メモを空にできない問題を修正）

---

## 1. 技術スタック概要

| レイヤー | 技術 | バージョン | 備考 |
|---------|------|-----------|------|
| 言語/ランタイム | TypeScript / Node.js | TS strict mode | `any`型禁止 |
| フロントエンド | Next.js | ^15 (App Router) | PWA対応 |
| UI コンポーネント | Tailwind CSS + shadcn/ui | Tailwind 4系 | |
| 状態管理 | React State + TanStack Query | — | サーバー状態はSupabase直接 |
| フォーム | React Hook Form + Zod | — | |
| グラフ | Recharts | ^3.8.1 | レーダーチャート・棒グラフ等 |
| OCR | Tesseract.js | ^7.0.0 | 収支台帳のレシート読取り（F-ACC-003、ADR-0115）。ブラウザ内で実行（AI API は使わない）。クライアントで動的 import。エンジンと言語データ（jpn / eng）は初回に CDN（jsDelivr）から取得 |
| DOM の画像化 | html-to-image | ^1.11.13 | マイ選手カードの PNG 化（F-KIDS-001、ADR-0074）。クライアントで動的 import |
| 認証・DB | Supabase | @supabase/supabase-js ^2.100.1 | PostgreSQL + Auth + Storage |
| LINE連携 | LINE LIFF SDK | @line/liff ^2.31.2 | ソーシャルログイン + Messaging API |
| テスト | Vitest | ^3.2.7 | 純粋関数の単体テスト（`npm test`、`vitest.config.ts` で `@/` の別名を解決）。現在は `src/lib/line/share.test.ts` |
| ホスティング | Vercel | — | GitHub Flowで自動デプロイ |
| ソース管理 | GitHub | — | GitHub Flow採用 |

---

## 2. ディレクトリ構成

```
youth-baseball-app/
├── .claude/
│   ├── agents/                  # サブエージェント定義（8体）
│   └── agent-memory/            # エージェント永続メモリ
├── src/
│   ├── app/                     # Next.js App Router
│   │   ├── (auth)/              # 認証系ページ
│   │   │   ├── login/           # ログイン（LINE + メール/パスワード）
│   │   │   ├── register/        # 新規登録
│   │   │   ├── onboarding/      # チーム作成・参加
│   │   │   ├── pending/         # 承認待ち画面（在籍中のチームがなく参加申請の承認待ちの人のログイン後の行き先、ADR-0066）
│   │   │   └── invite/[code]/   # 招待リンクからの参加
│   │   ├── (main)/              # 認証後メインエリア
│   │   │   ├── home/            # ホーム画面
│   │   │   ├── calendar/        # カレンダー・出欠管理
│   │   │   ├── posts/           # 連絡掲示板
│   │   │   ├── games/           # 試合記録・スコアブック
│   │   │   │   ├── [gameId]/live/       # ライブスコアブック入力（F-SCR-004）
│   │   │   │   └── [gameId]/scoresheet/ # スコアシート表示（F-SCR-004）
│   │   │   ├── players/         # 選手成績・成長記録
│   │   │   │   └── [playerId]/tasks/ # 選手の課題（取り組み中／クリア済み、登録・コメント・クリア、登録者本人の編集・削除。F-STAT-006、ADR-0075 / ADR-0076）
│   │   │   ├── ranking/         # ランキング
│   │   │   ├── kids/            # キッズ機能
│   │   │   │   └── best-plays/  # ベストプレー集（自動ピックアップ + 手動追加、F-KIDS-009）
│   │   │   ├── albums/          # アルバム
│   │   │   │   └── reports/     # 不適切写真の報告一覧（管理者向け、F-ALB-003）
│   │   │   ├── accounting/      # 会計管理
│   │   │   ├── teams/           # チーム間連携
│   │   │   ├── shop/            # ショップ（商品追加リクエストのフォームを含む、F-SHOP-007）
│   │   │   ├── admin/shop/      # 商品管理（サイト管理者〔platform_admins〕専用。商品 / カテゴリ / リクエストの3タブ）
│   │   │   ├── bugs/            # バグ報告（全メンバーが報告、is_admin が修正済みに変更）
│   │   │   ├── members/         # メンバー一覧
│   │   │   ├── settings/        # チーム設定（公開ページ設定含む）
│   │   │   ├── mypage/          # マイページ
│   │   │   ├── notifications/   # 通知一覧
│   │   │   └── menu/            # メニュー
│   │   ├── public/              # 認証不要の公開ページ（F-SCR-005）
│   │   │   ├── games/[gameId]/live/  # 試合速報（30秒ポーリング・OGP対応）
│   │   │   ├── games/[gameId]/      # 試合結果公開（LINE共有・OGP対応）
│   │   │   └── teams/[teamId]/      # チーム公開ページ（戦績・試合一覧）
│   │   ├── api/                 # API Routes
│   │   │   ├── auth/            # 認証 (line, email, update-credentials)
│   │   │   ├── cron/            # CRONジョブ (weekly-ranking, monthly-review)
│   │   │   ├── inter-team/      # チーム間連携 (calendar: 練習試合承認時のカレンダー自動登録)
│   │   │   ├── notifications/   # LINE通知送信（個人通知設定フィルタ付き）
│   │   │   ├── public/          # 認証不要公開API（F-SCR-005）
│   │   │   │   ├── games/[gameId]/  # 公開試合データ（getPublicGameData。公開・進行中/終了・チームの公開ページ有効のときだけ返す）
│   │   │   │   └── teams/[teamId]/  # 公開チームデータ（チーム設定は service role）
│   │   │   ├── scorebook/       # スコアブックAI解析 (analyze)
│   │   │   ├── storage/avatar-urls/ # avatars の共有署名URL（POST。getClaims で本人確認〔書き込むときだけ getUser〕、get_avatar_signed_urls で storage の SELECT ポリシーと同じ認可、avatar_signed_urls にパスごとに 1 行で保存。ADR-0107 / ADR-0111）
│   │   │   ├── teams/           # チーム操作 (create, join, leave, players, players/guardians, members/approve, members/reject, members/profile, invite/[code], basic-info〔他チームの基本情報。200件まで〕, search〔公開チーム検索。team_search_directory を絞り込み 50件ずつ、ADR-0083〕)
│   │   │   ├── users/           # ユーザー操作 (children, profile)
│   │   │   └── webhooks/        # LINE Webhook受信
│   │   └── page.tsx             # ルートリダイレクト
│   ├── components/
│   │   ├── team-theme.tsx       # チームカラーを <html> の CSS 変数へ適用（描画なし、ADR-0040）
│   │   ├── ui/                  # 汎用UIコンポーネント（shadcn/ui。intent-prefetch-link.tsx はタップを始めたときだけ先読みする Link〔下部タブ・選手カード〕）
│   │   │   ├── image-lightbox.tsx # 画像の拡大表示（ピンチ/ホイール/ダブルタップのズーム・パン対応、ADR-0042。表示中は背面スクロール停止・フォーカスをダイアログ内に保持。選手の顔写真の全画面表示でも使用、ADR-0063）
│   │   │   └── image-cropper.tsx  # アップロード前のクロッピング（canvas 再エンコードで EXIF 除去）
│   │   └── features/            # 機能別コンポーネント（scorebook/: BSO インジケータ・暴投／捕逸／牽制悪送球による進塁の入力フォーム pitch-advance-form.tsx・牽制死の走者選択 pickoff-form.tsx、home/: ライブスコアボード、share/: 「LINEで共有」ダイアログ line-share-dialog.tsx 等）
│   │       ├── auth/            # 招待・ログインの案内（member-login-notice.tsx・next-login-guide.tsx〔ADR-0064〕、pending-approval-notice.tsx〔招待ページと /pending 共通の承認待ち表示、ADR-0066〕）
│   │       ├── calendar/        # イベント作成/複製モーダル（create-event-modal.tsx、F-CAL-001）、種別バッジ（event-type-badge.tsx〔EVENT_TYPE_COLORS。カレンダー・ホーム・詳細で共用〕）、地図リンクの入力欄（map-url-field.tsx）・詳細の地図アイコン（map-link-icon.tsx）・場所名・集合場所名の地図リンク（map-name-link.tsx〔MapNameLink。ホーム「直近の予定」とカレンダーのリストで共用、第10弾・第11弾〕）、作成時の添付画像の選択（pending-attachment-picker.tsx）。ADR-0072
│   │       ├── charts/          # グラフコンポーネント
│   │       ├── inter-team/      # チーム間連携（team-names-warning.tsx〔相手チーム名の一部を読み込めなかったときのお知らせと再読み込み、ADR-0083〕）
│   │       ├── kids/            # キッズ機能（PlayerCard.tsx〔図鑑のカード〕、trading-player-card.tsx〔マイ選手カードの縦長トレーディングカード、ADR-0074〕、card-rank-config.ts〔ランク別の見た目 RANK_CONFIG。両カードで共用〕等）
│   │       ├── members/         # 保護者-選手紐づけUI（guardian-links.tsx、F-AUTH-005/009）
│   │       ├── measurements/    # 身体測定・体力測定（F-STAT-001/002、ADR-0073）: 入力フォーム（measurement-form.tsx・fitness-record-form.tsx〔新規記録と修正で共用〕）、削除の確認（delete-record-dialog.tsx）、履歴の行（record-history-row.tsx〔修正できる人だけ押せる行〕）、体力測定の最新結果（fitness-latest-grid.tsx〔7種目・4列×2行〕）・推移グラフ（fitness-trend-charts.tsx）・履歴（fitness-history-table.tsx〔7列・表の中だけ横スクロール〕）、成長ダッシュボードの最新結果カード（latest-body-measurement-card.tsx〔身長・体重〕・latest-fitness-score-card.tsx〔新体力テスト得点のレーダーチャートと記録・得点〕。F-STAT-005、ADR-0077）
│   │       ├── player-tasks/    # 選手の課題（F-STAT-006、ADR-0075）: 成長ダッシュボードの「取り組み中の課題」（open-tasks-section.tsx）、課題画面のカード（task-card.tsx〔コメント入力・クリアボタン、登録者本人の編集〔その場の入力欄〕・削除ボタン、「（編集済み）」表示〕）、文字数カウンタ（char-counter.tsx）、本文・コメントの URL のリンク（linkified-text.tsx〔LinkifiedText。LINE 内は LIFF を動的 import・初期化して外部で開く、ADR-0110〕）
│   │       ├── ranking/         # ランキングの選手ごとの成績の内訳カード（ranking-breakdown-card.tsx、F-RANK-001）
│   │       ├── AvatarThumbnail.tsx # 一覧用の写真（サムネイルは 1 回だけ取得してタブのメモリの blob URL を img に渡す〔avatarThumbnailCache、取得に失敗したら署名URLをそのまま〕、ない・読み込めないときは元の写真を next/image の画像最適化で縮小して表示。最初に見える範囲〔eager〕以外は画面に近づいてから取得。ADR-0095 / ADR-0099 / ADR-0114）
│   │       ├── PlayerAvatar.tsx  # 選手の丸い顔写真（既定はサムネイル、original 指定で元の写真。eager で遅延読み込みにしない）
│   │       └── PlayerPhotoUpload.tsx
│   ├── hooks/
│   │   ├── useCurrentTeam.ts    # 現在チーム・メンバーシップ取得（アプリで1つのストアを共有。ログイン中は使い回す。ADR-0097 / ADR-0104）
│   │   ├── useUnreadPostCount.ts # 連絡の未読件数の Context（レイアウトが取得した値をホームでも使う。ADR-0104）
│   │   ├── usePermission.ts     # 権限チェックフック（チーム内の権限。permission_group と is_admin〔チーム管理者〕）
│   │   ├── useSiteAdmin.ts      # サイト管理者（platform_admins。全チーム横断）の判定。is_site_admin() を RPC で呼ぶ（fail-closed）
│   │   ├── useAuthUser.ts       # ログイン中のユーザー ID（表示・絞り込み用。getSession 1回 + onAuthStateChange を共有、ADR-0096）
│   │   ├── useSignedImageUrl.ts # private バケット画像の署名URL解決フック（単一/複数。署名URLは有効期限の手前までキャッシュして同じ URL を使う〔ADR-0103〕。同じ描画の要求は1回の createSignedUrls にまとめる、ADR-0099）
│   │   └── useAvatarImageUrls.ts # avatars の写真のサムネイルと元の写真の署名URLを一括解決し、サムネイルのメモリのキー thumbnailKey〔バケット＋パス＋?t=〕も返す（ADR-0095 / ADR-0114）
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts        # クライアントサイド Supabase クライアント（遅延初期化）
│   │   │   ├── auth-user-store.ts # 表示用のユーザー ID を共有するストア（useAuthUser の中身。単体テストあり、ADR-0096）
│   │   │   ├── current-team-store.ts # 所属チームを共有するストアの仕組み（1回だけの取得・30 分たってからの mount で裏で取り直し・ユーザーが変わったら破棄。単体テストあり、ADR-0097 / ADR-0104）
│   │   │   ├── auth-claims.ts   # getClaims の結果からユーザーを取り出す claimsToUser と、同時の呼び出しをまとめる createAuthUserReader（単体テストあり、ADR-0104）
│   │   │   ├── session-cache.ts # ログイン中の自分のデータを使い回すキャッシュ createSessionCache（進行中の取得をまとめる・失敗は残さない・TTL。単体テストあり、ADR-0104）
│   │   │   ├── my-data.ts       # 自分のデータ（getAuthUser〔getClaims〕と、get_my_context の 1 回の取得をキャッシュする getMyContext。getMyMemberships・getMyMembershipInTeam・getMyProfile・getMyChildLinks はここから取り出す。invalidateMyProfile / invalidateMyChildren。ログアウト・ユーザー切り替えで破棄。ADR-0104・ADR-0108）
│   │   │   ├── current-team.ts  # アプリで1つの所属チームのストアと refreshCurrentTeam（チーム設定・権限の変更のあとに呼ぶ）。所属は my-data.ts の getMyMemberships（起動時は共有の取得結果、取り直しは fresh。ADR-0108）
│   │   │   ├── server.ts        # サーバーサイド Supabase クライアント（SERVICE_ROLE_KEY使用）
│   │   │   ├── api-auth.ts      # API Route 共通の認可ヘルパー（fetchVerifiedUserId〔getUser〕/ verifyAccessToken〔getClaims〕/ requireTeamAdmin / resolveRequester〔getUser〕/ resolveRequesterForRead〔getClaims〕/ isActiveTeamMember / findTeamByValidInviteCode）
│   │   │   ├── api-client.ts    # クライアント→内部APIの共通 fetch ヘルパー（callApi。Bearer付与・/api/ パス限定。選手・保護者・表示名の API が成功したら my-data のキャッシュを捨てる）
│   │   │   ├── public-game.ts   # 公開試合のデータ取得 getPublicGameData（すべて service role。公開の条件・選手名・個人成績の設定をサーバー側で判定し、使う列だけを返す。公開試合 API・結果ページ・ライブ速報の OGP で共用。サーバーサイド専用、ADR-0079 / ADR-0080）
│   │   │   ├── public-team.ts   # チーム公開ページのデータ取得 getPublicTeamData（service role。チーム名・地域・ロゴと公開・終了の試合一覧のみ。公開チーム API とページで共用。サーバーサイド専用、ADR-0080）
│   │   │   ├── login-destination.ts # ログイン API の遷移先の判定 getLoginDestination（service_role で本人の team_members 全行を取得。サーバーサイド専用、ADR-0066）と、users の本人の行＋team_members を 1 回で取る getLoginUserState（ADR-0112）
│   │   │   ├── ensure-user-profile.ts # ログイン時に public.users の行が無ければ作る ensureUserProfile（ON CONFLICT (id) DO NOTHING。/api/auth/email から呼ぶ。サーバーサイド専用、ADR-0081）
│   │   │   ├── storage.ts       # Supabase Storage ユーティリティ
│   │   │   ├── signed-url-batch.ts # 署名URLの解決要求を次のタスクまで集めて1回の問い合わせにまとめる createBatchedImageUrlsResolver（単体テストあり、ADR-0099）
│   │   │   ├── shared-signed-urls.ts # avatars の共有署名URLの決まり（有効期限 1 日・作り直し 2 時間前・ファイルなし 1 時間）と純粋関数 toAvatarCacheKey〔パスと版 ?t=〕/ isNewerVersion・newerVersion〔版の比較〕/ decideSharedSignedUrl（単体テストあり、ADR-0107 / ADR-0111）
│   │   │   ├── shared-avatar-urls.ts # ブラウザから /api/storage/avatar-urls を呼ぶ signAvatarUrlsViaApi（署名URLのキャッシュの問い合わせ役。ADR-0107）
│   │   │   ├── signed-url-cache.ts # 署名URLのメモリキャッシュ createCachedImageUrlsResolver（保存済み URL をキーに有効期限の手前まで再利用、単体テストあり、ADR-0103）
│   │   │   ├── badges.ts        # バッジ関連クエリ
│   │   │   ├── milestones.ts    # マイルストーン関連クエリ
│   │   │   ├── error-handler.ts # エラーハンドリング共通処理
│   │   │   └── queries/         # ドメイン別クエリ関数
│   │   │       ├── accounting.ts
│   │   │       ├── albums.ts
│   │   │       ├── bug-reports.ts
│   │   │       ├── event-detail.ts # 予定詳細の取得 getEventDetail（DB 関数 get_event_detail の RPC 1 回で予定・添付画像・出欠の全行〔選手名・回答者の表示名と写真つき〕・母数・続柄を受け取り、event-attendance-summary.ts で集計。参加者リスト・出欠回答は 60 秒以内の結果を使い回す〔reuse〕、出欠の登録・予定の削除で invalidateEventDetail。ADR-0105）
│   │   │       ├── events.ts
│   │   │       ├── home-summary.ts # ホーム画面の取得 getHomeSummary（DB 関数 get_home_summary の RPC 1 回で最新の連絡・直近の予定・進行中の試合〔ラインナップ・プレー記録・選手交代つき〕・最近の試合結果・おすすめ商品・チームチャレンジ・自分の子供の目標を受け取り、以前と同じ変換関数で画面用の形にする。ADR-0106）
│   │   │       ├── games.ts
│   │   │       ├── inter-team.ts
│   │   │       ├── kids.ts
│   │   │       ├── members.ts
│   │   │       ├── notifications.ts
│   │   │       ├── player-tasks.ts # 選手の課題（getPlayerTasks / getOpenPlayerTasks / getOpenTaskCountsByTeam〔件数だけ。DB 関数 get_open_player_task_counts の RPC〕 / createPlayerTask / clearPlayerTask / updatePlayerTask / deletePlayerTask / addPlayerTaskComment / getMyPlayerTaskAccess、PLAYER_TASK_MAX_LENGTH）
│   │   │       ├── players.ts
│   │   │       ├── posts.ts
│   │   │       ├── product-requests.ts
│   │   │       ├── shop.ts
│   │   │       ├── teams.ts
│   │   │       └── users.ts
│   │   ├── ocr/                 # レシート読取りの OCR（receipt-ocr.ts: Tesseract.js を動的 import し、画像全体の行と位置・指定した範囲の文字列を返す。ADR-0115）
│   │   ├── gemini/              # Gemini API クライアント・プロンプト
│   │   │   ├── client.ts        # REST APIクライアント（callGemini・fetchImageAsBase64）
│   │   │   └── scorebook-prompt.ts # 解析プロンプト・responseSchema定義
│   │   ├── constants/           # 定数（baseball.ts〔守備位置〕、game-labels.ts〔試合種別・勝敗の表示ラベル〕、public-page.ts〔公開ページ3画面の共通コンテナ PUBLIC_PAGE_CONTAINER_CLASS。max-w-2xl〕、team-search.ts〔チーム検索の1回の件数 TEAM_SEARCH_PAGE_SIZE〔50〕・検索語の上限・basic-info の1回の件数 TEAM_BASIC_INFO_MAX_IDS〔200〕・表示文言 TEAM_NAME_UNAVAILABLE_LABEL、ADR-0083〕）
│   │   ├── scorebook/           # スコアブックゲームエンジン（F-SCR-004）
│   │   │   ├── game-engine.ts   # 試合状態管理（React非依存の純粋関数。暴投・捕逸による進塁 recordPitchAdvances、牽制死 recordPickoff、相手走者のプレー recordOpponentRunnerPlay、カウント復元 restoreLiveCount を含む）
│   │   │   ├── play-kinds.ts    # プレー結果コードの分類（走者のプレー・打席継続中のプレー・暴投／捕逸・盗塁以外の進塁〔暴投／捕逸／牽制悪送球〕。成績・スコアシート・復元・速報で共用、ADR-0086・ADR-0087）
│   │   │   ├── fielding-sequence.ts # 守備経過（"6-4-3"・失策は "1E-3" / "4-3E"）の解析（刺殺・補殺・失策）と形式の検証（ADR-0087）
│   │   │   ├── live-scoreboard.ts # ホームのライブスコアボードの表示内容（buildLiveScoreboard。打順・カウント・直近のプレー）
│   │   │   └── stats-calculator.ts # 打撃・投手・守備成績集計（守備経過の E を失策として集計、ADR-0087）
│   │   ├── line/                # LINE LIFF・Messaging API ユーティリティ（share.ts: 「LINEで共有」の本文・URL の組み立てと、イベント修正時の変更判定 getEventShareChanges。ADR-0084。liff.ts: LIFF の初期化・ログイン、LINE アプリ内で URL を外部ブラウザ・OS で開く openExternalUrl、ADR-0110）
│   │   ├── notifications/       # 通知送信ユーティリティ
│   │   ├── utils/               # 汎用ユーティリティ（team-color.ts〔チームカラー算出・WCAG コントラスト〕、inning-scores.ts〔イニングスコアの形式正規化〕、datetime.ts〔JST整形・formatTimeHm・formatJstDateSlash〔YYYY/MM/DD。DATE 型はそのまま、TIMESTAMPTZ は JST に変換〕・formatJstDateInput〔JST の YYYY-MM-DD。日付入力の初期値〔今日〕にも使い、`toISOString()` の UTC 日付は使わない〕〕、event-types.ts〔イベント種別のラベル・配色・役割述語〕、event-time.ts〔予定の時間帯の表示 formatEventTimeRange〔「09:00〜未定」〕と前後関係の判定、ADR-0072〕、map-link.ts〔予定の地図リンクの検証 normalizeMapUrl / isValidMapUrl〔DB の CHECK と同じ正規表現＋正規化後の hostname / pathname で再判定〕・validateEventMapUrls と表示先の決定 buildMapHref、ADR-0072〕、safe-redirect.ts〔ログイン後の戻り先の検証 getSafeRedirectPath と遷移先の決定 resolveLoginDestination、ADR-0065 / ADR-0066〕、auth-errors.ts〔新規登録・メールログインの結果をエラーコードで画面の案内に振り分ける classifySignUpResult / getEmailLoginErrorMessage と、戻り先を引き継ぐログイン画面のパス buildLoginPath、ADR-0081〕、invite-membership.ts〔本人の team_members 行からの所属状況の判定。招待ページの getInviteMembershipStatus〔ADR-0064〕と、ログイン後の遷移先 resolveMembershipDestination〔/home・/pending・/onboarding、ADR-0066〕〕、login-return-path.ts〔LINE の認証画面をまたぐ戻り先の Cookie、ADR-0065〕、attendance-status.ts〔出欠の「参加」判定〕、event-attendance-summary.ts〔予定詳細の出欠集計 summarizeEventAttendance〔選手・監督コーチ・保護者の3区分・父の人数〕・同じ選手の行の重複排除 dedupePlayerRows・父の人数の数え方 collectAttendingParentUserIdsByEvent / tallyFathersByEvent。純粋関数、ADR-0105。単体テストあり〕、url.ts〔https URL 判定〕、image-object-url-cache.ts〔画像を 1 回だけ取得してタブのメモリに blob URL で持つキャッシュ createImageObjectUrlCache・サムネイル用 avatarThumbnailCache、ADR-0114。単体テストあり〕、linkify.ts〔テキスト中の http(s) URL の切り出し splitTextWithUrls。課題の本文・コメントのリンク、ADR-0110〕、youtube-link.ts〔YouTube の判定 isYouTubeUrl・Android で YouTube アプリを開く intent URL buildAndroidYouTubeIntentUrl・LINE に外部ブラウザで開かせる openExternalBrowser=1 の付与 withOpenExternalBrowser、ADR-0110。単体テスト linkify.test.ts〕、ranking-stats.ts〔ランキングの絞り込み・集計・選手ごとの内訳の純粋関数と足切りの MIN_AT_BATS、F-RANK-001、ADR-0059〕、game-records.ts〔対戦成績の集計と期間の範囲 getPeriodRange〔JST 基準。ランキングと共用〕〕、fitness-fields.ts〔体力測定の種目定義 FITNESS_FIELDS〔単位・step・整数か・良い向き betterDirection・グラフの色・Y 軸ラベル〕と入力値の判定 isValidFitnessValue〕、fitness-records.ts〔測定記録の並び順 compareRecordsChronologically・最新の値と差分 getFitnessLatestValues・最新の1件 pickLatestRecord・グラフの点。純粋関数、ADR-0073〕、fitness-score.ts〔新体力テスト〔6〜11歳〕項目別得点表による 1〜10 点の換算 getFitnessScore〔握力・上体起こし・長座体前屈・シャトルラン・50m走・立ち幅とび・ソフトボール投げの7種目〕・レーダーチャートのデータ getFitnessRadarData・カードの行 getFitnessScoreRows。男女別の得点表を定数で持つ、ADR-0077 / ADR-0088。単体テスト fitness-score.test.ts〕、measurement-errors.ts〔測定の保存・削除で画面にそのまま出すメッセージ〕、measurement-input.ts〔測定値の入力欄の解釈〕、avatar-thumbnail.ts〔avatars の写真の一覧用サムネイルの規則。パス・URL の決め方 getAvatarThumbnailPath / getAvatarThumbnailUrl、長辺 320px の縮小サイズ computeAvatarThumbnailSize、WebP → JPEG の書き出し encodeAvatarThumbnail、Cache-Control 1年。ADR-0095。単体テスト avatar-thumbnail.test.ts〕、card-image-resize.ts〔カード写真の縦横比 CARD_IMAGE_ASPECT_RATIO〔2/3。切り抜き画面に渡す〕と、長辺 1200px までの縮小サイズの計算 computeCardImageSize〕、player-card-measurements.ts〔カードの測定結果。項目ごとに最新の値がある記録を選ぶ pickLatestValue〕、player-card-export.ts〔カードの PNG 化・ダウンロード・Web Share API での共有、ADR-0074〕、public-player.ts〔公開ページの選手情報 toPublicPlayer〔選手名を表示しない設定なら name を null〕と表示名 formatPublicPlayerName〔名前 →「#背番号」→「選手」〕、ADR-0079〕、postgrest-filter.ts〔PostgREST のフィルタに入力を渡すエスケープ。LIKE の % _ \ のエスケープと * の置き換え escapeLikePattern・toContainsPattern・toPrefixPattern、or() の値のクォート quoteFilterValue、ADR-0083〕、public-game-view.ts〔公開試合の表示の純粋関数。個人成績を表示しない設定でライブ速報に返すプレーの絞り込み selectLivePlays〔直近5件＋最後の打席〕、チーム合計の安打数・失策数 calcPublicGameSummary、打席が継続するプレーの定数。サーバーとライブ速報ページで共用、ADR-0080〕 等）
│   │   └── validations/         # バリデーションメッセージ
│   └── types/                   # 型定義
├── supabase/
│   └── migrations/              # DBマイグレーション（フェーズ別）
├── scripts/                     # 運用スクリプト（ワンオフ・service_role 実行）
│   ├── migrate-player-photos.mjs # 既存選手写真の team-assets→avatars 移設（冪等・--delete ガード付き）
│   └── generate-avatar-thumbnails.mjs # avatars の既存写真の一覧用サムネイル作成（冪等・--dry-run / --team / --force。元の写真・DB は変えない、ADR-0095）
├── public/                      # 静的ファイル・PWAアセット
├── docs/                        # プロジェクトドキュメント
├── CLAUDE.md                    # Claude Code プロジェクト指示書
└── README.md
```

---

## 3. データフロー

### 3.1 認証フロー

#### LINE LIFF 認証

```
ブラウザ
  → /login ページ（LINE LIFFログインボタン。?redirect= で戻り先を受け取る）
  → LINE LIFF SDK 初期化・ログイン
    → LIFF 未ログインなら、?redirect= を getSafeRedirectPath で検証して
      Cookie login_return_path（10 分、Path=/、SameSite=Lax、HTTPS では Secure）に保存し、
      liff.login({ redirectUri: origin + "/login" }) で LINE の認証画面へ（ADR-0065）
      （redirectUri と Middleware の LIFF コールバック転送には ?redirect= が含まれないため）
  → LIFF から accessToken 取得（取得不可時は idToken にフォールバック。
    lineUserId 直送は行わない = サーバー側でも受理しない）
  → POST /api/auth/line
    → サーバーサイド: LINE API でトークン検証しプロフィール取得
      （accessToken: /v2/profile、idToken: /oauth2/v2.1/verify）
    → users テーブルを line_id で逆引きして既存ユーザーを特定
      （getLoginUserState。比較に使う列と team_members〔遷移先の判定用〕も同じ 1 回で取る。ADR-0112）
      → 既存: auth 側の現在メールを取得（実メール設定済みでも動作）
      → 新規: ダミーメール（line_*@line.youth-baseball.local）で
        Supabase Auth ユーザーを作成
    → admin.generateLink(magiclink) + verifyOtp でセッション確立
      （メール送信なし・SMTP 不要。決定的パスワードでの
        signInWithPassword は廃止、ADR-0027）
    → users テーブルに line_id / line_display_name / line_picture_url / display_name を UPSERT
      （逆引きで取った行と内容が同じなら書き込まない。isLineUserRowUpToDate、src/lib/utils/line-user-row.ts）
  → セッション確立（sb-access-token / sb-refresh-token Cookie）
  → レスポンスの redirectTo（逆引きで取った team_members、初回ログインは getLoginDestination
    〔src/lib/supabase/login-destination.ts〕で取った本人の team_members 全行から resolveMembershipDestination で決める。在籍中 → /home、
    承認待ちのみ → /pending、どちらも無し〔退団済みのみを含む〕→ /onboarding、取得失敗 → /home。ADR-0066）と
    戻り先（?redirect= を優先し、無ければ Cookie login_return_path）から
    resolveLoginDestination（src/lib/utils/safe-redirect.ts）で遷移先を決める（ADR-0065）
    → サーバーが /onboarding: 戻り先が招待ページ（/invite/{code}）ならそこへ、それ以外は /onboarding
    → サーバーが /pending: 戻り先が招待ページならそこへ、それ以外は /pending（ADR-0066）
    → サーバーが /home: 戻り先があればそこへ、無ければ /home
    → Cookie はログインの成功・失敗にかかわらず、終わったら消す
```

#### メール/パスワード認証

```
ブラウザ
  → /login ページ（メール/パスワードフォーム。招待ページ /invite/[code] にも同じフォームがある）
  → Supabase Auth でログイン（signInWithPassword）
    → 失敗: email_not_confirmed なら「メールアドレスの確認が済んでいません。チームの管理者に
      お問い合わせください」、それ以外は「メールアドレスまたはパスワードが正しくありません」
      （getEmailLoginErrorMessage、src/lib/utils/auth-errors.ts。ADR-0081）
  → POST /api/auth/email（access_token / refresh_token）
    → access_token からユーザーを検証（リクエストボディの userId は受け取らない）
    → users の本人の行と team_members を getLoginUserState の 1 回で取る（ADR-0112）
    → public.users の行が無ければ作る（行があれば書き込まない。ensureUserProfile、src/lib/supabase/ensure-user-profile.ts。
      INSERT ... ON CONFLICT (id) DO NOTHING で既存の行は変更しない。表示名は
      user_metadata.display_name → メールアドレスの @ より前 → 「ユーザー」。失敗したら 500。ADR-0081）
    → 認証 Cookie を設定し、同じ読み取りの team_members で決めた遷移先を返す
      （読み取りに失敗したときは getLoginDestination で問い合わせる）
  → LINE と同じ方法（consumeLoginDestination → resolveLoginDestination）で遷移先を決める

※ /login の既存セッション復帰（redirectIfSessionExists）も /api/auth/email を呼ぶため、
  LINE ログインの利用者も通る。public.users の行は既にあるので変更されない
  （LINE ログインの /api/auth/line は従来どおり users を上書きで UPSERT する。内容が同じなら書き込まない）
```

#### 新規登録

```
ブラウザ
  → /register ページ
  → Supabase Auth でユーザー作成（signUp。表示名・電話番号は user_metadata に入れる）
    → メールアドレスの確認は行わない（本番の「Confirm email」はオフ。ADR-0081）
    → 結果は classifySignUpResult（src/lib/utils/auth-errors.ts）でエラーコードから振り分ける
      → user_already_exists / email_exists（または identities が空のユーザー）:
        「すでに登録されています」+ ログイン画面へのリンク
      → セッションなし（「Confirm email」が誤ってオンの場合の保険）:
        「登録は完了しました」+ ログイン画面へのリンク
      → その他の失敗: 「アカウント作成に失敗しました。再度お試しください。」
      → ログイン画面へのリンクは ?redirect= があれば /login?redirect=…（招待を引き継ぐ）
  → POST /api/auth/email（isSignUp: true）
    → public.users の行を作る（ログインと同じ ensureUserProfile）
    → app_metadata.password_set_at を刻印（ADR-0028）
  → ?redirect=（getSafeRedirectPath で検証済み）があればそこへ、無ければ /onboarding にリダイレクト
```

#### 招待リンクからの参加・ログイン（F-AUTH-003 / F-AUTH-004、ADR-0064）

```
ブラウザ
  → /invite/[code]（Middleware の認証不要パス）
  → 招待コードでチームを取得: GET /api/teams/invite/[code]（service role。id・チーム名のみ。該当なし・期限切れ・形式不正は 404）
    （無効・期限切れ → エラー＋「すでにメンバーの方はこちらからログイン」→ /login。通信・サーバーのエラー → 再試行つきのエラー）
    ※ 未ログインで teams を読めるポリシー（teams_select_by_invite_code）は 20261005000001 で削除（ADR-0080）
  → 未ログイン
    → 最上部に「すでにメンバーの方はこちらからログイン」→ /login（redirect なし。ログイン後は
      /api/auth/* の判定どおり、チームに在籍していれば /home、承認待ちなら /pending）
    → 招待ページ内でログイン
      → メール/パスワード: 成功後に /invite/[code] を読み直し、下の所属状況の判定へ
      → LINE: /login?redirect=/invite/[code]
        → LIFF がログイン済みなら redirect で招待ページへ戻り、下の判定へ
        → LINE の認証画面を経由する場合も、戻り先を Cookie login_return_path で引き継ぎ、
          招待ページへ戻って下の判定へ（新規ユーザーも /onboarding ではなく招待ページ。ADR-0065）
  → ログイン済み: 本人の team_members 全行（RLS: team_members_select_own）を
    getInviteMembershipStatus（src/lib/utils/invite-membership.ts）で判定
    → member（このチームに在籍中）: router.replace("/home")
    → pending（is_active = false かつ left_at IS NULL）: 承認待ち画面（PendingApprovalNotice。
      申請中のチーム名と次回からのログイン方法の案内つき）
    → other_team（別チームに在籍中）: 「別のチームに所属中」画面
    → none（未参加。退団済みを含む）: 参加フォーム
      → POST /api/teams/join（service_role。本人の team_members 全行を在籍状態を問わず取得）
        → 招待先チームに在籍中 / 別チームに在籍中 / 招待先チームに申請中（承認待ち）: 409
        → 招待先チームの退団済みの行あり: rpc("rejoin_team_member")で行を再利用（ADR-0067）
          （permission_group = parent・is_admin = false・is_admin_manual = false〔チーム管理者の
            個別付与も引き継がない。20260928000002〕・役職由来の情報を NULL、
            joined_at / created_at = DB の now()、previous_left_at = 旧 left_at、left_at = NULL。
            0行 → 409。以降の選手登録で失敗したら再参加前の値に書き戻す。
            is_admin は書かず is_admin_manual を明示的に書き戻す〔is_admin はトリガが計算する〕）
        → それ以外: INSERT（23505 → 409。以降の選手登録で失敗したら行を削除）
        → 選手登録・user_children の upsert。playerIds はこの申請で紐づけた選手だけ
        → 承認不要: 参加完了画面（次回からのログイン方法の案内）→「ホームへ進む」で /home
        → 承認が必要: 承認待ち画面（同じ案内。承認前は「承認後は」と案内）
```

#### ログイン後の所属による振り分けと承認待ち画面（F-AUTH-003 / F-AUTH-004、ADR-0066）

```
判定（resolveMembershipDestination、src/lib/utils/invite-membership.ts。本人の team_members 全行）
  → 在籍中（is_active = true）の行が1つでもある: /home
  → 在籍中の行が無く、承認待ち（is_active = false かつ left_at IS NULL）の行がある: /pending
  → それ以外（行なし・退団済みの行だけ）: /onboarding

同じ判定を使う場所（Middleware は認証 Cookie の有無しか見ず、所属は判定しない）
  → ログイン API（/api/auth/line・/api/auth/email）: getLoginDestination（service_role）。
    取得失敗 → /home（下の (main) レイアウトのガードが振り分け直す）
  → (main) レイアウトのガード（useTeamMembershipGuard）: useCurrentTeam の在籍中のチームが0件のとき、
    本人の行（RLS: team_members_select_own）を取得し直し、承認待ちなら /pending、それ以外は /onboarding。
    取得失敗 → /onboarding（/onboarding で判定し直す）
  → /onboarding: 在籍中 → /home、承認待ち → /pending（window.location.replace）。
    確認が済むまでローディング、取得失敗 → チーム作成フォームを出さず再試行つきのエラー
    → チーム作成: POST /api/teams/create（Authorization: Bearer〔送信直前に getSession() で取得〕。
      service_role。resolveRequester でトークンのユーザーを作成者にする。トークンなし・無効 → 401、
      本文の userId が不一致 → 403。本人の team_members 全行を取得し、/home・/pending 判定なら 409。ADR-0118）
  → /pending（src/app/(auth)/pending/page.tsx。Middleware の認証不要パス）
    → セッション復元を最大3回（1秒間隔）試し、復元できなければ /login
    → 在籍中 → /home、承認待ちでない → /onboarding（window.location.replace）
    → 承認待ち: PendingApprovalNotice（申請中のチーム名〔teams_select_member で name を取得。
      失敗時はチーム名なし〕、次回からのログイン方法の案内）＋「承認状況を確認する」「ログアウト」
    → 取得失敗 → 再試行つきのエラー
```

#### ログイン設定（メール/パスワードの後設定、F-AUTH-008）

```
マイページ「ログイン設定」セクション（src/app/(main)/mypage/page.tsx）
  → PUT /api/auth/update-credentials
    Authorization: Bearer {Supabase JWT} で認証（userId はセッション由来に一本化）
    → レート制限: ユーザー単位・直近15分で5回まで
      （app_metadata.credential_attempts 方式、ADR-0028）
    → hasOwnPassword()（src/lib/utils/auth.ts）= true の場合は
      currentPassword による現在パスワード検証を必須化
    → admin.updateUserById で email / password を即時変更
      （email_confirm: true・確認メールなし、ADR-0026。片方のみの更新も可）
    → 判定フラグ（email_set_at / password_set_at）を app_metadata に刻印
    ※ public.users.email へは同期しない（RLS で保護者の個人メールが
      チーム全員に見えるため。auth 側を正とする、ADR-0029）
  ← 以後、メール/パスワードログインと LINE ログインを併用可能
```

### 3.2 データアクセスフロー

#### クライアントコンポーネント（通常のデータ取得）

```
クライアントコンポーネント（"use client"）
  → src/lib/supabase/client.ts（遅延初期化、ANON_KEY使用）
  → src/lib/supabase/queries/*.ts（クエリ関数）
  → Supabase PostgreSQL（RLSポリシー適用）
```

#### ログイン中の自分のデータ（ADR-0104）

```
ユーザー ID: getAuthUser()（src/lib/supabase/my-data.ts）
  → supabase.auth.getClaims()（JWT〔ES256〕の署名・有効期限をローカルで検証。JWKS はタブごとに 10 分キャッシュ）
  ※ /auth/v1/user へは問い合わせない。同時の呼び出しは 1 回にまとめる。
    getUser() はマイページのログイン設定（最新のメール・パスワードの設定状態）だけ
  ※ 表示だけなら useAuthUser（getSession。ADR-0096）

自分の所属・プロフィール・子供: getMyContext(userId)（2026-10-20 第28弾、ADR-0108）
  → supabase.rpc("get_my_context")（20261020000003。SECURITY INVOKER）を 1 回:
      user_id（auth.uid()。キーのユーザーと違えば使わない）/ memberships（在籍中の team_members の id・役割・
      チーム管理者 ＋ teams 全列）/ profile（users 全列）/ children（user_children ＋ players 全列 ＋ チーム名）
      ※ 並び順は以前の REST と同じく指定しない
  → createSessionCache（src/lib/supabase/session-cache.ts。キー = ユーザー ID、30 分）で 1 つだけ持ち、
    getMyMemberships / getMyMembershipInTeam / getMyProfile / getMyChildLinks はここから取り出す
    （起動時はストア・ヘッダーの表示名・各ページの子供の取得が同じ 1 回にまとまる）

所属チーム（team_members）: useCurrentTeam → current-team-store（ADR-0097）
  → fetchMemberships = getMyMemberships(userId, { fresh })。起動時の最初の取得は fresh: false（共有の結果を使う）、
    取得済みのユーザーの取り直し・所属が空だったときの再試行は fresh: true（キャッシュを捨てて問い合わせる）
  → ログイン中は 1 回の取得結果を使い回す（30 分たってからの mount で裏で取り直し）
  → 参加・退団・役割変更・チーム設定の変更のあと refreshCurrentTeam()
  → 選手詳細・マイ選手カード・getMyPlayerTaskAccess の「その選手のチームでの自分の役割」は getMyMembershipInTeam
    （以前は team_members に問い合わせ直していた）

自分の子供（user_children + players(*) + チーム名、全チーム分）: getMyChildLinks
自分のプロフィール（users）: getMyProfile（行がなければ以前の .single() と同じ PGRST116）
  → 変更のあと invalidateMyChildren() / invalidateMyProfile()（どちらも getMyContext のキャッシュをまとめて捨てる）
    （子供の追加・編集、callApi の /api/teams/players*、updatePlayer・写真の登録、チームへの参加 /
      プロフィール・通知設定・LINE 連携の保存、/api/teams/members/display-name、チームへの参加。
      invalidateMyProfile はヘッダーの表示名を取り直すイベント my-profile:updated も送る）
  → ログアウト・別ユーザーでのログイン（onAuthStateChange）ですべて破棄

未読件数（ヘッダーのベル・連絡タブ）: (main) レイアウトの useUnreadCounts → getUnreadCounts（src/lib/supabase/queries/unread-counts.ts。ADR-0113）
  → Postgres 関数 get_unread_counts(p_team_id)（SECURITY INVOKER、1 リクエスト）が {notifications, posts} を返す
    notifications: 自分の is_read = false の通知（チームを問わない）
    posts: 今のチームの連絡のうち、自分の post_read_status がないもの（以前の左結合の HEAD と同じ数え方）
  取得するとき: ページの読み込み、アプリに戻ったとき、自分が既読にした直後（notifications:updated / posts:read-updated。
    1 回の既読で 1 回）、タブが表示されている間の 60 秒ごと（startVisibilityAwarePolling。非表示の間は止める）
  ※ チームの読み込みが終わってから取得する（チームが決まる前後で 2 回取得しない）。後から始めた取得の結果だけを使う
  ※ 2026-10-26〜11-02 は Supabase Realtime で取り直していたが、Realtime のテナントの起動・停止と起動中の checkpoint で
    ログがかえって増えたためやめた（Realtime はほかの機能でも使っていない。WebSocket の接続はしない）
  → UnreadPostCountContext でホームも連絡の件数を使う
```

#### API Route（サーバーサイド処理）

```
クライアント → Next.js API Route (src/app/api/...)
  → src/lib/supabase/server.ts（SERVICE_ROLE_KEY使用、RLSバイパス）
  → Supabase PostgreSQL
```

#### private バケット画像の署名URL解決（ADR-0021）

```
クライアントコンポーネント（画像表示箇所）
  → useSignedImageUrl(url) / useSignedImageUrls(urls)（src/hooks/useSignedImageUrl.ts）
    → parseStorageUrl: DB 保存の public URL 形式文字列を {bucket, path} にパース
      （対象は albums / avatars / scorebooks / receipts の4バケットのみ。
        対象外バケット（post-images / team-assets）・外部URLは同期的にパススルー）
    → 同じ描画で発生した要求を次のタスクまで集める（src/lib/supabase/signed-url-batch.ts、ADR-0099）
      ※ 行ごとのコンポーネント（参加者リストの PlayerAvatar など）でも人数分の問い合わせにならない
    → 署名URLのキャッシュ（src/lib/supabase/signed-url-cache.ts、ADR-0103）
      ※ 保存済み URL（バケット + パス + ?t=）をキーに、有効期限まで 10 分以上残っていれば同じ URL を返す
        （avatars は API が返した reuseForMs〔共有の署名URLを作り直す 2 時間前まで〕の間）
        （ファイルがない URL も覚える。ログアウト・ユーザー切り替えで消す）
    → signStoredImageUrls（キャッシュにない分だけ）
      → avatars: signAvatarUrlsViaApi → POST /api/storage/avatar-urls（2026-10-20 第27弾、ADR-0107）
          → getClaims で本人確認（署名と有効期限。無効は 401）（2026-10-26 第31弾、ADR-0111）
          → get_avatar_signed_urls(検証済みの sub, パス)（service_role だけが実行可。SECURITY INVOKER）
              storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）を満たすパスの行だけ返る
          → 行がない（見てはいけない）→ 「ない」（URL は返さない）/ 保存済みで残り 2 時間超・版〔?t=〕が同じか新しい → そのまま /
            保存済みの行がない・残りが少ない・求められた版の方が新しい（写真の差し替え）
              → getUser でセッションが今も有効か確認（ログアウト済みは 401）
              → service_role の createSignedUrls（1 日）→ avatar_signed_urls にパスごとに 1 回の upsert
            （ファイルがないものは 1 時間覚える。行はパスごとに 1 つなので削除は要らない）
          ← { signed: { 保存済み URL: { url, reuseForMs } }, missing: { 保存済み URL: reuseForMs } }
          ※ 同じ写真には全員に同じ URL → 画像最適化（minimumCacheTTL 1 日）・ブラウザのキャッシュが利用者をまたいで効く
      → albums / scorebooks / receipts: signImageUrls（src/lib/supabase/storage.ts）
        → Supabase Storage createSignedUrls（バケットごとにバッチ署名、有効期限3600秒）
          ※ 署名はクライアントの anon key + セッションで実行され、
            storage.objects の SELECT RLS（在籍チームメンバーのみ）が適用される
    → タブが表示されている間は 5 分ごとに再解決（キャッシュが使えれば通信なし。残り 10 分を切ると新しい URL）。
      タブ復帰時（visibilitychange）にも経過時間を確認して再解決（再解決中は直前の署名URLを表示し続ける）
  ← DB の URL カラム（album_photos.photo_url / players.card_photo_url /
    game_scorebook_images.image_url 等）は public URL 形式の文字列を
    「バケット+パスの識別子」として保存し続ける（DB 移行なし）
```

#### avatars の写真の一覧用サムネイル（ADR-0095）

```
アップロード（uploadPlayerPhoto / uploadPlayerCardImage、src/lib/supabase/storage.ts）
  → 元の写真を avatars/{teamId}/{ファイル名} に保存（upsert、Cache-Control 1年）
  → uploadAvatarThumbnail: canvas で長辺 320px に縮小 → WebP 0.8（書き出せなければ JPEG 0.8）
    → avatars/{teamId}/{ファイル名}-thumb.webp に保存（upsert、Cache-Control 1年）
    ※ 失敗しても例外にしない（古いサムネイルの削除を試みる）
  → players の URL 列（?t=登録時刻 付き）を更新

一覧の表示（メンバー画面・PlayerAvatar・PlayerCard の compact）
  → useAvatarImageUrls(urls)（src/hooks/useAvatarImageUrls.ts）
    → getAvatarThumbnailUrl で元の URL からサムネイルの URL を決め、両方を useSignedImageUrls で一括署名
      （画面全体で /api/storage/avatar-urls 1回〔2026-10-19 まではブラウザの createSignedUrls 1回〕。存在しないサムネイルは「ない」としてマップに入らない
        → 画像を読み込んで失敗させる前に「サムネイルなし」と分かる）
  → AvatarThumbnail（ADR-0099）
    → サムネイルあり: <img decoding="async" width height>（next/image を通さない）
      src は avatarThumbnailCache（src/lib/utils/image-object-url-cache.ts、ADR-0114）の blob URL
        キー = thumbnailKey（バケット＋パス＋?t=。署名URLが作り直されても同じ、写真を差し替えると変わる）
        ない → 透明な画像を出して fetch（CORS・クッキーなし）で 1 回だけ取得（eager 以外は画面に近づいてから）
        取得に失敗 → 今までどおり署名URLをそのまま src に
        上限 300 枚（古いものから revokeObjectURL）。ログアウト・別ユーザーでのログインで全部解放
    → サムネイルなし・読み込みエラー: 元の写真を next/image（画像最適化で表示サイズに縮小。1枚 1〜2KB）
    → 一覧の先頭 AVATAR_EAGER_COUNT（12）人は loading="eager"、それ以降は loading="lazy"
選手詳細ページの写真・拡大表示・選手カードは元の写真（next/image / data URL）のまま
既存写真のサムネイル: scripts/generate-avatar-thumbnails.mjs（service_role、sharp で同じ規則）
```

#### マイ選手カードの写真・画像化・共有（F-KIDS-001、ADR-0074）

```
カード写真の設定（その子の保護者・管理者のみボタンを表示）
  → ファイル選択（input はすぐ value をリセット）→ ACCEPTED_TYPES（JPEG / PNG / HEIC / HEIF）を確認
  → JPEG / PNG: ImageCropper（src/components/ui/image-cropper.tsx、aspectRatio = 2/3。アイコン画像と共用）
      確定 → 選んだ範囲を元画像の実寸で切り出した File（入力が PNG なら PNG、それ以外は JPEG 0.9）
      キャンセル → 何もしない（Storage も DB も変わらない）
    HEIC/HEIF: 切り抜き画面を出さずにそのまま次へ（PlayerPhotoUpload と同じ扱い。カードの枠は object-cover で中央を表示）
  → uploadPlayerCardImage(file, teamId, playerId)（src/lib/supabase/storage.ts）
    → <img> でデコード（HEIC/HEIF も含め必ず canvas を通す。デコード不可は日本語エラー）
    → computeCardImageSize: 縦横比を保って長辺 1200px まで縮小（拡大しない）
    → 白で塗った canvas に描いて toBlob("image/jpeg", 0.85) → EXIF は残らない（PNG の透明部分は白）
    → storage.from("avatars").upload("{teamId}/{playerId}-card.jpg", upsert)
      （avatars の INSERT / UPDATE ポリシー: パス先頭の teamId に在籍中のメンバー）
    → players.update({ card_image_url: public URL 形式 + ?t=キャッシュバスト })
      （players UPDATE ポリシー: 管理者・監督・コーチ・副会長、または紐づく保護者）

カードの表示
  → 幅: min(100%, 384px, max(184px, (--card-max-h − 写真以外の高さ 167px) / 1.5 + 22px))
      --card-max-h はページが指定（lg 未満: 100dvh − ヘッダー 108 − 下部タブ 65 − 見出し 49 − 余白 24、
      lg 以上: 100dvh − 見出し 49 − 余白 24。dvh 非対応なら @supports で 100vh 版のまま）。
      写真以外の高さは名前・測定結果を固定行数にして一定にしている。幅は Tailwind の任意値クラスで指定
  → fetchImageAsDataUrl: card_image_url → 署名URL → fetch（15 秒で打ち切り）→ data URL
  → <TradingPlayerCard>（素の <img src=data URL>。next/image の最適化は通さない）
  → 測定結果: getPlayerMeasurements / getPlayerFitnessRecords
    → buildPlayerCardMeasurements（項目ごとに最新の値がある記録。値がなければ「-」）

ダウンロード / LINE共有（その子の保護者・管理者のみボタンを表示）
  → renderCardToPngBlob（src/lib/utils/player-card-export.ts）
    → <img> の decode 完了と document.fonts.ready を待つ
    → html-to-image の toBlob（pixelRatio は表示幅から計算して出力幅 768px 以上〔下限 2・上限 6〕、skipFonts、style.margin = 0）
      ※ data URL の画像は再取得されないため、署名URLの期限切れ・クロスオリジンの影響を受けない
      ※ Safari の初回の取りこぼし対策で 1 回目の結果は捨てて 2 回目を使う
  → ダウンロード: <a download="{選手名}_選手カード.png">
  → 共有: navigator.canShare({ files }) なら navigator.share({ files })（AbortError はキャンセル扱い）
      NotAllowedError（タップの有効時間切れ）は作った画像を保持して再タップで共有、
      再タップでも開けなければダウンロード
    非対応ならダウンロードして「画像を保存しました。LINE で送ってください」
```

#### 選手の課題の閲覧・登録・クリア・編集・削除（F-STAT-006、ADR-0075 / ADR-0076）

```
成長ダッシュボード /players/[playerId]
  → getPlayer → getMyPlayerTaskAccess(user, player, player.team_id)
      （選手のチームでの在籍中の役割 + user_children の紐づけ。失敗したら課題の表示自体を出さない）
  → useSiteAdmin（public.is_site_admin() の RPC。失敗したら false）
  → 監督・コーチ・在籍中のサイト管理者（canManagePlayerTasks。usePermission の第3引数に isSiteAdmin）
    またはその選手の保護者なら
      getOpenPlayerTasks（未クリア・新しい順・コメント件数）
      → ヘッダーの「課題」ボタン（件数バッジ）と「取り組み中の課題」セクション
      （取得失敗はセクション内のエラー表示だけ。取得中はスケルトン）

課題画面 /players/[playerId]/tasks
  → 同じ判定（サイト管理者の判定が終わるまでは権限なしとしない）。閲覧権限がなければ「権限がありません」
  → getPlayerTasks（全課題 + 登録者・クリア者・コメント〔古い順〕）
      役割ラベルは team_members（在籍中）を user_id で引き当て、getRoleLabel で表示
  → 「取り組み中」「クリア済み」のタブ。#task-<id> なら該当タブに切り替えてスクロール
  → 監督・コーチ・サイト管理者: createPlayerTask / addPlayerTaskComment / clearPlayerTask（確認ダイアログ）
  → 登録者本人: updatePlayerTask（未クリアのみ。本文をその場の入力欄で編集、同時に1件）
              / deletePlayerTask（クリア済みも可。確認ダイアログ。コメントは CASCADE）
      → 成功したら getPlayerTasks で読み込み直す（編集中の課題がクリア済み・削除済みなら編集を閉じる）
```

#### 課題の本文・コメントのリンクの開き方（F-STAT-006、ADR-0110）

```
task-card.tsx → LinkifiedText（splitTextWithUrls で URL を <a target="_blank"> に）
  → URL があり LINE の UA なら（マウント時）
      import("@/lib/line/liff") → isLiffInitialized() が false なら initializeLiff()
      （Promise はモジュールで共有して 1 回だけ。失敗は無視）
  → クリック時
      LINE の UA: isInLiffBrowser() かつ openExternalUrl(href)〔liff.openWindow external〕なら終わり
                  開けなければ location.href = withOpenExternalBrowser(href)〔?openExternalBrowser=1〕
      Android の YouTube: location.href = buildAndroidYouTubeIntentUrl(href)
      それ以外: 通常の遷移（新しいタブ）
```

#### メンバー画面の選手カードの課題の件数（F-STAT-006、ADR-0092）

```
メンバー画面 /members（選手タブ）
  → getPlayers / getActiveMembers（一覧本体）
  → 別の useEffect で getOpenTaskCountsByTeam(teamId)（役割による出し分けなし。在籍中のメンバー全員）
      → supabase.rpc("get_open_player_task_counts", { p_team_id })
          SECURITY DEFINER。cleared_at IS NULL の課題を player_id ごとに数える。
          呼び出した人がそのチームの在籍中メンバーでなければ 0 行。件数と選手 ID 以外は返さない
      → toOpenTaskCountMap（src/lib/utils/player-task-status.ts。型ガードで検証して Map<player_id, 件数>）
  → 成功: 各選手カードの名前の右に OpenTaskCountBadge「課題 N」（Map にない選手は「課題 0」）
  → 失敗（関数が未作成の PGRST202・形式違いなど）: バッジを出さない（一覧の他の表示はそのまま）
```

- 課題の中身（本文・コメント・登録者）は引き続き `player_tasks` の RLS で、監督・コーチ・サイト管理者とその選手の保護者だけが読める。件数だけを関数で全メンバーに見せる
- 「取り組み中」の条件（`cleared_at IS NULL`）は、件数は DB 関数、課題画面のタブは `isOpenPlayerTask`、選手ダッシュボードは `getOpenPlayerTasks` の `.is("cleared_at", null)` にある。変えるときは全部合わせる

- 書き込みはすべてクライアントから RLS 越しに行う（API Route は使わない）。登録者・投稿者・クリア者はログイン中のユーザーで、RLS が `auth.uid()` と一致することを要求する
- 日時（`created_at` / `cleared_at` / `updated_at`）はトリガで DB の `now()` に上書きされるため、クライアントの時刻は表示に影響しない。`updated_at` は本文を変えたときだけ入り、画面は「（編集済み）」を出す
- 編集・削除も `.select("id")` で結果を受け取り、0 行（クリア済み・削除済み・権限なし）ならエラーにする。登録者本人以外による本文の変更はトリガで 42501 になる
- クリアは `.is("cleared_at", null)` 付きの UPDATE で、0 行（別の人が先にクリアした等）ならエラーにする。クリア済みの課題へのコメントは RLS で 42501 になり、「すでにクリア済みか、追加する権限がありません」と表示する

#### 成長ダッシュボードの測定結果カード（F-STAT-005、ADR-0077）

```
成長ダッシュボード /players/[playerId]
  → getPlayerMeasurements / getPlayerFitnessRecords（RLS の範囲のまま。他の表示と別に取得し、失敗はカード内のエラー表示だけ）
  → pickLatestRecord（測定日 → 登録日時 → id の順で最新の1件）
  → 身体測定カード: 身長・体重
  → 体力測定カード: player.sex が登録済みなら getFitnessRadarData（7種目〔ソフトボール投げは 2026-10-06 追加、軸ラベルは「ソフト投げ」〕、記録のない種目は軸から外す）
      得点を出せる種目が3つ以上なら StatsRadarChart（maxValue 10、outerRadius 54%）＋ getFitnessScoreRows（記録・得点。立ち幅跳びの次にソフトボール投げ、遠投は最後に記録のみ。ADR-0088）
      性別が未登録なら記録だけ＋性別の登録の案内
```

#### 連絡投稿の作成・編集・削除と画像添付（F-COM-001）

```
連絡作成/編集画面（src/app/(main)/posts/create・[postId]/edit）
  → 画像添付: stripExif（src/lib/utils/image-resize.ts）で EXIF/GPS 除去 + リサイズ
    （変換された場合は JPEG として contentType: image/jpeg でアップロード。
      HEIC/HEIF は変換不可のため元ファイルのまま）
    → supabase.storage.from("post-images").upload("posts/{teamId}/{timestamp}_{random}.{ext}")
      → storage.objects の INSERT ポリシー（20260831000002）:
        在籍中（is_active = TRUE）かつ posts_insert と同一ロール集合
  → createPost / updatePost（src/lib/supabase/queries/posts.ts、RLS 適用）
  → 作成時のみ（いずれも画面から非同期・失敗許容で呼ぶ。DB のトリガーはない）:
    → sendNotification（src/lib/notifications/send.ts）→ POST /api/notifications/line
      → LINE グループ通知（team_line_config が有効なとき。本文は「[連絡] {meta.author_name}さんから:」）
      → notifications テーブルに在籍メンバー全員分を INSERT（アプリ内通知。題名「新しい投稿: {題名}」、投稿者名なし）
    → sendPushNotification（src/lib/notifications/push.ts）→ POST /api/push/send
      → Web Push（題名「{チーム名}: 📝 新しい連絡」・本文は連絡の題名、投稿者名なし。送信者本人には送らない）
  → 編集時は Web Push（「📝 連絡が更新されました」）のみ
  → 投稿・編集のあとに LINE 共有ダイアログ（formatPostShareText、【連絡】・投稿者／更新者）

カテゴリ「アプリ」（category = 'app'、2026-10-07 第15弾、ADR-0101）
  → カテゴリの定義・選択肢・投稿者名は src/lib/utils/post-category.ts に集約
    （POST_CATEGORIES / getSelectablePostCategories / getPostAuthorName / isAppPost）
  → 選べるのはチーム管理者（team_members.is_admin）だけ（編集中の投稿がすでに「アプリ」なら今のカテゴリとして出す）
  → posts.author_id は実際の投稿者のまま。一覧・詳細・ホーム・LINE 通知（meta.author_name）・LINE 共有の本文では
    個人名の代わりに「アプリ」、アイコンはアプリのロゴ（/icons/icon-192x192.png）。
    getPosts / getLatestPosts / getPost はアプリからの連絡の投稿者の users を引かない（users = null）
  → 編集・削除の権限（canManagePostRole・RLS）、コメント・いいねは変えない

投稿詳細（src/app/(main)/posts/[postId]）/ 投稿一覧の「…」メニュー
  → 表示判定: canManagePostRole（src/lib/utils/roles.ts）
    = 投稿者本人 or director or is_admin（RLS の posts_update / posts_delete と同一条件）
  → deletePost(postId, imageUrls)
    → posts の DELETE（.select("id") で削除行数を検証し、0行なら例外）
      ※ コメント・リアクション・既読は ON DELETE CASCADE で削除
    → 行削除の成功後に post-images から添付画像をベストエフォート削除
      （公開URL文字列から post-images のパスを逆算。post-images 以外のURL・
        形式外のURLは削除対象から除外。削除失敗は投稿削除の失敗としない、ADR-0038）

作成ボタンの表示判定
  → usePermission.canPostAnnouncements → canPostRole（src/lib/utils/roles.ts）
    = director / vice_president / coach / publicity / is_admin（posts_insert と同一集合）
```

#### 管理者による選手登録・管理、保護者-選手紐づけの双方向管理（F-AUTH-005 / F-AUTH-009）

```
設定→メンバー管理「選手一覧」（src/app/(main)/settings/members/page.tsx、
director / is_admin のみ表示: usePermission.canManagePlayers）
  → POST / PUT / DELETE /api/teams/players（選手の登録・更新・退団）
  → POST / PATCH / DELETE /api/teams/players/guardians（保護者紐づけの
    追加・続柄変更・解除。src/components/features/members/guardian-links.tsx
    の PlayerGuardianLinks〔選手側〕/ MemberChildLinks〔保護者側〕から双方向に操作）
    Authorization: Bearer {Supabase JWT} で認証（src/lib/supabase/api-client.ts
    の callApi() が Bearer 付与・エラーハンドリングを共通化）
    → requireTeamAdmin（src/lib/supabase/api-auth.ts）:
      対象チームに在籍（is_active = TRUE）する director または is_admin を検証。
      認可根拠は Authorization ヘッダのトークンのみ（body の userId は信用しない）
    → 入力値検証: 名前必須（50文字以内）・背番号 0〜99・学年 1〜6・
      ポジション等はホワイトリスト（src/lib/utils/player-options.ts）。
      ポジションは normalizePosition() で漢字表記に正規化
      （/api/teams/join・/api/users/children の書き込み経路でも同様に正規化）
    → 保護者紐づけはチーム整合性を検証（選手が同チーム・保護者が同チームの
      在籍メンバー）したうえで service_role で user_children を追加・更新・解除。
      POST は insert 専用（在籍中の選手のみ、一意制約違反は409）、PATCH は
      既存行の続柄のみ更新（新規作成はしない、行が無ければ404）、DELETE は
      退団済み選手の紐づけも対象。続柄変更に POST（upsert）を流用すると、他の
      管理者が直前に解除した紐づけを裏で復活させてしまうため動詞で分離した（ADR-0033）
    → 退団（DELETE /api/teams/players）は players.is_active = false のソフト削除
      （成績・記録データは保持。個人情報の匿名化は未実装の残課題、ADR-0030）。
      退団済み選手に残る紐づけは選手一覧の読み取り専用サブセクションで可視化し、
      解除のみ本UIから行える（自動失効はしない、残課題）

既存選手一覧（GET /api/teams/players）
  → 認可: 在籍メンバーの Bearer トークン、または有効な招待コード
    （findTeamByValidInviteCode でコード一致 + 有効期限を検証）
  → 保護者の実名は在籍メンバーにのみ返却。招待コード提示者（未ログインの
    招待参加フロー）には続柄のみ返却（個人情報の露出最小化）
  → is_active でフィルタせず在籍・退団を問わず返却し、画面側
    （getPlayerLinkState、guardian-links.tsx）で active / pending / retired
    の三値に分類。players.is_active = false は「退団済み」と「承認制チームの
    承認待ちで新規作成された選手」の二義を持つため、承認待ちメンバー
    （team_members.is_active = false AND left_at IS NULL）に紐づく選手を
    pending として区別し、紐づけ操作を不可にする（ADR-0034）
```

#### メンバーの承認・拒否・退会（F-AUTH-003 / F-AUTH-006 / F-AUTH-007）

```
設定→メンバー管理（src/app/(main)/settings/members/page.tsx）

同チームメンバーの閲覧（getPendingMembers / getTeamMembers）
  → team_members_select_same_team RLS: get_my_team_ids()（SECURITY DEFINER 関数、
    ADR-0031）で自分の在籍チームID配列を非再帰的に取得し team_id = ANY (...) で判定
    （旧定義は自テーブルを自己参照するサブクエリで 42P17 になり本番未適用のまま
      放置されており、team_members_select_own〔自分の行のみ〕しか効いていなかった
      → メンバー一覧・承認待ち一覧・countAdmins が「自分自身」しか返さなかった不具合の原因）
  → 承認待ち = is_active = false AND left_at IS NULL、退団済み = left_at あり
    （left_at 追加前は両者を区別できず、退団者が承認待ち一覧に混入し得た）

承認（POST /api/teams/members/approve）/ 拒否（POST /api/teams/members/reject）
  Authorization: Bearer {Supabase JWT} で認証
  → requireMemberManager（src/lib/supabase/api-auth.ts）:
    対象チームに在籍する director / president / vice_president または is_admin を検証
    （仕様書 2.2 権限マトリクス「メンバー招待・ロール変更」に一致。
      canManageMembersRole〔src/lib/utils/roles.ts〕で UI・API・RLS を単一ソース化）
  → 承認: team_members.is_active を true に更新し、申請時に新規作成された選手
    （players.is_active = false かつ申請日時以降作成）も有効化する
  → 拒否: claim-first（先に申請行を削除して確保）で申請者本人の user_children
    紐づけのみ削除し、その申請で新規作成された選手のみ物理削除する。
    既存選手・他の保護者に紐づく選手・記録のある選手（player_has_records()、
    service_role 専用関数、ADR-0032）は温存し、顔写真（avatars）も選手削除時のみ
    合わせて削除する。件数（keptPlayers/failedPlayers/orphanedPlayers等）を
    レスポンスで返し、UI は要フォロー事項を分けて表示する
    → 再参加の申請（previous_left_at あり）の拒否は、行を削除せず
      left_at = previous_left_at・previous_left_at = NULL に書き戻して退団済みに戻す
      （claim の条件に previous_left_at の値を含める。ADR-0067）
    → user_children の洗い出し・削除は、created_at が申請日時（claim した
      team_members.created_at）以降の行に限定する（再参加では申請前からの紐づけが残るため）

退会（POST /api/teams/leave）
  Authorization: Bearer {Supabase JWT} で認証
  → resolveRequester で本人を解決し、body の userId は本人と不一致なら拒否
    （旧実装は body の userId を無認証で信用しており、任意の他人を退会させられた）
  → 最後のチーム管理者は退会不可（API の事前チェック。DB トリガ guard_last_admin_team_members でも拒否）。
    team_members.is_active = false + left_at を設定

ロール変更・チーム管理者の個別付与の変更（updateMemberRole / updateMemberAdminManual、ADR-0069）
  → 役員（director / president / vice_president）はチーム管理者に自動付与。画面は
    「管理者（役員のため自動）」と表示し解除操作を出さない（isOfficerRole〔roles.ts〕）
  → 役員以外は「管理者設定 / 管理者解除」で is_admin_manual を切り替える（is_admin は直接更新しない）
  → RLS（team_members_update_site_admin / update_admin_vp）に一致しない更新は
    0行のまま成功扱いにせず、更新行数を検証して fail-loud にする
  → 管理職（非 is_admin）は is_admin = true の行を変更できず、自分や他人を
    チーム管理者に昇格させられない（RLS の WITH CHECK で is_admin = false を強制。
    is_admin_manual = true にするとトリガで is_admin が true に再計算されるため拒否される）
  → チーム管理者が0人になる UPDATE は DB トリガが P0001 で拒否し、
    updateMemberRole / updateMemberAdminManual / deactivateMember は P0001 を
    new Error(error.message) にして文言を画面に出す（個別解除・退会は countAdmins で事前にも確認）
```

#### `team_members` の状態と遷移（ADR-0032 / ADR-0067）

```
状態（UNIQUE(team_id, user_id) のため、1人1チームにつき行は1つ）
  在籍中   : is_active = true                       （left_at は常に NULL）
  承認待ち : is_active = false かつ left_at IS NULL （previous_left_at あり = 再参加の申請）
  退団済み : is_active = false かつ left_at あり

遷移
  （行なし）→ 在籍中 / 承認待ち : POST /api/teams/join の INSERT（require_approval で決める）
  承認待ち → 在籍中              : POST /api/teams/members/approve
  承認待ち（新規）→（行なし）    : POST /api/teams/members/reject（物理削除）
  承認待ち（再参加）→ 退団済み   : POST /api/teams/members/reject（left_at = previous_left_at）
  在籍中 → 退団済み              : POST /api/teams/leave・メンバー管理の退団（left_at をトリガが設定）
  退団済み → 在籍中 / 承認待ち   : POST /api/teams/join の rpc("rejoin_team_member")（service_role 専用）
  承認待ち（再参加）→ 退団済み   : 上の再参加の途中失敗時の巻き戻し（/api/teams/join）

left_at 正規化トリガ（team_members_normalize_left_at、BEFORE UPDATE）
  → is_active = true: left_at = NULL
  → 在籍中 → 非在籍: left_at = LEAST(COALESCE(指定値, now()), now())
  → 非在籍どうし かつ current_user = 'service_role': 指定値のまま（未来時刻は now() に丸める）
  → 非在籍どうし（authenticated 等）: 退団済みの left_at は NULL に戻せない、
    承認待ちの行に left_at は付けない（偽装防止。ADR-0032）

is_admin の自動計算トリガ（sync_is_admin_team_members、BEFORE INSERT / UPDATE、ADR-0069）
  → is_admin = is_active AND (is_officer_role(permission_group) OR is_admin_manual)
    （承認待ち・退団済みの行は常に false。承認・再入団で再計算される）
  → 互換: is_admin = true で INSERT された役員以外（チーム作成者）は is_admin_manual = true、
    is_admin_manual を触らずに is_admin だけを UPDATE した場合は is_admin_manual に読み替える

最後のチーム管理者の保護トリガ（guard_last_admin_team_members、AFTER UPDATE、SECURITY DEFINER、ADR-0069）
  → 在籍中のチーム管理者が外れる UPDATE（役割変更・個別解除・退会）で、そのチームの
    在籍中のチーム管理者が0人になる場合は P0001 で拒否（DELETE は対象外）
```

#### CRON ジョブ

```
Vercel Cron（vercel.json の crons で登録、GET で起動）
  → GET /api/cron/weekly-ranking（毎週月曜 9:00 UTC）
      直近7日間の試合成績からチームごとに指標別上位3名を算出
      （打率・OPS の足切りはランキング画面と同じ MIN_AT_BATS〔src/lib/utils/ranking-stats.ts〕）
      → ranking_config.hidden_metrics の非表示指標を除外
      → LINEグループ + アプリ内通知（個人の ranking 通知設定でフィルタ）
  → GET /api/cron/monthly-review（毎月1日 9:00 UTC）
      月次ふりかえりデータ自動生成
  共通:
  → Authorization: Bearer {CRON_SECRET} 検証
    （CRON_SECRET 未設定時は fail-closed で拒否、ADR-0018）
  → サーバーサイド Supabase クライアント
```

#### 練習試合承認時のカレンダー自動登録（F-INTER-004）

```
承認側クライアント（updateMatchRequestStatus で accepted に更新後）
  → POST /api/inter-team/calendar
    Authorization: Bearer {Supabase JWT} で認証
    → match_requests が accepted であることを検証
    → 呼び出し元が承認側チームのアクティブメンバーかつ
      RLS（match_requests_update）と同一の権限グループ
      （director / vice_president / coach または is_admin）であることを検証
    → 確定日程（is_selected の候補日、なければ最初の候補日）を取得
    → 冪等性ガード: 同一チーム・同一日・同一タイトルの practice_game
      既存イベントがあればスキップ（承認二度押し・リトライ対策）
    → 両チームの events に practice_game イベントを作成
      （相手チーム分は RLS を越えるため service_role で作成）
  ← 失敗しても承認処理自体は成立（フェイルセーフ。呼び出し側は res.ok でログ記録のみ）
```

#### スコアブックAI解析（F-SCR-002）

```
クライアント（director/coach のみ）
  → POST /api/scorebook/analyze
    Bearer トークン（Supabase JWT）で認証
    → 入力: { gameId, teamId, imageUrls（最大20枚） }
    → UUID バリデーション
    → Supabase Auth でトークン検証
    → レート制限チェック（10回/時間/ユーザー、インメモリ）
    → team_members で permission_group 検証（director/coach のみ許可）
    → SSRF対策: imageUrls をホスト名・scorebooks バケット・teamId で検証
    → Supabase Storage で署名付きURL生成（有効期間300秒）
    → fetchImageAsBase64 で並列 base64 変換
    → Gemini API（gemini-2.5-flash）へ送信
      - responseMimeType: application/json
      - responseSchema で構造化JSON強制
      - temperature: 0.1（安定性重視）
    → ScorebookAnalysisResult に JSON.parse
    → { success, result, players } を返却
  ← クライアント: 結果プレビュー表示 → 手動修正 → 確定で player_game_stats に保存
```

#### リアルタイムスコアブック入力（F-SCR-004）

自チームの攻撃（先攻=表 / 後攻=裏、`isTeamBatting(half, isHome)` で判定）は打席ごとにプレー記録を積み、相手チームの攻撃は得点の増減のみを `games` 行に書く非対称な構成。相手の半イニングはプレー記録に残らないため、`games.inning_scores` / `score_team` / `score_opponent` が「ライブ中の得点表」兼「再開時の復元元」になる（ADR-0043）。

```
クライアント（director / coach / is_admin、在籍中のみ、/games/[gameId]/live）
  ├─ 初期ロード: 権限ゲート → games.status で分岐
  │    completed / cancelled / スタメン未登録 → 案内パネル（BlockedPanel）を出して開始しない
  │    得点が登録済みの scheduled  → 確認パネル（得点欄の初期化に同意した場合のみ開始）
  │    scheduled                  → updateGame で status = in_progress + 得点欄を初期化
  │    in_progress                → rebuildStateFromPlays で復元（下記）
  │
  ├─ 自チームの攻撃
  │  → src/lib/scorebook/game-engine.ts（純粋関数・React非依存）
  │    → createInitialState / recordPitch / recordAtBatResult / recordStolenBases
  │    → recordPitchAdvances（暴投 wild_pitch・捕逸 passed_ball による進塁。走者1人1行・先の塁から順に、打席継続中。ADR-0086）
  │    → recordPickoff（牽制死 picked_off。走者を除きアウト +1、守備経過は任意、打席継続中）
  │    → recordPickoffErrorAdvances（牽制悪送球 pickoff_error。走者1人1行・アウトなし、守備経過〔E 付き〕必須。ADR-0087）
  │    → recordSubstitution / advanceInning / undoLastPlay / isGameOver
       ※ recordSubstitution は入った選手を退いた選手の直後に同じ打順で挿入する（出場中の並びの位置が打順。2026-10-04 第5弾、ADR-0079）
       ※ undoLastPlay は本盗・暴投・捕逸・牽制悪送球の生還を走者の生還から1点戻し、相手打席の取消では自チームの得点を変えない
  │  → src/lib/supabase/queries/scorebook-live.ts
  │    → savePlayByPlay:   game_play_by_play へプレー記録
  │    → saveSubstitution: game_substitutions へ交代記録（列名は Row 型でマッピング、ADR-0044）
  │    → deletePlayByPlay: Undo（3アウト目の取り消しは攻守交代前の半イニングへ戻す）
  │
  └─ 相手チームの攻撃（打席入力の代わりに得点の +/− と「攻守交代」）
     → recordOpponentRun / advanceInning（最終回は isGameOver 判定 → 確認ダイアログ）
     → recordOpponentRunnerPlay（相手走者の盗塁・盗塁阻止・暴投・捕逸・牽制死・牽制悪送球を塁と結果だけで記録。is_opponent_play、
       盗塁阻止・牽制死はアウト +1、牽制死の守備経過は刺殺・補殺に反映。ADR-0086。
       牽制悪送球は守備経過〔E 付き〕必須で E の野手に失策、失点は自責点に含めない。ADR-0087）
     → recordOpponentAtBat の「エラー」も守備経過〔E 付き。スキップ可〕を入力でき、E の野手に失策（ADR-0087）
     → toInningScoreTable（累積スナップショットの差分。先攻・後攻に依存しない）
     → updateGame: games.inning_scores / score_team / score_opponent を都度保存

カウントの保存（実況中継用、2026-10-04）:
  投球・カウント修正・三振/四球の確認待ち・「カウントを戻す」 → saveLiveCount → games.live_balls / live_strikes
  打席確定・攻守交代・取消・相手得点の増減 → persistLineScore（得点欄・live_inning / live_half と一緒に保存）
  ※ games への書き込みは enqueueGameWrite で直列化（送信前の投球は最新値に上書き、persistLineScore を積んだら未送信の投球は送らない）
  ※ 投球ごとの保存失敗は無視（次の保存で上書き）。打席確定時の失敗は従来どおり

中断・再開: rebuildStateFromPlays(game, lineups, plays, subs)
  自チームの得点・打者・走者 = game_play_by_play の最終行（3アウトなら次の半イニングへ進める）
  相手チームの得点         = games.inning_scores（プレー記録には無い）
  進行中の打席のカウント   = games.live_balls / live_strikes（live_inning / live_half が復元位置と一致する場合のみ。restoreLiveCount）
  打順表 = 出場登録 + game_substitutions を時系列に適用（交代で入った選手の名前・背番号は出場登録から補う）
  次の打者 = 最後に打席を終えた選手の打順に今いる出場中の選手の次（代走などで退いていても同じ打順から求める）
  ※ 相手の攻撃終了直後（次の自チームのプレーがまだ無い）に再開すると相手の攻撃中として
     復元されるため、「攻守交代」を押し直して続行する（既知の制約）

試合終了: finalizeGameStats → player_game_stats へ成績保存 + games へ結果・スコア確定
  ※ 試合を終わらせた最後のプレーを含む配列を明示的に渡す（state のクロージャには含まれないため）
```

保存失敗時は `describeSaveError()` がエラーコード（`42501` / `23503` / `PGRST204` 等）のみを日本語説明に写像して表示する。テーブル名を含む生のエラーメッセージは画面に出さない。

#### 試合速報・結果共有（F-SCR-005）

```
外部ユーザー（認証不要）
  → /public/games/[gameId]/live（試合速報ページ・Server Component + OGP）
    → live-game-content.tsx（Client、30秒ポーリング）→ GET /api/public/games/[gameId]
    ※ API は game_play_by_play を DB の列名（half / result / rbi）のまま返すため、toPlayRow で表示用に正規化する
  → /public/games/[gameId]（試合結果公開ページ・OGP・LINE共有。Server Component）
    → getPublicGameData を直接呼ぶ（React の cache() で generateMetadata と本体の取得を1回に）
  GET /api/public/games/[gameId]・結果ページ・ライブ速報の OGP の共通処理: src/lib/supabase/public-game.ts（getPublicGameData。すべて service role）
    1. games: is_public = true かつ status IN (in_progress, completed)。列は公開ページが使う12列だけを取得
    2. teams: public_page_enabled = true でなければ 404。show_player_names / show_player_stats を読む
    3. game_lineups / player_game_stats / game_play_by_play（相手打席は除く）
    4. players: 返す出場登録の選手だけ、列は id, name, number
       show_player_names = false なら name を null にして返す（名前はクライアントに送らない）
    5. show_player_stats = false なら個人成績を返さない: stats は空、plays は試合中は直近5件＋最後の打席
       （selectLivePlays）、終了後は空、lineups は返す plays に出てくる選手だけ
    6. summary（チーム合計の安打数・失策数）は設定にかかわらず全データから数えて返す
    7. stat_order（成績表の並び順。打撃は打順、投手は登板順の選手 ID の並び。src/lib/utils/game-stat-order.ts）:
       show_player_stats = true のときだけ game_substitutions（service role）も取得し、出場登録・選手交代・
       相手打席の pitcher_id から決める。stats にいる選手だけを返し、交代・相手打席の記録そのものは返さない
    各行は公開ページが使う列だけに絞る（試合のメモ・share_token 等は返さない）
    画面は formatPublicPlayerName で「名前 →『#背番号』→『選手』」の順に表示。
    結果ページはスコアシート・打撃成績・投手成績を show_player_stats がオンのときだけ表示
  → /public/teams/[teamId]（チーム公開ページ・戦績・試合一覧。Server Component）
    → getPublicTeamData を直接呼ぶ（GET /api/public/teams/[teamId] と共通。src/lib/supabase/public-team.ts）
      → teams（service role）: public_page_enabled = true でなければ 404。返すのは名前・地域・ロゴのみ
      → games（service role）: is_public = true かつ completed、新しい順に20件
  → /public/games/[gameId]/live（ライブ速報ページ）: サーバー側で getPublicGameData を呼び、null なら 404、
    終了済みなら結果ページへ redirect。30秒ごとの更新はクライアントから GET /api/public/games/[gameId]
  3画面ともヘッダーと本文を PUBLIC_PAGE_CONTAINER_CLASS（mx-auto w-full max-w-2xl px-4）に入れて中央揃え
    （7回までのスコアシートはカード内に収まる。超える分はセクション内で横スクロール）

未ログイン（anon）で games / players / teams / game_lineups / player_game_stats / game_play_by_play を読めるポリシーは置かない
（players_select_public・teams_select_public は 20261004000005、lineups_select_public・stats_select_public・pbp_select_public は
 20261005000002、games_select_public・games_select_public_live は 20261005000003 で削除。ADR-0079 / ADR-0080 / ADR-0083）

チームメンバー（認証済み）
  → /games/[gameId] の「共有」ボタン、ライブ入力の「速報を共有する」
  → is_public = true に設定 → 公開URL（/public/games/[gameId]）をコピー or LINE共有
    （ライブ入力の共有画面は、チームの公開ページがオフなら URL を出さずに設定画面への案内を表示）
  → 設定画面: 公開ページ・選手名を表示・個人成績を表示（teams の3列。既定値はすべて false）
```

#### チーム間連携の他チームの基本情報（F-INTER-001〜004、ADR-0080 / ADR-0083）

```
チーム検索・メッセージの宛先検索・練習試合の相手チームの候補（searchTeams）
  → GET /api/teams/search?keyword=&region=&league=&excludeTeamId=&offset=（Bearer、service role）
    → team_search_directory（team_profiles.is_public = true と teams の結合ビュー。anon / authenticated は権限なし）
      キーワード: or(name / introduction / home_ground の ilike)。LIKE の特殊文字をエスケープし、値はダブルクォートで囲む
      地域: like 前方一致、リーグ: eq、並び順: name, team_id、range で最大50件、count: exact
    → { teams, total, hasMore, nextOffset }。画面は「もっと見る」で nextOffset を渡して続きを取得

チームプロフィール・お気に入り・チーム間メッセージ・練習試合（src/lib/supabase/queries/inter-team.ts）
  → team_profiles / inter_team_messages / match_requests はユーザーのクライアント（RLS）で取得
  → 他チームの id・名前・地域・リーグ・ロゴ: POST /api/teams/basic-info（Bearer、service role。1回200件まで、超える分は分けて呼ぶ）
    → 返すのは、本人が所属（承認待ち・退団済みを含む）・チームプロフィールを公開（team_profiles.is_public）・
      本人の在籍チームとメッセージ／練習試合の申し込みをやり取りしている、のいずれかに当たるチームだけ
    → メッセージ・練習試合の一覧は from_team / to_team に名前だけを付ける（teams の埋め込みは使わない）
    → 名前の取得に失敗しても一覧は返す（WithTeamNames.teamNamesFailed）。画面は「チーム名を取得できませんでした」と
      「一部のチーム名を読み込めませんでした」＋再読み込み（reloadTeamNames。チーム名だけを取り直す）
  ※ teams の SELECT は teams_select_member（所属チームのみ）。RLS は広げない（行単位のため招待コードなど全列が見える）
```

#### ホーム（ダッシュボード）の試合セクション

```
/home（クライアントコンポーネント）
  → getHomeSummary(teamId)（src/lib/supabase/queries/home-summary.ts。2026-10-20 第26弾、ADR-0106）
    → supabase.rpc("get_home_summary")（20261020000001。SECURITY INVOKER のため各テーブルの RLS がそのまま効く）を 1 回:
        latest_posts（新着順 3 件＋投稿者の表示名・写真）/ upcoming_events（JST の今日 0:00 以降を開始順に 3 件。集合情報つき）
        in_progress_games（status = 'in_progress'。試合日の降順 → 開始時間の降順〔NULL は末尾〕→ created_at 降順。
          live_inning / live_half / live_balls / live_strikes / inning_scores と、試合ごとの lineups〔打順順・選手〕・
          plays〔イニング → プレー番号順・打者 / 投手〕・subs〔created_at → id 順〕を含む）
        recent_games（status = 'completed'。並びは同上で 3 件）
        pinned_products（並び順。公開中の商品のみ＋カテゴリ・画像・購入リンク・ピン留めした人）/ team_challenges / my_child_goals
    → toHomeSummary: isAppPost の連絡は投稿者を出さない・normalizeInningScores・toPlayByPlays / toSubstitutions・
      toVisibleTeamPinnedProducts（以前の各クエリ関数と同じ変換）
    取得列は GameSummary / LiveGameSummary 型と関数の jsonb_build_object を対にして管理する
  → 連絡の未読件数はレイアウトの値（useUnreadPostCount。ホームからは問い合わせない）
  → 「試合中」カード（該当時のみグリッド全幅）
    → ボタンは全員「試合詳細を見る」→ /games/{id}（2026-10-06 第3弾で権限による /live への分岐を廃止）
    → ライブ入力の再開は /games/{id} の「試合を続ける」（in_progress かつ director / coach / is_admin）
  → 「最新の試合結果」カード → 各行 Link で /games/{id}
  → 試合中カードのライブスコアボード（進行中の試合がある間は 30 秒ごとに getHomeSummary を取り直す。タブ非表示中は止める）
    → 取得済みの lineups / plays / subs → buildLiveScoreboard（rebuildStateFromPlays で復元。失敗した試合はスコアのみ）
    → 打者「3番 #10 名前」、B / S / O、投手・投球数、直近のプレー（暴投進塁は「名前 暴投で進塁／生還」）
```

#### ランキングの集計と選手ごとの成績の内訳（F-RANK-001 / F-RANK-002）

```
/ranking（クライアントコンポーネント、src/app/(main)/ranking/page.tsx）
  → Promise.all で並列取得（クエリ 2 回）
    → getTeamAllPlayerStats(teamId)
        player_game_stats + players!player_id(...) + games!game_id(game_date, game_type,
        opponent_name, tournament_name)。games が null の行（RLS で試合が見えない場合）は集計から除く
    → getTeamFitnessRecords(teamId)（遠投・ソフトボール投げ・50m走）
  → 以降は src/lib/utils/ranking-stats.ts の純粋関数（ADR-0059）
    filterGameStats(stats, 期間, 試合種別, now)
      期間 = getPeriodRange（game-records.ts。JST 基準、シーズンは 4/1〜翌3/31。対戦成績画面と共通）
      試合種別 = すべて / 大会（tournament・league）/ 練習試合（practice）。期間と AND
    → buildGameRanking（試合成績の指標）: 選手ごとに aggregatePlayerStats → calcMetricValue
        打率・OPS は打数 MIN_AT_BATS（10）以上のみ。値の大きい順
    → buildFitnessRanking（体力測定の指標）: 各選手の最新記録。50m走は昇順
  → ランキングが0人のとき（ADR-0062）: 打率・OPS で filterGameStats の結果が1件以上なら
    「打数10以上の選手がいません」（足切りで全員が外れた。isEmptyByAtBatsCutoff をレンダー時に導出）、
    それ以外（成績が0件・ほかの指標）は「データがありません」
  → 選手をタップ（試合成績の指標のみ）
    → buildPlayerBreakdown(同じ絞り込み結果, 選手ID, 指標)
        その選手の全試合（値 0 も含む）を試合日の新しい順（同日は game_id 順）に並べ、
        合計も aggregatePlayerStats → calcMetricValue で出す（= ランキングの値と一致）
    → 画面の一番下に内訳カード（ranking-breakdown-card.tsx）。各行の試合日から /games/{gameId}
      種別列は絞り込みと同じ games.game_type（getGameTypeLabel）。tournament_name は2行目に小さく（ADR-0062）
    → 選択しても自動スクロールはしない（2026-09-24 第3弾でユーザーの指示により削除。以前は flushSync → scrollIntoView）
  → 指標・期間・試合種別の切替で選手がランキングから外れた場合と、体力測定の指標に
    切り替えた場合は、レンダー中に選択を解除する（条件を戻しても再選択しない）
```

#### 出欠の集計: イベント詳細・カレンダー・参加者一覧の参加人数（F-CAL-002 / F-CAL-003 / F-CAL-004）

```
予定詳細・参加者リスト・出欠回答の取得（src/lib/supabase/queries/event-detail.ts。2026-10-15 第25弾、ADR-0105）
  → getEventDetail(eventId, { reuse, includeDayOffAttendance })
    → supabase.rpc("get_event_detail")（20261015000001。SECURITY INVOKER のため各テーブルの RLS がそのまま効く）を 1 回:
        event（events の全列。見えない・存在しない予定は関数全体が NULL → PGRST116 として「データが見つかりませんでした。」）
        attachments（sort_order → created_at 順）
        attendance（練習なしは NULL。includeDayOffAttendance のときは練習なしでも返す）
          rows（event_attendances の全列＋players〔名前・背番号・学年・カード写真〕＋users〔表示名・写真〕。
                並び順は以前の REST と同じく指定しない）
          active_players（在籍中の選手。背番号順）/ active_members（在籍中の user_id・permission_group）
          relationships（選手以外で回答した人の user_children の続柄）
    → toEventDetail: dedupePlayerRows（同じ選手の行は最新の1件）→ summarizeEventAttendance（3区分・役割・回答率・父の人数）、
      続柄の Map（最初に見つかった値）
    → 結果は予定 ID ごとにメモリへ残す。reuse: true（参加者リスト・出欠回答の初回表示）は 60 秒以内の結果を使い、
      reuse: false（予定詳細・再読み込み・出欠の登録後）は必ず取り直す。出欠の登録（一部成功を含む）・予定の削除で
      invalidateEventDetail、ログアウト・別ユーザーでのログインで全部捨てる

区分の判定（src/lib/utils/event-attendance-summary.ts。純粋関数）
  → classifyAttendanceRow(row, coachUserIds)
      player_id あり = 選手 / 回答者が在籍中の director・coach = 監督・コーチ / それ以外 = 保護者

父の人数の数え方（同ファイル。3画面とも同じ。ADR-0061）
  → collectAttendingParentUserIdsByEvent(rows)
      player_id なし・user_id あり・isAttendingStatus(status)（attendance-status.ts、ADR-0049）の行の
      user_id をイベント別に重複なしで集める。ロール（監督・コーチ）・在籍状態では除外しない
  → tallyFathersByEvent(上の Map, 続柄が「父」の user_id の集合)
    → イベント ID → 父の人数 の Map（「参加」した保護者がいないイベントはキーなし = 0 人）
  ※ 予定詳細・参加者リストは get_event_detail の relationships から、カレンダーは get_calendar_data の father_user_ids
    （2026-10-20 第29弾から。それまでは events.ts の countFathersByEvent が user_children を照会）から「父」の集合を作る

イベント詳細（src/app/(main)/calendar/[eventId]/page.tsx）
  → getEventDetail(eventId)（取り直す。練習なしは出欠を取らず集計も出さない）
    = Supabase へのリクエストは予定の分が 1 回（以前は events・event_attachments・event_attendances・
      players の件数・team_members・user_children の最大 6 回）
  → 選手・監督・コーチ・保護者の3行の下に、独立した1行「うち父 N人（監督・コーチを含む）」を
    右寄せで常に表示（0人も表示。監督・コーチの父も数えるため保護者行の参加数を超えうる）

参加者一覧（src/app/(main)/calendar/[eventId]/members/page.tsx）
  → getEventDetail(eventId, { reuse: true, includeDayOffAttendance: true })
    （予定詳細から移動したときは問い合わせない。以前は events・event_attendances・players・users・
      user_children 2 回・players〔在籍選手〕の 7 回）
  → 出欠の行・在籍中の選手（出欠対象。2026-10-06 第5弾）・続柄（バッジ用）・父の人数（summary.fatherCount）
  → 保護者セクションの見出しに「うち父 N人」、各行に続柄バッジ（回答者だけ）
  → 部員セクション: buildPlayerList(在籍選手, player_id ありの出欠行)
      在籍選手ごとに出欠行を突き合わせ、行がなければ「未回答」
      在籍選手以外で出欠行がある選手（回答後に退団）も追加
      → compareAttendancePlayers（src/lib/utils/attendance-player-sort.ts。2026-10-07 第12弾、
        2026-10-08 第18弾で変更）で並べる:
        PlayerListItem.status（toUiStatus で算出。late は「未定」）のグループ順
        参加=0 → 欠席=1 → 未定=2 → 未回答=3、各グループ内は comparePlayersDefault
        （src/lib/utils/player-sort.ts。学年の降順 → 名前の昇順、メンバー画面の選手タブと共用）
    → 見出しの集計「参加・欠席・未定・未回答 N」
  → 出欠のコメント（2026-10-07 第13弾、ADR-0100）: 選手のカードは選手の行の note、
    保護者のカードは保護者自身の行（player_id なし）の note を、名前の下に同じ形で表示
    （参加以外の行の opacity-50 はアバター・名前の行・回答バッジだけにかけ、コメントは回答内容に
      かかわらず text-foreground。2026-10-07 第14弾）

出欠回答（src/app/(main)/calendar/[eventId]/attendance/page.tsx）
  → getEventDetail(eventId, { reuse: true, includeDayOffAttendance: true })（予定と出欠の全行。予定詳細から
    移動したときは問い合わせない）。家族の取り直し（回答済みの家族があったとき）・再読み込みは reuse なし
  → 登録後（一部でも成功したら）invalidateEventDetail → 予定詳細へ戻ると取り直して最新の集計を表示
  → 保護者自身: 出欠・役割・保護者のコメント → upsertUserAttendance（保護者自身の行。note = 保護者のコメント）
  → 子供ごと: 出欠・その子のコメント → upsertPlayerAttendance（選手の行。note = 選手のコメント）
    ※ コメントは toAttendanceNote（src/lib/utils/attendance-note.ts）で前後の空白を除き、空なら null
      （空にすると保存済みのコメントを消す）。変更画面では各行の note を各欄に復元する
      （子供の欄は別の保護者が入力したコメントも復元。選手の行は保護者間で共有）

カレンダー（src/app/(main)/calendar/page.tsx）
  → Promise.all: getCalendarData(teamId)（2026-10-20 第29弾、ADR-0109）/ getMyChildren（my-data の共有キャッシュ）
    → supabase.rpc("get_calendar_data", { p_team_id, p_attending_statuses: ATTENDING_DB_STATUSES })
      （20261020000004。SECURITY INVOKER）を 1 回:
        events（全列・start_at の昇順）/ attendances（その予定の「参加」の行の event_id・player_id・user_id・status）/
        father_user_ids（「参加」と回答した保護者のうち、このチームで続柄が「父」の user_id）
  → toCalendarData(取得結果, userId, 子供の選手 ID)（events.ts。以前の getCalendarAttendance と同じ集計）
    → summarizeCalendarAttendance（src/lib/utils/calendar-attendance.ts、純関数）:
      イベント別に players（選手の重複排除）/ parents（player_id なしの行数。監督・コーチも含む）を集計し、
      表示フィルタ用に「自分」（自分自身の行〔player_id なし〕）・「子供」（自分の子供の選手の行）のイベント ID も求める
    → collectAttendingParentUserIdsByEvent → tallyFathersByEvent(…, father_user_ids) → fathers
    = Supabase へのリクエストは 1 回（以前は events・event_attendances・user_children の 3 回を順番に）
  → 繰り返し予定は表示月の前後で expandRecurringEvents（取得は 1 回。月を切り替えても取り直さない）
  → カレンダーを開くたび・予定の作成後に取り直す
  → 「👨 父の人数」切替（ページ内 state、既定 OFF）が ON のとき、
    リスト表示・月表示の「部員N 保護者N」に「父N」を追加（0 のときは部員・保護者と同じく出さない）
```

#### 請求の編集と明細の置き換え（F-ACC-001）

```
請求編集（src/app/(main)/accounting/invoices/[invoiceId]/edit/page.tsx）
  → updateInvoice(invoiceId, { title, total_amount, due_date, notes, items })
    （src/lib/supabase/queries/accounting.ts）
    → supabase.rpc("update_invoice_with_items", { p_invoice_id, p_title, p_total_amount,
                                                  p_due_date, p_notes, p_items })   ※ 1 リクエスト
      public.update_invoice_with_items（20260923000005。PL/pgSQL・SECURITY INVOKER で RLS 適用、
      関数全体が 1 トランザクション。例外で全部ロールバック。ADR-0056）
        1. invoices を SELECT … FOR UPDATE で行ロックし status・team_id を取得
           → 行なし（RLS で見えない・更新できない場合を含む）なら P0001「請求が見つかりません（権限がない可能性があります）」
        2. status = 'paid' なら P0001「支払済みの請求は編集できません」
        3. invoices を update（title / total_amount / due_date / notes。updated_at はトリガ）
           → 0 行なら P0001「請求を更新できませんでした（権限がない可能性があります）」
        4. p_items が NULL（JSON の null を含む）なら明細は触らない。配列なら:
           既存件数を count → invoice_items を invoice_id で delete（GET DIAGNOSTICS で削除件数）
           → 削除件数 ≠ 既存件数 なら P0001「既存の明細を削除できませんでした（権限がない可能性があります）」
             ※ DELETE は RLS で拒否されてもエラーにならず 0 行で終わるため（ADR-0054）
           → jsonb_to_recordset(p_items) で新しい明細を insert（team_id は対象請求のもの）
        → 更新後の invoices 行を返す
    → エラー: code = 'P0001' なら new Error(error.message)、それ以外は supabase-js のエラーをそのまま throw
  → 成功: 請求詳細へ遷移
  → 失敗: getErrorMessage(err) を submitError に入れ、フォームを残したまま
          「請求を更新」ボタンの直上に表示（role="alert"。読み込み失敗の error とは別の state）
```

#### LINE通知・アプリ内通知（F-NOTIF-001〜003）

```
クライアント（各アクション画面）
  → src/lib/notifications/send.ts（sendLineNotification ヘルパー）
  → POST /api/notifications/line
    Authorization: Bearer {Supabase JWT} で認証
    → 入力: { type, title, message, target_user_ids?（個別通知時） }
    → Supabase Auth でJWT検証
    → team_members で team membership 確認
    → team_line_config から LINE group_id / notify_* フラグ取得
    → notify_* フラグが有効な場合: LINE Messaging API へグループ通知送信
      （photo_report はグループLINEに送信しない）
    → target_user_ids が指定された場合: 対象ユーザーの LINE アカウントへ個別送信
    → 個人の通知設定でフィルタ（F-NOTIF-002、ADR-0014）:
      通知タイプ→設定キー対応表（post/schedule/accounting/ranking）で
      users.notification_settings が false のユーザーを除外
      （対応キーのない通知タイプは全員に通知。photo_report は意図的に非連動）
    → notifications テーブルへアプリ内通知レコード作成（フィルタ後の対象ユーザー）
  ← クライアント: 通知一覧 /notifications で未読バッジ表示・既読処理

LINE Webhook
  → POST /api/webhooks/line
    X-Line-Signature ヘッダーで署名検証（HMAC-SHA256。運営者のチャネル1つ分）
    → join イベント（Bot がグループに参加）: 何も保存しない
      （チームを特定できないため自動では紐づけない。Issue #128、ADR-0123。
        以前は line_group_id が未設定の全チームの行に書き込んでいた）
    → leave イベント（Bot がグループから退出）: そのグループ ID を持つ行の line_group_id を外す
    → follow イベント（友だち追加）: users.line_id が一致する本人の line_user_id を記録
```

### 3.3 チームカラーのテーマ適用（CSS カスタムプロパティ）

チームごとのアクセント色（`teams.team_color`）を、アプリ全体の見た目に反映する仕組み。ADR-0040 を参照。

```
teams.team_color（#rrggbb の 6桁 HEX、CHECK 制約あり）
  → useCurrentTeam()（クライアント）
  → <TeamTheme />（src/components/team-theme.tsx、(main) レイアウト直下・描画なし）
    → getTeamColorVariables()（src/lib/utils/team-color.ts、純関数）
       --team-color            = 正規化した team_color
       --team-color-light      = 白と 25% 混色（グラデーション用）
       --team-color-dark       = 黒と 15% 混色（hover 用）
       --team-color-foreground = WCAG 相対輝度から算出した文字色（白 3:1 未満なら暗色）
       --primary / --primary-foreground / --ring = 既存デザイントークンの上書き
    → document.documentElement.style.setProperty()（<html> の inline style）
  ← 未ログイン・チーム未取得時は src/app/globals.css の :root 既定値（緑 #16a34a）

連動する箇所:
  Button（default / link）、共通フォーム部品（input / textarea / select）の focus ring、
  ローディングスピナー、サイドバー・モバイルヘッダーのグラデーション（バナー未設定時）、
  ボトムナビ／サイドバーのアクティブ色、カレンダーの日付セルのホバー・フォーカス

連動しない箇所（意味色として固定）:
  エラー赤・成功緑・警告黄・削除の赤・イベント種別の色分け・LINE ブランド緑（#06C755）
```

- 保存は設定画面（`src/app/(main)/settings/page.tsx`）→ `updateTeam()` → `teams` の RLS。保存直後は `applyTeamColor()` でリロードなしに反映する
- 値は CSS カスタムプロパティとして DOM に流し込むため、DB の CHECK 制約（`teams_team_color_format`）と `isValidTeamColor()` の二層で 6桁 HEX 以外を弾く（CSS インジェクション対策）

### 3.4 レガシーデータの正規化境界（`games.inning_scores`）

`games.inning_scores`（JSONB）には、旧バージョンのライブスコア機能が書いたオブジェクト形式 `{"team":[...],"opponent":[...]}` と、現行の配列形式 `[{inning, score_team, score_opponent}, ...]` が混在していた。ADR-0041 を参照。

```
DB / 公開API のレスポンス（形式が2種類混在）
  → normalizeInningScores()（src/lib/utils/inning-scores.ts、純関数）
     取得境界: src/lib/supabase/queries/games.ts（getGames / getGame / createGame / updateGame）
               src/app/public/games/[gameId]/page.tsx
               src/app/public/games/[gameId]/live/live-game-content.tsx
  → 以降のコンポーネントは常に InningScore[] を受け取る（.map() が落ちない）

DB 側の表記ゆれ解消:
  supabase/migrations/20260901000003_normalize_inning_scores_data.sql（冪等な UPDATE）
```

---

## 4. DBテーブル一覧

マイグレーションファイルから抽出した全テーブルの一覧。

| テーブル名 | 概要 | マイグレーションフェーズ |
|-----------|------|----------------------|
| `users` | ユーザー基本情報（Supabase Auth連携） | Phase 1 |
| `teams` | チーム情報（public_page_enabled/show_player_names/show_player_stats/ranking_config/team_color〔チームカラー、6桁HEX〕カラム追加）。公開設定3列は NOT NULL・既定値 false（`20261004000005`、ADR-0079）。未ログイン向けの `teams_select_public` は使わない（同マイグレーションで削除）。誰でも全チームを読めた `teams_select_by_invite_code` も削除（`20261005000001`、ADR-0080）。SELECT は `teams_select_member`（所属チームのみ）だけで、他チームの情報はサーバー API が service role で必要な列だけ返す | Phase 1 |
| `team_members` | チームメンバー（permission_group + is_admin〔チーム管理者の実効フラグ。トリガで `is_active AND (役員 OR is_admin_manual)` に自動計算、`20260928000001`〕 + is_admin_manual〔チーム管理者の個別付与フラグ〕 + left_at〔退団日時〕 + previous_left_at〔再参加で解除する前の退団日時。承認待ちの行で NULL 以外なら再参加の申請、`20260926000001`〕）。UNIQUE(team_id, user_id)。状態と遷移は 3.2 の「`team_members` の状態と遷移」 | Phase 1 |
| `players` | 選手情報。`card_photo_url` はアイコン画像（丸い顔写真）、`card_image_url` はマイ選手カード専用の縦長（2:3）写真（HEIC/HEIF は切り抜き画面を省くため元の縦横比のまま。`20260928000007`、ADR-0074）。どちらも `avatars` の public URL 形式の文字列を保存し、表示時に署名URLへ解決する。`sex` は性別（任意、CHECK `'male'` / `'female'`。新体力テスト得点表の男女別換算に使う。`20261004000003`、ADR-0077）。anon のテーブル権限は列単位で `SELECT (id, name, number, position)` のみ（`20261004000003`、ADR-0077）。未ログイン向けの RLS `players_select_public` は `20261004000005` で削除したため anon では0行（公開ページの選手名は公開試合 API が service role で取得する、ADR-0079） | Phase 1 |
| `user_children` | 保護者-選手紐づけ（多対多） | Phase 1 |
| `events` | イベント・スケジュール。`end_at` は NULL = 終了時間「未定」（終日・練習なしは `start_at` と同じ 00:00 JST）。`location_map_url` / `meeting_place_map_url`（任意の地図リンク。text・NULL 可。CHECK `events_location_map_url_format` / `events_meeting_place_map_url_format`: 2000文字以下・空白/制御文字なし・https の Google マップのホスト〔maps.app.goo.gl / goo.gl/maps / (www.)google.com/maps / (www.)google.co.jp/maps / maps.google.com / maps.google.co.jp〕。アプリ側は正規化後のパスでさらに厳しく判定する。`20260928000005`、ADR-0072）。`rsvp_deadline` は廃止（未使用。列は残し、既存の値は NULL。アプリは読み書きしない） | Phase 2 |
| `event_attendances` | 出欠回答（選手・保護者）。`note` は行ごとのコメント（選手の行 = 選手のコメント、保護者自身の行 = 保護者のコメント。ADR-0100）。担当可能な役割のフラグ: `can_help_setup`〔準備・荷物の運搬〕／`can_score`〔スコアラー〕／`can_first_aid`〔救護係〕／`can_pitch_count`〔投球数カウント〕／`can_plate_umpire`〔球審〕／`can_base_umpire`〔塁審〕（いずれも BOOLEAN DEFAULT false。どの役割を出すかはイベント種別で決まる。ADR-0047）。`(event_id, player_id)` の部分 UNIQUE インデックスで選手の重複回答を防止。`status` の「参加」は現行の書き込み値 `present` と旧データの `attend` / `attending` が混在するため、読み取り側の判定は `src/lib/utils/attendance-status.ts` の `isAttendingStatus` / `ATTENDING_DB_STATUSES` に集約する（ADR-0049） | Phase 2 |
| `posts` | 連絡投稿 | Phase 2 |
| `post_comments` | 連絡コメント | Phase 2 |
| `post_reactions` | 連絡いいね | Phase 2 |
| `post_read_status` | 連絡既読管理 | Phase 2 |
| `games` | 試合記録（status/total_innings/is_home/is_public/share_token/start_time〔試合開始時間、TIME・NULL 許容〕/live_inning・live_half〔ライブ入力中の現在位置。進行中のみ、終了時に NULL〕・live_balls・live_strikes〔進行中の打席のカウント。SMALLINT NOT NULL 既定値 0、CHECK 0〜3 / 0〜2〕カラム追加。`result` / `game_type` / `live_half` に CHECK 制約）。SELECT はチームメンバーの `games_select_team` だけ（未ログイン向けの公開ポリシーは `20261005000003` で削除。公開ページは service role で取得、ADR-0083）。INSERT は在籍中の director / coach / `is_admin`（`games_insert`）と、在籍中のメンバー（役割を問わない）が自分を登録者（`created_by = auth.uid()`）とする自チームの試合（`games_insert_member`、`20261006000002`、ADR-0090。`20261006000001` の保護者用 `games_insert_parent` を置き換え）。UPDATE / DELETE は在籍中の director / coach / `is_admin` だけ（`games_update`・`games_delete`） | Phase 3 |
| `game_lineups` | 試合スタメン・打順。RLS: SELECT はチームメンバー。INSERT は director / coach / `is_admin`（`game_lineups_insert`）と、在籍中のメンバー（役割を問わない）が自分の登録した同じチームの試合に、そのチームの選手を入れる場合（`game_lineups_insert_member`、`20261006000002`、ADR-0090。`20261006000001` の保護者用 `game_lineups_insert_parent` を置き換え）。UPDATE / DELETE は director / coach / `is_admin` だけ | Phase 3 |
| `game_scorebook_images` | スコアブック画像 | Phase 3 |
| `game_play_by_play` | プレーバイプレー記録（投球・打席結果・走塁・代走等）。**自チームの攻撃のみ**を記録し、相手チームの得点は `games.inning_scores` 側で管理する（ADR-0043）。列名は本番の実スキーマが正で TypeScript 型と異なる（ADR-0044） | Phase 3 追加 |
| `game_substitutions` | 選手交代記録。列名は本番の実スキーマが正（`half` / `sub_type` / `new_batting_order` / `new_position`）で、`Substitution` 型との変換は `scorebook-live.ts` の Row マッピングが担う（ADR-0044） | Phase 3 追加 |
| `player_game_stats` | 選手の試合成績 | Phase 3 |
| `player_measurements` | 身体測定記録。RLS: SELECT は監督・コーチ・チーム管理者（チーム内）と保護者（自分の子）。INSERT / UPDATE / DELETE は、在籍中の director / coach / `is_admin`、または在籍中の保護者の自分の子（`user_children` と `team_members` を JOIN し、紐づけのチーム = 記録の `team_id`）で、かつ選手の所属チーム = 記録の `team_id`（`EXISTS … players`）。UPDATE は USING と WITH CHECK の両方（`20260928000006`、ADR-0073） | Phase 3 |
| `player_fitness_records` | 体力測定記録（`(player_id, measured_at)` の一意制約あり。一括入力の UPSERT で使用）。種目ごとの列（`sprint_50m` / `throw_distance` / `softball_throw`〔ソフトボール投げ。`20261005000005` で追加し、既存の `throw_distance` の値を移行〕 / `standing_jump` / `sit_ups` / `shuttle_run` / `flexibility` / `grip_strength`）。RLS: SELECT はチームメンバー全員。INSERT / UPDATE / DELETE は在籍中の director / coach / `is_admin` だけ（保護者は不可）で、かつ選手の所属チーム = 記録の `team_id`。UPDATE は USING と WITH CHECK の両方（`20260928000006`、ADR-0073）。一括入力 API は service_role で RLS を通らず、API 側で同じ条件を確認する | Phase 3 |
| `player_tasks` | 選手の課題（F-STAT-006）。本文1〜1000文字、`cleared_at` / `cleared_by` は両方 NULL か両方 NULL 以外。`created_by` / `cleared_by` は `users` への FK（ON DELETE 指定なし。アプリに `users` 行の削除経路がないため）。RLS: SELECT は在籍中の director / coach と、`user_children` でその選手に紐づく（紐づけのチーム = 課題の `team_id`）在籍中のメンバー。INSERT は本人を登録者とし在籍中の director / coach・同じチームの選手・未クリア。UPDATE はクリア専用（USING: 在籍中の director / coach かつ未クリア、WITH CHECK: `cleared_by = auth.uid()`）。DELETE なし。`is_admin` は条件にしない。トリガ `player_tasks_guard_update`（クリア以外の列の変更・クリア済みの更新を拒否し、`cleared_at` を `now()` に）と `player_tasks_set_created_at`（`created_at` を `now()` に）（`20261004000001`、ADR-0075）。**2026-10-04 第2弾で変更**（`20261004000002`、ADR-0076）: 役割条件を「在籍中かつ（director / coach または `public.is_site_admin()`）」に。`updated_at`（本文を編集したときだけ `now()`、未編集は NULL）を追加。編集用 UPDATE（`player_tasks_update_edit`。USING: 登録者本人・未クリア・役割条件、WITH CHECK: 登録者本人かつ未クリア）と DELETE（`player_tasks_delete`。登録者本人かつ役割条件、クリア済みも可）を追加。`player_tasks_guard_update` は本文の編集（登録者本人のみ。`updated_at` を `now()` に）とクリアのどちらか一方だけを許し、他の列の変更・クリア済みの更新・同時変更を拒否。登録時のトリガ関数は `player_tasks_set_insert_times`（`created_at` を `now()`、`updated_at` を NULL に）。**2026-10-06 第8弾**（`20261006000003`、ADR-0092）: 取り組み中の課題の件数だけを返す DB 関数 `public.get_open_player_task_counts(p_team_id uuid) RETURNS TABLE (player_id uuid, open_count integer)`（SECURITY DEFINER・STABLE・`SET search_path = public`。呼び出した人がそのチームの在籍中メンバーでなければ 0 行。EXECUTE は authenticated のみ）を追加。テーブルの RLS は変更なし | 追加（2026-10-04） |
| `player_task_comments` | 選手の課題へのコメント（F-STAT-006）。本文1〜1000文字。RLS: SELECT は親の課題が見える人（`player_tasks` の RLS に委ねる）。INSERT は本人を投稿者とし在籍中の director / coach・同じチームの未クリアの課題（`20261004000002` でサイト管理者を追加）。UPDATE / DELETE なし（親の課題の削除で CASCADE）。トリガ `player_task_comments_set_created_at`（`created_at` を `now()` に）（`20261004000001`、ADR-0075） | 追加（2026-10-04） |
| `badge_definitions` | バッジ定義（プリセット + カスタム） | Phase 4 |
| `player_badges` | 選手のバッジ獲得記録 | Phase 4 |
| `player_milestones` | 成長マイルストーン | Phase 4 |
| `milestone_comments` | マイルストーンへのお祝いコメント | Phase 4 |
| `monthly_reviews` | 月間ふりかえり | Phase 4 |
| `player_goals` | マイ目標チャレンジ | Phase 4 |
| `goal_comments` | 目標への応援コメント | Phase 4 |
| `player_cards` | 選手カード情報 | Phase 4 |
| `weekly_awards` | 週間MVP・表彰 | Phase 4 |
| `team_challenges` | チームチャレンジ | Phase 4 |
| `best_plays` | ベストプレー集 | Phase 4 |
| `albums` | アルバム | Phase 5 |
| `album_photos` | アルバム写真 | Phase 5 |
| `photo_likes` | 写真いいね | Phase 5 |
| `photo_reports` | 不適切写真の報告（pending / resolved_deleted / resolved_dismissed、F-ALB-003） | Phase 5 追加（2026-08-10） |
| `fee_settings` | 会費設定。RLS: SELECT = 在籍中のチームメンバー全員（`fee_settings_select_team`。`20260923000007` で在籍条件と `TO authenticated` を追加。ロール条件なし）、INSERT / UPDATE = 在籍中のサイト管理者・監督・会長・副会長・会計（is_admin / director / president / vice_president / treasurer。以下「会計の5ロール」）（`20260923000006` で5ロール化し、在籍条件と `TO authenticated` を追加。UPDATE は WITH CHECK なし）、DELETE なし（無効化は `is_active = false`） | Phase 6 |
| `invoices` | 請求。RLS: SELECT = 会計の5ロール（チーム全体）と請求の対象者本人、INSERT / UPDATE = 会計の5ロール（`20260923000004` で在籍条件、`20260923000006` で5ロール化。UPDATE は WITH CHECK なし）、DELETE なし（取り消しは `status = 'cancelled'`）。請求の編集は DB 関数 `update_invoice_with_items`（`20260923000005`、SECURITY INVOKER）で明細の置き換えと1トランザクションで行う | Phase 6 |
| `invoice_items` | 請求明細。RLS: SELECT = 会計の5ロール（チーム全体）と請求の対象者本人、INSERT = 会計の5ロール、DELETE = 会計の5ロール（`20260923000003` で追加。請求編集の delete → insert で使う）（`20260923000004` で在籍条件、`20260923000006` で5ロール化）、UPDATE なし（明細の編集は `update_invoice_with_items` 内の置き換えで行う） | Phase 6 |
| `payments` | 入金記録。RLS: SELECT = 会計の5ロール（チーム全体）と支払者本人、INSERT / UPDATE = 会計の5ロール（`20260923000004` で在籍条件、`20260923000006` で5ロール化。UPDATE は WITH CHECK なし）、DELETE なし | Phase 6 |
| `ledger_entries` | 収支台帳。入金記録の画面が入金ごとに収入として自動計上する（`payment_id` で紐づけ）。RLS: SELECT / INSERT = 会計の5ロール（`20260923000006` で5ロール化し、在籍条件と `TO authenticated` を追加）。UPDATE / DELETE = 在籍中の会計（treasurer）と個別付与のチーム管理者（役員〔監督・会長・副会長〕以外で `is_admin` の人）だけ（`20261219000002`、ADR-0130。監督・会長・副会長は不可。UPDATE は WITH CHECK なし。DELETE は加えて `payment_id IS NULL`〔手入力の行だけ。入金自動計上の行は消せない〕。物理削除で、明細は CASCADE で消える。画面は修正フォームの中の削除ボタンから `deleteLedgerEntry` で削除する）。登録済みの収支の修正は関数 `update_ledger_entry_with_items` 経由（手入力の行〔`payment_id` が NULL〕だけ。`receipt_url` / `recorded_by` / `payment_id` は変更しない。`20261219000001`、ADR-0129） | Phase 6 |
| `ledger_entry_items` | 収支台帳の明細（レシートの品名・金額。`ledger_entry_id` / `team_id` / `name` / `amount`〔値引きは負〕/ `sort_order`）。台帳の記入時に関数 `create_ledger_entry_with_items` が台帳と同じトランザクションで登録する。RLS: SELECT / INSERT = 会計の5ロール（在籍中）、DELETE = 在籍中の会計（treasurer）と個別付与のチーム管理者（役員〔監督・会長・副会長〕以外で `is_admin` の人）だけ（`20261219000002` で会計の5ロールから絞った。ADR-0130）。INSERT / DELETE は親の台帳と `team_id` が一致することも確認。DELETE は `20261219000001` で追加。収支の修正で関数 `update_ledger_entry_with_items` が明細を全削除して作り直すために使う）、UPDATE なし（台帳の行の削除で CASCADE） | Phase 6 追加（2026-11-21）、DELETE は 2026-12-19 |
| `accounting_periods` | 会計期間（期）の定義（`name` / `start_month` / `sort_order`。期は始まりの月から次の期の始まりの前月末まで、`sort_order` = 0 の期の始まりが年度の始まり。チーム内で名前・始まりの月は一意）。関数 `set_accounting_periods` でまとめて置き換える。RLS: SELECT / INSERT / DELETE = 会計の5ロール（在籍中）、UPDATE なし | Phase 6 追加（2026-11-21） |
| `fee_setting_grade_amounts` | 会費設定の学年別の金額（`fee_setting_id` / `grade`〔1〜6〕/ `amount`。行のない学年は `fee_settings.amount`）。関数 `save_fee_setting` が会費設定と同じトランザクションで置き換える。RLS: SELECT = 在籍中のチームメンバー全員（`fee_settings` と同じ）、INSERT / DELETE = 会計の5ロール、UPDATE なし | Phase 6 追加（2026-11-21） |
| `shop_categories` | 商品カテゴリ。RLS: SELECT = 認証済み全員、INSERT / UPDATE / DELETE = サイト管理者のみ（`is_site_admin()`、`20260928000003`） | Phase 7 |
| `shop_products` | 商品。RLS: SELECT = 公開中（`is_active = true`）の商品、またはサイト管理者は全商品（`shop_products_select_active_or_site_admin`）、INSERT / UPDATE / DELETE = サイト管理者のみ（`is_site_admin()`、`20260928000003`） | Phase 7 |
| `shop_product_images` | 商品画像。RLS: SELECT = 認証済み全員、INSERT / UPDATE / DELETE = サイト管理者のみ（`is_site_admin()`、`20260928000003`） | Phase 7 |
| `shop_product_links` | 商品購入リンク（EC連携）。RLS: SELECT = 認証済み全員、INSERT / UPDATE / DELETE = サイト管理者のみ（`is_site_admin()`、`20260928000003`） | Phase 7 |
| `team_pinned_products` | チームおすすめ商品（チーム単位。サイト管理者の新設〔`20260928000003`〕では変更していない） | Phase 7 |
| `platform_admins` | サイト管理者（チームに属さない全チーム横断の管理者。`user_id`〔PK、`users` への FK・ON DELETE CASCADE〕/ `created_at`）。登録・削除は SQL Editor からのみ。RLS: SELECT = 本人の行のみ（`platform_admins_select_own`）、書き込みポリシーなし（anon / authenticated のテーブル権限も剥がしている）。判定は DB 関数 `public.is_site_admin()`（SECURITY DEFINER・STABLE・`SET search_path = pg_catalog, public`、EXECUTE は authenticated / service_role のみ） | 追加（2026-09-28） |
| `team_profiles` | チーム公開プロフィール | Phase 8 |
| `team_line_config` | LINE Messaging API 設定 | Phase 8 |
| `inter_team_messages` | チーム間メッセージ | Phase 8 |
| `match_requests` | 練習試合申し込み | Phase 8 |
| `match_request_dates` | 練習試合候補日 | Phase 8 |
| `head_to_head_records` | 対戦成績 | Phase 8 |
| `notifications` | アプリ内通知 | Phase 8 |
| `event_attachments` | イベント添付画像（`event_id` / `team_id` / `image_url` / `sort_order` / `uploaded_by`。`event-attachments` バケットと対） | Phase 2 追加（2026-09-10） |
| `push_subscriptions` | Web Push 通知の購読（ブラウザごとの `endpoint` と暗号鍵。登録・解除・送信はすべて service_role API 経由） | Phase 8 追加（2026-09-12） |
| `bug_reports` | バグ報告（`team_id` / `reported_by` / `description`〔最大2000文字〕/ `status`〔`open` / `fixed`〕/ `fixed_by` / `fixed_at`）。RLS: SELECT・INSERT = 在籍チームメンバー（INSERT は `reported_by = auth.uid()`）、UPDATE = 在籍中の is_admin（WITH CHECK で `team_id` の差し替えを防ぎ、`fixed_by` は NULL か本人に限定）、DELETE なし。`users` への FK が2本あるため制約名（`bug_reports_reported_by_fkey` / `bug_reports_fixed_by_fkey`）を明示し、埋め込みで指定する | 追加（2026-09-23） |
| `product_requests` | ショップ商品追加リクエスト（`team_id` / `requested_by` / `product_name`〔最大200文字〕/ `product_url`〔最大2000文字・`https://` 始まりの CHECK〕/ `status`〔`pending` / `approved` / `rejected`〕）。全チーム分がサイト管理者に直接届く（ADR-0071）。RLS: SELECT = リクエストした本人の行、またはサイト管理者は全チーム分（`product_requests_select_own_or_site_admin`）、INSERT = 在籍チームメンバー（`requested_by = auth.uid()`）、UPDATE = サイト管理者のみ（`product_requests_update_site_admin`。USING / WITH CHECK とも `is_site_admin()`）、DELETE なし。チーム管理者は閲覧も更新もできない。列権限: authenticated が UPDATE できるのは `status` だけ。サイト管理者向けの一覧は DB 関数 `get_product_requests_for_site_admin()`（SECURITY DEFINER。チーム名・リクエスト者の表示名付き、新しい順。サイト管理者以外は 42501。EXECUTE は authenticated のみ）で取得する（`20260928000004`）。承認しても `shop_products` への自動登録はしない | Phase 7 追加（2026-09-23） |

---

## 5. マイグレーションファイル一覧

| ファイル名 | 内容 |
|-----------|------|
| `20260330000001_phase1_auth_team_base.sql` | 認証・チーム基盤（users, teams, team_members, players, user_children）。2026-12-10（Issue #135）: `team_members` を参照する `users` / `teams` の 3 ポリシーの定義位置を `team_members` の作成後に移した（空の DB で前方参照のため適用できなかった。定義内容は同じ） |
| `20260330000002_phase2_calendar_posts.sql` | カレンダー・連絡（events, event_attendances, posts, post_*） |
| `20260330000003_phase3_games_stats.sql` | 試合・成績（games, game_*, player_measurements, player_fitness_records）。`games_insert` / `games_update` の旧定義は削除し、最新定義（`20260906000002`）を指す注記に置き換え済み。`games_delete` の旧定義も同様に削除し、最新定義（`20260907000002`）を指す注記に置き換え済み（単独で再適用しても is_admin / is_active / WITH CHECK が巻き戻らないようにするため） |
| `20260330000004_phase4_kids_features.sql` | キッズ機能（badge_*, player_badges, milestones, reviews, goals, awards等） |
| `20260330000005_phase5_albums.sql` | アルバム（albums, album_photos, photo_likes） |
| `20260330000005b_storage_buckets.sql` | Supabase Storageバケット作成 |
| `20260330000006_phase6_accounting.sql` | 会計（fee_settings, invoices, invoice_items, payments, ledger_entries） |
| `20260330000007_phase7_shop.sql` | ショップ（shop_*, team_pinned_products） |
| `20260330000008_phase8_inter_team_notifications.sql` | チーム間連携・通知（team_profiles, team_line_config, inter_team_*, notifications） |
| `20260330100001_rls_policies_all_idempotent.sql` | 全テーブルのRLSポリシー（べき等）。`games_insert` / `games_update` の旧定義は削除し、最新定義（`20260906000002`）を指す注記に置き換え済み。`games_delete` の旧定義も同様に削除し、最新定義（`20260907000002`）を指す注記に置き換え済み（単独で再適用しても is_admin / is_active / WITH CHECK が巻き戻らないようにするため） |
| `20260331000001_invite_member_registration.sql` | 招待・メンバー登録フロー |
| `20260331000002_rls_invite_member_registration.sql` | 招待・登録フロー用RLSポリシー |
| `20260331000003_notification_settings.sql` | 通知設定カラム追加 |
| `20260331000004_phase2_missing_columns.sql` | Phase 2 不足カラム追加 |
| `20260331000005_phase4_schema_alignment.sql` | Phase 4 スキーマ修正 |
| `20260331000006_seed_preset_badges.sql` | プリセットバッジの初期データ投入 |
| `20260331000007_phase7_8_schema_additions.sql` | Phase 7/8 追加カラム |
| `20260331000008_team_branding.sql` | チームブランディング（banner_url等） |
| `20260331_fix_missing_columns.sql` | 不足カラム修正 |
| `20260401000000_permission_group_enum_new_roles.sql` | enum `permission_group` に新ロール体系の 4 値（`director` / `president` / `captain` / `coach`）を `ADD VALUE IF NOT EXISTS` で追加（2026-12-10 追加、Issue #135、ADR-0125）。本番では手動で追加されていてマイグレーションに残っておらず、空の DB では `20260401000001` が失敗していた。追加した enum 値は同じトランザクション内で使えないため別ファイルにしている。本番・開発は追加済みのため適用しても何も変わらない |
| `20260401000001_redesign_role_system.sql` | ロール設計の全面見直し（v3.0移行: permission_group 8役割 + is_admin） |
| `20260402000001_fix_rls_role_names.sql` | RLSポリシーのロール名修正。`games_insert` / `games_update` の旧定義は削除し、最新定義（`20260906000002`）を指す注記に置き換え済み。`games_delete` の旧定義も同様に削除し、最新定義（`20260907000002`）を指す注記に置き換え済み（単独で再適用しても is_admin / is_active / WITH CHECK が巻き戻らないようにするため） |
| `20260402000002_add_inning_scores_column.sql` | inning_scores カラム追加 |
| `20260403000001_fix_rls_is_admin.sql` | is_admin フラグ対応RLSポリシー修正。`games_insert` / `games_update` の旧定義は削除し、最新定義（`20260906000002`）を指す注記に置き換え済み。`games_delete` の旧定義も同様に削除し、最新定義（`20260907000002`）を指す注記に置き換え済み（単独で再適用しても is_admin / is_active / WITH CHECK が巻き戻らないようにするため） |
| `20260403000002_add_shop_product_links_delete_policy.sql` | shop_product_links 削除ポリシー追加 |
| `20260501000001_fix_events_rls.sql` | events テーブルRLSポリシー修正（captain + vice_president統一・WITH CHECK追加） |
| `20260501000002_fix_event_attendances_rls.sql` | event_attendances テーブルRLSポリシー修正（captain追加・WITH CHECK・is_active統一） |
| `20260502000001_fix_scorebooks_storage_policy.sql` | scorebooks Storageポリシーをdirectorとcoachに限定・team_id_from_path検証追加 |
| `20260502000003_shop_team_supply.sql` | `shop_products` テーブルに `is_team_supply` カラム追加（チーム備品フラグ） |
| `20260502000004_fix_shop_products_update_policy.sql` | `shop_products` UPDATE RLSポリシーに `WITH CHECK` 追加 |
| `20260502000005_scorebook_live_tables.sql` | `game_play_by_play` / `game_substitutions` テーブル追加。`games` テーブルに status/total_innings/is_home/is_public/share_token カラム追加。`teams` テーブルに public_page_enabled/show_player_names/show_player_stats カラム追加。RLS設定済み。**2026-09-06 に CREATE TABLE 2本を本番の実スキーマに合わせて書き換え**（`game_play_by_play`: `half` / `result` / `rbi` / `outs_on_play` 等、`game_substitutions`: `half` / `sub_type` / `new_batting_order` / `new_position`。ADR-0044）。後続で置換された定義（書き込み系→`20260906000002`、公開 SELECT 系→`20260502000006`、`games_update` の再作成）は削除して注記化済み。本ファイルに残る定義（テーブル・インデックス・`pbp_select_team` / `subs_select_team` / `games_select_public` / `games_select_public_live` / `teams_select_public`）は最新定義 |
| `20260502000006_fix_public_rls_status_check.sql` | 公開RLS子テーブルに `status` 制限追加（公開条件の厳格化）。ここで作る `players_select_public` は `20261004000005`、`lineups_select_public` / `stats_select_public` / `pbp_select_public` は `20261005000002` で削除済み |
| `20260810000001_teams_ranking_config.sql` | `teams` テーブルに `ranking_config` (JSONB) カラム追加（ランキング指標の非表示設定、F-RANK-002） |
| `20260810000002_photo_reports.sql` | `photo_reports` テーブル追加（不適切写真の報告フロー、F-ALB-003）。RLS: 報告はアクティブメンバー本人のみ（photo_id↔team_id 整合性検証付き）、対応は director / is_admin |
| `20260810000003_fix_storage_delete_policies.sql` | `albums`/`avatars`/`scorebooks` バケットの DELETE ポリシー修正（廃止済みロール名 `team_admin` の残存解消。テーブル側 RLS と権限を整合、ADR-0017） |
| `20260810000004_fix_photo_reports_rls.sql` | `photo_reports` RLS 強化（INSERT の photo_id↔team_id 整合性検証・UPDATE の WITH CHECK 明示・reason 500文字 CHECK 制約。適用済み環境向け fix、本体にも反映済み・双方冪等） |
| `20260810000005_storage_security_fix.sql` | 本番残存の旧 broad Storage ポリシー削除・`avatars` バケット作成（private、選手顔写真の新規保存先）・`albums`/`avatars`/`scorebooks` にチームスコープの SELECT/INSERT/UPDATE ポリシー適用（SELECT は `is_active = TRUE`、`avatars` 書き込みは「在籍メンバー OR 自分の子」。ADR-0023） |
| `20260810000006_storage_buckets_private.sql` | `albums`/`avatars`/`scorebooks` バケットの private 化。**署名URL対応コードのデプロイ・写真移設後に Supabase SQL Editor で手動適用**（自動適用しない。適用手順は冒頭コメントと ADR-0025 を参照） |
| `20260810000007_fix_user_children_insert_rls.sql` | `user_children` INSERT ポリシーの無条件自己紐づけ枝（`user_id = auth.uid()`）を削除（`avatars` 書き込みポリシー迂回・`player_measurements` 越境読取の遮断。正規経路は service_role API のみ、ADR-0023） |
| `20260812000001_harden_players_user_children_rls.sql` | `players` の UPDATE に WITH CHECK を明示（保護者枝に `player_id` 相関の `team_id` 条件を追加し、保護者による子の `team_id` 付け替えを遮断）。`players` の INSERT / UPDATE / DELETE と `user_children` の INSERT / DELETE の実行者枝に `is_active = true` を追加（退団済みメンバーの操作遮断）。`user_children` INSERT に選手・保護者のチーム整合性チェックを追加。**本番適用状況は要確認**（作成時点で参照していた「本番 INACTIVE」は旧プロジェクト `youth-baseball-db` の話で、現行本番 `youth-baseball`〔`zmzllmpqurgzrqcqybqs`、2026-08-10 作成〕は稼働中。適用前提で書かれた当時の記述であり、`pg_policies` を直接確認して要否を判断すること） |
| `20260812000002_normalize_player_positions.sql` | `players.position` のカタカナ表記（ピッチャー等）を漢字表記（投手等）に正規化（登録経路ごとの表記分裂の解消。冪等）。**本番適用状況は要確認**（上記と同様の理由） |
| `20260830000001_fix_team_members_select_rls.sql` | `team_members_select_same_team` の自己参照サブクエリ（42P17 infinite recursion で本番未適用のまま放置されていた）を SECURITY DEFINER 関数 `get_my_team_ids()` 経由の非再帰版に置換（ADR-0031）。`team_members_select_own` は維持 |
| `20260830000002_team_members_left_at.sql` | `team_members.left_at`（退団日時）列・正規化トリガー追加（承認待ち = `is_active = false AND left_at IS NULL` の判別）。`is_admin` を NOT NULL 化。`team_members` の書き込み系 RLS をサイト管理者用／管理職（director・president・vice_president）用に再編（president 追加・在籍条件追加・自己昇格防止・INSERT のクライアント許可を撤廃）。`player_has_records()`（service_role 専用）追加（ADR-0032） |
| `20260831000001_players_name_kana.sql` | `players.name_kana`（選手名のフリガナ、任意入力・NULL 可）列を追加（選手追加・編集フォームで入力、選手一覧・メンバー一覧・選手詳細で名前に添えて表示）。**本番適用状況は要確認** |
| `20260831000002_post_images_storage_policies.sql` | `post-images` バケット（連絡投稿の添付画像）の `storage.objects` ポリシーを新設（SELECT = 在籍チームメンバー、INSERT = 在籍中かつ `posts_insert` と同一ロール集合〔director / vice_president / coach / publicity / is_admin〕、DELETE = owner または在籍中の director / is_admin）。ポリシーが1本も存在せず画像添付が常に RLS エラーで失敗していた不具合の修正。パスは `posts/{teamId}/...` で **teamId が第2セグメント**（他バケットは先頭）、照合は uuid キャストではなく text 比較（ADR-0035）。**本番適用状況は要確認**: INSERT ポリシー（`post-images: posters can upload`）は後続の `20260912000003`（本番適用済み）が在籍メンバー全員の条件で作り直しているが、本ファイルの SELECT / DELETE ポリシーが本番に存在するかは未確認（storage-api の `INSERT ... RETURNING` は SELECT ポリシーを要求するため、アップロードが通っているなら SELECT は存在するはず）。`pg_policies` で直接確認すること |
| `20260831000003_team_assets_storage_policies.sql` | `team-assets` バケット（チームロゴ・バナー）の `storage.objects` ポリシーを整備（INSERT / UPDATE / DELETE = 在籍中の director / is_admin、`{teamId}` は第1セグメントを text 比較）。`20260331000008` のローカル向け緩ポリシー3本（認証済みなら誰でも書き込み可・チーム跨ぎ可）を撤去。SELECT は移設待ちの旧選手顔写真（`{teamId}/players/*`）の列挙を防ぐため意図的に作成しなかった（→ `20260901000001` で撤回） |
| `20260901000001_fix_team_assets_select_and_shop_paths.sql` | `team-assets` に SELECT ポリシーを追加（storage-api の `INSERT ... RETURNING` が SELECT ポリシーを要求するため、SELECT 不在ではロゴ・バナーのアップロードが 42501／400 で失敗していた根本原因）。あわせて商品画像の `shop/{productId}/...` パス枝（在籍中の is_admin）を全コマンドに追加。SELECT はアップロード担当者のみに限定し、第三者による旧選手顔写真の列挙は引き続き防ぐ |
| `20260901000002_fix_scorebooks_insert_admin.sql` | `scorebooks` の INSERT ポリシーに `is_admin` を追加（UI の `canManageScorebook` は is_admin を常に許可するのに対し、`20260502000001` のポリシーは `permission_group IN ('director','coach')` のみで、`permission_group = 'parent'` のサイト管理者がアップロード時に 400 になっていた）。is_admin 枝は既存 EXISTS 内に置き、パス1階層目の teamId と在籍（`is_active`）によるテナント分離は維持。**本番適用済み（2026-09-01、Management API）** |
| `20260901000003_normalize_inning_scores_data.sql` | `games.inning_scores` の旧オブジェクト形式 `{"team":[...],"opponent":[...]}` を正規の配列形式へ変換（`jsonb_typeof = 'object'` の行のみが対象で冪等。適用前に変換前データの控えを取ること）。アプリ側は `normalizeInningScores()` を取得境界に入れているため適用前でも表示は可能（ADR-0041）。**本番適用済み（2026-09-01、Management API）** |
| `20260901000004_teams_team_color.sql` | `teams.team_color`（TEXT NOT NULL DEFAULT `#16a34a`）を追加。6桁 HEX のみを許可する CHECK 制約 `teams_team_color_format`（CSS カスタムプロパティへ流し込むためのインジェクション対策）。列追加のみで権限境界は変えないため新規 RLS ポリシーなし（更新の実効権限は既存の `teams_update_admin` / `teams_update_admin_vp` により director / vice_president / is_admin、UI は director / is_admin に限定。ADR-0040）。**本番適用済み（2026-09-01、Management API）** |
| `20260901000005_games_result_normalize_and_check.sql` | `games.result` の不正値 `'loss'` を `'lose'` に正規化し、`games_result_check`（NULL または win / lose / draw）を追加。CHECK 制約が無く SQL 直接登録で混入した値により試合一覧の勝敗サマリーが「0勝0敗0引分」になっていた不具合の修正（冪等）。**本番適用済み（2026-09-01）** |
| `20260901000006_games_game_type_normalize_and_check.sql` | `games.game_type` の非正規値を正規化（`'practice_game'` → `'practice'`、`'official'` → `'tournament'`）し、`games_game_type_check` を追加。種別バッジが空になり「練習試合」フィルタに一致しない不具合の修正（冪等）。**本番適用済み（2026-09-01）** |
| `20260901000007_player_fitness_records_unique.sql` | `player_fitness_records` に `(player_id, measured_at)` の一意制約を追加（体力測定の一括入力 API が `ON CONFLICT` の UPSERT で種目カラムのみ上書きするために必須）。重複行は `updated_at` の新しいものを残して事前削除（本番は重複0件を確認済み）。**本番適用済み（2026-09-01）** |
| `20260901000008_event_attendances_can_help_setup.sql` | `event_attendances.can_help_setup`（準備・積込みの手伝い可否、BOOLEAN DEFAULT false）を追加。既存の行レベル RLS がそのまま適用されるためポリシー変更なし。**本番適用済み（2026-09-01）** |
| `20260906000001_games_start_time.sql` | `games.start_time`（TIME・NULL 許容）を追加。試合作成・編集画面の `<input type="time">` から保存し、試合詳細・ダッシュボードで表示する。RLS は列単位の制御ができないため、公開試合では `games_select_public` / `games_select_public_live` 経由で anon にも露出する（開始時刻は個人情報ではないと判断）。※ 両ポリシーは `20261005000003` で削除し、anon からは読めない。デフォルト値・CHECK 制約なし（冪等）。**本番適用済み（2026-09-06）** |
| `20260906000002_fix_pbp_write_policies_admin.sql` | `game_play_by_play` / `game_substitutions` の INSERT / UPDATE / DELETE を `is_active AND (permission_group IN ('director','coach') OR is_admin)` に統一（UI の `canManageScorebook` と一致させ、`parent` + `is_admin` のプレー登録が 42501／403 で失敗していた不具合を修正）。あわせて `game_id` が指す `games.team_id` と行の `team_id` の一致を EXISTS で要求し、他チームの試合へのプレー行注入を遮断（ADR-0046）。UPDATE は USING と同一の WITH CHECK を明示、全ポリシーに `TO authenticated`。`games_insert` / `games_update` も同じ主体条件で作り直して本番と一致させた（`games_delete` は変更なし）。旧名（`pbp_insert` 等）・新名の双方を DROP してから作成する冪等スタイル。**本番適用済み（2026-09-06、ロールバック付きトライアルで検証のうえ適用）** |
| `20260907000001_games_live_position.sql` | `games.live_inning`（INTEGER）/ `live_half`（TEXT、CHECK: NULL / top / bottom）を追加。ライブスコア入力中の現在の半イニングを得点欄と同じタイミングで保存し（開始時に1回表、終了時に NULL）、再開時にプレー記録より進んでいる場合の復元元にする（相手の攻撃終了はプレー記録に残らないため）。RLS 変更なし。**本番適用済み（2026-09-07）** |
| `20260907000002_fix_games_delete_policy.sql` | `games_delete` を `is_active AND (director / coach OR is_admin)`、`TO authenticated` に修正（`games_insert` / `games_update` と同条件）。試合詳細画面の削除機能の前提。`games` を参照する外部キーは CASCADE / SET NULL がリポジトリ定義どおりであることを本番で確認したため変更なし。**本番適用済み（2026-09-07、ロールバック付きトライアルで検証）** |
| `20260910000001_event_attachments.sql` | `event_attachments` テーブルと `event-attachments` バケット（public）を新設。イベントに地図・大会要項・持ち物などの画像を複数枚添付する。SELECT = 在籍チームメンバー、INSERT / DELETE = 在籍中かつイベント編集権限のあるロール（`events_update` と同一集合。`20260912000003` で parent 以外の全ロール + is_admin に拡大）。INSERT は `uploaded_by = auth.uid()` と event↔team の整合を検証。パスは `{teamId}/{eventId}/{random}.{ext}`。**本番適用済み（2026-09-13 に `20260913000001` まで適用済みであることを確認）** |
| `20260910000002_pbp_is_opponent_play.sql` | `game_play_by_play.is_opponent_play`（BOOLEAN NOT NULL DEFAULT false）を追加。相手打席（自チーム守備時の記録）を区別し、投手成績（投球数・被安打・奪三振・与四球・失点）を集計できるようにする。相手打席行は `batter_id` に自チーム投手を入れるプレースホルダ運用（`players` FK のため）。RLS 変更なし。**本番適用済み（2026-09-13 に `20260913000001` まで適用済みであることを確認）** |
| `20260912000001_game_enhancements.sql` | `games.tournament_name`（大会名）と `game_lineups.game_number`（試合別背番号。NULL なら `players.number`）を追加。列追加のみで RLS 変更なし。**本番適用済み（2026-09-12）** |
| `20260912000002_attendance_enhancements.sql` | `event_attendances` の重複回答解消 + `(event_id, player_id)` 部分 UNIQUE インデックスの冪等再作成と、役割チェック列 `can_score` / `can_first_aid` / `can_pitch_count`（BOOLEAN DEFAULT false）の追加。RLS 変更なし。**本番適用済み（2026-09-12）** |
| `20260912000003_permission_changes.sql` | イベント（`events` / `event_attachments` / `event-attachments` バケット）の INSERT・UPDATE・DELETE を「parent 以外の全ロール + is_admin」に拡大し、連絡投稿（`posts` / `post-images` バケットの INSERT）を「在籍中のチームメンバー全員」に拡大。`posts_update` / `posts_delete`（投稿者本人 or director / is_admin）は変更なし。UI 側の `usePermission.canCreateEvents` / `roles.ts` の `canPostRole` と一致させている。**本番適用済み（2026-09-12）** |
| `20260912000004_push_subscriptions.sql` | `push_subscriptions` テーブル（Web Push の endpoint と暗号鍵）を新設。RLS は本人の行のみ操作可で、同チームのメンバーにも SELECT を開放しない（endpoint と鍵は端末への送信資格情報に当たるため。送信は service_role で読む）。登録・解除・送信は `/api/push/subscribe|unsubscribe|send` 経由で在籍を検証。404 / 410 を返した購読は API が削除する。**本番適用済み（2026-09-12）**（別途 Vercel 側の VAPID 環境変数設定が必要） |
| `20260913000001_substitution_position_swap.sql` | `game_substitutions.sub_type` の CHECK に `'position_swap'`（出場中の選手同士の守備位置交換）を追加。学童野球の投球数制限による投手⇔野手の入れ替えを交代記録に残すため。**本番適用済み（2026-09-13、Supabase MCP の apply_migration で適用）** |
| `20260921000001_practice_game_umpire_roles.sql` | `event_attendances.can_plate_umpire` / `can_base_umpire`（BOOLEAN DEFAULT false）を追加。練習試合は審判をチーム内の保護者が務めるため、出欠回答時に球審・塁審の担当可否を記録する（`20260912000002` の役割チェックと同じ仕組み）。列追加のみで RLS 変更なし（冪等）。**本番適用済み（2026-09-21 適用、2026-09-23 確認）**（`schema_migrations` の version `20260921112543`、name `practice_game_umpire_roles`。本番に `can_plate_umpire` / `can_base_umpire` の列があることも確認済み）。未適用の環境では、`getEventAttendanceSummary` の `select` が新列を明示列挙しているため、すべてのイベント詳細の出欠集計が 400／PGRST204 になる（2026-10-15 第25弾以降は `get_event_detail` が全列を返すため、この依存はない） |
| `20260923000001_bug_reports.sql` | `bug_reports` テーブルを新設（バグ報告）。`reported_by` / `fixed_by` は他の操作者カラムと同じく ON DELETE 未指定（RESTRICT）で、FK 制約名を明示。SELECT / INSERT = 在籍チームメンバー（INSERT は `reported_by = auth.uid()`）、UPDATE = 在籍中の is_admin（USING と同条件の WITH CHECK + `fixed_by IS NULL OR fixed_by = auth.uid()`）。全ポリシー `TO authenticated`、`BEGIN` / `COMMIT` で囲んだ冪等スタイル。**本番適用済み（2026-09-23）**（未適用の環境ではバグ報告ページが「サーバーの設定が最新ではありません」〔PGRST205〕になる） |
| `20260923000002_product_requests.sql` | `product_requests` テーブルを新設（ショップ商品追加リクエスト）。`product_url` に長さ（2000文字）と `LIKE 'https://%'`（大文字小文字を区別）の CHECK を付け、`javascript:` 等のスキームを DB でも拒否する（ADR-0052）。SELECT / INSERT = 在籍チームメンバー（INSERT は `requested_by = auth.uid()`）、UPDATE = 在籍中の is_admin（USING と同条件の WITH CHECK）。冪等。**本番適用済み（2026-09-23）**（未適用の環境では商品リクエストの送信が失敗し、商品管理ページのリクエストタブがエラー表示になる。商品・カテゴリタブは影響を受けない） |
| `20260923000003_invoice_items_delete_policy.sql` | `invoice_items_delete`（DELETE・`TO authenticated`）を追加。主体条件はロール部分を `invoice_items_insert` と同じ `permission_group IN ('director', 'treasurer') OR is_admin = true`（`team_id` 一致）にし、在籍中（`is_active = true`）の条件を加えた（ADR-0054）。請求編集（`updateInvoice`）は既存明細を delete してから insert し直すが、DELETE ポリシーが無く delete が 0 行で終わり、編集のたびに明細が重複していた。UPDATE ポリシーは追加しない。`DROP POLICY IF EXISTS` → `CREATE POLICY` の冪等スタイル（`BEGIN` / `COMMIT`）。**本番適用済み（2026-09-23、Supabase MCP の apply_migration で適用。`schema_migrations` の version は `20260923014813`）**（ロール条件は `20260923000006` で会計の5ロールに変更） |
| `20260923000004_accounting_rls_active_member.sql` | 請求まわりの会計担当向けポリシー8本（`invoices_select_admin_treasurer` / `invoices_insert` / `invoices_update` / `invoice_items_select_admin_treasurer` / `invoice_items_insert` / `payments_select_admin_treasurer` / `payments_insert` / `payments_update`）の `team_members` サブクエリに `AND is_active = true` を追加し、`TO authenticated` を付けた（変更前はすべて `roles = {public}`。anon は `auth.uid()` が NULL で元々どれにも一致しない）。ロール条件（`permission_group IN ('director', 'treasurer') OR is_admin = true`）は変えず、UPDATE の2本は従来どおり WITH CHECK なし。保護者本人向けの `*_select_own` 3本・`invoice_items_delete`・`fee_settings` / `ledger_entries` は対象外（ADR-0055）。`DROP POLICY IF EXISTS` → `CREATE POLICY` の冪等スタイル（`BEGIN` / `COMMIT`）。**本番適用済み（2026-09-23、Supabase MCP の apply_migration で適用。適用前に退団済みの director / treasurer / is_admin が 0 人であることを確認）**（ロール条件は `20260923000006` で会計の5ロールに変更） |
| `20260923000005_update_invoice_with_items.sql` | DB 関数 `public.update_invoice_with_items(p_invoice_id uuid, p_title text, p_total_amount integer, p_due_date date, p_notes text, p_items jsonb) RETURNS public.invoices` を追加。請求本体の更新と明細の置き換えを1トランザクションで行う（`FOR UPDATE` で行ロック → 支払済みは拒否 → 本体を update → `p_items` が配列なら既存明細を削除〔削除件数が既存件数と一致しなければ例外〕して `jsonb_to_recordset` で insert。`p_items` が NULL なら明細は変更しない）。`LANGUAGE plpgsql`・`VOLATILE`・`SECURITY INVOKER`（RLS をそのまま適用）・`SET search_path = pg_catalog, public`。業務エラーは `ERRCODE = 'P0001'` と画面にそのまま出せる日本語の MESSAGE。EXECUTE は `authenticated` のみ（PUBLIC と anon から剥がす）。`CREATE OR REPLACE` で冪等（ADR-0056）。**本番適用済み（2026-09-23、apply_migration で `20260923000004` の後に適用。関数本文の md5 がリポジトリと一致・SECURITY INVOKER・anon の EXECUTE 不可を確認）** |
| `20260923000006_accounting_manager_roles.sql` | 会計5テーブルの管理用ポリシー14本（`fee_settings_insert` / `fee_settings_update` / `invoices_select_admin_treasurer` / `invoices_insert` / `invoices_update` / `invoice_items_select_admin_treasurer` / `invoice_items_insert` / `invoice_items_delete` / `payments_select_admin_treasurer` / `payments_insert` / `payments_update` / `ledger_entries_select_admin_treasurer` / `ledger_entries_insert` / `ledger_entries_update`）を作り直し、条件を「在籍中（`team_members.is_active = true`）かつ `permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true`（`team_id` 一致）」・`TO authenticated` に統一（ADR-0057）。`fee_settings` / `ledger_entries` の5本は在籍条件と `TO authenticated` が新たに付いた（変更前は `roles = {public}`）。UPDATE の4本は WITH CHECK なしのまま。ポリシー名は変えない（過去の冪等ファイル〔`20260330100001` など〕が同名で DROP / CREATE しており、改名すると再実行時に旧条件のポリシーが並存するため）。`fee_settings_select_team`（`20260923000007` で在籍条件を追加）と保護者本人向けの `*_select_own` 3本は対象外、DELETE ポリシーは新設しない。画面側の `ACCOUNTING_MANAGER_GROUPS`（`src/lib/utils/roles.ts`）と一致させる。`DROP POLICY IF EXISTS` → `CREATE POLICY` の冪等スタイル（`BEGIN` / `COMMIT`）。**本番適用済み（2026-09-23、apply_migration で `20260923000005` の後に適用。適用前に退団済みの director / president / vice_president / treasurer / is_admin が 0 人であることを確認。適用後に `pg_policies` で対象14本と対象外4本を確認し、実在の会長・副会長での操作成功とコーチの拒否を確認した〔確認後に強制ロールバック〕）** |
| `20260923000007_fee_settings_select_active_member.sql` | `fee_settings_select_team`（会費設定のチーム全員向け SELECT）を作り直し、`FOR SELECT TO authenticated`・`team_id IN (SELECT team_members.team_id FROM team_members WHERE team_members.user_id = auth.uid() AND team_members.is_active = true)` にした（変更前は在籍条件なし・`roles = {public}`）。ロール条件は付けない。`fee_settings` 自身の `is_active` 列（会費設定の有効・無効）と取り違えないよう、サブクエリの列を `team_members.` で修飾。会費設定を読むのは請求作成・会費設定の画面（会計の5ロール向け）だけのため、変化は退団済み・承認待ちのメンバーが閲覧できなくなることだけ（ADR-0058）。`DROP POLICY IF EXISTS` → `CREATE POLICY` の冪等スタイル（`BEGIN` / `COMMIT`）。**本番適用済み（2026-09-23、apply_migration で `20260923000006` の後に適用。`pg_policies` で `fee_settings` のポリシーが3本のみであること、在籍中の保護者に見えて anon に見えないことを確認〔確認後に取り消し〕）** |
| `20260926000001_team_members_rejoin.sql` | 退団済みメンバーの再参加（ADR-0067）。`team_members.previous_left_at`（TIMESTAMPTZ）を追加。`left_at` 正規化トリガ関数 `team_members_normalize_left_at` を置き換え、`current_user = 'service_role'` に限り非在籍の行どうしの遷移で `left_at` を明示的に解除・設定できる枝を追加（`authenticated` には従来の制約）。DB 関数 `public.rejoin_team_member(p_team_id uuid, p_user_id uuid, p_is_active boolean) RETURNS SETOF team_members`（SECURITY INVOKER、実行は service_role のみ）を追加: 退団済みの行だけを条件付き UPDATE で再参加用にリセット（`permission_group = parent`・`is_admin = false`・`display_title` / `experience` / `motivation` を NULL・`joined_at` / `created_at` を `now()`・`previous_left_at` に旧 `left_at`）。冪等。`20260830000002` の後、push の前に本番適用する |
| `20260928000001_team_admin_auto_grant.sql` | チーム管理者の自動付与と個別付与（ADR-0069）。`team_members.is_admin_manual`（BOOLEAN NOT NULL DEFAULT false）を追加。DB 関数 `public.is_officer_role(text)`（director / president / vice_president）を追加。BEFORE INSERT / UPDATE トリガ `sync_is_admin_team_members`（`is_admin = is_active AND (役員 OR is_admin_manual)` に正規化。`is_admin` を直接書いた INSERT / UPDATE は `is_admin_manual` に読み替える互換あり）と、AFTER UPDATE トリガ `guard_last_admin_team_members`（SECURITY DEFINER。在籍中のチーム管理者が0人になる UPDATE を P0001 で拒否）を追加。既存データを移行（役員以外の `is_admin = true` は `is_admin_manual = true`）。冪等。`20260830000002` の後に適用。本番はユーザーが適用済み（`schema_migrations` には記録なし） |
| `20260928000002_rejoin_reset_admin_manual.sql` | 再参加でチーム管理者の個別付与を引き継がない（ADR-0067 の 2026-09-28 の注記）。`rejoin_team_member` を置き換え、SET に `is_admin_manual = false` を追加（それ以外と実行権限は `20260926000001` と同じ）。冪等。`20260926000001`・`20260928000001` の後に適用 |
| `20260928000003_site_admin_and_shop.sql` | サイト管理者（全チーム横断）の新設とショップ権限の移行（ADR-0070）。`platform_admins` テーブル（RLS は本人の行の SELECT のみ。書き込みポリシーなし、anon / authenticated の書き込み権限を REVOKE）と DB 関数 `public.is_site_admin()`（SECURITY DEFINER、EXECUTE は authenticated / service_role のみ）を追加。`shop_categories` / `shop_products` / `shop_product_images` / `shop_product_links` の SELECT 以外のポリシーを名前に依存せず全削除し、INSERT / UPDATE / DELETE を `is_site_admin()` だけで再作成（UPDATE は WITH CHECK も同条件）。`shop_products` の SELECT を「`is_active = true` OR `is_site_admin()`」に絞った。`team-assets` の4ポリシーの `shop/` 枝を `is_site_admin()` に置き換え（`{teamId}/...` 枝は `20260901000001` と同じ）。サイト管理者を1名登録（対象が2件以上なら例外で全体をロールバック。対象が0件の環境〔開発プロジェクトなど〕では NOTICE を出して登録をスキップし続行。2026-12-10 変更、Issue #135）。`team_pinned_products` は対象外。冪等。`20260928000001` の後に適用。本番はユーザーが適用済み |
| `20260928000004_product_requests_site_admin.sql` | 商品リクエストの宛先をサイト管理者に変更（ADR-0071）。`product_requests` の SELECT / UPDATE / ALL のポリシーを名前に依存せず全削除し、SELECT（`product_requests_select_own_or_site_admin`: `requested_by = auth.uid() OR is_site_admin()`）と UPDATE（`product_requests_update_site_admin`: USING / WITH CHECK とも `is_site_admin()`）を再作成（INSERT は変更なし。DELETE ポリシーがあれば削除せず NOTICE）。anon / authenticated からテーブル単位の UPDATE を REVOKE し、authenticated に `UPDATE (status)` だけを GRANT。DB 関数 `public.get_product_requests_for_site_admin()`（SECURITY DEFINER・STABLE・`SET search_path = pg_catalog, public`。`teams` / `users` を LEFT JOIN して `team_name` / `requester_name` を返す。サイト管理者以外は 42501。EXECUTE は authenticated のみで PUBLIC・anon・service_role から剥がす）を追加。冪等。`20260928000003` の後に適用。本番はユーザーの確認後に Claude が `apply_migration` で適用済み |
| `20260928000005_events_map_urls_and_deadline.sql` | 予定の地図リンクと出欠締切の廃止（ADR-0072）。`events` に `location_map_url` / `meeting_place_map_url`（TEXT、NULL 可）を追加し、CHECK 制約 `events_location_map_url_format` / `events_meeting_place_map_url_format`（2000文字以下・空白/制御文字なし・https の Google マップのホストに限る正規表現〔`~*`〕。ホストの直後は `/` `?` `#` か末尾）を張る。`rsvp_deadline` の既存の値を NULL にし、COMMENT で廃止と明記（列は残す。旧アプリとの切り替えの間の保存が失敗しないよう `IS NULL` の CHECK は入れない）。`end_at` は DB の変更不要で COMMENT（NULL = 未定）だけ追加。RLS の変更なし。冪等。本番はユーザーの確認後に Claude が `apply_migration` で適用済み（maps.google.co.jp を追加した後）。アプリの push 後に `rsvp_deadline` を NULL にする UPDATE を再実行する予定 |
| `20260928000006_player_measurements_update_delete_policies.sql` | 身体測定・体力測定の書き込みポリシーの作り直し（ADR-0073、案B）。`player_measurements` / `player_fitness_records` の INSERT / UPDATE / DELETE / ALL のポリシーを `pg_policies` から名前に依存せず全削除し、INSERT / UPDATE / DELETE の6本を再作成（SELECT は変更なし）。6本すべてに、選手の所属チームと記録の `team_id` の一致（`EXISTS (SELECT 1 FROM players p WHERE p.id = <表>.player_id AND p.team_id = <表>.team_id)`）と実行者の在籍（`is_active = true`）を必須にし、UPDATE は USING と WITH CHECK の両方にかける。身体測定は director / coach / `is_admin` または保護者の自分の子（`user_children` と `team_members` を JOIN）、体力測定は director / coach / `is_admin` だけ。以前は DELETE のポリシーがなく、UPDATE に WITH CHECK がなかった（退団者の書き込み・保護者の `team_id` 付け替え・監督・コーチの `player_id` 書き換えが可能だった）。冪等。本番はユーザーの確認後に Claude が `apply_migration` で適用済み（2026-09-29） |
| `20260928000007_players_card_image_url.sql` | マイ選手カード専用の写真（ADR-0074）。`players.card_image_url`（TEXT、NULL 可）を追加し COMMENT を付ける。`card_photo_url`（アイコン画像）は変更なし。RLS の変更なし（書き込みは既存の `players` UPDATE ポリシーと `avatars` の INSERT / UPDATE ポリシーで許可される。本番の `pg_policies` で確認済み）。冪等（`ADD COLUMN IF NOT EXISTS`）。本番適用済み（2026-09-29） |
| `20261004000001_player_tasks.sql` | 選手の課題（F-STAT-006、ADR-0075）。`player_tasks` / `player_task_comments` を作成（`CREATE TABLE IF NOT EXISTS`）し、RLS（SELECT / INSERT、`player_tasks` のクリア専用 UPDATE。DELETE なし）と、トリガ（`player_tasks_guard_update`: クリア以外の変更・クリア済みの更新を拒否し `cleared_at` を `now()` に。`player_tasks_set_created_at`: 両テーブルの `created_at` を `now()` に）を設定する。冪等（ポリシー・トリガは DROP IF EXISTS → CREATE）。**本番は push 前に適用する**（未適用の環境では、成長ダッシュボードの「取り組み中の課題」が「課題を読み込めませんでした」、課題画面が「課題の取得に失敗しました」になる。ダッシュボードの他の表示は影響を受けない） |
| `20261004000002_player_tasks_edit_delete_admin.sql` | 選手の課題の編集・削除とサイト管理者の権限（F-STAT-006、ADR-0076）。`player_tasks.updated_at` を追加（`ADD COLUMN IF NOT EXISTS`）。両テーブルの SELECT・INSERT とクリア用 UPDATE の役割条件に `public.is_site_admin()` を追加し、編集用 UPDATE（`player_tasks_update_edit`）・DELETE（`player_tasks_delete`）を追加。`player_tasks_guard_update` を差し替え（本文の編集は登録者本人のみ・本文とクリアの同時変更を拒否・`updated_at` を `now()` に）、登録時のトリガを `player_tasks_set_insert_times` に変更。冪等（ポリシー・トリガは DROP IF EXISTS → CREATE、関数は CREATE OR REPLACE）。`20261004000001` の適用後に実行し、以後 `20261004000001` は再実行しない（トリガ関数が旧版に戻る）。**本番は push 前に適用する** |
| `20261004000003_players_sex.sql` | 選手の性別と anon の列単位の権限（F-STAT-005、ADR-0077）。`players.sex`（TEXT、NULL 可、CHECK `'male'` / `'female'`）を追加し、`REVOKE SELECT ON players FROM anon; GRANT SELECT (id, name, number, position) ON players TO anon;` で未ログインが読める列を公開試合 API に必要な列だけにする（authenticated・service_role は変更なし）。冪等（`ADD COLUMN IF NOT EXISTS`、REVOKE / GRANT は再実行可）。**本番は push 前に適用する**（適用前に、anon に効くポリシーが `players` の上記4列以外を参照していないか `pg_policies` で確認する） |
| `20261004000004_games_live_count.sql` | 実況中継のカウント表示（F-SCR-004、ADR-0078）。`games.live_balls`（SMALLINT NOT NULL DEFAULT 0、CHECK 0〜3）/ `live_strikes`（同、CHECK 0〜2）を追加。ライブ入力で投球ごとに更新し、`live_inning` / `live_half` が復元位置と一致する場合のみ表示・復元に使う。RLS 変更なし（`games_update` は行単位）。冪等（`ADD COLUMN IF NOT EXISTS`。ローカルの PostgreSQL 16 で2回適用を確認）。**本番は push 前に適用する** |
| `20261004000005_public_page_settings_and_player_names.sql` | 公開ページの設定列と選手名（F-SCR-005、ADR-0079）。`teams` に `public_page_enabled` / `show_player_names` / `show_player_stats`（BOOLEAN NOT NULL DEFAULT false）を `ADD COLUMN IF NOT EXISTS` で追加し（本番には3列が無かった）、列が既にある環境も `ALTER COLUMN ... SET DEFAULT false` で既定値をそろえる（既存行の値は変えない）。`players_select_public`・`teams_select_public` を `DROP POLICY IF EXISTS` で削除（本番には無かった）。anon の `players` の列 GRANT（`20261004000003`）は変更しない。冪等（ローカルの PostgreSQL 16 で、本番相当〔3列・2ポリシーなし〕とリポジトリ相当〔あり〕の両方に2回適用を確認）。**本番は push 前に適用する**。適用後、既存の公開試合は各チームが設定画面で公開ページをオンにするまで 404 になる |
| `20261005000001_drop_teams_select_by_invite_code.sql` | 誰でも全チームの全列（招待コードを含む）を読めた `teams_select_by_invite_code` を `DROP POLICY IF EXISTS` で削除（F-AUTH-003、ADR-0080）。招待コードからの検索は `/api/teams/invite/[code]`、他チームの基本情報は `/api/teams/basic-info`（どちらも service role）。`20260330100001` の同ポリシーはコメント化。削除系のため、push → Vercel のデプロイ完了（READY）確認 → 適用の順で反映した（ADR-0082） |
| `20261005000002_drop_public_game_detail_policies.sql` | 公開試合の出場登録・選手成績・プレー記録を anon で読めた `lineups_select_public` / `stats_select_public` / `pbp_select_public` を削除（F-SCR-005、ADR-0080。本番で anon から `player_game_stats` 18行・`game_play_by_play` 23行が読めていた）。公開ページのデータは公開試合 API が service role で取得する。`games` の公開ポリシーは変更しない。`20260502000006` には削除の注記を追記。適用の順は上と同じ（push → READY 確認 → 適用、ADR-0082） |
| `20261005000003_drop_games_select_public.sql` | 未ログインで公開試合の全列（メモ・共有トークンなど）を読めた `games_select_public`（本番は `USING (is_public = true)`）と、リポジトリにだけある `games_select_public_live` を `DROP POLICY IF EXISTS` で削除（F-SCR-005、ADR-0083）。公開ページの試合は `public-game.ts` / `public-team.ts` が service role で取得する。`games_select_team` は変更しない。`20260502000005` / `20261005000002` には削除の注記を追記。**削除系: push → Vercel のデプロイ完了（READY）確認 → 適用**（ADR-0082） |
| `20261005000004_team_search_directory.sql` | チーム検索用のビュー `team_search_directory`（`team_profiles.is_public = true` と `teams` の結合。id・team_id・紹介文・ホームグラウンド・活動日・人数・チーム名・地域・リーグ・ロゴだけ）を作成（F-INTER-002〜004、ADR-0083）。`security_invoker = true`、`PUBLIC` / anon / authenticated から権限を外し service_role にだけ SELECT を付与。`/api/teams/search` が読む。`CREATE OR REPLACE VIEW` で冪等。**追加系: 本番に適用してから push**（ADR-0082） |
| `20261005000005_add_softball_throw.sql` | `player_fitness_records.softball_throw`（NUMERIC(5,1)、ソフトボール投げ・m）を追加し、既存の `throw_distance`（遠投）の値をすべて `softball_throw` に移して `throw_distance` を NULL にする（F-STAT-002、ADR-0085）。列の追加と移行は `information_schema.columns` で `softball_throw` が無いときだけ `DO` ブロックで行うため、再実行しても適用後に入力した遠投は移らない。**追加系: 本番に適用してから push**（ADR-0082。本番適用済み） |
| `20261006000001_allow_parent_create_games.sql` | 試合登録を保護者もできるようにする（F-SCR-003、ADR-0089）。既存の `games_insert` / `game_lineups_insert` は変えず、`games_insert_parent`（在籍中の parent が `created_by = auth.uid()` の自チームの試合だけ INSERT）と `game_lineups_insert_parent`（在籍中の parent が、自分が登録した同じチームの試合に、そのチームの選手だけ INSERT）を `DROP POLICY IF EXISTS` → `CREATE POLICY` で追加（冪等、`TO authenticated`）。UPDATE / DELETE・ライブ入力系のポリシーは変更しない。**作成済み・本番未適用（ユーザーが本番に適用する）**。`20261006000002` で両ポリシーを削除し、在籍中メンバー用に置き換えた |
| `20261006000002_allow_all_members_create_games.sql` | 試合登録を在籍中のメンバー全員（役割を問わない）ができるようにする（F-SCR-003、ADR-0090）。`20261006000001` の `games_insert_parent` / `game_lineups_insert_parent` を `DROP POLICY IF EXISTS` で削除し、`games_insert_member`（在籍中のメンバーが `created_by = auth.uid()` の自チームの試合だけ INSERT）と `game_lineups_insert_member`（在籍中のメンバーが、自分が登録した同じチームの試合に、そのチームの選手だけ INSERT）を `DROP POLICY IF EXISTS` → `CREATE POLICY` で作成（冪等、`TO authenticated`）。既存の `games_insert` / `game_lineups_insert`、UPDATE / DELETE・ライブ入力系・`player_game_stats` のポリシーは変更しない。0001 が未適用でも、0001 → 0002 の順でも 0002 だけでも同じ結果になる。**作成済み・本番未適用（ユーザーが本番に適用する）** |
| `20261006000003_open_player_task_counts.sql` | メンバー画面の選手カードの課題の件数（F-STAT-006、ADR-0092）。DB 関数 `public.get_open_player_task_counts(p_team_id uuid) RETURNS TABLE (player_id uuid, open_count integer)` を `CREATE OR REPLACE` で追加（`LANGUAGE sql`・`STABLE`・`SECURITY DEFINER`・`SET search_path = public`）。`player_tasks` の `cleared_at IS NULL` の行を `player_id` ごとに数え、`auth.uid()` がそのチームの在籍中（`team_members.is_active = true`）のメンバーでなければ 0 行を返す。PUBLIC・anon から EXECUTE を剥がし、authenticated にだけ付ける。`player_tasks` / `player_task_comments` のテーブル・RLS は変更しない。冪等。**作成済み・本番未適用（ユーザーが本番に適用する）**。適用前はメンバー画面の課題の件数バッジが出ないだけで、画面の他の部分は表示される |
| `20261010000001_family_attendance.sql` | 家族（他の保護者）の出欠代理入力（F-CAL-004、ADR-0102）。(1) 保護者行（`player_id IS NULL`）の重複を `responded_at` の新しい行を残して解消し、`idx_event_attendances_event_user`（`20260331000004` と同じ部分 UNIQUE）を `IF NOT EXISTS` で作成。(2) `public.is_family_guardian(target_user_id uuid, target_team_id uuid) RETURNS boolean`（`LANGUAGE sql`・`STABLE`・`SECURITY DEFINER`・`SET search_path = public`。`auth.uid()` と対象が、そのチームで同じ `player_id` を `user_children` で共有し双方とも在籍中で、自分自身でないとき true。EXECUTE は authenticated のみ）。(3) `event_attendances_insert` を `20260501000002` の定義のまま作り直し、`player_id IS NULL AND responded_by = auth.uid() AND is_family_guardian(user_id, team_id) AND イベントが同じチーム` を OR で追加。`event_attendances_update` は変更しない。冪等。**2026-10-10 に Claude が本番適用（push 前）** |
| `20261010000002_align_event_attendances_update_policy.sql` | 本番の `event_attendances_update` が `20260403000001` の定義のまま（captain なし・`is_active` 条件なし・WITH CHECK なし）だったため、`DROP POLICY IF EXISTS` → `CREATE POLICY` で `20260501000002` と同じ定義（USING・WITH CHECK とも「在籍中の director / vice_president / captain / coach または `is_admin`」・`user_id = auth.uid()`・`user_children` 経由の `player_id`）に作り直す。`is_family_guardian` の条件は UPDATE に入れない（ADR-0102）。他のポリシー・関数・インデックスは変更しない。冪等。**2026-10-10 に Claude が本番適用（push 前）** |
| `20261015000001_get_event_detail.sql` | 予定詳細の取得をまとめる関数 `get_event_detail(p_event_id uuid, p_include_day_off_attendance boolean DEFAULT false) RETURNS jsonb`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`）。予定本体・添付画像・出欠の全行（選手名・回答者の表示名と写真つき）・在籍中の選手・在籍中のメンバーの区分・回答者の続柄を返す（練習なしは出欠を NULL）。呼び出した人の RLS がそのまま効く（見えない予定は NULL）。`anon` からは EXECUTE を取り消し `authenticated` のみ。RLS・テーブルの変更なし。**2026-10-15 に Claude が本番適用（push 前。MCP apply_migration、schema_migrations に `20261015015917 get_event_detail` と、出欠の行・続柄の並び順の指定を外した `20261015020904 get_event_detail_scan_order` の 2 件）**。本番の関数本体はファイルと一致（md5 で確認）。ADR-0105 |
| `20261020000001_get_home_summary.sql` | ホーム画面の取得をまとめる関数 `get_home_summary(p_team_id uuid, p_today_start timestamptz, p_post_limit / p_event_limit / p_game_limit / p_goal_limit integer DEFAULT 3) RETURNS jsonb`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`）。最新の連絡＋投稿者・直近の予定・進行中の試合＋ラインナップ・プレー記録・選手交代・最近の試合結果・おすすめ商品・チームチャレンジ・自分（`auth.uid()`）の子供の進行中の目標を返す。呼び出した人の RLS がそのまま効く。`anon` からは EXECUTE を取り消し `authenticated` のみ。RLS・テーブルの変更なし。**2026-10-20 に Claude が本番適用（push 前。MCP apply_migration）**。本番の関数本体はファイルと一致（md5 で確認）。ADR-0106 |
| `20261020000002_shared_signed_urls.sql` | avatars の共有署名URL（ADR-0107）。テーブル `shared_signed_urls`（PK `(bucket, cache_key)`。`cache_key` = パス＋保存済み URL の `?t=`、`path`、`signed_url`〔NULL = ファイルなし〕、`expires_at`、`created_at`）。RLS 有効・anon / authenticated には常に false のポリシー `shared_signed_urls_no_user_access` だけ・テーブル権限も外し、service_role にだけ SELECT / INSERT / UPDATE / DELETE。関数 `get_shared_avatar_urls(p_user_id uuid, p_cache_keys text[]) RETURNS TABLE (cache_key, allowed, signed_url, expires_at, has_entry)`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`。allowed は avatars の storage の SELECT ポリシーと同じ条件〔パスの先頭のチームの在籍中のメンバー。文字列で比較〕）。EXECUTE は service_role のみ。**2026-10-20 に Claude が本番適用（push 前。MCP の apply_migration が「Invalid or expired requestState」で通らず Management API で適用したため schema_migrations には記録なし）**。本番の関数本体はファイルと一致（md5）。全メンバー × avatars の全ファイル 5,766 組で storage のポリシーと判定が一致 |
| `20261020000003_get_my_context.sql` | アプリ起動時の自分の情報をまとめる関数 `get_my_context() RETURNS jsonb`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`）。`auth.uid()`・在籍中の所属（team_members の id・permission_group・is_admin ＋ teams 全列）・users（全列）・user_children（全列）＋ players（全列）＋ チーム名を返す（並び順の指定なし）。呼び出した人の RLS がそのまま効く。`anon` からは EXECUTE を取り消し `authenticated` のみ。RLS・テーブルの変更なし。**2026-10-20 に Claude が本番適用（push 前。MCP apply_migration）**。本番の関数本体はファイルと一致（md5）。ADR-0108 |
| `20261020000004_get_calendar_data.sql` | カレンダー画面の取得をまとめる関数 `get_calendar_data(p_team_id uuid, p_attending_statuses text[]) RETURNS jsonb`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`）。events（全列・start_at の昇順）・その予定の「参加」の出欠行（event_id・player_id・user_id・status）・「参加」した保護者のうち続柄が「父」の user_id を返す（集計は TypeScript）。呼び出した人の RLS がそのまま効く。`anon` からは EXECUTE を取り消し `authenticated` のみ。RLS・テーブルの変更なし。**2026-10-20 に Claude が本番適用（push 前。MCP apply_migration）**。本番の関数本体はファイルと一致（md5）。ADR-0109 |
| `20261025000001_avatar_signed_urls.sql` | avatars の共有署名URLの保存先をパスごとに 1 行にする（ADR-0111）。テーブル `avatar_signed_urls`（PK `path`、`version`〔保存済み URL の `?t=`。空文字可〕、`signed_url`〔NULL = ファイルなし〕、`expires_at`、`updated_at`）。RLS 有効・anon / authenticated には常に false のポリシー `avatar_signed_urls_no_user_access` だけ・テーブル権限も外し、service_role にだけ SELECT / INSERT / UPDATE / DELETE。関数 `get_avatar_signed_urls(p_user_id uuid, p_paths text[]) RETURNS TABLE (path, version, signed_url, expires_at, has_entry)`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`）は avatars の storage の SELECT ポリシーと同じ条件〔パスの先頭のチームの在籍中のメンバー。文字列で比較〕を満たすパスの行だけを返す。EXECUTE は service_role のみ。**2026-10-26 に Claude が本番適用（push 前。MCP の apply_migration が「Invalid or expired requestState」で通らず Management API で適用したため schema_migrations には記録なし）**。本番の関数本体はファイルと一致（md5） |
| `20261025000002_drop_shared_signed_urls.sql` | 旧テーブル `shared_signed_urls`・旧関数 `get_shared_avatar_urls`（`20261020000002`）を削除（ADR-0111）。デプロイ前のコードが使うため、新しいコードのデプロイ完了後に適用する。**2026-10-26 に Claude が本番適用（第31弾のデプロイ後、旧関数の呼び出しが edge_logs で約 50 分止まったことを確認してから。Management API、schema_migrations には記録なし）** |
| `20261026000001_unread_counts_realtime.sql` | ヘッダーの未読件数の Realtime 化（ADR-0113）。`notifications` を publication `supabase_realtime` に追加（追加済みなら何もしない）。関数 `broadcast_team_post_change()`（`LANGUAGE plpgsql SECURITY DEFINER`、`search_path = public`。`realtime.send({op}, 'post_changed', 'team-posts:' || team_id, true)`。EXECUTE は PUBLIC・anon・authenticated から外す）と posts の `AFTER INSERT OR DELETE` トリガ `posts_broadcast_change`。`realtime.messages` の SELECT ポリシー `team_posts_broadcast_read_active_member`（authenticated。`extension = 'broadcast'` かつトピックが `team-posts:{在籍中のチーム}`）。**2026-10-26 に Claude が本番適用（push 前。ロールバック付きトライアル → Management API で適用。schema_migrations には記録なし）**。本番の関数本体はファイルと一致（md5） |
| `20261102000001_get_unread_counts.sql` | ヘッダーの未読件数をまとめる関数 `get_unread_counts(p_team_id uuid) RETURNS jsonb`（`LANGUAGE sql STABLE SECURITY INVOKER`、`search_path = public`）。`notifications`〔自分の `is_read = false`〕と `posts`〔`p_team_id` の連絡のうち自分の `post_read_status` がないもの。NULL なら 0〕の件数を返す。呼び出した人の RLS がそのまま効く。`anon` からは EXECUTE を取り消し `authenticated` のみ。RLS・テーブルの変更なし。**2026-11-02 に Claude が本番適用（push 前。MCP apply_migration）**。本番の関数本体はファイルと一致（md5）。ADR-0113 |
| `20261102000002_drop_unread_counts_realtime.sql` | `20261026000001` で追加したものを削除（ADR-0113）: posts のトリガ `posts_broadcast_change`・関数 `broadcast_team_post_change`、`realtime.messages` のポリシー `team_posts_broadcast_read_active_member`、publication `supabase_realtime` の `notifications`（入っていれば外す。それ以前は publication は空）。notifications・posts・post_read_status の RLS は変更なし。旧デプロイのブラウザが購読している間は外さないため、新しいコードのデプロイ後に適用する。**2026-11-02 に Claude が本番適用（第38弾のデプロイ後、旧コードの WebSocket・HEAD notifications / posts が edge_logs で 50 分止まり、Realtime のテナントが停止・realtime.subscription 0 件・レプリケーションスロットなしを確認してから。MCP apply_migration）**。適用後、テスト用チームで連絡を作成・削除しても realtime.messages の行数が変わらないことを確認 |
| `20261121000001_ledger_receipt_items.sql` | 収支台帳のレシート読取り（ADR-0115）: 明細テーブル `ledger_entry_items`（RLS は SELECT / INSERT を会計の5ロール・在籍条件・`TO authenticated`。UPDATE / DELETE なし）、関数 `create_ledger_entry_with_items(p_team_id, p_entry_type, p_category, p_description, p_amount, p_entry_date, p_receipt_url, p_items jsonb) RETURNS ledger_entries`（`SECURITY INVOKER`・`search_path = pg_catalog, public`・anon は実行不可。台帳 1 件と明細を 1 トランザクションで登録し、`recorded_by` は `auth.uid()` に固定。金額 1 円以上・明細 100 行まで・`p_receipt_url` は自チームの receipts のパスだけを受け付け、業務エラーは P0001 と日本語メッセージ）、private バケット `receipts`（10MB・JPEG / PNG。SELECT / INSERT = 会計の5ロール、DELETE = アップロードした本人が台帳から参照されていない画像だけ）。冪等（`BEGIN` / `COMMIT`）。**本番適用済み（2026-11-21、apply_migration で push 前に適用。適用後に `pg_policies`・バケット・関数の権限を確認し、実在の会計を管理できるメンバーでの登録成功〔明細 2 行・記録者の固定〕、不正な画像 URL・金額 0 の拒否、保護者の登録・閲覧の拒否を確認した〔確認後に強制ロールバック〕）** |
| `20261121000003_accounting_periods_grade_fees.sql` | 会計期間・学年別の会費・期会費の請求（ADR-0117）: `accounting_periods` と関数 `set_accounting_periods(p_team_id, p_periods jsonb)`、`fee_settings.frequency` の CHECK 制約（`per_period` を追加）、`fee_setting_grade_amounts` と関数 `save_fee_setting(p_id, p_team_id, p_name, p_amount, p_frequency, p_description, p_grade_amounts jsonb)`、`invoices.period_label / period_start / period_end`（3 つとも NULL か 3 つとも値あり）、`invoice_items.player_id`、`update_invoice_with_items` の作り直し（引数は同じ。明細の `fee_setting_id` / `player_id` を同じチームのものに限って引き継ぐ）、関数 `create_period_invoices(p_team_id, p_fee_setting_id, p_title, p_due_date, p_notes, p_period_label, p_period_start, p_period_end, p_invoices jsonb) RETURNS SETOF invoices`（請求先は選手の保護者かつ在籍中のメンバー、選手は在籍中、同じ期・会費設定・選手の請求〔キャンセル済みを除く〕があれば拒否、合計は明細から計算、チーム + 期で advisory lock）。関数はすべて `SECURITY INVOKER`・`search_path = pg_catalog, public`・anon は実行不可で、業務エラーは P0001 と日本語メッセージ。冪等（`BEGIN` / `COMMIT`）。**本番適用済み（2026-11-21、apply_migration で push 前に適用。適用後に、亀山クラブの実在の会計を管理できるメンバーで、期の置き換え・会費設定と学年別の金額の保存と更新・期会費の請求の作成・二重請求と保護者でない請求先の拒否・請求の編集での選手の引き継ぎを確認し、保護者では期の設定・会費設定・請求の作成がすべて拒否されることを確認した〔確認後に強制ロールバック。本番のデータは変更していない〕）** |
| `20261213000001_sync_schema_with_production.sql` | 本番にだけあったスキーマをマイグレーションに取り込む（2026-12-13、Issue #141、ADR-0127）。`team_favorites` テーブル（インデックス 2・RLS・自分の行だけ読み書きできるポリシー 3）、`team_members.experience` / `motivation` / `profile_photo_url`、`team_profiles` の公開ページ用 4 列と `public_page_slug` の一意制約（アプリは未使用）、`games.share_token` を uuid → text にして一意制約を追加、関数 `generate_share_token()`（アプリは未使用）、`games.is_home` / `inning_scores` の既定値、`game_play_by_play` / `game_substitutions` のインデックスの名前と列。すべて「無ければ作る・違えば直す」形で、本番に流しても DDL は実行されない。開発プロジェクトには適用が必要 |
| `20261213000002_shop_policies_match_production.sql` | ショップ 4 テーブルのポリシーを本番（サイト管理者限定）の 16 個に揃える（2026-12-13、Issue #141、ADR-0127）。16 個以外を削除し、16 個のうち無いものを作る。開発プロジェクトに残っていた旧ポリシー（`*_admin`、`shop_products_select_all`）を削除するためのもの。本番と、マイグレーションを先頭から適用した環境では何も実行されない |
| `20261219000001_update_ledger_entry_with_items.sql` | 収支台帳の登録済みの収支の修正（2026-12-19、Issue #145、ADR-0129）: `ledger_entry_items` の DELETE ポリシー `ledger_entry_items_delete`（会計の5ロール・在籍条件・親台帳との `team_id` 一致・`TO authenticated`）、関数 `update_ledger_entry_with_items(p_entry_id, p_entry_type, p_category, p_description, p_amount, p_entry_date, p_items jsonb) RETURNS ledger_entries`（`SECURITY INVOKER`・`search_path = pg_catalog, public`・anon は実行不可。対象行を `FOR UPDATE` でロックし、`payment_id` のある行は拒否。台帳本体の更新と明細の置き換えを 1 トランザクションで行い、削除件数が既存件数と違えば例外。`receipt_url` は引数に取らない。入力検証は登録関数と同じで、業務エラーは P0001 と日本語メッセージ）、`ledger_entry_items` のテーブルコメントの更新。`ledger_entries_update` は変更しない。すべて「無ければ作る・違えば直す」形で、適用済みの環境では DDL は実行されない。**本番・開発とも未適用（適用はオーナーが手動で行う。アプリのデプロイより先に適用する）** |
| `20261219000002_ledger_edit_delete_permissions.sql` | 収支台帳の登録済みの収支の削除と、修正・削除できる人の絞り込み（2026-12-19、Issue #147、ADR-0130）: 3 つのポリシーを「在籍中の会計（treasurer）、または個別付与のチーム管理者（`is_admin` かつ役員〔director / president / vice_president〕以外）」・`TO authenticated` にそろえる。`ledger_entries_delete`（新規。加えて `payment_id IS NULL`）、`ledger_entries_update`（作り直し。従来は会計の5ロール）、`ledger_entry_items_delete`（作り直し。従来は会計の5ロール。親台帳との `team_id` 一致の確認は残す）。SELECT / INSERT のポリシー、関数 `update_ledger_entry_with_items`、Storage のポリシーは変更しない。削除用の関数は作らない（台帳 1 行の削除で、明細は外部キーの CASCADE で消える）。「無いとき・定義が違うときだけ作り直す」形で、適用済みの環境では DDL は実行されない。**本番・開発とも未適用（適用はオーナーが手動で行う。アプリのデプロイより先に適用する）** |

---

## 6. Supabase Storage バケット一覧

| バケット名 | 公開設定 | 用途 | アクセス制御 |
|-----------|---------|------|------------|
| `team-assets` | public（継続） | チームロゴ・バナー（`{teamId}/logo.{ext}`・`{teamId}/banner.{ext}`）・商品画像（`shop/{productId}/...`） | 閲覧は公開（公開URLは RLS を通らない）。Storage API 経由の SELECT / INSERT / UPDATE / DELETE は、ブランディング枝が在籍中の director / is_admin、`shop/` 枝がサイト管理者（`is_site_admin()`）に限定（`20260831000003` で新設、`20260901000001` で SELECT 追加と `shop/` 枝を追加、`20260928000003` で `shop/` 枝を在籍中の is_admin からサイト管理者に変更）。SELECT を書き込み主体のみに絞るのは、移設待ちの旧選手顔写真（`{teamId}/players/*`）が storage API の list で列挙されるのを防ぐため。**public バケットのため HEIC/HEIF は受け付けず、必ずクロッパー（canvas 再エンコード = EXIF 除去）経由でアップロードする（ADR-0039）**。選手顔写真の保存先としての利用は廃止（`avatars` へ移行、ADR-0022。既存写真は `scripts/migrate-player-photos.mjs` で移設） |
| `post-images` | public（継続） | 連絡投稿の画像（`posts/{teamId}/{timestamp}_{random}.{ext}`） | 閲覧は公開（公開URLは RLS を通らない）。Storage API 経由の SELECT は在籍チームメンバーのみ。アップロードは在籍中かつ投稿権限のあるロール（`posts` の `posts_insert` と同一集合。`20260912000003` 適用後は**在籍中のチームメンバー全員**）、削除は owner または在籍中の director / is_admin（`posts_delete` と整合）。ポリシーは `20260831000002` で新設（それ以前は1本も存在せず画像添付が常に RLS エラーだった）。アップロード前に `stripExif` で EXIF/GPS を除去。private 化は別途検討（TODO。バケット自体はマイグレーション外で作成されたもの。ADR-0035） |
| `event-attachments` | public（`20260910000001` で作成） | イベントの添付画像（`{teamId}/{eventId}/{random}.{ext}`） | 閲覧は公開（公開URLは RLS を通らない）。Storage API 経由の SELECT は在籍チームメンバーのみ。INSERT は在籍中かつイベント編集権限のあるロール（`20260912000003` 適用後は parent 以外の全ロール + is_admin）、DELETE は owner または在籍中のイベント編集権限のあるロール。`teamId` は第1セグメントで text 比較。アップロード前に `stripExif` で EXIF/GPS を除去する（HEIC / HEIF は変換できず EXIF が残る）。2026-09-28 第8弾で作成時からも添付できるようになった（練習なしを除く全種別）。public のため URL を知っていればチーム外からも閲覧できる点は既知の課題（別作業、ADR-0072） |
| `avatars` | private | 選手顔写真（アイコン画像 `avatars/{teamId}/{playerId}.{ext}`、マイ選手カード専用の写真 `avatars/{teamId}/{playerId}-card.jpg`〔常に JPEG に描き直して保存、ADR-0074〕）と、それぞれの一覧用サムネイル `{元のファイル名}-thumb.webp`（長辺 320px。WebP、書き出せないブラウザでは中身が JPEG。2026-10-06 以降の保存分は Cache-Control 1年、ADR-0095） | 表示は署名URL。閲覧は在籍（`is_active = TRUE`）チームメンバーのみ。書き込みは在籍メンバーまたは自分の子（`user_children`）のパスのみ（ADR-0023）。削除は owner または director / coach / vice_president / is_admin |
| `albums` | private（`20260810000006` 適用後） | アルバム写真 | 表示は署名URL。閲覧・アップロードは在籍チームメンバーのみ。削除は owner または director / publicity / is_admin |
| `scorebooks` | private（`20260810000006` 適用後） | スコアブック画像 | 表示は署名URL。閲覧は在籍チームメンバーのみ、アップロードは在籍中の director / coach / is_admin（`20260901000002` で is_admin を追加し、UI の `canManageScorebook` と一致させた）。削除は owner または director / coach / is_admin。アップロードは private バケット行きだが、画面側で HEIC を含む形式チェックと `stripExif` を実施 |
| `receipts` | private（`20261121000001` で作成） | 収支台帳のレシート・領収書画像（`{teamId}/{ランダムなID}.jpg`。10MB まで、JPEG / PNG のみ） | 表示は署名URL。閲覧・アップロードは在籍中の会計の5ロール（director / president / vice_president / treasurer / is_admin）のみ。削除は、アップロードした本人が、台帳（`ledger_entries.receipt_url`）から参照されていない画像に対してだけ（記入に失敗したときの後始末用。記入済みの画像は削除できない）。アップロード前に `stripExif` で EXIF/GPS を除去して JPEG に描き直す（ADR-0115） |

※ private バケットの画像表示は署名URL方式（有効期限3600秒、クライアントサイド署名・RLS準拠。ADR-0021）。DB の URL カラムは public URL 形式の文字列を「バケット+パスの識別子」として保存する。
※ バケット private 化（`20260810000006`）は署名URL対応コードのデプロイ・写真移設後に手動適用する（段階適用手順は ADR-0025 を参照）。
※ 各バケットの削除権限は対応するテーブル側 RLS と整合させる（対照表は `20260810000003_fix_storage_delete_policies.sql` のコメントおよび ADR-0017 を参照）。
※ パス内の `teamId` の位置はバケットごとに異なる（`albums`/`avatars`/`scorebooks` は先頭セグメント、`post-images` は `posts/` に続く**第2セグメント**）。ポリシー追加時は既存のアップロードコードのパス構成を必ず確認する。照合は `::uuid` キャストではなく text 比較で行う（想定外のパス形式のオブジェクトが同居してもキャストエラーでクエリ全体が失敗しないようにするため）。

---

## 7. セキュリティアーキテクチャ

### 7.1 認証・認可

| レイヤー | 仕組み |
|---------|-------|
| 認証 | Supabase Auth（JWT）。クライアント側は `NEXT_PUBLIC_SUPABASE_ANON_KEY` を使用 |
| 認可（DB） | PostgreSQL RLS（Row Level Security）。全テーブルに必須設定。`team_id` による行レベル分離 |
| 認可（API） | `src/app/api/` 内で `createServerClient()`（SERVICE_ROLE_KEY）を使用。ビジネスロジックで権限検証。リクエスタは Authorization ヘッダのトークンで解決する。service_role で書き込み・削除を行う API（`resolveRequester`・`requireTeamAdmin`・`requireMemberManager` を使うもの、`/api/teams/join`・`/api/users/children`・`/api/notifications/line`・`/api/players/fitness/bulk`・`/api/inter-team/calendar`）と、パスワード・メールアドレスの変更（`/api/auth/update-credentials`）・ログイン（`/api/auth/email`）は `getUser(token)`（`fetchVerifiedUserId`）でセッションが有効なことまで確かめる。読み取りだけの API（`/api/scorebook/analyze`・`/api/teams/search`・`/api/teams/basic-info`・`GET /api/teams/players`）は `verifyAccessToken` / `resolveRequesterForRead`（`getClaims(token)`。ES256 の署名・有効期限・`role = authenticated` を検証）（ADR-0104） |
| 認可（UI） | `usePermission` フック。`permission_group` と `is_admin` フラグで画面レベルの権限制御。ナビゲーション（PC サイドバーの `SIDEBAR_ITEMS`〔`src/app/(main)/layout.tsx`〕とモバイルのメニューの `MENU_ITEMS`〔`src/app/(main)/menu/page.tsx`〕）の表示条件は、同じ `usePermission` の関数・`roles.ts` の定数で判定して一致させる。サイドバーは `requiredPermissions`（権限グループの一覧。`hasPermission` で判定）と `visible`（`usePermission` の関数を使う条件）を持ち、両方を指定した項目は両方を満たすときだけ表示する（ADR-0058）。表示の出し分けは導線の整理であり、各ページのガードと RLS が本来の防御。`usePermission` はチーム内の権限判定専用で、全チーム横断のサイト管理者（ショップの商品管理）は `useSiteAdmin`（`src/hooks/useSiteAdmin.ts`。DB 関数 `is_site_admin()` を RPC で呼び、RLS と同じ条件で判定。判定中は `isLoading`、失敗時は false〔fail-closed〕。判定はマウント時に1回）で判定する（ADR-0070） |
| 認可（RLS・自己参照回避） | `team_members` のように「自テーブルへの所属」を条件にする RLS は、自己参照サブクエリ（`team_id IN (SELECT ... FROM team_members ...)`）を直接書くと Postgres が無限再帰（42P17）と判定し適用できない場合がある。`get_my_team_ids()`（SECURITY DEFINER・`uuid[]` 戻り・`= ANY (...)` で比較）のように、対象テーブルを読む処理を関数に閉じ込めてポリシーからは関数呼び出しのみにする回避パターンを採用する（ADR-0031） |

### 7.2 マルチテナント設計

- 全テーブルに `team_id` カラムを持ち、RLSポリシーで `team_id` が一致するレコードのみアクセス可能
- 1ユーザー1チーム制限: `team_members` テーブルで制御
- チーム間のデータ漏洩防止: `team_id` ベースのRLSが第一の防衛線
- メンバー管理系の書き込み（承認・拒否・退会・ロール変更）は RLS と `usePermission` / API 側認可ヘルパー（`canManageMembersRole`、`requireMemberManager`）の条件を一致させ、無音の0件更新（fail-silent）を避ける（クライアント側は更新行数を検証して fail-loud にする）
- 会計（会費設定・請求の作成・編集・キャンセル・入金記録・収支台帳）のロールは、画面側を `src/lib/utils/roles.ts` の `ACCOUNTING_MANAGER_GROUPS`（director / president / vice_president / treasurer。is_admin は `hasPermission` 側で常に許可）に集約し、`usePermission` の `canManageFees` / `canRecordPayments` と会計画面はこの定数で判定する。RLS（`20260923000006` の管理用ポリシー14本）と要件定義書 2.2・5.1 を同じ5ロールに一致させる（ADR-0057）。`canViewLedger` と PC サイドバーの「会計」の表示もこの定数で判定する（ADR-0058）。ロールを変えるときは定数・RLS（新しいマイグレーション）・要件定義書を同時に直す。なお、サイドバーの「会計」は `requiredPermissions`（定数）、メニューの「会計」と `/accounting` のガードは `canManageAccounting` 相当（`canViewLedger() || canManageFees()`）で判定しており、`canViewLedger` だけを定数以外の条件に変えると両者がずれる点に注意
- 記録の行が `team_id` と `player_id` の両方を持つテーブル（`player_measurements` / `player_fitness_records`）の書き込みポリシーは、実行者の条件（ロール・保護者の紐づけ）だけでなく、**選手の所属チーム（`players.team_id`）と記録の `team_id` の一致を `EXISTS` で要求し**、実行者の在籍（`is_active = true`）も必須にする。片方の列しか見ないと、`team_id` の付け替えや他チームの選手の `player_id` への書き換えで、他チームに記録を見せたり混入させたりできる。保護者の条件は `user_children` の `player_id` と記録の `player_id` を相関させ、紐づけのチーム = 記録の `team_id` とする。INSERT / UPDATE / DELETE は同じ条件にし、UPDATE は USING と WITH CHECK の両方にかける（`20260928000006`、ADR-0073）
- 子テーブル（`game_play_by_play` / `game_substitutions` など）の書き込みポリシーは、行の `team_id` だけでなく **親行（`games`）の `team_id` との一致を `EXISTS` で要求する**。外部キーは RLS を通らないため、`team_id` だけを条件にすると他チームの試合（公開試合なら anon にも見える）へ自チームの `team_id` のまま行を注入できてしまう（ADR-0046）
- 報告・依頼系のテーブル（`photo_reports` / `bug_reports` / `product_requests`）は、INSERT で報告者列（`reported_by` / `requested_by`）を `auth.uid()` に限定してなりすましを防ぎ、UPDATE は USING と同条件の WITH CHECK を明示して更新後の `team_id` 差し替えを防ぐ。対応者を記録する列（`bug_reports.fixed_by`）は WITH CHECK で NULL か本人に限定する。`product_requests` は UPDATE できる列を列権限で `status` だけに限る（ADR-0071）
- ユーザーが入力した外部 URL（`product_requests.product_url`）は DB の CHECK（`LIKE 'https://%'`）と UI の `isHttpsUrl`（`src/lib/utils/url.ts`。小文字の `https://` 接頭辞 + `new URL` 検証）を同じ基準にし、表示時も https のみ `<a>` 化する（ADR-0052）
- RLS で拒否された DELETE / UPDATE はエラーにならず 0 行で終わる。行を delete してから insert し直す置き換え処理（請求明細）は、削除件数を既存件数と突き合わせ、一致しなければ insert せずに例外にする（検証しないと insert だけが成功して行が重複する。ADR-0054）。請求明細では、この検証を DB 関数 `update_invoice_with_items` の中で行う（`GET DIAGNOSTICS … ROW_COUNT`。ADR-0056）
- 複数のテーブルをまとめて書き換える処理で途中失敗を許さない場合は、PL/pgSQL の DB 関数（RPC）にまとめて1トランザクションにする。関数は `SECURITY INVOKER`（呼び出したユーザーの RLS をそのまま適用し、関数内で権限を判定し直さない）と `SET search_path = pg_catalog, public` を基本とし、EXECUTE は必要なロール（`authenticated`）だけに付けて PUBLIC と anon から剥がす。関数が意図的に投げる業務エラーは `ERRCODE = 'P0001'` と画面にそのまま出せる日本語の MESSAGE にし、アプリ側は `code === "P0001"` のときだけ `new Error(error.message)` にして `getErrorMessage` で表示する。それ以外のエラーは `handleSupabaseError` のコード分類で汎用メッセージにし、DB 内部のメッセージを画面に出さない（`update_invoice_with_items`。ADR-0056）
- `team_members.is_admin`（チーム管理者）は DB トリガ `sync_is_admin_team_members` が `is_active AND (役員 OR is_admin_manual)` に自動計算する実効フラグで、アプリから直接更新しない。役員以外への付与・解除は `is_admin_manual` を更新する。在籍中のチーム管理者が0人になる UPDATE は `guard_last_admin_team_members` が拒否する（ADR-0069）
- サイト管理者（`platform_admins`、判定は `is_site_admin()`）はチームに属さない全チーム横断の権限で、チーム管理者（`team_members.is_admin`）とは別。全チーム共通のデータ（ショップの商品・カテゴリ・画像・購入リンクと `team-assets` の `shop/` パス）の書き込みはサイト管理者だけに許し、「いずれかのチームのチーム管理者」を条件にしない（チームの役員が全チーム共通のデータを書き換えられるのを防ぐ）。サイト管理者の登録は SQL Editor からのみ行い、アプリからは書き込めない（ADR-0070）
- サイト管理者が全チーム分を一覧する必要があり、他チームの `users` / `teams` の列（表示名・チーム名）も要る場合は、`users` / `teams` の RLS をサイト管理者向けに広げない（email / phone などの個人情報まで全チーム分見えてしまうため）。SECURITY DEFINER の DB 関数で、関数内で `is_site_admin()` を判定し（サイト管理者以外は 42501）、一覧に必要な列だけを返す。EXECUTE は authenticated のみにする（`get_product_requests_for_site_admin()`。ADR-0071）
- RLS で中身を読めない人にも集計値（件数）だけは見せたい場合は、テーブルの RLS を広げず、集計値だけを返す SECURITY DEFINER の DB 関数にする。関数内で呼び出した人の在籍（`auth.uid()` と `team_members.is_active`）を確かめ、該当しなければ 0 行を返す。EXECUTE は authenticated のみにする（`get_open_player_task_counts`。ADR-0092）
- 例外: 選手の課題（`player_tasks` / `player_task_comments`）は `permission_group` とサイト管理者（`public.is_site_admin()`）で判定し、チーム管理者（`team_members.is_admin`）を条件にしない（`usePermission.canManagePlayerTasks` は `hasPermission` を使わず `roles.ts` の `canManagePlayerTasksRole` で、在籍中の director / coach と、第3引数 `isSiteAdminFlag`〔`useSiteAdmin` の結果〕を見る。RLS も is_admin の枝を持たない。本文の編集・削除は加えて登録者本人。ADR-0075 / ADR-0076）
- UPDATE ポリシーを操作ごとに複数置く場合、permissive なポリシーは OR で効くため、操作ごとの制限（どの列を誰が変えられるか、同時変更の禁止）は BEFORE UPDATE トリガで行う（`player_tasks_guard_update`、ADR-0076）
- UI の権限ガード（`usePermission`）は `is_admin` を常に許可するため、対応する RLS / Storage ポリシーの主体条件にも `is_admin` を含める。含め忘れると「ボタンは押せるのに 42501／403 で失敗する」不整合になる（`scorebooks` の INSERT・`game_play_by_play` の書き込みで実際に発生）

### 7.3 環境変数管理

| 変数名 | 用途 | 配置 |
|-------|------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase プロジェクト URL | クライアント/サーバー共通 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 匿名アクセスキー（RLS適用） | クライアント側 |
| `SUPABASE_SERVICE_ROLE_KEY` | サービスロールキー（RLSバイパス） | **サーバーサイド専用**（`NEXT_PUBLIC_` 禁止） |
| `LINE_CHANNEL_SECRET` | LINE Webhook署名検証、LINE ログインの新規ユーザーの初期パスワードの鍵。未設定のときは代わりの値を使わず、Webhook・LINE ログインの新規ユーザー作成とも 500 で止まる（Issue #130、ADR-0124） | サーバーサイド |
| `NEXT_PUBLIC_APP_URL` | アプリのベースURL（通知リンク生成用） | クライアント/サーバー共通 |
| `CRON_SECRET` | CRONジョブ認証トークン | サーバーサイド |
| `GEMINI_API_KEY` | Google Gemini API キー（スコアブックAI解析） | **サーバーサイド専用**（`NEXT_PUBLIC_` 禁止） |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Web Push の VAPID 公開鍵（ブラウザの購読登録） | クライアント/サーバー共通 |
| `VAPID_PRIVATE_KEY` | Web Push の VAPID 秘密鍵（`/api/push/send` の署名） | **サーバーサイド専用**（`NEXT_PUBLIC_` 禁止） |
| `VAPID_SUBJECT` | VAPID の連絡先（mailto: / https:。未設定なら `NEXT_PUBLIC_APP_URL`） | サーバーサイド |

#### Supabase Authentication の設定（本番）

ダッシュボードの Authentication の設定は、本番で次のとおりにする（変更はユーザーがダッシュボードで行う。ADR-0081）。

| 項目 | 値 | 理由 |
|------|----|------|
| Confirm email | オフ | 自前の SMTP は使わず、組み込みのメール送信には上限がある（429 `over_email_send_rate_limit` が発生）。オンだと `signUp` がセッションを返さず登録が止まる |
| Site URL | `https://youth-baseball-app.vercel.app` | 未設定だった |
| Redirect URLs | `https://youth-baseball-app.vercel.app/**` を含める | 同上 |

### 7.4 子供データ保護

- 選手（子供）の個人情報は `players` テーブルで管理。管理者（director / is_admin）による登録・編集・退団は service_role API（`/api/teams/players`）経由で、チーム整合性・在籍状態・入力値をサーバー側で検証（F-AUTH-009、ADR-0030）
- 保護者は `user_children` 経由で自分の子供のデータのみ閲覧可。`user_children` の作成は service_role API（`/api/teams/join`・`/api/users/children`・`/api/teams/players/guardians`、Bearer 認証 + セッション由来 userId）経由のみで、クライアント直接 INSERT は RLS で遮断（`20260810000007`、ADR-0023 / ADR-0024）。RLS 側にも選手・保護者のチーム整合性チェックと在籍（`is_active = true`）条件を適用し、API と二層で防御（`20260812000001`）
- `user_children` の続柄変更・解除も同じ service_role API 群（`/api/teams/players/guardians` の PATCH/DELETE）経由に統一。PATCH は既存行の update のみで新規作成しない設計にすることで、続柄変更が紐づけ（＝子供データへのアクセス権）を意図せず復活させる経路を排除した（ADR-0033）。退団済み選手の紐づけも PATCH/DELETE の対象とし、メンバー管理画面（`src/components/features/members/guardian-links.tsx`）で可視化・手動失効できるようにした（退団・退会時の自動失効は未実装の残課題）
- `players.is_active = false` は「退団済み」と「承認制チームの承認待ちで新規作成された選手」の二義を持つ（`players` に `team_members.left_at` 相当の列がないため）。紐づけUI側で承認待ちメンバー（`team_members.is_active = false AND left_at IS NULL`）に紐づく選手を pending として区別し、紐づけの追加・変更・解除を不可にすることで、承認待ちの紐づけ誤解除による承認API（`user_children` 起点で選手を有効化）の孤児データ化を防止した（ADR-0034）
- 子供の顔写真は private の `avatars` バケット（`{teamId}/{playerId}.{ext}`）で管理し、在籍チームメンバーのみ署名URL経由で閲覧可（ADR-0021 / ADR-0022。既存写真の `team-assets` からの移設は本番運用手順として残作業）
- マイ選手カード（F-KIDS-001）の写真は同じ `avatars` バケットの `{teamId}/{playerId}-card.jpg` に、canvas で描き直した JPEG（EXIF なし）として保存する。カード画像（PNG）のダウンロード・共有は端末内で作り、Web Share API のファイル共有で OS の共有シートに渡す（LIFF の shareTargetPicker や公開 URL の共有は使わない）。操作できるのはその子の保護者と管理者（`is_admin` / 副会長）だけ（ADR-0074）
- 選手の課題（`player_tasks` / `player_task_comments`、F-STAT-006）は、在籍中の監督・コーチ・サイト管理者と、その選手に `user_children` で紐づく在籍中の保護者だけが閲覧できる（他の選手の保護者・会長・会計・チーム管理者だけの人は不可）。画面でも閲覧権限がない人には課題ボタン・セクションを出さない（ADR-0075 / ADR-0076）。ただし選手ごとの取り組み中の課題の件数だけは、在籍中のメンバー全員がメンバー画面で見られる（DB 関数 `get_open_player_task_counts`。中身は返さない。ADR-0092）
- 未ログイン（anon）が読める `players` の列は `id, name, number, position` だけ（列単位の GRANT。生年月日・写真・性別などは anon キーで REST を直接呼んでも読めない。`20261004000003`、ADR-0077）。さらに未ログイン向けの RLS `players_select_public` は `20261004000005` で削除したため（本番にはもともと無かった）、anon では1行も読めない。公開ページの選手名は公開試合 API がサーバー側（service role）で、その試合の出場登録の選手の id・名前・背番号だけを取得し、チームが選手名を表示しない設定（`teams.show_player_names = false`、既定値）なら名前を返さない（ADR-0079）
- 招待コードからのチーム検索（`/api/teams/invite/[code]`）・他チームの基本情報（`/api/teams/basic-info`）・公開ページのデータ（`public-game.ts` / `public-team.ts`）はサーバー側（service role）で取得し、必要な列だけを返す。未ログインで `teams` を読める `teams_select_by_invite_code`（誰でも全チームの招待コードを読めた）と、出場登録・選手成績・プレー記録の公開ポリシー（個人成績を表示しない設定でも個人成績を読めた）は削除した（`20261005000001` / `20261005000002`、2026-10-05、ADR-0080）。未ログインで公開試合の `games` の全列を読めた `games_select_public` も削除した（`20261005000003`、ADR-0083）。チーム検索はビュー `team_search_directory`（anon / authenticated は権限なし）を service role の `/api/teams/search` だけが読む
- アルバム写真（`albums`）・スコアブック画像（`scorebooks`）も private 化し、在籍チームメンバーのみ署名URL経由で閲覧可（`20260810000006` 適用後）
- 連絡投稿の添付画像（`post-images`）は public バケットのままのため、URL を知る第三者は閲覧できる（private 化は残課題）。子供が写り込む可能性を踏まえ、アップロード前に `stripExif` で EXIF/GPS を除去し、書き込みは在籍中かつ投稿権限のあるロールに限定して「投稿機能を持たないロールが公開URL領域に任意ファイルを設置する」経路を塞いでいる（`20260831000002`、ADR-0035）
- 退団済みメンバー（`is_active = FALSE`）は写真の閲覧・署名URL解決からも遮断される
- 選手の退団は `players.is_active = false` のソフト削除（物理削除すると `ON DELETE CASCADE` で成績・出欠・測定データが消えるため、ADR-0030）
- 退団時のデータ保持ポリシー: 成績データは匿名化して保持、個人情報は削除（**匿名化は未実装の残課題**。氏名・生年月日・写真・保護者紐づけは `is_active = false` のまま残るため、匿名化バッチまたは運用手順の整備が別途必要、ADR-0030）
- メンバー申請の拒否（`/api/teams/members/reject`）で選手を物理削除する場合は、その申請で新規作成された選手に限定し、`player_has_records()`（成績・出欠等の記録の有無をFKから動的判定）で1件でも記録があれば温存する（記録付き選手を退団扱いにせず誤って消してしまうことを防ぐ、ADR-0032）。既存選手・他の保護者に紐づく選手も温存対象で、顔写真（`avatars` のアイコン画像 `{playerId}.{jpg,png}` とマイ選手カードの写真 `{playerId}-card.jpg`）は選手を物理削除した場合のみ削除する
- `team_members.left_at`（退団日時）により「承認待ち」と「退団済み」を区別する。区別がないと退団済みメンバーが承認待ち一覧に混入し、拒否操作が退団児童の成績データを誤って物理削除しかねない（ADR-0032）
- 退団済みメンバーの再参加（`/api/teams/join` → `rejoin_team_member`）では、以前のロール・チーム管理者の権限（個別付与 `is_admin_manual` を含む。`20260928000002`）・役職由来の情報を引き継がず保護者（`parent`）に戻す。以前の監督・チーム管理者が招待リンクから戻っただけで承認なしに元の権限を取り戻さないため（ADR-0067）
- 再参加の申請の拒否は行を物理削除せず退団済みに戻し、`user_children` の整理はその申請で作られた紐づけ（`created_at` が申請日時以降）に限定する。退団前からの紐づけは再参加後も残るため、再参加が承認されると以前紐づけていた選手の情報を再び閲覧できる（退団・退会時の紐づけの自動失効は残課題、ADR-0030 / ADR-0067）
- チーム退会 API（`/api/teams/leave`）は Authorization ヘッダから解決した本人のみを対象にする（旧実装は body の `userId` を無認証で信用しており、任意の他人を退会させるなりすましが可能だった）

---

## 8. 外部サービス連携

| サービス | 用途 | 連携方式 |
|---------|------|---------|
| **Supabase** | PostgreSQL DB / Auth / Storage | `@supabase/supabase-js` SDK |
| **LINE LIFF** | ソーシャルログイン | `@line/liff` SDK（クライアント側） |
| **LINE Messaging API** | グループ通知・Webhook受信 | REST API（サーバーサイド）|
| **Vercel** | ホスティング・CRON・自動デプロイ | GitHub連携。`vercel.json` の crons で weekly-ranking（毎週月曜）/ monthly-review（毎月1日）を登録 |
| **Google Gemini API** | スコアブック画像AI解析（gemini-2.5-flash） | REST API直接呼び出し（`src/lib/gemini/client.ts`）、`GEMINI_API_KEY` 使用 |
| **jsDelivr（CDN）** | レシート読取りの OCR エンジン・言語データの配信（Tesseract.js の既定の取得先） | ブラウザが初回に取得してキャッシュする。レシート画像は送信しない（ADR-0115） |
| **Google Maps** | イベント場所連携 | 未実装（F-CAL-001拡張） |
| **楽天/Amazon/Yahoo等 EC** | アフィリエイトリンク | URLリンクのみ（APIなし） |

---

## 9. Next.js App Router のルートグループ設計

| グループ | パス | 用途 |
|---------|------|------|
| `(auth)` | `/login`, `/register`, `/onboarding`, `/pending`, `/invite/[code]` | 認証前ページ。ミドルウェアで未認証ユーザーをここにリダイレクト |
| `(main)` | `/home`, `/calendar`, `/posts`, ... | 認証後ページ。未認証時は `/login` にリダイレクト |
| なし（`public`） | `/public/games/*`, `/public/teams/*` | 認証不要の公開ページ（F-SCR-005）。`middleware.ts` の `PUBLIC_PATHS` に `/public/` を追加して認証除外 |
| なし | `/` | 未ログイン訪問者向けランディングページ（F-AUTH-000、2026-12-10、Issue #137、ADR-0126）。`middleware.ts` が、認証 Cookie がある人を `/home` へ送り、無い人にはページを表示する（LIFF のコールバックパラメータ付きは従来どおり `/login` へ）。Cookie が無くてもログイン画面で処理すべき人（LIFF ブラウザ・ブラウザにセッションが残っている人）は、ページ内の `LandingSessionRedirect` が `/login` へ送る。以前は常に `/home` へリダイレクトしていた |
| `api` | `/api/*` | API Routes（サーバーサイド処理） |
| `api/public` | `/api/public/*` | 認証不要の公開API（F-SCR-005）。service role で取得し、公開の条件（`is_public`・進行中または終了・チームの公開ページ）と公開設定（選手名・個人成績）をサーバー側で確かめて、使う列だけを返す（ADR-0080） |
