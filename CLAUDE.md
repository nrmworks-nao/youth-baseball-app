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

本プロジェクトでは以下の2つのサブエージェントを使用します。

| エージェント | モデル | 役割 |
|------------|------|------|
| `implementer` | fable (thinking: high) | 調査・実装・ドキュメント更新（一貫担当） |
| `reviewer` | fable (thinking: high) | 全領域レビュー（コード品質・UI/UX・セキュリティ・DB・子供データ保護） |

### モデル選定の方針

- `fable`（thinking: high）を使用し、深い推論が必要な実装・レビューに対応
- Phase 0 静的解析（grep / eslint / tsc）による機械的検出と LLM の推論を組み合わせる

---

## 標準開発フロー

```
1. 機能要件の確認（docs/少年野球チーム管理アプリ_要件定義書_v3_0.md）
2. main 上で作業（feature ブランチは作成しない）
3. implementer が調査・実装
4. reviewer を起動してレビュー
5. REQUEST_CHANGES / APPROVE_WITH_WARNINGS があれば
   implementer が修正 → reviewer を再起動 → 5 に戻る
6. reviewer が純粋 APPROVE（Warning 0件）になったら
   implementer がドキュメントを更新
7. main にコミットして push（push = 本番デプロイ）
```

⚠️ **implementer によるドキュメント更新が完了するまで、タスク完了を報告しないこと。**

---

## レビュー反復ルール

### 判定基準

| 判定 | 条件 | 次のアクション |
|------|------|--------------|
| `APPROVE` | Blocker / Critical / Warning すべて 0件 | implementer がドキュメント更新 → 完了 |
| `APPROVE_WITH_WARNINGS` | Blocker / Critical は 0件、Warning が1件以上 | implementer が修正 → 再レビュー |
| `REQUEST_CHANGES` | Blocker または Critical が 1件以上 | implementer が修正 → 再レビュー |

### Warning 0件まで反復するルール

本プロジェクトでは **`APPROVE_WITH_WARNINGS` でも反復を継続** する。Warning であっても次回送りや先送りはせず、純粋 `APPROVE`（Blocker / Critical / Warning すべて 0件）になるまで implementer が修正を繰り返す。

### 反復上限

- 原則: 無制限（純粋 APPROVE になるまで反復）
- 例外: 3回反復しても Warning 0件にならない場合、実装方針の根本見直しを人間に報告

### 完了報告に含める内容

- 反復回数
- 各回の判定
- 最終回の判定状況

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
| OCR | Tesseract.js（レシート読取り。ブラウザ内で実行し、AI API は使わない） |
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
- 会計データ（fee_settings, fee_setting_grade_amounts, accounting_periods, invoices, invoice_items, payments, ledger_entries, ledger_entry_items、レシート画像の receipts バケット）の書き込みと管理用の閲覧は、在籍中のチーム管理者・監督・会長・副会長・会計のみ（要件定義書 §5.1）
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
│   ├── agents/                 # サブエージェント定義（2体）
│   │   ├── implementer.md
│   │   └── reviewer.md
│   └── agent-memory/           # エージェントメモリ
│       ├── implementer/
│       │   └── MEMORY.md
│       └── reviewer/
│           └── MEMORY.md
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
