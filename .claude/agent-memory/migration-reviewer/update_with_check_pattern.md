---
name: UPDATE WITH CHECK 欠落パターン
description: UPDATEポリシーにWITH CHECKが欠落するパターンとその検出方法
type: feedback
---

このプロジェクトではUPDATEポリシーにWITH CHECKが欠落するケースが複数回発生している。
- 20260403000001_fix_rls_is_admin.sql の events_update で WITH CHECK 欠落 → 20260501000001_fix_events_rls.sql で修正
- 20260402000001_fix_rls_role_names.sql の shop_products_update で WITH CHECK 欠落 → 20260502000004_fix_shop_products_update_policy.sql で修正

shop_productsはグローバル商品カタログ（team_idなし）のため、USINGとWITH CHECKは
「is_admin = true の team_members に存在するか」の条件で統一する。

PostgreSQLのRLSでは、UPDATEポリシーにおいてUSING句は「更新対象行の読み取り許可」、
WITH CHECK句は「更新後の状態の書き込み許可」を制御する。
WITH CHECKがないと、権限のあるチームのデータを別チームに改ざんすることが可能になる（team_id改ざんリスク）。

**Why:** team_idを変更する不正更新を防ぐために、USING と WITH CHECK は同一条件で両方必須。
**How to apply:** UPDATEポリシーを見たら必ずWITH CHECKの有無を確認する。
INSERTポリシーはWITH CHECKのみ、DELETEポリシーはUSINGのみが正しい。
