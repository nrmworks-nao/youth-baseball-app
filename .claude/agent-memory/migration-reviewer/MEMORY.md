# Migration Reviewer Memory Index

- [events RLS captain 不在パターン](events_rls_captain_pattern.md) — eventsテーブルのRLSにcaptainが含まれていなかった歴史的経緯と修正パターン
- [event_attendances RLS 一貫性問題](event_attendances_rls_consistency.md) — event_attendancesのRLSがeventsと権限グループ不一致のままになっている既知問題
- [UPDATE WITH CHECK 欠落パターン](update_with_check_pattern.md) — UPDATEポリシーにWITH CHECKが欠落するパターンとその検出方法
- [Storage ポリシーの team_id_from_path 欠落パターン](storage_policy_team_id_from_path.md) — INSERTポリシーでteam_id_from_path(name)によるテナント分離が欠落するパターン
- [Storage delete ポリシーの team_admin 陳腐化](storage_delete_policy_team_admin_stale.md) — scorebooks/albums/avatars のdeleteポリシーに廃止済みteam_adminが残存する既知問題
