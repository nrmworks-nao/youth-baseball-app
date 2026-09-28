# Youth Baseball Team Hub — プロジェクト指示書

> 少年野球チーム管理WEBアプリ（LINE連携・マルチテナント対応）
> Claude Code プロジェクト全体の指示書

---

## プロジェクト概要

少年野球チームに所属する選手（子供）とその保護者が、チーム運営に必要な情報共有・スケジュール管理・成績記録を一元的に行えるWEBアプリケーション。team_id ベースのマルチテナント設計で、将来的に複数チームの利用とチーム間マッチングを実現する。

## 仕様書

プロジェクトの詳細仕様は以下を参照してください。

**重要**: 実装前に必ず `docs/少年野球チーム管理アプリ_要件定義書_v3_0.md` を確認してください。

- `docs/少年野球チーム管理アプリ_要件定義書_v3_0.md` — アプリ全体の仕様書（機能要件、DB設計、UI/UX、セキュリティ等）

---

## サブエージェント

本プロジェクトでは以下の8つのサブエージェントを使用します。

| エージェント | モデル | 役割 |
|------------|------|------|
| `programmer-1` | sonnet | 機能実装・コード作成（主力） |
| `programmer-2` | sonnet | 並列実装（Claude Code がファイル競合なしと判断した場合のみ） |
| `code-reviewer` | sonnet | コードレビュー・品質チェック |
| `ui-reviewer` | sonnet | UI/UX・レスポンシブ・アクセシビリティ |
| `security-auditor` | sonnet | セキュリティ・RLS・認証認可・個人情報保護 |
| `migration-reviewer` | sonnet | DBマイグレーション・RLSポリシー |
| `child-safety-reviewer` | sonnet | 子供データ保護・権限検証・キッズ機能の安全性 |
| `doc-updater` | sonnet | ドキュメント更新・整合性維持 |

### モデル選定の方針（コスト最適化）

本プロジェクトでは **全エージェントに `sonnet` を使用** します。

- `sonnet` alias を使用し、最新の Sonnet モデル（現在は Sonnet 4.6）を自動追従
- Sonnet 4.6 は SWE-bench で Opus 4.6 とわずか 1.2 ポイント差（79.6% vs 80.8%）まで肉薄
- Phase 0 静的解析（grep / eslint / tsc）で機械的検出するため、本体 LLM の推論深度の差が出にくい
- 本プロジェクトは少年野球チーム管理であり、法的要件（医療法・金融商品取引法等）に直結する機能がないため、全エージェント sonnet で十分

---

## 標準開発フロー

```
1. 機能要件の確認（docs/少年野球チーム管理アプリ_要件定義書_v3_0.md）
2. main 上で作業（feature ブランチは作成しない）
3. programmer-1（必要に応じて programmer-2 と並列）が実装
4. Claude Code が変更ファイルパスから「担当領域に該当するレビュワー」のみを並列起動
   ※ 不要なレビュワーは呼ばない（コスト削減）
   ※ 判断に迷う場合は安全側に倒して呼ぶ
5. APPROVE_WITH_WARNINGS または REQUEST_CHANGES があれば
   programmer-1 が修正 → 再起動が必要なレビュワーのみ並列起動 → 5 に戻る
   ※ 前回純粋 APPROVE で担当領域に触れていないレビュワーは再起動しない
6. 全レビュワーが純粋 APPROVE（Warning 0件）になったら doc-updater を起動
7. doc-updater 完了後、main にコミットして push（push = 本番デプロイ）
```

⚠️ **doc-updater によるドキュメント更新が完了するまで、タスク完了を報告しないこと。**

---

## レビューエージェントの並列起動ルール（重要）

レビュー系は **実装範囲（変更ファイルパス）から、担当領域に該当するレビュワーのみを並列起動** します。不要なレビュワーは呼びません。これによりコストと時間を最小化します。

起動判定には2つの局面があります：

1. **初回起動**: 実装直後。変更ファイルパスから担当領域に該当するレビュワーを並列起動
2. **再起動**: 反復時。前回の判定結果と修正範囲から、再起動が必要なレビュワーのみ並列起動

### 初回起動のロジック（実装直後）

実装で **変更されたファイルパス** が、各レビュワーの **担当領域パターン** に該当するかを判定します。

- 該当する → **起動**
- 該当しない → **起動しない**（コスト削減）

### 再起動のロジック（反復時）

前回の判定結果と、今回の修正範囲を組み合わせて判定します。

| 前回の判定 | 今回の修正が担当領域に触れた？ | 再起動するか |
|----------|--------------------------|-----------|
| `REQUEST_CHANGES` | （問わない） | **必ず再起動**（指摘修正の検証） |
| `APPROVE_WITH_WARNINGS` | （問わない） | **必ず再起動**（Warning解消の確認） |
| 純粋 `APPROVE` | YES | **再起動**（影響範囲確認） |
| 純粋 `APPROVE` | NO | **再起動しない**（前回 APPROVE を維持） |
| （前回起動していなかった） | YES | **新規起動** |
| （前回起動していなかった） | NO | **起動しない** |

### 各レビュワーの「担当領域」（起動判定の基準）

変更されたファイルパスが下表のパターンに該当する場合、そのレビュワーを起動する。

| レビュワー | 担当領域（このパターンに触れたら起動） |
|----------|------------------------------------|
| `code-reviewer` | `src/**/*.{ts,tsx,js,jsx}`, `package.json`, `tsconfig.json`, `next.config.ts` |
| `ui-reviewer` | `src/**/*.tsx`, `src/**/globals.css`, `tailwind.config.*`, `postcss.config.*` |
| `security-auditor` | `src/app/api/**`, `src/lib/supabase/**`, `supabase/migrations/**`, `.env*`, `middleware.ts` |
| `migration-reviewer` | `supabase/migrations/**/*.sql`, `supabase/seed.sql` |
| `child-safety-reviewer` | `players`・`user_children`・`kids`・`albums`・`avatars` を含むファイルパス、`src/app/(main)/kids/**`, `src/app/(main)/players/**`, `src/app/(main)/albums/**`, `src/app/api/users/children/**` |
| `doc-updater` | 全レビュワーが純粋 APPROVE 後に必ず起動（起動判定の対象外） |

### 判断に迷う場合は起動側に倒す

担当領域に触れたかの判定が微妙な場合（例: 共有型ファイル `src/types/index.ts` の変更）、**安全側に倒して起動する**。「起動しない」判定は、明確に「触れていない」と言える場合のみ。

特に以下は呼び忘れリスクが高いため必ず起動：

- `players` テーブル関連・`user_children` テーブル関連のファイル変更 → `child-safety-reviewer` を必ず呼ぶ
- `supabase_service_role_key` を使用するコードの変更 → `security-auditor` を必ず呼ぶ
- Supabase Storage のアクセスポリシー変更 → `security-auditor` + `child-safety-reviewer` の両方を呼ぶ

---

## レビュー反復ルール

### 判定基準

各レビュワーは以下の3段階で判定を返します：

| 判定 | 条件 | 次のアクション |
|------|------|--------------|
| `APPROVE` | Blocker / Critical / **Warning すべて 0件** | 全員揃ったら次フェーズへ |
| `APPROVE_WITH_WARNINGS` | Blocker / Critical は 0件、**Warning が1件以上** | **反復継続**（programmer-1 が Warning を修正 → 再レビュー） |
| `REQUEST_CHANGES` | Blocker または Critical が 1件以上 | programmer-1 が修正 → 再レビュー |

### Warning 0件まで反復するルール

本プロジェクトでは **`APPROVE_WITH_WARNINGS` でも反復を継続** します。Warning であっても次回送りや先送りはせず、全レビュワーが純粋 `APPROVE`（Blocker / Critical / Warning すべて 0件）を返すまで programmer-1 が修正を繰り返します。

### 反復上限

- 原則: 無制限（全員純粋 APPROVE になるまで反復）
- 例外: 3回反復しても Warning 0件にならない場合、実装方針の根本見直しを人間に報告

### 完了報告に含める内容

- 反復回数（例: 3回）
- 各回の判定（例: 1回目 REQUEST_CHANGES → 2回目 APPROVE_WITH_WARNINGS → 3回目 全員APPROVE）
- 最終回での判定状況

---

## エージェント呼び出し例

### 通常実装（programmer-1 単独）

```
# 実装
@programmer-1 F-CAL-001（イベント登録）機能を実装してください

# 実装後、変更ファイルパスから担当領域に該当するレビュワーを判定（初回起動）
# 変更されたファイル例:
#   - src/app/(main)/calendar/create/page.tsx
#   - src/lib/supabase/events.ts
#   - src/types/index.ts
# → 担当領域判定:
#   - code-reviewer: 担当（コード変更あり）
#   - ui-reviewer: 担当（.tsx 変更あり）
#   - security-auditor: 担当外 → 起動しない
#   - migration-reviewer: 担当外 → 起動しない
#   - child-safety-reviewer: 担当外 → 起動しない

# 該当するレビュワーのみを並列起動
@code-reviewer 最新コミットをレビューしてください
@ui-reviewer 最新コミットをレビューしてください

# 1回目の結果（例）
# - code-reviewer: REQUEST_CHANGES（型エラー指摘）
# - ui-reviewer: APPROVE_WITH_WARNINGS（警告1件）

# 修正（Warning も含めて全て対応）
@programmer-1 以下のレビュー指摘を全て修正してください
[各レビュー結果を整理して貼る]

# Warning も含めて 0件になるまで再レビュー → 修正を反復

# 全レビュワーが純粋APPROVE後にドキュメント更新
@doc-updater F-CAL-001の実装が完了しました。ドキュメントを更新してください。
```

### 並列実装（programmer-1 + programmer-2、ファイル競合がない場合）

```
@programmer-1
担当ドメイン: Database + Backend
- supabase/migrations/xxx.sql
- src/lib/supabase/events.ts
- src/app/api/xxx/route.ts

@programmer-2
担当ドメイン: Frontend
- src/app/(main)/calendar/create/page.tsx
- src/components/features/calendar/xxx.tsx
（programmer-1 とのファイル競合なし）

# 両者の実装完了後
# → 変更ファイルパスを集約して、担当領域に該当するレビュワーのみ並列起動
（以下、通常フローと同じ）
```

---

## 技術スタック

| 項目 | 選定技術 |
|------|---------|
| 言語/ランタイム | TypeScript / Node.js 20+ |
| フロントエンド | Next.js 15 (App Router) |
| UI | Tailwind CSS 4 + shadcn/ui |
| 状態管理 | TanStack Query |
| フォーム | React Hook Form + Zod |
| グラフ | Recharts |
| 繰り返しルール | rrule（iCalendar RFC5545準拠の繰り返しイベント展開） |
| 認証・DB | Supabase (PostgreSQL + Auth + Storage) |
| LINE連携 | LINE LIFF SDK + Messaging API |
| AI/LLM | Google Gemini API / gemini-2.5-flash（スコアブック解析） |
| ホスティング | Vercel |
| ソース管理 | GitHub |

---

## コーディング規約

- **TypeScript strict mode** 有効
- **ファイル名**: kebab-case（例: `event-form.tsx`）
- **コンポーネント名**: PascalCase
- **Hook/関数**: camelCase
- **定数**: UPPER_SNAKE_CASE
- **`any` 型は禁止**（必要なら `unknown`）
- コンポーネントは `src/components/` 以下
- ページは `src/app/` 以下（App Router）
- Supabase クエリは `src/lib/supabase/` に集約
- 型定義は `src/types/`
- 日本語コメント可
- 日本語UIのハードコードされた文字列あり（将来の i18n 対応を視野に）

---

## 権限グループ方式

director / president / vice_president / captain / coach / treasurer / publicity / parent の8役割。
権限チェックは `permission_group` で判定、UI表示は `getRoleLabel(permission_group)` を使用。
サイト管理者は `is_admin` フラグで判定（role とは独立）。

---

## ブランチ戦略

**main に直接コミットして push する**（feature / fix / hotfix ブランチや PR は作成しない）。

- `main`: 本番環境兼開発ブランチ（push すると Vercel に自動デプロイ）

開発フロー:

1. main 上で Claude Code で実装
2. 変更をコミット（機能ごと）
3. `npm run build` が通ることを確認して `git push origin main`
4. Vercel に自動デプロイ

注意:

- push = 本番デプロイ。build 確認・レビュー・ドキュメント更新を済ませてから push する
- DB マイグレーションを含む変更は、**本番 DB への適用を先に済ませてから push する**（未作成のテーブル・カラムを参照して本番でエラーになるのを防ぐ）

---

## コミット規約（Conventional Commits）

- `feat:` 新機能
- `fix:` バグ修正
- `docs:` ドキュメント
- `style:` フォーマット
- `refactor:` リファクタリング
- `test:` テスト
- `chore:` その他

---

## セキュリティ要件（必須）

- HTTPS通信必須
- Supabase RLS を **全テーブルに必須設定**（team_id による行レベルセキュリティ）
- 保護者は自分の子供のデータのみ閲覧可（`user_children` 経由）
- 会計データ（fee_settings, invoices, invoice_items, payments, ledger_entries）の書き込みと管理用の閲覧は、在籍中のチーム管理者・監督・会長・副会長・会計のみ（要件定義書 §5.1）
- LINE Bot トークンは暗号化してDB保存、サーバーサイドでのみ復号
- 環境変数は `.env.local`（コミット禁止）
- APIキーのハードコーディング禁止
- `SUPABASE_SERVICE_ROLE_KEY` はサーバーサイド専用（`NEXT_PUBLIC_` 禁止）
- 子供の写真はチームメンバーのみ閲覧可（外部公開不可）
- アップロード画像の EXIF メタデータ自動削除（位置情報漏洩防止）

---

## 子供データ保護（ドメイン固有要件）

### 児童情報の取り扱い

- 選手（子供）の個人情報は `players` テーブルで管理、`user_children` で保護者と紐づけ
- 子供の写真は Supabase Storage の `avatars`・`albums` バケットで管理、チーム外アクセス不可
- チーム公開プロフィールには個人を特定できる情報を含めない
- 退団時のデータ保持ポリシー: 成績データは匿名化して保持、個人情報は削除

### キッズ機能の安全性

- 成績表示はポジティブな表現のみ（「打率が下がった」ではなく「来月はもっと打てるようになろう！」）
- ランキング表示は監督が非表示設定可能（モチベーション配慮）
- バッジ・表彰は全員に機会が回るよう管理

---

## 禁止事項

- 仕様書にない機能を勝手に追加しない
- 既存テストを壊す変更を残さない
- セキュリティ要件の省略
- RLS ポリシーなしの新テーブル作成
- 子供の個人情報を外部公開可能な形で保存
- `console.log` をコミットに残す
- **Warning を「次回対応」として持ち越す**（その変更内で全て解消する）

---

## プロジェクト構造

```
youth-baseball-app/
├── .claude/
│   └── agents/                 # サブエージェント定義（8体）
│       ├── programmer-1.md
│       ├── programmer-2.md
│       ├── code-reviewer.md
│       ├── ui-reviewer.md
│       ├── security-auditor.md
│       ├── migration-reviewer.md
│       ├── child-safety-reviewer.md
│       └── doc-updater.md
├── src/
│   ├── app/                    # Next.js App Router ページ
│   │   ├── (auth)/             # 認証系（ログイン・招待・オンボーディング）
│   │   ├── (main)/             # 認証後メインエリア
│   │   └── api/                # API ルート（Webhook・Cron）
│   ├── components/
│   │   ├── ui/                 # 汎用UIコンポーネント（shadcn/ui）
│   │   └── features/           # 機能別コンポーネント
│   ├── hooks/                  # カスタムフック
│   ├── lib/
│   │   ├── supabase/           # Supabase クライアント・クエリ
│   │   ├── line/               # LINE LIFF・通知
│   │   ├── utils/              # ユーティリティ
│   │   └── validations/        # バリデーションメッセージ
│   └── types/                  # 型定義
├── supabase/
│   └── migrations/             # DBマイグレーション（フェーズ別）
├── public/                     # 静的ファイル
├── docs/
│   ├── 少年野球チーム管理アプリ_要件定義書_v3_0.md
│   ├── FEATURE_MAPPING.md
│   ├── ARCHITECTURE.md
│   ├── DECISIONS.md
│   └── CHANGELOG.md
├── CLAUDE.md                   # 本ファイル
└── README.md
```
