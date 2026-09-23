# Youth Baseball Team Hub エージェント運用ガイド

このドキュメントは、Claude Code が Youth Baseball Team Hub プロジェクトで機能実装を進めるときに参照する運用ガイドです。Claude Code は CLAUDE.md と本ガイドを読み、各サブエージェントを呼び出して開発を完結させます。

> 注: 開発フローを統括する役割は **Claude Code 自身** が担います（専用の orchestrator エージェントは置きません）。Claude Code が「どのエージェントをどの順序・並列度で呼び出すか」「どの差し戻しに反応するか」を判断します。

---

## エージェント構成（8体）

| エージェント | モデル | 役割 | 起動タイミング |
|------------|------|------|--------------|
| `programmer-1` | sonnet | 機能実装・コード作成 | 実装タスクごと（主力） |
| `programmer-2` | sonnet | 並列実装 | Claude Code が編集対象ファイルを確認し、programmer-1 と同じファイルを編集する可能性が **絶対にない** 場合のみ自動起動 |
| `code-reviewer` | sonnet | コード品質レビュー | 担当領域に該当する場合のみ並列起動 |
| `ui-reviewer` | sonnet | UI/UX・レスポンシブ・a11y | 担当領域に該当する場合のみ並列起動 |
| `security-auditor` | sonnet | セキュリティ・RLS・認証認可 | 担当領域に該当する場合のみ並列起動 |
| `migration-reviewer` | sonnet | DBマイグレーション・RLS | 担当領域に該当する場合のみ並列起動 |
| `child-safety-reviewer` | sonnet | 子供データ保護・権限検証 | 担当領域に該当する場合のみ並列起動 |
| `doc-updater` | sonnet | ドキュメント更新 | 全レビュワーAPPROVE後（**最後**） |

### モデル選定の方針

全エージェント `sonnet`（最新 Sonnet を alias で自動追従）を使用。Phase 0 静的解析で機械的検出するため、推論深度の差が出にくい。

### 並列起動の原則（重要）

レビュー系は **初回も反復も担当領域マッチで起動** します。Claude Code が変更ファイルパスから「担当領域に該当するレビュワー」のみを並列起動し、不要なレビュワーは呼びません。

#### 起動判定ロジック

| 状態 | 起動するか | 理由 |
|------|---------|------|
| 修正が **担当領域に該当する** | **起動** | 指摘可能性があるため |
| 前回判定が `REQUEST_CHANGES` | **必ず再起動** | 指摘修正が反映されたか検証が必要 |
| 前回判定が `APPROVE_WITH_WARNINGS` | **必ず再起動** | Warning 解消の確認が必要 |
| 前回 純粋 `APPROVE` で、修正が担当領域に**触れていない** | **起動しない**（前回 APPROVE を維持） | 担当外の変更で結論は変わらないため |
| 初回かつ修正が担当領域に**触れていない** | **起動しない** | 指摘可能性が低く、コストが無駄 |

#### 各レビュワーの「担当領域」（起動判定の基準）

| レビュワー | 担当領域（このパターンに触れたら起動） |
|----------|------------------------------------|
| `code-reviewer` | `src/**/*.{ts,tsx,js,jsx}`, `package.json`, `tsconfig.json`, `next.config.ts` |
| `ui-reviewer` | `src/**/*.tsx`, `src/**/globals.css`, `tailwind.config.*`, `postcss.config.*` |
| `security-auditor` | `src/app/api/**`, `src/lib/supabase/**`, `supabase/migrations/**`, `.env*`, `middleware.ts` |
| `migration-reviewer` | `supabase/migrations/**/*.sql`, `supabase/seed.sql` |
| `child-safety-reviewer` | `players`・`user_children`・`kids`・`albums`・`avatars` を含むファイルパス、`src/app/(main)/kids/**`, `src/app/(main)/players/**`, `src/app/(main)/albums/**`, `src/app/api/users/children/**` |

#### 判断に迷う場合は起動側に倒す

特に以下は呼び忘れリスクが高いため必ず起動：

- `players` / `user_children` テーブル関連ファイルの変更 → `child-safety-reviewer` を必ず呼ぶ
- `supabase_service_role_key` を使用するコードの変更 → `security-auditor` を必ず呼ぶ
- Supabase Storage のアクセスポリシー変更 → `security-auditor` + `child-safety-reviewer` を両方呼ぶ
- 共有型ファイル（`src/types/index.ts` 等）の変更 → 関連するレビュワーを全て呼ぶ

#### doc-updater の扱い

doc-updater のみ、ドキュメント更新内容を確定させるために全レビュー純粋 APPROVE 後に起動する（起動判定の対象外）。

---

## 標準開発フロー

### 通常実装（programmer-1 単独）

```
1. 仕様書（docs/少年野球チーム管理アプリ_要件定義書_v3_0.md）で要件を確認
2. 機能ID を programmer-1 に実装させる
3. 実装完了後、変更ファイルパスから担当領域に該当するレビュワーのみを並列起動
4. 全レビュワー（起動したもの）から純粋 APPROVE が返るまで反復
   （APPROVE_WITH_WARNINGS でも反復継続）
   ※ 反復時も差分起動: 前回純粋 APPROVE で担当領域に触れていないレビュワーは再起動しない
5. 全員 APPROVE 後、doc-updater でドキュメントを更新
```

### programmer-2 並列実装

Claude Code が編集対象ファイルを確認し、programmer-1 と同じファイルを編集する可能性が **絶対にない** 場合のみ、programmer-2 を並列起動します。

```
@programmer-1
担当ドメイン: Database + Backend
[対象ファイル一覧を明記]

@programmer-2
担当ドメイン: Frontend
[対象ファイル一覧を明記]
※ programmer-1 と編集対象ファイルが完全に分離

# 両者の実装完了後 → 担当領域に該当するレビュワーのみ並列起動
（以下、通常フローと同じ）
```

---

## レビュー判定基準

| 判定 | 意味 | 次のアクション |
|------|------|--------------|
| `APPROVE` | Blocker / Critical / **Warning すべて 0件** | 全員揃ったら次フェーズへ |
| `APPROVE_WITH_WARNINGS` | Blocker / Critical は 0件、**Warning が1件以上** | **反復継続**（programmer-1 が Warning を修正 → 再レビュー） |
| `REQUEST_CHANGES` | Blocker または Critical が 1件以上 | programmer-1 が修正 → 再レビュー |

**Warning 0件まで反復するのが本プロジェクトのルール**。「Warning は次PRで対応」のような持ち越しはしない。

**3回反復しても全員純粋 APPROVE にならない場合 → 実装方針の見直しを検討する**

### 反復時の整理

各レビュワーから返ってきた指摘を programmer-1 に渡すときは、Severity 別に整理してまとめる：

```
@programmer-1 以下の指摘を全て修正してください

## Blocker / Critical（最優先）
- [code-reviewer] ファイル名:行番号 — 内容
- [security-auditor] ファイル名:行番号 — 内容

## Warning（このPRで全て解消）
- [ui-reviewer] ファイル名:行番号 — 内容
- [child-safety-reviewer] ファイル名:行番号 — 内容
```

---

## programmer-2 並列起動の判断基準（Claude Code 用）

Claude Code は以下を全て確認し、**全て満たす場合のみ** programmer-2 を並列起動します。

1. **ドメイン分離が成立**: Frontend / Backend / Database のいずれかで明確に分離できる
2. **編集対象ファイルが完全に重複しない**: 両者の対象パスが交差しない（**絶対条件**）
3. **共有型ファイル（`src/types/` 配下など）の編集が片方のみ**: 両者が同時に同じ型を編集しない
4. **依存関係が一方向**: programmer-1 の成果物に programmer-2 が依存する形でない（または逆）

判断に迷う場合は programmer-1 単独で順次実装します。

---

## 重要な設計判断（絶対に守ること）

### セキュリティ

- 全テーブルに RLS ポリシーを設定（team_id フィルタリング必須）
- 保護者は `user_children` 経由で自分の子供のデータのみアクセス可
- 会計データ（fee_settings / invoices / invoice_items / payments / ledger_entries）の書き込みと管理用の閲覧は、在籍中のサイト管理者・監督・会長・副会長・会計のみ（画面の判定は `src/lib/utils/roles.ts` の `ACCOUNTING_MANAGER_GROUPS`。RLS〔`20260923000006`〕・要件定義書 2.2 / 5.1 と一致させる）
- LINE Bot トークンは暗号化してDB保存
- `SUPABASE_SERVICE_ROLE_KEY` は Server Action / API Route でのみ使用

### 子供データ保護

- 選手の個人情報・写真はチームメンバー限定アクセス
- 外部公開チームプロフィールに個人特定情報を含めない
- キッズ機能はポジティブ表現のみ（ネガティブ表現禁止）
- 退団時: 成績は匿名化、個人情報は削除

### ドキュメント

- 機能実装のたびに `docs/FEATURE_MAPPING.md` を更新する（doc-updater に依頼）
- 重要な設計判断は `docs/DECISIONS.md` に ADR 形式で追記

---

## よく使うコンテキスト補足フレーズ

```
# 仕様書の参照先を明示する
仕様書セクション「3.4 スコアブック・試合記録」を確認してから実装してください。

# 依存関係を伝える
F-AUTH-005（保護者-選手紐づけ）が前提です。まず紐づけロジックを確認してください。

# 特定エージェントに注意点を伝える
child-safety-reviewerへ: 今回の変更は選手の写真アップロード機能です。
Supabase Storage のアクセスポリシーが正しく設定されているか特に確認してください。
```

---

## タスク完了チェックリスト

- [ ] programmer-1（または1+2）の実装が完了している
- [ ] 起動した全レビュワーが **純粋 APPROVE**（Warning 0件）している
- [ ] doc-updater がドキュメントを更新完了している
