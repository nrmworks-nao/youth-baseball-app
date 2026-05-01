---
name: プロジェクト初期ドキュメント作成（2026-05-01）
description: Claude.ai コピペ開発からClaude Code移行時のドキュメント初期作成。調査方法と判断基準を記録
type: project
---

## 2026-05-01: 初期ドキュメント4本を作成

実施したタスク:
- `docs/FEATURE_MAPPING.md`: 仕様書v3.0の全53機能IDについて実装状況を調査・記録
- `docs/ARCHITECTURE.md`: 技術スタック・ディレクトリ構成・DBテーブル一覧・セキュリティ設計を記録
- `docs/DECISIONS.md`: ADR-0001〜0007を初期作成
- `docs/CHANGELOG.md`: Keep a Changelog形式でv0.0.1〜v0.4.0（Unreleased含む）を作成

**Why:** プロジェクトはClaude.aiコピペ開発で始まり、ドキュメントが一切なかった。Claude Code移行を機に初期整備。

**How to apply:** 次回のドキュメント更新時はこの時点のスナップショットからの差分として記録する。

## 調査時に発見した特記事項

- F-SCR-002（スコアブックAI解析）: `scorebook/page.tsx` に `handleAiAnalyze` 関数があるが `TODO: AI解析APIを呼び出し` コメントのまま。Claude APIは未接続。
- F-SCR-003（試合結果登録）: `game_lineups`テーブルはあるが、スタメン・打順・投手成績の専用登録ページが不完全。部分実装に留まる。
- `inter-team.ts` に `team_favorites` テーブルへのクエリがあるが、このテーブルはマイグレーションに見当たらない（後から追加された可能性あり）。
- Supabase Storage のバケット: `team-assets`（選手写真・ロゴ等）、`albums`（アルバム写真）、`scorebooks`（スコアブック）の3種類。
- `server.ts` の `createServerClient()` は `SUPABASE_SERVICE_ROLE_KEY` を使用。API Routeのみで使用されていることを確認済み。
