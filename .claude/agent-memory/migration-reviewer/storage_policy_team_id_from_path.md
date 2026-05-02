---
name: Storage ポリシーの team_id_from_path 欠落パターン
description: scorebooks StorageのINSERTポリシーでteam_id_from_path(name)によるテナント分離が欠落するパターン
type: feedback
---

20260502000001_fix_scorebooks_storage_policy.sql にて、scorebooks バケットの新アップロードポリシーが
`storage.team_id_from_path(name)` を使わず `COUNT(*) > 0` のみで権限チェックをしていた。

既存の read/delete ポリシー（20260330000005b_storage_buckets.sql）は
`WHERE team_members.team_id = storage.team_id_from_path(name) AND team_members.user_id = auth.uid()`
でテナント分離を実現している。

この不一致により、チームAのdirectorがチームBのパス配下にアップロードできてしまうリスクがある。

**Why:** Storage ポリシーは storage.objects テーブルに team_id カラムがないため、
ファイルパスの第1セグメント（{teamId}/...）からチームIDを取得する `team_id_from_path(name)` でテナント分離する必要がある。
COUNT(*) > 0 だけでは「どのチームのパスへの書き込みか」を検証できない。

**How to apply:** Storage ポリシーの INSERT/UPDATE を見たら必ず `storage.team_id_from_path(name)` または同等のパスベース検証があるか確認する。
`EXISTS (SELECT 1 FROM team_members WHERE team_id = storage.team_id_from_path(name) AND user_id = auth.uid() ...)` が正しいパターン。
また `COUNT(*) > 0` ではなく `EXISTS (SELECT 1 ...)` を推奨する（短絡評価のパフォーマンス）。
