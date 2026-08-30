-- team_members に退団日時 left_at を追加し、承認待ちと退団済みを区別できるようにする。
-- あわせて team_members の書き込みポリシーを整理し、選手の物理削除前に「記録が1件もない」ことを確認する
-- service_role 専用の判定関数を追加する。
--
-- 背景:
--   team_members.is_active = false は「承認待ち（未承認の申請）」と「退団済み（退会処理・退会 API の論理削除）」の
--   両方を意味していた。20260830000001 で同チームメンバーの team_members 行が閲覧できるようになり
--   承認待ち一覧（is_active = false）が初めて実稼働するため、このままだと退団者が承認待ち一覧に混入し、
--   「拒否」で退団児童の選手データ（成績・出欠・キッズ記録が CASCADE で連鎖）が物理削除され得る。
--
-- 方針:
--   1. left_at TIMESTAMPTZ NULL を追加。承認待ちは「is_active = false AND left_at IS NULL」で判定する。
--      BEFORE UPDATE トリガで (a) 在籍中（is_active = true）は left_at を常に NULL、(b) true → false の遷移で
--      left_at を自動設定、(c) 退団済み（is_active = false かつ left_at あり）の left_at は NULL に戻せない、
--      (d) 承認待ち行（is_active = false かつ left_at なし）には left_at を付けられない（承認も拒否もできない
--      塩漬け状態の防止）、を正規化し、書き込み経路（deactivateMember / /api/teams/leave / ダッシュボードの手動更新）に依存せず
--      不変条件を DB 側で担保する。(c) がないと、管理職が在籍者を「is_active = false → left_at = NULL」の2回の
--      更新で承認待ちに偽装し、拒否 API の物理削除を在籍者の子に向けられる。
--   2. 既存の is_active = false 行のうち、作成後に更新された行（= 退会処理を経た行。承認待ち行は作成後に
--      更新される経路がない）を退団済みとみなし left_at を補完する（set_updated_at_team_members トリガ前提）。
--      本ファイル作成日より前に作られた行に限定し、再実行時に承認待ち行を誤変換しないようにする。
--   3. team_members の書き込みポリシーを整理する。
--      - UPDATE / DELETE: 実行者条件に president を追加し（仕様書の権限マトリクス「メンバー招待・ロール変更 =
--        サイト管理者 / 監督 / 会長 / 副会長」。20260403000001 の定義は president を欠いており、UI（canManageMembersPage）と
--        API（requireMemberManager）が許可する一方で RLS が 0 行更新になる無音 no-op の原因だった）、実行者に
--        is_active = true を課す。roles.ts の canManageMembersRole と条件を一致させる。
--        ポリシーはサイト管理者（is_admin）用と管理職（director / president / vice_president、非 is_admin）用の
--        2本に分け、管理職用は「対象行が is_admin = false」を USING と WITH CHECK の両方に課す。これにより
--        非 is_admin の管理職が自分や他人の is_admin を true にする自己昇格、およびサイト管理者の行の変更・削除を防ぐ
--        （サイト管理者の設定/解除は is_admin 限定という仕様・UI と一致させる）。
--      - 旧 team_members_update_admin / delete_admin（director / is_admin のみ・在籍条件なし）は _vp 版に包含されるため
--        削除し、permissive の OR 合成で退団済み director の権限が残るのを防ぐ。
--      - INSERT ポリシー（team_members_insert_admin）と DELETE の自己枝（OR user_id = auth.uid()）は撤去する。
--        旧 INSERT ポリシーの自己枝は permission_group / is_admin / team_id を一切制限しておらず、自己 DELETE と
--        組み合わせると任意の authenticated ユーザーが自分の行を消して任意チームに director / is_admin として
--        再 INSERT できた（権限昇格）。team_members への INSERT / DELETE は service_role API
--        （/api/teams/create・/api/teams/join・/api/teams/members/reject）のみで行い、クライアントからは行わない。
--      サブクエリ形式は既存ポリシーと同じ（SELECT ポリシーが SubLink を含まないため 42P17 にはならない。20260830000001 参照）。
--   4. player_has_records(p_player_id): user_children 以外で players を参照する全 FK 列を pg_constraint から
--      動的に列挙し（複合 FK は confkey が players.id を指す列だけを採用）、その選手の行が1件でもあれば true を返す。
--      テーブルが増えても追従する。拒否 API（/api/teams/members/reject、service_role）が「申請で新規作成された選手」を
--      物理削除する前の二重の歯止めとして使う。「退団時の成績データは匿名化して保持」方針に従い、記録のある選手は
--      物理削除しない。
--
-- 権限の扱い:
--   player_has_records は service_role 専用。SECURITY INVOKER のまま anon / authenticated から EXECUTE を剥がし、
--   PostgREST の RPC として一般ユーザーから選手 ID の存在確認（列挙）に使われないようにする。
--   service_role は rolbypassrls のため関数内の動的 SELECT も RLS の影響を受けない。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   20260830000001 の後に適用すること。
--   ※ 20260330100001（idempotent ファイル）・20260331000002・20260402000001・20260403000001 からは team_members の
--     insert / update / delete ポリシー作成をコメント化して除去済み（再適用しても本ファイルの定義を落とさない）。

-- ============================================================
-- 1. left_at 列・トリガ・補完・インデックス
-- ============================================================
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS left_at TIMESTAMPTZ;

-- is_admin を NOT NULL 化（ポリシーの is_admin = false 述語を全域化する。NULL 行は fail-closed だが意味が曖昧なため）
UPDATE team_members SET is_admin = false WHERE is_admin IS NULL;
ALTER TABLE team_members ALTER COLUMN is_admin SET DEFAULT false;
ALTER TABLE team_members ALTER COLUMN is_admin SET NOT NULL;

COMMENT ON COLUMN team_members.left_at IS
  '退団日時。トリガで正規化: is_active = true の行は常に NULL、true → false の遷移で自動設定、退団済み行の値は NULL に戻せない。NULL かつ is_active = false は承認待ち';

-- 既存の退団済み行の補完（トリガ作成前に実行する。本ファイル作成日より前の行のみ。承認待ち行は作成後に更新されないため updated_at = created_at）
UPDATE team_members
SET left_at = updated_at
WHERE is_active = false
  AND left_at IS NULL
  AND updated_at > created_at
  AND created_at < '2026-08-30 00:00:00+00'::timestamptz;

-- is_active の遷移に合わせて left_at を正規化する（書き込み経路に依存しない不変条件の担保）
CREATE OR REPLACE FUNCTION public.team_members_normalize_left_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.is_active = true THEN
    NEW.left_at := NULL;                          -- 在籍中は常に NULL（承認・再入団）
  ELSIF OLD.is_active = true THEN
    NEW.left_at := LEAST(COALESCE(NEW.left_at, now()), now());  -- 退会（承認済み → 退団済み）。クライアント時刻は未来にしない
  ELSIF OLD.left_at IS NOT NULL THEN
    NEW.left_at := OLD.left_at;                   -- 退団済み → 承認待ちへは戻せない（偽装防止）
  ELSE
    NEW.left_at := NULL;                          -- 承認待ち行に left_at は付けない（承認も拒否もできない塩漬け防止）
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_left_at_team_members ON team_members;
CREATE TRIGGER normalize_left_at_team_members
  BEFORE UPDATE OF is_active, left_at ON team_members
  FOR EACH ROW
  EXECUTE FUNCTION public.team_members_normalize_left_at();

-- 承認待ち一覧（team_id で絞り込み、created_at DESC で並べる）用の部分インデックス
DROP INDEX IF EXISTS idx_team_members_pending;
CREATE INDEX IF NOT EXISTS idx_team_members_pending
  ON team_members (team_id, created_at DESC)
  WHERE is_active = false AND left_at IS NULL;

-- ============================================================
-- 2. team_members の書き込みポリシー整理
-- ============================================================
-- 20260403000001 由来の旧ポリシー（director / is_admin のみ・在籍条件なし・自己枝つき）は削除する。
DROP POLICY IF EXISTS "team_members_update_admin" ON team_members;
DROP POLICY IF EXISTS "team_members_delete_admin" ON team_members;
-- INSERT はクライアントから行わない（service_role API のみ）。自己枝つきの旧ポリシーは権限昇格経路のため削除する。
DROP POLICY IF EXISTS "team_members_insert_admin" ON team_members;

-- サイト管理者（is_admin）: 同チームの全行を更新・削除可
DROP POLICY IF EXISTS "team_members_update_site_admin" ON team_members;
CREATE POLICY "team_members_update_site_admin" ON team_members
  FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_active = true AND is_admin = true
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_active = true AND is_admin = true
    )
  );

DROP POLICY IF EXISTS "team_members_delete_site_admin" ON team_members;
CREATE POLICY "team_members_delete_site_admin" ON team_members
  FOR DELETE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_active = true AND is_admin = true
    )
  );

-- 管理職（director / president / vice_president）: is_admin でない行のみ更新・削除可、is_admin を true にはできない
DROP POLICY IF EXISTS "team_members_update_admin_vp" ON team_members;
CREATE POLICY "team_members_update_admin_vp" ON team_members
  FOR UPDATE
  USING (
    is_admin = false
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'president', 'vice_president')
    )
  )
  WITH CHECK (
    is_admin = false
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'president', 'vice_president')
    )
  );

-- 自己 DELETE 枝（OR user_id = auth.uid()）は撤去。退会は /api/teams/leave（論理削除）、拒否は /api/teams/members/reject で行う
DROP POLICY IF EXISTS "team_members_delete_admin_vp" ON team_members;
CREATE POLICY "team_members_delete_admin_vp" ON team_members
  FOR DELETE
  USING (
    is_admin = false
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'president', 'vice_president')
    )
  );

-- ============================================================
-- 3. 選手に記録が存在するかの判定関数（service_role 専用）
-- ============================================================
CREATE OR REPLACE FUNCTION public.player_has_records(p_player_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  fk RECORD;
  found boolean;
BEGIN
  -- players.id を参照する FK 列を動的に列挙（保護者紐づけ user_children は「記録」ではないため除外）。
  -- 複合 FK でも confkey 側が players.id の列だけを採用する
  FOR fk IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c
    CROSS JOIN LATERAL unnest(c.conkey, c.confkey) AS k(conkey, confkey)
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = k.conkey
    JOIN pg_attribute ra
      ON ra.attrelid = c.confrelid
     AND ra.attnum = k.confkey
     AND ra.attname = 'id'
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.players'::regclass
      AND c.conrelid <> 'public.user_children'::regclass
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', fk.tbl, fk.col)
      INTO found
      USING p_player_id;
    IF found THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END;
$$;

COMMENT ON FUNCTION public.player_has_records(uuid) IS
  'players を参照する全 FK テーブル（user_children を除く）にその選手の行が1件でもあれば true。選手の物理削除前の歯止め（service_role 専用）';

REVOKE ALL ON FUNCTION public.player_has_records(uuid) FROM public;
REVOKE EXECUTE ON FUNCTION public.player_has_records(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.player_has_records(uuid) TO service_role;
