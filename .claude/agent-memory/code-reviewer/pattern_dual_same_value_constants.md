---
name: pattern-dual-same-value-constants
description: 権限条件の単一ソースは roles.ts の述語関数。MANAGEMENT_TIER_GROUPS は 2026-08-30 に廃止され canManageMembersRole に統合された
metadata:
  type: project
---

# 権限条件の単一ソース化（旧: 同値定数の共存）

## 現状（2026-08-30 時点）

`src/lib/utils/roles.ts` の述語関数が権限条件の単一ソース。

- `canManagePlayersRole(permissionGroup, isAdmin)` — 選手管理（director / is_admin）
- `canManageMembersRole(permissionGroup, isAdmin)` — メンバー承認・拒否・退会・役割変更
  （director / president / vice_president / is_admin）
- `canManagePostRole(authorId, userId, permissionGroup, isAdmin)` — 投稿の編集・削除
  （投稿者本人 / director / is_admin。2af9d96）
- `canPostRole(permissionGroup, isAdmin)` — 投稿の作成
  （director / vice_president / coach / publicity / is_admin。bc2d7d0。
  usePermission.canPostAnnouncements はこの述語への委譲）

この2つを **UI（usePermission）・API（api-auth.ts の requireTeamAdmin / requireMemberManager）・
RLS（20260830000002 の team_members_update_admin_vp / delete_admin_vp）** の3層で共有する。

**Why:** 以前は `usePermission.ts` に `MANAGEMENT_TIER_GROUPS` と `INTER_TEAM_PERMISSION_GROUPS` の
同値定数が「意味的に別概念」として並んでいたが、RLS 側が president を欠いていたため
UI と API は許可・RLS は 0 行更新という無音 no-op を生んだ。2026-08-30 に
MANAGEMENT_TIER_GROUPS は削除され、条件は roles.ts に集約された。

**How to apply:**
- 権限条件を `["director", "president", ...]` のような配列リテラルで新規に書いている箇所を見たら、
  roles.ts の述語関数に寄せるよう指摘する。
- **再発（2026-08-31, 3d67be3 レビューで Warning）→ 2af9d96 で解消済み**: 投稿管理条件
  「投稿者本人 or director / is_admin」が3ページ+RLS に分散していたが、
  `canManagePostRole(authorId, userId, permissionGroup, isAdmin)` を roles.ts に新設して
  3箇所すべて置き換え（2回目レビューで確認）。JSDoc に posts_update / posts_delete との
  一致維持を明記。roles.ts 述語への集約が本プロジェクトの確定形（3例目）。
- `INTER_TEAM_PERMISSION_GROUPS` は配列のまま残存（layout.tsx の `requiredPermissions` が
  配列を要求するため）。これは述語関数化されていないので同値でも指摘対象外。
- 権限まわりの diff では UI / API / RLS の3層が一致しているかを必ず突き合わせる
  （[[recurring-permission-mismatch]]）。
