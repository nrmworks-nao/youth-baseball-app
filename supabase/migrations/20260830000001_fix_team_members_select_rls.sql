-- team_members の SELECT ポリシー（同チームメンバーの閲覧）を SECURITY DEFINER 関数経由に修正
--
-- 背景:
--   リポジトリの team_members_select_same_team（20260330000001 / 20260330100001）は
--     USING (team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid()))
--   と自テーブルをサブクエリ参照しており、Postgres が
--   「infinite recursion detected in policy for relation "team_members"」(42P17) を返すため
--   本番には適用されておらず、SELECT ポリシーが team_members_select_own（自分の行のみ）だけの状態だった。
--   その結果、メンバー一覧・承認待ち一覧・countAdmins・同チームの users 参照が
--   すべて「自分自身」しか返さなくなっていた。
--
-- 方針:
--   1. 自分の所属チーム ID を返す SECURITY DEFINER 関数 get_my_team_ids() を用意し、
--      ポリシー側から team_members を直接参照しない（再帰の切断）。
--   2. ポリシー式は team_id = ANY (public.get_my_team_ids()) とし、SubLink（IN (SELECT ...)）を含めない。
--      team_members の INSERT / UPDATE / DELETE ポリシーは team_members をサブクエリ参照しており、
--      その内側で展開される SELECT ポリシーに SubLink があると Postgres が再帰と判定して
--      UPDATE / DELETE 自体が 42P17 で失敗する（本番でロールバック付きトライアルにより確認済み）。
--      関数を uuid[] 戻りにして = ANY で比較すれば SubLink が発生せず、この制約を回避できる。
--      ※ Supabase 定石の (SELECT fn()) による InitPlan 化は本件では適用不可（SubLink になる）。
--   3. team_members_select_own は残す。get_my_team_ids() は is_active = true の所属のみ返すため、
--      承認待ち（is_active = false）本人・退団済み本人が自分の行を読む経路は select_own でしか担保できない
--      （20260331000002 の設計意図どおり）。在籍メンバーにとっては select_same_team に包含される。
--   4. team_members_select_same_team は TO authenticated に限定する。anon では auth.uid() が NULL で
--      該当行が存在しないうえ、ロール非該当のポリシーは RLS 展開時に除外されるため、
--      未ログインの招待ページ（teams_select_by_invite_code → teams_select_member → team_members）でも
--      本関数は初期化されない。これにより関数の EXECUTE を authenticated に絞れる。
--
-- 権限の扱い:
--   - 関数が RLS を経由せずに team_members を読めるのは、SECURITY DEFINER であることに加えて
--     定義者（postgres）が team_members のオーナー兼 rolbypassrls だから。オーナーを明示的に postgres に
--     固定し、別ロールで適用された場合に関数内で再びポリシーが評価される（実行時の無限再帰）事故を防ぐ。
--   - Supabase は public スキーマの関数に対して anon / authenticated / service_role へ
--     EXECUTE をデフォルト付与する（ALTER DEFAULT PRIVILEGES）。REVOKE FROM public だけでは
--     これらは剥がれないため、anon からは明示的に REVOKE し、authenticated / service_role へ GRANT する
--     （public スキーマの関数は PostgREST の RPC として公開されるため、匿名からの呼び出し面を減らす）。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する
--   （いずれも単一トランザクションで実行されるため、DROP と CREATE の間で可視範囲が欠ける瞬間は外部に露出しない）。
--   DROP POLICY IF EXISTS → DROP FUNCTION IF EXISTS → CREATE の順にしてあるため、
--   戻り値型の異なる旧シグネチャの get_my_team_ids() が残っている環境でも再実行できる（冪等）。
--   20260330100001_rls_policies_all_idempotent.sql からは自己参照版の作成を除去済みのため、
--   同ファイルを再適用しても本修正は退行しない。

-- ============================================================
-- 1. 関数に依存する既存ポリシーを先に削除（関数の DROP / 再作成を可能にする）
-- ============================================================
DROP POLICY IF EXISTS "team_members_select_same_team" ON team_members;
DROP POLICY IF EXISTS "team_members_select_own" ON team_members;

-- ============================================================
-- 2. 自分の在籍チーム ID 一覧を返す関数（RLS を経由しない）
-- ============================================================
-- CREATE OR REPLACE は戻り値型の変更ができないため、旧シグネチャを確実に除去してから作成する
DROP FUNCTION IF EXISTS public.get_my_team_ids();

CREATE FUNCTION public.get_my_team_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
PARALLEL SAFE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(array_agg(team_id), '{}'::uuid[])
  FROM public.team_members
  WHERE user_id = auth.uid()
    AND is_active = true;
$$;

ALTER FUNCTION public.get_my_team_ids() OWNER TO postgres;

COMMENT ON FUNCTION public.get_my_team_ids() IS
  'auth.uid() が在籍中（is_active = true）のチーム ID 配列。RLS ポリシーから team_members を自己参照せずに所属判定するための SECURITY DEFINER 関数';

REVOKE ALL ON FUNCTION public.get_my_team_ids() FROM public;
REVOKE EXECUTE ON FUNCTION public.get_my_team_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_my_team_ids() TO authenticated, service_role;

-- ============================================================
-- 3. team_members の SELECT ポリシー
-- ============================================================

-- 同じチームの在籍メンバー（ログイン済み）は、そのチームの全メンバー行（承認待ち・退団済み含む）を閲覧可
CREATE POLICY "team_members_select_same_team" ON team_members
  FOR SELECT TO authenticated
  USING (team_id = ANY (public.get_my_team_ids()));

-- 自分自身の行は在籍状態にかかわらず閲覧可（承認待ち・退団済み本人の自己参照用）
CREATE POLICY "team_members_select_own" ON team_members
  FOR SELECT USING (user_id = auth.uid());
