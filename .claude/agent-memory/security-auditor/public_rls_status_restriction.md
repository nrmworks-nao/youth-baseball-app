---
name: 公開RLS子テーブルのstatus制限欠落
description: game_lineups/game_play_by_play/player_game_stats/playersの公開SELECTポリシーにstatus制限がなく、scheduled試合のデータをSupabase直接クエリで取得可能（Warning）→ 20260502000006で解消済み
type: project
---

## 発見: F-SCR-004 再レビュー（2026-05-02）

### 問題内容
`supabase/migrations/20260502000005_scorebook_live_tables.sql` で追加された子テーブルの公開 SELECT ポリシーは `games.is_public = true` のみをチェックしており、`games.status` のチェックがない。

### 解消: 20260502000006_fix_public_rls_status_check.sql（2026-05-02）
`lineups_select_public` / `stats_select_public` / `pbp_select_public` / `players_select_public` の全4ポリシーに
`AND games.status IN ('in_progress', 'completed')` を追加。
ポリシー名が 20260502000005 と一致しており、DROP POLICY IF EXISTS + CREATE POLICY で正しく上書きされている。

**Why:** route.ts 経由のアクセスはゲート制御されているが、Supabase REST API を直接叩くケースを想定していない。

**How to apply:** 子テーブルの公開ポリシーに `AND games.status IN ('in_progress','completed')` を追加すること。今後の新テーブル追加時にも同パターンを必ず実装。
