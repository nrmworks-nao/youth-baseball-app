# Youth Baseball Team Hub — アーキテクチャ設計書

> 最終更新: 2026-08-12（管理者による選手登録 API・認可ヘルパー `api-auth.ts` 追加、`players` / `user_children` RLS 強化）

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
| 認証・DB | Supabase | @supabase/supabase-js ^2.100.1 | PostgreSQL + Auth + Storage |
| LINE連携 | LINE LIFF SDK | @line/liff ^2.28.0 | ソーシャルログイン + Messaging API |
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
│   │   │   └── invite/[code]/   # 招待リンクからの参加
│   │   ├── (main)/              # 認証後メインエリア
│   │   │   ├── home/            # ホーム画面
│   │   │   ├── calendar/        # カレンダー・出欠管理
│   │   │   ├── posts/           # 連絡掲示板
│   │   │   ├── games/           # 試合記録・スコアブック
│   │   │   │   ├── [gameId]/live/       # ライブスコアブック入力（F-SCR-004）
│   │   │   │   └── [gameId]/scoresheet/ # スコアシート表示（F-SCR-004）
│   │   │   ├── players/         # 選手成績・成長記録
│   │   │   ├── ranking/         # ランキング
│   │   │   ├── kids/            # キッズ機能
│   │   │   │   └── best-plays/  # ベストプレー集（自動ピックアップ + 手動追加、F-KIDS-009）
│   │   │   ├── albums/          # アルバム
│   │   │   │   └── reports/     # 不適切写真の報告一覧（管理者向け、F-ALB-003）
│   │   │   ├── accounting/      # 会計管理
│   │   │   ├── teams/           # チーム間連携
│   │   │   ├── shop/            # ショップ
│   │   │   ├── admin/shop/      # 商品管理（サイト管理者専用）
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
│   │   │   │   ├── games/[gameId]/  # 公開試合データ（anon key + is_public=true）
│   │   │   │   └── teams/[teamId]/  # 公開チームデータ
│   │   │   ├── scorebook/       # スコアブックAI解析 (analyze)
│   │   │   ├── teams/           # チーム操作 (create, join, leave, players, players/guardians)
│   │   │   ├── users/           # ユーザー操作 (children, profile)
│   │   │   └── webhooks/        # LINE Webhook受信
│   │   └── page.tsx             # ルートリダイレクト
│   ├── components/
│   │   ├── ui/                  # 汎用UIコンポーネント（shadcn/ui）
│   │   └── features/            # 機能別コンポーネント
│   │       ├── charts/          # グラフコンポーネント
│   │       ├── kids/            # キッズ機能（PlayerCard等）
│   │       ├── PlayerAvatar.tsx
│   │       └── PlayerPhotoUpload.tsx
│   ├── hooks/
│   │   ├── useCurrentTeam.ts    # 現在チーム・メンバーシップ取得
│   │   ├── usePermission.ts     # 権限チェックフック
│   │   └── useSignedImageUrl.ts # private バケット画像の署名URL解決フック（単一/複数、失効前自動リフレッシュ）
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts        # クライアントサイド Supabase クライアント（遅延初期化）
│   │   │   ├── server.ts        # サーバーサイド Supabase クライアント（SERVICE_ROLE_KEY使用）
│   │   │   ├── api-auth.ts      # API Route 共通の認可ヘルパー（requireTeamAdmin / resolveRequester / isActiveTeamMember / findTeamByValidInviteCode）
│   │   │   ├── storage.ts       # Supabase Storage ユーティリティ
│   │   │   ├── badges.ts        # バッジ関連クエリ
│   │   │   ├── milestones.ts    # マイルストーン関連クエリ
│   │   │   ├── error-handler.ts # エラーハンドリング共通処理
│   │   │   └── queries/         # ドメイン別クエリ関数
│   │   │       ├── accounting.ts
│   │   │       ├── albums.ts
│   │   │       ├── events.ts
│   │   │       ├── games.ts
│   │   │       ├── inter-team.ts
│   │   │       ├── kids.ts
│   │   │       ├── members.ts
│   │   │       ├── notifications.ts
│   │   │       ├── players.ts
│   │   │       ├── posts.ts
│   │   │       ├── shop.ts
│   │   │       ├── teams.ts
│   │   │       └── users.ts
│   │   ├── gemini/              # Gemini API クライアント・プロンプト
│   │   │   ├── client.ts        # REST APIクライアント（callGemini・fetchImageAsBase64）
│   │   │   └── scorebook-prompt.ts # 解析プロンプト・responseSchema定義
│   │   ├── scorebook/           # スコアブックゲームエンジン（F-SCR-004）
│   │   │   ├── game-engine.ts   # 試合状態管理（React非依存の純粋関数）
│   │   │   └── stats-calculator.ts # 打撃・投手・守備成績集計
│   │   ├── line/                # LINE LIFF・Messaging API ユーティリティ
│   │   ├── notifications/       # 通知送信ユーティリティ
│   │   ├── utils/               # 汎用ユーティリティ
│   │   └── validations/         # バリデーションメッセージ
│   └── types/                   # 型定義
├── supabase/
│   └── migrations/              # DBマイグレーション（フェーズ別）
├── scripts/                     # 運用スクリプト（ワンオフ・service_role 実行）
│   └── migrate-player-photos.mjs # 既存選手写真の team-assets→avatars 移設（冪等・--delete ガード付き）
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
  → /login ページ（LINE LIFFログインボタン）
  → LINE LIFF SDK 初期化・ログイン
  → LIFF から accessToken 取得（取得不可時は idToken にフォールバック。
    lineUserId 直送は行わない = サーバー側でも受理しない）
  → POST /api/auth/line
    → サーバーサイド: LINE API でトークン検証しプロフィール取得
      （accessToken: /v2/profile、idToken: /oauth2/v2.1/verify）
    → users テーブルを line_id で逆引きして既存ユーザーを特定
      → 既存: auth 側の現在メールを取得（実メール設定済みでも動作）
      → 新規: ダミーメール（line_*@line.youth-baseball.local）で
        Supabase Auth ユーザーを作成
    → admin.generateLink(magiclink) + verifyOtp でセッション確立
      （メール送信なし・SMTP 不要。決定的パスワードでの
        signInWithPassword は廃止、ADR-0027）
    → users テーブルに line_id / line_display_name / line_picture_url を UPSERT
  → セッション確立（sb-access-token / sb-refresh-token Cookie）
  → /onboarding または /(main)/home にリダイレクト
```

#### メール/パスワード認証

```
ブラウザ
  → /login ページ（メール/パスワードフォーム）
  → POST /api/auth/email
    → Supabase Auth でログイン
  → セッション確立
  → /(main)/home にリダイレクト
```

#### 新規登録

```
ブラウザ
  → /register ページ
  → Supabase Auth でユーザー作成
  → users テーブルに保存
  → /onboarding にリダイレクト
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
      （対象は albums / avatars / scorebooks の3バケットのみ。
        対象外バケット（post-images / team-assets）・外部URLは同期的にパススルー）
    → resolveImageUrl / resolveImageUrls（src/lib/supabase/storage.ts）
      → Supabase Storage createSignedUrl / createSignedUrls
        （バケットごとにバッチ署名、有効期限3600秒）
        ※ 署名はクライアントの anon key + セッションで実行され、
          storage.objects の SELECT RLS（在籍チームメンバーのみ）が適用される
    → 失効前（0.9×期限）に自動再署名。タブ復帰時（visibilitychange）にも
      経過時間を確認して再解決（再解決中は直前の署名URLを表示し続ける）
  ← DB の URL カラム（album_photos.photo_url / players.card_photo_url /
    game_scorebook_images.image_url 等）は public URL 形式の文字列を
    「バケット+パスの識別子」として保存し続ける（DB 移行なし）
```

#### 管理者による選手登録・管理（F-AUTH-009）

```
設定→メンバー管理「選手一覧」（src/app/(main)/settings/members/page.tsx、
director / is_admin のみ表示: usePermission.canManagePlayers）
  → POST / PUT / DELETE /api/teams/players（選手の登録・更新・退団）
  → POST / DELETE /api/teams/players/guardians（保護者紐づけの追加・解除）
    Authorization: Bearer {Supabase JWT} で認証
    → requireTeamAdmin（src/lib/supabase/api-auth.ts）:
      対象チームに在籍（is_active = TRUE）する director または is_admin を検証。
      認可根拠は Authorization ヘッダのトークンのみ（body の userId は信用しない）
    → 入力値検証: 名前必須（50文字以内）・背番号 0〜99・学年 1〜6・
      ポジション等はホワイトリスト（src/lib/utils/player-options.ts）。
      ポジションは normalizePosition() で漢字表記に正規化
      （/api/teams/join・/api/users/children の書き込み経路でも同様に正規化）
    → 保護者紐づけはチーム整合性を検証（選手が同チーム・保護者が同チームの
      在籍メンバー）したうえで service_role で user_children を追加・解除
    → 退団（DELETE）は players.is_active = false のソフト削除
      （成績・記録データは保持。個人情報の匿名化は未実装の残課題、ADR-0030）

既存選手一覧（GET /api/teams/players）
  → 認可: 在籍メンバーの Bearer トークン、または有効な招待コード
    （findTeamByValidInviteCode でコード一致 + 有効期限を検証）
  → 保護者の実名は在籍メンバーにのみ返却。招待コード提示者（未ログインの
    招待参加フロー）には続柄のみ返却（個人情報の露出最小化）
```

#### CRON ジョブ

```
Vercel Cron（vercel.json の crons で登録、GET で起動）
  → GET /api/cron/weekly-ranking（毎週月曜 9:00 UTC）
      直近7日間の試合成績からチームごとに指標別上位3名を算出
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

```
クライアント（director/coach のみ、/games/[gameId]/live）
  → src/lib/scorebook/game-engine.ts（純粋関数・React非依存）
    → createInitialState / recordPitch / recordAtBatResult / recordStolenBase
    → recordSubstitution / advanceInning / undoLastPlay / rebuildStateFromPlays
  → src/lib/supabase/queries/scorebook-live.ts
    → savePlayByPlay: game_play_by_play テーブルへプレー記録
    → saveSubstitution: game_substitutions テーブルへ交代記録
    → updateGameStatus: games テーブルの status 更新
  ← 中断・再開時: rebuildStateFromPlays でDB上のプレーバイプレーから状態を復元
  → 試合終了時: finalizeGameStats → player_game_stats テーブルへ成績保存
```

#### 試合速報・結果共有（F-SCR-005）

```
外部ユーザー（認証不要）
  → /public/games/[gameId]/live（試合速報ページ・Server Component + OGP）
    → live-game-content.tsx（Client、30秒ポーリング）
    → GET /api/public/games/[gameId]
      → Supabase anon key（RLSポリシーで is_public=true かつ status チェック）
    → イニングスコア・リアルタイム更新表示
  → /public/games/[gameId]（試合結果公開ページ・OGP・LINE共有）
  → /public/teams/[teamId]（チーム公開ページ・戦績・試合一覧）
    → GET /api/public/teams/[teamId]
      → teams.public_page_enabled = true かつ show_player_names/show_player_stats 設定を参照

チームメンバー（認証済み）
  → /games/[gameId] の「共有」ボタン
  → is_public = true に設定 → 公開URL（/public/games/[gameId]）をコピー or LINE共有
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

LINE Webhook（Botグループ参加時）
  → POST /api/webhooks/line
    X-Line-Signature ヘッダーで署名検証（HMAC-SHA256）
    → join イベント: team_line_config.group_id を自動保存
```

---

## 4. DBテーブル一覧

マイグレーションファイルから抽出した全テーブルの一覧。

| テーブル名 | 概要 | マイグレーションフェーズ |
|-----------|------|----------------------|
| `users` | ユーザー基本情報（Supabase Auth連携） | Phase 1 |
| `teams` | チーム情報（public_page_enabled/show_player_names/show_player_stats/ranking_config カラム追加） | Phase 1 |
| `team_members` | チームメンバー（permission_group + is_admin） | Phase 1 |
| `players` | 選手情報 | Phase 1 |
| `user_children` | 保護者-選手紐づけ（多対多） | Phase 1 |
| `events` | イベント・スケジュール | Phase 2 |
| `event_attendances` | 出欠回答（選手・保護者） | Phase 2 |
| `posts` | 連絡投稿 | Phase 2 |
| `post_comments` | 連絡コメント | Phase 2 |
| `post_reactions` | 連絡いいね | Phase 2 |
| `post_read_status` | 連絡既読管理 | Phase 2 |
| `games` | 試合記録（status/total_innings/is_home/is_public/share_token カラム追加） | Phase 3 |
| `game_lineups` | 試合スタメン・打順 | Phase 3 |
| `game_scorebook_images` | スコアブック画像 | Phase 3 |
| `game_play_by_play` | プレーバイプレー記録（投球・打席結果・走塁・代走等） | Phase 3 追加 |
| `game_substitutions` | 選手交代記録 | Phase 3 追加 |
| `player_game_stats` | 選手の試合成績 | Phase 3 |
| `player_measurements` | 身体測定記録 | Phase 3 |
| `player_fitness_records` | 体力測定記録 | Phase 3 |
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
| `fee_settings` | 会費設定 | Phase 6 |
| `invoices` | 請求 | Phase 6 |
| `invoice_items` | 請求明細 | Phase 6 |
| `payments` | 入金記録 | Phase 6 |
| `ledger_entries` | 収支台帳 | Phase 6 |
| `shop_categories` | 商品カテゴリ | Phase 7 |
| `shop_products` | 商品 | Phase 7 |
| `shop_product_images` | 商品画像 | Phase 7 |
| `shop_product_links` | 商品購入リンク（EC連携） | Phase 7 |
| `team_pinned_products` | チームおすすめ商品 | Phase 7 |
| `team_profiles` | チーム公開プロフィール | Phase 8 |
| `team_line_config` | LINE Messaging API 設定 | Phase 8 |
| `inter_team_messages` | チーム間メッセージ | Phase 8 |
| `match_requests` | 練習試合申し込み | Phase 8 |
| `match_request_dates` | 練習試合候補日 | Phase 8 |
| `head_to_head_records` | 対戦成績 | Phase 8 |
| `notifications` | アプリ内通知 | Phase 8 |

---

## 5. マイグレーションファイル一覧

| ファイル名 | 内容 |
|-----------|------|
| `20260330000001_phase1_auth_team_base.sql` | 認証・チーム基盤（users, teams, team_members, players, user_children） |
| `20260330000002_phase2_calendar_posts.sql` | カレンダー・連絡（events, event_attendances, posts, post_*） |
| `20260330000003_phase3_games_stats.sql` | 試合・成績（games, game_*, player_measurements, player_fitness_records） |
| `20260330000004_phase4_kids_features.sql` | キッズ機能（badge_*, player_badges, milestones, reviews, goals, awards等） |
| `20260330000005_phase5_albums.sql` | アルバム（albums, album_photos, photo_likes） |
| `20260330000005b_storage_buckets.sql` | Supabase Storageバケット作成 |
| `20260330000006_phase6_accounting.sql` | 会計（fee_settings, invoices, invoice_items, payments, ledger_entries） |
| `20260330000007_phase7_shop.sql` | ショップ（shop_*, team_pinned_products） |
| `20260330000008_phase8_inter_team_notifications.sql` | チーム間連携・通知（team_profiles, team_line_config, inter_team_*, notifications） |
| `20260330100001_rls_policies_all_idempotent.sql` | 全テーブルのRLSポリシー（べき等） |
| `20260331000001_invite_member_registration.sql` | 招待・メンバー登録フロー |
| `20260331000002_rls_invite_member_registration.sql` | 招待・登録フロー用RLSポリシー |
| `20260331000003_notification_settings.sql` | 通知設定カラム追加 |
| `20260331000004_phase2_missing_columns.sql` | Phase 2 不足カラム追加 |
| `20260331000005_phase4_schema_alignment.sql` | Phase 4 スキーマ修正 |
| `20260331000006_seed_preset_badges.sql` | プリセットバッジの初期データ投入 |
| `20260331000007_phase7_8_schema_additions.sql` | Phase 7/8 追加カラム |
| `20260331000008_team_branding.sql` | チームブランディング（banner_url等） |
| `20260331_fix_missing_columns.sql` | 不足カラム修正 |
| `20260401000001_redesign_role_system.sql` | ロール設計の全面見直し（v3.0移行: permission_group 8役割 + is_admin） |
| `20260402000001_fix_rls_role_names.sql` | RLSポリシーのロール名修正 |
| `20260402000002_add_inning_scores_column.sql` | inning_scores カラム追加 |
| `20260403000001_fix_rls_is_admin.sql` | is_admin フラグ対応RLSポリシー修正 |
| `20260403000002_add_shop_product_links_delete_policy.sql` | shop_product_links 削除ポリシー追加 |
| `20260501000001_fix_events_rls.sql` | events テーブルRLSポリシー修正（captain + vice_president統一・WITH CHECK追加） |
| `20260501000002_fix_event_attendances_rls.sql` | event_attendances テーブルRLSポリシー修正（captain追加・WITH CHECK・is_active統一） |
| `20260502000001_fix_scorebooks_storage_policy.sql` | scorebooks Storageポリシーをdirectorとcoachに限定・team_id_from_path検証追加 |
| `20260502000003_shop_team_supply.sql` | `shop_products` テーブルに `is_team_supply` カラム追加（チーム備品フラグ） |
| `20260502000004_fix_shop_products_update_policy.sql` | `shop_products` UPDATE RLSポリシーに `WITH CHECK` 追加 |
| `20260502000005_scorebook_live_tables.sql` | `game_play_by_play` / `game_substitutions` テーブル追加。`games` テーブルに status/total_innings/is_home/is_public/share_token カラム追加。`teams` テーブルに public_page_enabled/show_player_names/show_player_stats カラム追加。RLS設定済み |
| `20260502000006_fix_public_rls_status_check.sql` | 公開RLS子テーブルに `status` 制限追加（公開条件の厳格化） |
| `20260810000001_teams_ranking_config.sql` | `teams` テーブルに `ranking_config` (JSONB) カラム追加（ランキング指標の非表示設定、F-RANK-002） |
| `20260810000002_photo_reports.sql` | `photo_reports` テーブル追加（不適切写真の報告フロー、F-ALB-003）。RLS: 報告はアクティブメンバー本人のみ（photo_id↔team_id 整合性検証付き）、対応は director / is_admin |
| `20260810000003_fix_storage_delete_policies.sql` | `albums`/`avatars`/`scorebooks` バケットの DELETE ポリシー修正（廃止済みロール名 `team_admin` の残存解消。テーブル側 RLS と権限を整合、ADR-0017） |
| `20260810000004_fix_photo_reports_rls.sql` | `photo_reports` RLS 強化（INSERT の photo_id↔team_id 整合性検証・UPDATE の WITH CHECK 明示・reason 500文字 CHECK 制約。適用済み環境向け fix、本体にも反映済み・双方冪等） |
| `20260810000005_storage_security_fix.sql` | 本番残存の旧 broad Storage ポリシー削除・`avatars` バケット作成（private、選手顔写真の新規保存先）・`albums`/`avatars`/`scorebooks` にチームスコープの SELECT/INSERT/UPDATE ポリシー適用（SELECT は `is_active = TRUE`、`avatars` 書き込みは「在籍メンバー OR 自分の子」。ADR-0023） |
| `20260810000006_storage_buckets_private.sql` | `albums`/`avatars`/`scorebooks` バケットの private 化。**署名URL対応コードのデプロイ・写真移設後に Supabase SQL Editor で手動適用**（自動適用しない。適用手順は冒頭コメントと ADR-0025 を参照） |
| `20260810000007_fix_user_children_insert_rls.sql` | `user_children` INSERT ポリシーの無条件自己紐づけ枝（`user_id = auth.uid()`）を削除（`avatars` 書き込みポリシー迂回・`player_measurements` 越境読取の遮断。正規経路は service_role API のみ、ADR-0023） |
| `20260812000001_harden_players_user_children_rls.sql` | `players` の UPDATE に WITH CHECK を明示（保護者枝に `player_id` 相関の `team_id` 条件を追加し、保護者による子の `team_id` 付け替えを遮断）。`players` の INSERT / UPDATE / DELETE と `user_children` の INSERT / DELETE の実行者枝に `is_active = true` を追加（退団済みメンバーの操作遮断）。`user_children` INSERT に選手・保護者のチーム整合性チェックを追加。**本番 Supabase は現在 INACTIVE のため未適用（再開後に手動適用が必要）** |
| `20260812000002_normalize_player_positions.sql` | `players.position` のカタカナ表記（ピッチャー等）を漢字表記（投手等）に正規化（登録経路ごとの表記分裂の解消。冪等）。**本番 Supabase は現在 INACTIVE のため未適用（再開後に手動適用が必要）** |

---

## 6. Supabase Storage バケット一覧

| バケット名 | 公開設定 | 用途 | アクセス制御 |
|-----------|---------|------|------------|
| `team-assets` | public（継続） | チームロゴ・バナー・商品画像 | 閲覧は公開、書き込みは認証ユーザー。選手顔写真の保存先としての利用は廃止（`avatars` へ移行、ADR-0022。既存写真は `scripts/migrate-player-photos.mjs` で移設） |
| `post-images` | public（継続） | 連絡投稿の画像 | 閲覧は公開。private 化は別途検討（TODO。マイグレーション外で作成されたバケット） |
| `avatars` | private | 選手顔写真（`avatars/{teamId}/{playerId}.{ext}`） | 表示は署名URL。閲覧は在籍（`is_active = TRUE`）チームメンバーのみ。書き込みは在籍メンバーまたは自分の子（`user_children`）のパスのみ（ADR-0023）。削除は owner または director / coach / vice_president / is_admin |
| `albums` | private（`20260810000006` 適用後） | アルバム写真 | 表示は署名URL。閲覧・アップロードは在籍チームメンバーのみ。削除は owner または director / publicity / is_admin |
| `scorebooks` | private（`20260810000006` 適用後） | スコアブック画像 | 表示は署名URL。閲覧は在籍チームメンバーのみ、アップロードは director / coach。削除は owner または director / coach / is_admin |

※ private バケットの画像表示は署名URL方式（有効期限3600秒、クライアントサイド署名・RLS準拠。ADR-0021）。DB の URL カラムは public URL 形式の文字列を「バケット+パスの識別子」として保存する。
※ バケット private 化（`20260810000006`）は署名URL対応コードのデプロイ・写真移設後に手動適用する（段階適用手順は ADR-0025 を参照）。
※ 各バケットの削除権限は対応するテーブル側 RLS と整合させる（対照表は `20260810000003_fix_storage_delete_policies.sql` のコメントおよび ADR-0017 を参照）。

---

## 7. セキュリティアーキテクチャ

### 7.1 認証・認可

| レイヤー | 仕組み |
|---------|-------|
| 認証 | Supabase Auth（JWT）。クライアント側は `NEXT_PUBLIC_SUPABASE_ANON_KEY` を使用 |
| 認可（DB） | PostgreSQL RLS（Row Level Security）。全テーブルに必須設定。`team_id` による行レベル分離 |
| 認可（API） | `src/app/api/` 内で `createServerClient()`（SERVICE_ROLE_KEY）を使用。ビジネスロジックで権限検証 |
| 認可（UI） | `usePermission` フック。`permission_group` と `is_admin` フラグで画面レベルの権限制御 |

### 7.2 マルチテナント設計

- 全テーブルに `team_id` カラムを持ち、RLSポリシーで `team_id` が一致するレコードのみアクセス可能
- 1ユーザー1チーム制限: `team_members` テーブルで制御
- チーム間のデータ漏洩防止: `team_id` ベースのRLSが第一の防衛線

### 7.3 環境変数管理

| 変数名 | 用途 | 配置 |
|-------|------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase プロジェクト URL | クライアント/サーバー共通 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 匿名アクセスキー（RLS適用） | クライアント側 |
| `SUPABASE_SERVICE_ROLE_KEY` | サービスロールキー（RLSバイパス） | **サーバーサイド専用**（`NEXT_PUBLIC_` 禁止） |
| `LINE_CHANNEL_SECRET` | LINE Webhook署名検証 | サーバーサイド |
| `NEXT_PUBLIC_APP_URL` | アプリのベースURL（通知リンク生成用） | クライアント/サーバー共通 |
| `CRON_SECRET` | CRONジョブ認証トークン | サーバーサイド |
| `GEMINI_API_KEY` | Google Gemini API キー（スコアブックAI解析） | **サーバーサイド専用**（`NEXT_PUBLIC_` 禁止） |

### 7.4 子供データ保護

- 選手（子供）の個人情報は `players` テーブルで管理。管理者（director / is_admin）による登録・編集・退団は service_role API（`/api/teams/players`）経由で、チーム整合性・在籍状態・入力値をサーバー側で検証（F-AUTH-009、ADR-0030）
- 保護者は `user_children` 経由で自分の子供のデータのみ閲覧可。`user_children` の作成は service_role API（`/api/teams/join`・`/api/users/children`・`/api/teams/players/guardians`、Bearer 認証 + セッション由来 userId）経由のみで、クライアント直接 INSERT は RLS で遮断（`20260810000007`、ADR-0023 / ADR-0024）。RLS 側にも選手・保護者のチーム整合性チェックと在籍（`is_active = true`）条件を適用し、API と二層で防御（`20260812000001`）
- 子供の顔写真は private の `avatars` バケット（`{teamId}/{playerId}.{ext}`）で管理し、在籍チームメンバーのみ署名URL経由で閲覧可（ADR-0021 / ADR-0022。既存写真の `team-assets` からの移設は本番運用手順として残作業）
- アルバム写真（`albums`）・スコアブック画像（`scorebooks`）も private 化し、在籍チームメンバーのみ署名URL経由で閲覧可（`20260810000006` 適用後）
- 退団済みメンバー（`is_active = FALSE`）は写真の閲覧・署名URL解決からも遮断される
- 選手の退団は `players.is_active = false` のソフト削除（物理削除すると `ON DELETE CASCADE` で成績・出欠・測定データが消えるため、ADR-0030）
- 退団時のデータ保持ポリシー: 成績データは匿名化して保持、個人情報は削除（**匿名化は未実装の残課題**。氏名・生年月日・写真・保護者紐づけは `is_active = false` のまま残るため、匿名化バッチまたは運用手順の整備が別途必要、ADR-0030）

---

## 8. 外部サービス連携

| サービス | 用途 | 連携方式 |
|---------|------|---------|
| **Supabase** | PostgreSQL DB / Auth / Storage | `@supabase/supabase-js` SDK |
| **LINE LIFF** | ソーシャルログイン | `@line/liff` SDK（クライアント側） |
| **LINE Messaging API** | グループ通知・Webhook受信 | REST API（サーバーサイド）|
| **Vercel** | ホスティング・CRON・自動デプロイ | GitHub連携。`vercel.json` の crons で weekly-ranking（毎週月曜）/ monthly-review（毎月1日）を登録 |
| **Google Gemini API** | スコアブック画像AI解析（gemini-2.5-flash） | REST API直接呼び出し（`src/lib/gemini/client.ts`）、`GEMINI_API_KEY` 使用 |
| **Google Maps** | イベント場所連携 | 未実装（F-CAL-001拡張） |
| **楽天/Amazon/Yahoo等 EC** | アフィリエイトリンク | URLリンクのみ（APIなし） |

---

## 9. Next.js App Router のルートグループ設計

| グループ | パス | 用途 |
|---------|------|------|
| `(auth)` | `/login`, `/register`, `/onboarding`, `/invite/[code]` | 認証前ページ。ミドルウェアで未認証ユーザーをここにリダイレクト |
| `(main)` | `/home`, `/calendar`, `/posts`, ... | 認証後ページ。未認証時は `/login` にリダイレクト |
| なし（`public`） | `/public/games/*`, `/public/teams/*` | 認証不要の公開ページ（F-SCR-005）。`middleware.ts` の `PUBLIC_PATHS` に `/public/` を追加して認証除外 |
| なし | `/` | ルート（認証状態に応じてリダイレクト） |
| `api` | `/api/*` | API Routes（サーバーサイド処理） |
| `api/public` | `/api/public/*` | 認証不要の公開API（F-SCR-005）。anon key + RLSポリシーで `is_public=true` のデータのみ返却 |
