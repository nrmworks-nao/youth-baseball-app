---
name: events RLS captain 不在パターン
description: eventsテーブルのRLSにcaptainが含まれていなかった歴史的経緯と修正パターン
type: project
---

20260403000001_fix_rls_is_admin.sql まで、events INSERT/UPDATE/DELETEのRLSは
('director', 'vice_president', 'coach') のみを許可していた。

一方、フロントエンドの usePermission.ts の canCreateEvents は
['director', 'captain', 'vice_president', 'coach'] を許可しており不一致だった。

20260501000001_fix_events_rls.sql でこの不一致を解消し、
4ロール ('director', 'captain', 'vice_president', 'coach') に統一された。

**Why:** captain（主将）はイベント作成権限を持つべき役割なのに、初期のRLS定義から漏れていた。
**How to apply:** 今後eventsテーブルのRLS修正が来た場合、captainの扱いを必ず確認する。
