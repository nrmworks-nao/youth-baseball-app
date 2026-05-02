---
name: Storage delete ポリシーの team_admin 陳腐化パターン
description: scorebooks/albums/avatars の delete ポリシーに廃止済みの team_admin が残存している既知問題
type: project
---

20260330000005b_storage_buckets.sql の scorebooks/albums/avatars バケットの delete ポリシーに
`permission_group IN ('team_admin', 'publicity')` が残存している。

20260401000001_redesign_role_system.sql にて team_admin は director に、manager は coach に統一されたが、
Storage の delete ポリシーはこの変更に追従していない。

現在有効な permission_group: `director`, `president`, `vice_president`, `captain`, `coach`, `treasurer`, `publicity`, `parent`

この問題は F-SCR-002 の fix マイグレーション（20260502000001）のスコープ外として今回は修正されなかった。
ただし `team_admin` はデータ上存在しない（既に director に変換済み）ため、実質的な影響は軽微。

**Why:** ロール設計見直し時（20260401000001）にStorageポリシーの更新が漏れたため。

**How to apply:** Storage delete ポリシーのレビュー時は permission_group の値が現行8種と一致するか確認する。
また is_active 条件も delete ポリシーに欠落しているため、退団済みメンバーが削除できてしまうリスクがある。
