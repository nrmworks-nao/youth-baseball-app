-- user_children_insert ポリシーの自己紐づけ枝を削除
-- 背景: 20260403000001 の user_children_insert は
--   WITH CHECK (user_id = auth.uid() OR director/is_admin)
-- となっており、user_id = auth.uid() の枝に team_id / player_id への
-- 制約が一切ない。このため退団済みメンバーが PostgREST 直叩きで
-- user_children(user_id=自分, team_id=旧チーム, player_id=任意の子) を
-- 自己 INSERT でき、以下の2つの穴が生じていた:
--   1. 20260810000005 で追加した avatars 書き込みポリシーの
--      user_children EXISTS 枝を迂回し、旧チームの任意の子供写真を上書き可能
--   2. player_measurements_select_parent 経由で任意チームの
--      選手測定データを越境読取可能（既存問題）
--
-- 対応: 無条件の自己紐づけ枝（user_id = auth.uid()）を削除する。
--   正規の user_children INSERT はすべて service_role API 経由
--   （/api/teams/join、/api/users/children）で行われ RLS の影響を
--   受けないため、クライアント直接 INSERT の枝は不要
--   （src/ 内のクライアントサイド INSERT は呼び出し元ゼロの
--   デッドコード linkParentToPlayer のみで、本修正と同時に削除済み）。
--   director / is_admin の枝は 20260403000001 の条件のまま維持する。

DROP POLICY IF EXISTS "user_children_insert" ON user_children;
CREATE POLICY "user_children_insert" ON user_children FOR INSERT WITH CHECK (
  team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid() AND (permission_group = 'director' OR is_admin = true))
);
