-- 身体測定・体力測定の INSERT / UPDATE / DELETE ポリシーを作り直す
-- （在籍条件と、選手の所属チームと記録の team_id の一致を追加し、UPDATE / DELETE を INSERT と同じ条件にそろえる）
--
-- 背景（本番 zmzllmpqurgzrqcqybqs の状態、2026-09-28 確認）:
--   player_measurements（身体測定）
--     - INSERT: WITH CHECK =
--         team_id が「実行者が director / coach、または is_admin であるチーム」
--         OR player_id が user_children で実行者の子
--     - UPDATE: USING は INSERT と同じ条件、WITH CHECK は未指定（USING が新しい行にも適用される）
--     - DELETE: ポリシーなし（誰も削除できない）
--   player_fitness_records（体力測定）
--     - INSERT: WITH CHECK =
--         team_id が「実行者が director / coach、または is_admin であるチーム」（保護者は不可）
--     - UPDATE: USING は INSERT と同じ条件、WITH CHECK は未指定
--     - DELETE: ポリシーなし
--   ポリシーの経緯（リポジトリ）:
--     20260330000003 で旧ロール名（system_admin / team_admin / manager）のまま作成
--     → 20260402000001 で director / coach に置換
--     → 20260403000001 で is_admin = true の枝を追加（本番の現状と一致）
--
-- 既存ポリシーの抜け穴（ローカルの PostgreSQL で再現済み）:
--   1. 実行者の在籍条件（team_members.is_active = true）がなく、退団済み・承認待ちのメンバーでも書き込める。
--      保護者の枝は user_children だけを見るため、退団した保護者も自分の子の記録を書き換えられる。
--   2. 保護者の枝が player_id しか見ないため、保護者が自分の子の身体測定の team_id を
--      任意のチームへ付け替えられる（他チームの監督に子の身長・体重が見える）。
--   3. 監督・コーチの枝が team_id しか見ないため、team_id は自チームのまま player_id を
--      他チームの選手に書き換えられる（他チームの保護者の画面に記録が混入する）。
--
-- 目的:
--   測定結果の修正・削除を、新規記録できる人と同じ範囲で行えるようにする。
--   あわせて、上の抜け穴を INSERT / UPDATE / DELETE のすべてで塞ぐ。
--
-- 方針:
--   1. 両テーブルの INSERT / UPDATE / DELETE / ALL のポリシーを、名前に頼らず pg_policies から探して削除し、
--      作り直す（過去のマイグレーションや本番での手作業で名前が違っていても取りこぼさないため）。
--      SELECT のポリシーは変更しない。
--   2. 6ポリシー（2テーブル × INSERT / UPDATE / DELETE）すべてに次の2条件をかける。
--      UPDATE は USING（更新前の行）と WITH CHECK（更新後の行）の両方にかける。
--        (a) 選手の所属チームと記録の team_id が一致すること
--              EXISTS (SELECT 1 FROM players p WHERE p.id = <表>.player_id AND p.team_id = <表>.team_id)
--        (b) 実行者が在籍中（is_active = true）であること
--   3. 権限の範囲:
--        身体測定: 在籍中の director / coach / チーム管理者（is_admin）
--                  または、在籍中の保護者が自分の子の記録を扱う場合
--                  （user_children と team_members を JOIN し、紐づけのチーム = 記録の team_id、
--                    かつそのチームに在籍中であることを確認する）
--        体力測定: 在籍中の director / coach / チーム管理者（is_admin）のみ（保護者は不可のまま）
--
-- ポリシー内で players を参照することについて:
--   - ポリシーのサブクエリは実行者の権限で評価され、players の SELECT ポリシー
--     （players_select_team_member: team_id が「実行者が team_members に行を持つチーム」）が適用される。
--     在籍メンバーは自チームの選手を必ず見られるため、正常系の判定は変わらない。
--     退団者・承認待ちは players が見えても (b) で拒否される。
--   - players の SELECT ポリシーは team_members を参照し、team_members の SELECT ポリシーは
--     SECURITY DEFINER 関数 get_my_team_ids() を使うため、測定テーブルへ戻る参照はなく再帰しない。
--   - players は主キー、team_members / user_children は user_id のインデックスで引けるため、
--     1行あたりの追加コストは小さい。
--
-- 影響を受けない経路:
--   - 体力測定の一括入力 API（POST /api/players/fitness/bulk）は service_role で UPSERT するため RLS を通らない。
--     API 側で在籍・権限・選手の所属チームを確認済み。
--   - 月次ふりかえりの cron（service_role）は読み取りのみ。
--
-- 適用手順:
--   - 冪等（何度流しても同じ状態になる）。
--   - アプリの修正（編集・削除 UI）を push する前に、本番へ適用すること。
--   - 適用後、pg_policies で両テーブルの INSERT / UPDATE / DELETE が各1本ずつ、
--     SELECT が変わっていないこと（身体測定2本、体力測定1本）を確認する。

-- ============================================================
-- 1. 既存の INSERT / UPDATE / DELETE / ALL ポリシーを名前に頼らず削除する
-- ============================================================
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('player_measurements', 'player_fitness_records')
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END
$$;

-- ============================================================
-- 2. player_measurements（身体測定）
--    在籍中の director / coach / is_admin、または在籍中の保護者（自分の子）
-- ============================================================
CREATE POLICY "player_measurements_insert" ON public.player_measurements
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_measurements.player_id
        AND p.team_id = player_measurements.team_id
    )
    AND (
      player_measurements.team_id IN (
        SELECT tm.team_id FROM team_members tm
        WHERE tm.user_id = auth.uid()
          AND tm.is_active = true
          AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
      )
      OR player_measurements.team_id IN (
        SELECT uc.team_id FROM user_children uc
        JOIN team_members tm ON tm.team_id = uc.team_id AND tm.user_id = uc.user_id
        WHERE uc.user_id = auth.uid()
          AND uc.player_id = player_measurements.player_id
          AND tm.is_active = true
      )
    )
  );

CREATE POLICY "player_measurements_update" ON public.player_measurements
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_measurements.player_id
        AND p.team_id = player_measurements.team_id
    )
    AND (
      player_measurements.team_id IN (
        SELECT tm.team_id FROM team_members tm
        WHERE tm.user_id = auth.uid()
          AND tm.is_active = true
          AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
      )
      OR player_measurements.team_id IN (
        SELECT uc.team_id FROM user_children uc
        JOIN team_members tm ON tm.team_id = uc.team_id AND tm.user_id = uc.user_id
        WHERE uc.user_id = auth.uid()
          AND uc.player_id = player_measurements.player_id
          AND tm.is_active = true
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_measurements.player_id
        AND p.team_id = player_measurements.team_id
    )
    AND (
      player_measurements.team_id IN (
        SELECT tm.team_id FROM team_members tm
        WHERE tm.user_id = auth.uid()
          AND tm.is_active = true
          AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
      )
      OR player_measurements.team_id IN (
        SELECT uc.team_id FROM user_children uc
        JOIN team_members tm ON tm.team_id = uc.team_id AND tm.user_id = uc.user_id
        WHERE uc.user_id = auth.uid()
          AND uc.player_id = player_measurements.player_id
          AND tm.is_active = true
      )
    )
  );

CREATE POLICY "player_measurements_delete" ON public.player_measurements
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_measurements.player_id
        AND p.team_id = player_measurements.team_id
    )
    AND (
      player_measurements.team_id IN (
        SELECT tm.team_id FROM team_members tm
        WHERE tm.user_id = auth.uid()
          AND tm.is_active = true
          AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
      )
      OR player_measurements.team_id IN (
        SELECT uc.team_id FROM user_children uc
        JOIN team_members tm ON tm.team_id = uc.team_id AND tm.user_id = uc.user_id
        WHERE uc.user_id = auth.uid()
          AND uc.player_id = player_measurements.player_id
          AND tm.is_active = true
      )
    )
  );

-- ============================================================
-- 3. player_fitness_records（体力測定）
--    在籍中の director / coach / is_admin のみ（保護者は不可）
-- ============================================================
CREATE POLICY "player_fitness_records_insert" ON public.player_fitness_records
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_fitness_records.player_id
        AND p.team_id = player_fitness_records.team_id
    )
    AND player_fitness_records.team_id IN (
      SELECT tm.team_id FROM team_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.is_active = true
        AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
    )
  );

CREATE POLICY "player_fitness_records_update" ON public.player_fitness_records
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_fitness_records.player_id
        AND p.team_id = player_fitness_records.team_id
    )
    AND player_fitness_records.team_id IN (
      SELECT tm.team_id FROM team_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.is_active = true
        AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_fitness_records.player_id
        AND p.team_id = player_fitness_records.team_id
    )
    AND player_fitness_records.team_id IN (
      SELECT tm.team_id FROM team_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.is_active = true
        AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
    )
  );

CREATE POLICY "player_fitness_records_delete" ON public.player_fitness_records
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = player_fitness_records.player_id
        AND p.team_id = player_fitness_records.team_id
    )
    AND player_fitness_records.team_id IN (
      SELECT tm.team_id FROM team_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.is_active = true
        AND (tm.permission_group IN ('director', 'coach') OR tm.is_admin = true)
    )
  );
