---
name: getEvent が team_id フィルタなし（RLS依存）
description: getEvent は eventId のみで SELECT しており team_id によるアプリケーション層フィルタがない。RLS events_select_team_member で保護されている
type: project
---

`src/lib/supabase/queries/events.ts` の getEvent 関数は `.eq("id", eventId)` のみ。team_id を引数に取らない。

RLS `events_select_team_member` が `team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid())` でブロックするので、他チームのIDを直接指定しても取得できない。現時点でセキュリティ上の問題はない。

**Why:** Supabaseのクライアントは常に RLS が適用されるため、anon key 使用時は RLS が最後の砦として機能している。

**How to apply:** Supabaseクエリに team_id フィルタがなくても RLS で保護されているか確認する。service_role クライアントでは RLS がバイパスされるため別途確認が必要。
