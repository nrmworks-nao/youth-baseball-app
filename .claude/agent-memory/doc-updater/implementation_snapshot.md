---
name: 実装状況スナップショット（2026-05-03 最終更新）
description: 2026-05-03時点での機能実装状況の概要。早稲田式スコアシート表示コンポーネント実装・全レビュワー純粋APPROVE後の最終状態
type: project
---

## 2026-05-03時点の実装状況（早稲田式スコアシート表示後）

**全体進捗: 47/58機能が実装済（81%）、部分実装10、未実装1（F-SHOP-006 スコープ外）**
※ F-AUTH-001b・001c を含む58機能カウント（仕様書ではF-AUTH-001の1IDだが実装は3行に分割）
※ 仕様書ベースの機能IDは56個（F-AUTH-001/001b/001c + 残り53）。F-SHOP-006 除く55機能が実装対象

### 最新の変更内容（早稲田式スコアシート表示）
- F-SCR-004 スコアシート表示を早稲田式ダイヤモンド表示に拡充
  - `src/components/scorebook/DiamondCell.tsx` — 塁線SVGコンポーネント（色分け: 安打=赤/四死球=青/エラー=緑）
  - `src/components/scorebook/ScoresheetGrid.tsx` — 打順×イニンググリッド（aria-label日本語付き・sticky header）
  - `src/components/scorebook/PitcherStatsPanel.tsx` — 投手成績パネル
  - `src/components/scorebook/InningScoreBoard.tsx` — R/H/Eイニングスコアボード
  - `src/lib/utils/baseball.ts` — `formatInningsPitched` 共通ユーティリティ（重複定義をDRY化）
  - game_play_by_play なし時は従来テーブルにフォールバック・印刷対応CSS追加
- F-SCR-005 公開ページ（/public/games/[gameId]）にも早稲田式スコアシートを反映
  - show_player_names 設定により選手名/背番号を表示制御

### 前回の変更内容（F-SCR-004/005 スコアブック入力・試合共有）
- F-SCR-004: リアルタイムスコアブック入力 ✅実装済
  - ライブ入力画面（/games/[gameId]/live）・スコアシート表示（/games/[gameId]/scoresheet）
  - ゲームエンジン（純粋関数）・統計計算・プレーバイプレーDB保存・中断再開対応
  - game_play_by_play / game_substitutions テーブル追加
  - ADR-0012: ゲームエンジンを React 非依存の純粋関数として実装
- F-SCR-005: 試合速報・結果共有 ✅実装済
  - 公開ページ（/public/games/[gameId]/live, /public/games/[gameId], /public/teams/[teamId]）
  - 公開API（/api/public/games/[gameId], /api/public/teams/[teamId]）
  - 30秒ポーリング・OGP・LINE共有・show_player_names制御
  - ADR-0013: 試合速報ページのポーリング採用（将来 Supabase Realtime 移行前提）
- middleware.ts に /public/ を PUBLIC_PATHS として追加

### 前回の変更内容（通知ページセキュリティ修正）
- notifications/page.tsx: isSafeLink() 検証関数を追加し、通知リンク href の javascript: プロトコルおよびプロトコル相対URL（//evil.com）によるオープンリダイレクト攻撃を防止

### 前回の変更内容（全体レビュー品質改善）
- 全 API Route のエラーメッセージ漏洩修正（api/users/profile・api/teams/players・api/teams/leave・api/auth/email・api/teams/create）
- ESLint 警告 59 件を全解消（未使用 import/変数 削除・<img>→<Image>変換・exhaustive-deps・prefer-const）
- blob URL 使用箇所に unoptimized prop 追加・サムネイル width/height 統一・記事画像 max-w-full 追加
- CLAUDE.md 技術スタック AI/LLM を Anthropic Claude API → Google Gemini API に修正・rrule 追記
- docs/DEPLOY_CHECKLIST.md 新規作成（Vercel/Supabase/LINE デプロイ設定チェックリスト）

### 前回完了した機能（参考）
- エラーメッセージ漏洩修正（api/auth/line・api/users/children・api/teams/join）
- console.log 全削除（onboarding・api/teams/create・useCurrentTeam・api/auth/line・lib/line/liff）
- axios・follow-redirects の脆弱性修正（npm audit fix）
- 収支台帳カテゴリフィルタを Select ドロップダウンに変更（アクセシビリティ改善）
- Recharts を dynamic import（ssr: false）に変更（初期バンドルサイズ削減）
- ranking ページの useMemo メモ化・通知クエリのカラム最適化
- 静的アセットを next/image に変換・動的画像に loading="lazy" 追加
- any 型を具体的な型（PostRow・ProductRow・SupabaseClient）に変更

### 前回完了した機能（参考）
- F-ALB-001: EXIF メタデータ自動除去（Canvas 再描画方式）追加、ObjectURL cleanup 実装
- F-ALB-002: `ALBUM_ENABLED` フィーチャーフラグ削除により正式有効化、ARIA 属性完備
- F-ALB-003: `canDeleteAnyPhoto()` フック経由に写真削除権限を統一
- F-INTER-003/004/005: メニュー画面・サイドバーへのナビゲーション追加
- F-SCR-002: ✅実装済（Google Gemini API gemini-2.5-flash によるAI解析）
- F-NOTIF-001: ✅実装済（LINEグループ通知連携）
- F-NOTIF-003: ✅実装済（アプリ内通知）
- F-SHOP-004: ✅実装済（ダッシュボードにピン留め商品セクション）
- F-SHOP-005: ✅実装済（is_team_supply カラム・チーム備品トグル・バッジ）

### 未実装機能（❌）
- F-SHOP-006: 将来的なEC機能への拡張準備（仕様書でもスコープ外明記）

### 部分実装（🔧）の主な課題
- F-AUTH-001c: LINE後付け連携フローの完全動作要確認
- F-AUTH-005: 保護者間の子供情報自動共有は未確認
- F-STAT-003: スコアブックAI解析からの自動集計は未実装（F-SCR-002完成で実装可能）
- F-STAT-004: 守備率・投手専用統計の集計・表示は簡易的
- F-RANK-002: 監督による非表示設定・週次通知は未実装
- F-KIDS-003: 練習参加率・バッジ獲得数の集計が簡易的
- F-KIDS-009: ベストプレー自動ピックアップなし（手動登録のみ）
- F-ALB-003: 不適切写真の報告フロー・ストレージ使用量表示なし
- F-INTER-004: 練習試合確定後の両チームカレンダー自動登録なし
- F-NOTIF-002: 個別通知 `target_user_ids` は実装済。ユーザーごとのON/OFF設定は未実装

### 追加された ADR
- ADR-0009: 権限定数の集約パターン（usePermission.ts エクスポート方式）
- ADR-0010: アルバムフィーチャーフラグ廃止による正式有効化
- ADR-0011: dangerouslySetInnerHTML のサニタイズに DOMPurify を採用
- ADR-0012: スコアブックゲームエンジンを React 非依存の純粋関数として実装
- ADR-0013: 試合速報ページのデータ更新方式としてポーリング（30秒間隔）を採用

**Why:** 早稲田式スコアシート表示コンポーネント実装後の最終スナップショット。残り未実装は F-SHOP-006（スコープ外）のみ。全レビュワー純粋 APPROVE（3回反復修正）後の最終状態。

**How to apply:** 新機能を実装するたびにFEATURE_MAPPINGを更新し、このスナップショットも合わせて更新する。
