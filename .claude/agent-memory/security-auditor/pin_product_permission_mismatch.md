---
name: canPinProduct と RLS team_pinned_products_insert の権限グループ不一致 → 修正済み
description: canPinProduct=director/vice_president だが RLS=director/coach だった不一致。コミット 3482d5c で解消済み
type: project
---

発見日: 2026-05-02 (F-SHOP-005レビュー)
修正確認日: 2026-05-02 (コミット 3482d5c)

## 修正済み（C-2）
`src/hooks/usePermission.ts` canPinProduct が `["director", "coach"]` に変更され、
`supabase/migrations/20260403000001_fix_rls_is_admin.sql` の `team_pinned_products_insert` WITH CHECK
`permission_group IN ('director', 'coach') OR is_admin = true` と整合した。

**Why:** permission_mismatch_pattern と同じ類の不一致。is_admin フラグ経由では両者とも通るが、permission_group 単体では発散していた。
**How to apply:** pinProduct / unpinProduct 関連の変更時は usePermission.ts の canPinProduct と RLS の許可グループを並べて確認する。再発防止のため今後も permission_group 変更時は必ず RLS と比較する。
