---
name: event_attendances RLS 一貫性問題
description: event_attendancesのRLSがeventsと権限グループ不一致のままになっている既知問題（20260501000002で解消済み）
type: project
---

20260501000001_fix_events_rls.sql でeventsは4ロール ('director', 'captain', 'vice_president', 'coach') に統一された。

20260501000002_fix_event_attendances_rls.sql で event_attendances の INSERT/UPDATE にも captain が追加され、
権限グループの不一致は解消された。

20260501000002_fix_event_attendances_rls.sql（3回目修正版）で以下が解消された：
- is_active = true 条件が INSERT/UPDATE 両ポリシーのサブクエリに追加された
- UPDATE ポリシーに WITH CHECK が USING と同一条件で追加された

events（20260501000001）と event_attendances（20260501000002）の権限グループ・is_active 条件が完全に一致している状態（APPROVE）。

**Why:** eventsとevent_attendancesで権限グループが揃っていないと、
captainがイベントを作成できるのに出欠管理ができないという矛盾が発生する。
**How to apply:** event_attendances関連の修正依頼時は、captainの追加だけでなく、
is_active = true と WITH CHECK の有無も必ず確認する。
