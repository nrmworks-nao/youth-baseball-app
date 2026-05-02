---
name: events_update RLS WITH CHECK 欠落パターン（解決済み）
description: events_update RLS は USING のみで WITH CHECK なし。20260501000001で修正済み
type: project
---

2回目レビューで解決済み（2026-05-01）。

`20260501000001_fix_events_rls.sql` で USING と WITH CHECK が同一条件で明示された。
`team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid() AND is_active = true AND (permission_group IN ('director', 'captain', 'vice_president', 'coach') OR is_admin = true))` が USING / WITH CHECK 両方に設定された。

**Why:** PostgreSQL では WITH CHECK を省略すると USING が暗黙適用されるが、明示することで将来の保守での見落としを防止。

**How to apply:** events / game_lineups / event_attendances など UPDATE ポリシーのレビュー時は WITH CHECK 欠落を必ず確認する（今後も新テーブル追加時に再発しうる）。
