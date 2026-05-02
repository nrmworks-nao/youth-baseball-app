---
name: canCreateEvents と RLS events_insert の権限グループ不一致（解決済み）
description: フロントのcanCreateEventsとRLS events_insertの権限グループが不一致していた問題。20260501000001で修正済み
type: project
---

2回目レビューで解決済み（2026-05-01）。

`src/hooks/usePermission.ts` の canCreateEvents と `supabase/migrations/20260501000001_fix_events_rls.sql` の events_insert / events_update / events_delete が全て `['director', 'captain', 'vice_president', 'coach']` + `is_admin = true` で統一された。

**Why:** 権限グループの設計見直しで発生した不一致。キャプテンと副部長が揃って許可グループに加わることで解消。

**How to apply:** イベント作成権限関連の変更時は必ずフロントとRLSの許可グループを並べて比較する。過去に再発しているため、events INSERT/UPDATE/DELETE は特に要注意。
