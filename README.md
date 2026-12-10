# Youth Baseball Team Hub

少年野球チーム管理WEBアプリ。LINE連携でチーム運営を効率化します。

## 主な機能

- **チーム管理**: メンバー登録・招待・権限管理
- **カレンダー**: 練習・試合スケジュール・出欠管理
- **連絡**: チーム内連絡掲示板（既読管理・リアクション）
- **試合記録**: スコアブック・打撃/投手成績・ランキング
- **キッズ機能**: バッジ・マイルストーン・成長記録・目標設定
- **アルバム**: チーム写真共有
- **会計**: 月会費管理・請求書・支払い追跡
- **ショップ**: おすすめ用品紹介（ECサイトリンク）
- **チーム間交流**: 練習試合申込み・メッセージ
- **LINE連携**: LIFFログイン・プッシュ通知

## 技術スタック

- **フロントエンド**: Next.js 15 (App Router) + TypeScript
- **バックエンド/DB**: Supabase (PostgreSQL + Auth + Storage)
- **UI**: shadcn/ui + Tailwind CSS 4
- **グラフ**: Recharts
- **OCR**: Tesseract.js（収支台帳のレシート読取り。ブラウザ内で実行）
- **LINE連携**: LINE LIFF SDK + Messaging API
- **テスト**: Vitest（`npm test`）
- **デプロイ**: Vercel

## セットアップ

### 前提条件

- Node.js 20+
- npm 10+
- Supabase CLI（ローカル開発の場合）

### 1. リポジトリのクローンと依存関係のインストール

```bash
git clone https://github.com/nrmworks-nao/youth-baseball-app.git
cd youth-baseball-app
npm install
```

### 2. 環境変数の設定

```bash
cp .env.local.example .env.local
```

`.env.local` を編集し、各環境変数を設定します。

### 3. Supabase のセットアップ

#### Supabase プロジェクト作成

1. [Supabase Dashboard](https://supabase.com/dashboard) でプロジェクトを作成
2. Settings > API から以下を取得:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY`

#### データベースマイグレーション

```bash
# Supabase CLI でローカル開発
supabase start
supabase db reset  # マイグレーション + seed.sql を実行

# リモートDB への適用
supabase db push
```

> **注意（本番の運用）**: 本番 Supabase へのマイグレーションは Supabase CLI ではなく **SQL Editor / Management API での手動適用**で運用しています（`schema_migrations` は空で、`supabase db push` の履歴管理と一致しません）。ファイル冒頭の「適用手順（本番）」コメントに従って個別に適用してください。
>
> **環境の分離（2026-12-10、Issue #135）**: 本番（Production）は本番プロジェクト、Vercel の Preview は開発プロジェクトに接続します。本番にテストチーム・テストアカウントは作りません。環境対応表・運用ルール・開発プロジェクトの作成と seed の手順は `docs/OPERATIONS.md` 6章を参照してください。`supabase/seed.sql` は開発プロジェクト専用で、先に `scripts/db-bootstrap/create-dev-auth-users.mjs` で auth ユーザーを作る必要があります。
>
> 空の DB に全マイグレーションと seed.sql を先頭から適用できることは `scripts/db-bootstrap/run.sh`（ローカルの PostgreSQL + 最小スタブ）で確認できます。Supabase CLI の `supabase db reset` での作り直しは未確認です（seed.sql は auth ユーザーが無いと止まります）。また `game_play_by_play` / `game_substitutions` の列名は**本番の実スキーマを正**としており（ADR-0044）、旧定義で作成済みのローカル環境には列名の移行パスがないため、該当テーブルは作り直す必要があります。

マイグレーションファイルは `supabase/migrations/` にフェーズ別に格納されています:

| ファイル | 内容 |
|---------|------|
| `phase1_auth_team_base` | ユーザー・チーム・メンバー |
| `phase2_calendar_posts` | カレンダー・連絡 |
| `phase3_games_stats` | 試合・成績 |
| `phase4_kids_features` | キッズ機能（バッジ等） |
| `phase5_albums` | アルバム |
| `phase6_accounting` | 会計 |
| `phase7_shop` | ショップ |
| `phase8_inter_team_notifications` | チーム間・通知 |

#### Storage バケット

Supabase Dashboard の Storage で以下のバケットを作成:

- `avatars` - 選手の顔写真（private）
- `albums` - チームアルバム写真（private）
- `scorebooks` - スコアブック画像（private）
- `post-images` - 連絡投稿の添付画像（public。マイグレーション `20260831000002_post_images_storage_policies.sql` が冪等に作成し、ポリシーもあわせて定義します）
- `team-assets` - チームロゴ・バナー・商品画像（public）

各バケットに team_id ベースの RLS ポリシーを設定してください（`supabase/migrations/` の Storage ポリシー関連マイグレーションを適用すれば設定されます。バケットごとのアクセス制御は `docs/ARCHITECTURE.md` の「6. Supabase Storage バケット一覧」を参照）。

### 4. LINE Developers のセットアップ

1. [LINE Developers Console](https://developers.line.biz/) でプロバイダ・チャネルを作成
2. **LINE Login チャネル**:
   - LIFF アプリを作成（Endpoint URL にデプロイ先URLを設定）
   - LIFF ID → `NEXT_PUBLIC_LIFF_ID`
3. **Messaging API チャネル**:
   - Channel Access Token → `LINE_CHANNEL_ACCESS_TOKEN`
   - Channel Secret → `LINE_CHANNEL_SECRET`
   - Webhook URL: `https://your-app.vercel.app/api/webhooks/line`

### 5. ローカル開発サーバーの起動

```bash
npm run dev
```

http://localhost:3000 でアクセスできます。

## 環境変数一覧

| 変数名 | 必須 | 説明 |
|--------|------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase プロジェクトURL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase 匿名キー（ブラウザ公開） |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase 管理者キー（サーバーのみ） |
| `NEXT_PUBLIC_LIFF_ID` | Yes | LINE LIFF アプリID |
| `LINE_CHANNEL_ACCESS_TOKEN` | Yes | LINE Messaging API トークン（サーバーのみ） |
| `LINE_CHANNEL_SECRET` | Yes | LINE チャネルシークレット（サーバーのみ） |
| `NEXT_PUBLIC_APP_URL` | No | 本番アプリURL |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | No | Web Push の VAPID 公開鍵（ブラウザ公開。未設定ならプッシュ通知は無効） |
| `VAPID_PRIVATE_KEY` | No | Web Push の VAPID 秘密鍵（サーバーのみ） |
| `VAPID_SUBJECT` | No | VAPID の連絡先（mailto: / https:。未設定なら `NEXT_PUBLIC_APP_URL`） |

> **注意**: `NEXT_PUBLIC_` 接頭辞のない変数はサーバーサイドでのみ使用され、ブラウザには公開されません。

## npm スクリプト

```bash
npm run dev          # 開発サーバー起動
npm run build        # 本番ビルド
npm run start        # 本番サーバー起動
npm run lint         # ESLint 実行
npm test             # 単体テスト（Vitest）実行
npm run format       # Prettier でフォーマット
npm run format:check # フォーマットチェック
```

## Vercel へのデプロイ

1. [Vercel](https://vercel.com) でリポジトリをインポート
2. Environment Variables に上記の環境変数をすべて設定
3. Framework Preset は **Next.js** を選択（自動検出）
4. デプロイ後、以下を更新:
   - LINE LIFF の Endpoint URL をデプロイ先URLに変更
   - LINE Messaging API の Webhook URL を設定
   - Supabase の Site URL をデプロイ先URLに変更

## ディレクトリ構成

```
src/
├── app/              # Next.js App Router ページ
│   ├── (auth)/       # 認証系（ログイン・招待・オンボーディング）
│   ├── (main)/       # 認証後メインエリア
│   └── api/          # API ルート（Webhook・Cron）
├── components/
│   ├── ui/           # 汎用UIコンポーネント
│   └── features/     # 機能別コンポーネント
├── hooks/            # カスタムフック
├── lib/
│   ├── supabase/     # Supabase クライアント・クエリ
│   ├── line/         # LINE LIFF・通知
│   ├── utils/        # ユーティリティ
│   └── validations/  # バリデーションメッセージ
└── types/            # 型定義
```

## 権限グループ

| グループ | 説明 |
|---------|------|
| `director` | 監督（チームの指導者） |
| `president` | 会長（チーム運営の代表者） |
| `vice_president` | 副会長（会長の補佐） |
| `captain` | 部長（イベント管理・連絡投稿） |
| `coach` | コーチ（指導者） |
| `treasurer` | 会計（会費・請求・入金の管理） |
| `publicity` | 広報（アルバム管理・写真投稿） |
| `parent` | 保護者（子供の情報閲覧・出欠登録） |

## ライセンス

Private

