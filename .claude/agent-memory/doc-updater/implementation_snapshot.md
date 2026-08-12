---
name: implementation-snapshot
description: 2026-08-10時点での機能実装状況の概要。全機能実装完了（進捗率100%、スコープ外2機能を母数から除外）後の最終状態
metadata:
  type: project
---

## 2026-08-10時点の実装状況（コミット範囲 6fcdb62..44bf5ab レビュー完了後）

**全体進捗: 対象56機能すべて実装済（100%）。スコープ外2機能（F-STAT-003 / F-SHOP-006）を進捗母数から除外**

- スコープ外の扱い（ユーザー指示で確定した方針）:
  - F-STAT-003（打撃成績）: 手動入力・集計は実装済みだが、中核要件「スコアブック解析データからのAI自動集計」が将来対応のため**機能単位で母数から除外**
  - F-SHOP-006（EC機能への拡張準備）: 仕様書でも将来対応と明記
  - FEATURE_MAPPING に「➖ スコープ外」ステータスを新設し、進捗サマリーに「スコープ外」列＋脚注で表現

### 2026-08-10 に完成した機能（3回反復で全5レビュワー純粋 APPROVE）
- F-INTER-004: 練習試合承認時のカレンダー自動登録（`/api/inter-team/calendar`、権限は RLS match_requests_update と同一・冪等性ガード付き・フェイルセーフ）
- F-NOTIF-002: 個人通知ON/OFF配信反映（通知タイプ→設定キー対応表、ADR-0014。photo_report は意図的に非連動）
- F-KIDS-009: ベストプレー自動ピックアップ（猛打賞/決勝打/無失点の好投/スピードスター、ADR-0015）＋手動追加
- F-RANK-002: ランキング指標非表示設定（`teams.ranking_config`）＋週次ランキング通知CRON（毎週月曜）。全指標非表示時は縮退表示
- F-ALB-003: ストレージ使用量表示（ADR-0016）＋不適切写真の報告フロー（`photo_reports` テーブル）
- F-STAT-003/004 関連: 成績計算を `src/lib/utils/baseball.ts` に共通化

### レビューで確立した設計判断（ADR-0014〜0020）
- ADR-0014: 通知タイプ→個人設定キー対応表＋安全側デフォルト（photo_report 非連動）
- ADR-0015: ベストプレー自動検出（重複防止キー game_id+player_id+title、フェイルセーフ）
- ADR-0016: ストレージ使用量は storage.list() ページネーション集計
- ADR-0017: Storage ポリシーはテーブル RLS と権限整合（対照表をマイグレーションに明記）
- ADR-0018: CRON 認証は fail-closed（CRON_SECRET 未設定時は拒否）
- ADR-0019: storage.remove() は削除件数＋実在確認で検証（孤児レコードは成功扱い）
- ADR-0020: RLS マイグレーション記述規約（冪等スタイル・UPDATE は USING+WITH CHECK 両方明示・fix は別ファイル＋本体にも反映）

### マイグレーション（2026-08-10 追加分）
- 20260810000001: teams.ranking_config (JSONB)
- 20260810000002: photo_reports テーブル（RLS強化済み本体）
- 20260810000003: albums/avatars/scorebooks Storage DELETE ポリシー修正（旧ロール名 team_admin 残存解消）
- 20260810000004: photo_reports RLS 強化 fix（適用済み環境向け、本体と双方冪等）

## 2026-08-11 追記: F-AUTH-008（メール/パスワード後設定）を追加
- ブランチ `feature/auth-email-password`（3回反復で security-auditor / ui-reviewer / code-reviewer の3レビュワー純粋 APPROVE）。対象機能数は 57（進捗率100%維持）。
- プロジェクト採番ID（仕様書は F-AUTH-007 まで）。LINE 認証のセッション確立は magiclink 検証方式に変更（決定的パスワード signInWithPassword 廃止・lineUserId 直送撤去）。
- ADR-0026〜0029 を追加（確認メールなし即時変更 / magiclink セッション / app_metadata フラグ / users.email 非同期）。

## 2026-08-12 追記: F-AUTH-009（管理者による選手登録・管理）を追加
- ブランチ `feature/admin-player-registration`（e794895..b7538f3、security-auditor / child-safety-reviewer / code-reviewer / migration-reviewer の4レビュワー純粋 APPROVE）。対象機能数は 58（進捗率100%維持）。
- プロジェクト採番ID。ADR-0030（service_role API 経由 / 保護者未紐づけ許容 / ソフト削除）は programmer 側で追加済みだった（doc-updater は重複追加せず整合性確認のみ）。
- **未解決の残課題（埋もれ注意）**:
  - 退団時の個人情報匿名化が未実装（ADR-0030 デメリット欄・ARCHITECTURE 7.4・FEATURE_MAPPING 備考に記載）
  - `rejectMember` の権限不整合による孤児行（既存欠陥・優先度高。CHANGELOG 2026-08-12 セクションの「既知の課題」に詳細記録。承認制チームの運用開始前に service_role API 化が必要）
  - 本番 Supabase が INACTIVE のため `20260812000001` / `20260812000002` は本番未適用（CHANGELOG の残作業チェックリスト参照）

**Why:** 全機能実装完了時点のスナップショット。以降の変更は保守・改善フェーズになる見込み。

**How to apply:** 新たな機能追加・仕様変更時は FEATURE_MAPPING の進捗サマリー（スコープ外列・脚注を含む）とこのスナップショットを合わせて更新する。進捗率の母数は「対象合計」（スコープ外を除く56）で計算する。
