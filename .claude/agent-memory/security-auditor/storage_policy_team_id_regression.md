---
name: Storage アップロードポリシー修正時の team_id フィルタ欠落（F-SCR-002）
description: Storage ポリシーを修正した際に旧ポリシーにあった team_id_from_path チェックを引き継がないリグレッションパターン
type: project
---

`supabase/migrations/20260502000001_fix_scorebooks_storage_policy.sql` で scorebooks の INSERT ポリシーを修正した際、旧ポリシーにあった `storage.team_id_from_path(name)` による team_id 照合が欠落した。

旧ポリシー（正しい）:
```sql
WHERE team_members.team_id = storage.team_id_from_path(name)
  AND team_members.user_id = auth.uid()
```

新ポリシー（欠落）:
```sql
WHERE user_id = auth.uid()
AND is_active = TRUE
AND permission_group IN ('director', 'coach')
-- team_id の照合なし
```

結果として、チームAの director がチームBの scorebooks パス（`/scorebooks/{team-b-uuid}/...`）に任意のファイルをアップロードできるマルチテナント越境問題が発生する。

**Why:** Storage ポリシーを修正・強化する場合、元のポリシーが持つ全チェック条件（team_id フィルタを含む）を必ず引き継ぐ必要がある。権限グループの追加絞り込みだけを目的とした修正でも、既存の team_id_from_path チェックを落とさないよう注意。

**How to apply:** Storage ポリシーを DROP して再作成する際は、旧ポリシーの全条件（team_id 照合・is_active・bucket_id）が新ポリシーにも含まれているか必ず比較する。
