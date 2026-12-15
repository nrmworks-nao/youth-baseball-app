-- =====================================================================================
-- 本番のほうが古い・緩い側だったスキーマ差分 4 件を、マイグレーション側の定義に揃える
-- （2026-12-15、Issue #143）
--
-- 背景:
--   #141（PR #142）でマイグレーション側を本番に揃えたが、本番のほうが古い・緩い側の差分が
--   4 件残っていた（ADR-0127、docs/OPERATIONS.md 6.5）。マイグレーション側を本番に合わせると
--   開発・新規環境の保護が弱くなるため取り込まず、本番側を揃えるかどうかをオーナーの判断待ちに
--   していた。オーナー判断（2026-12-15）: 本番側で揃える（ADR-0128）。
--
-- 方針（マイグレーション側の現行定義を正とする）:
--   すべての文を存在・定義の確認で囲み、すでに揃っている環境では何も実行しない。
--   - 開発プロジェクト・新規環境: すでに揃っているため、DDL も UPDATE も 1 つも実行されない
--   - 本番: 下の 4 件が実行される。2 回目以降は何も実行されない
--
-- 揃えるもの（本番の状態は 2026-12-13 の確認時点。いずれも該当データ 0 件）:
--   1. game_substitutions のポリシー subs_select_public を削除する
--      （一般公開の試合の交代記録を未ログインで読める旧ポリシー。同種のポリシーは
--        20261005000002 / 20261005000003 で削除済み。公開ページは公開 API が service role で取得する）
--   2. pbp_select_team（game_play_by_play）/ subs_select_team（game_substitutions）を、
--      在籍中（is_active = true）のメンバーだけが読める定義に作り直す（定義は 20260502000005 と同じ）
--   3. team_members_permission_group_check（役割を現行の 8 種に限る CHECK 制約）を追加する
--      （定義は 20260401000001 と同じ）。8 種以外の役割の行があれば、追加せずに例外で止まる
--   4. Storage バケット albums / scorebooks のファイルサイズ上限を 10MB にする
--      （値は 20260330000005b と同じ）。上限は以後のアップロードにだけ効き、既存のファイルは変わらない
--
-- 本番に適用する前に、該当データが 0 件のままであることを確認すること（確認用の SQL は
-- docs/OPERATIONS.md 6.5）。1 件でもあれば、適用すると見える範囲・登録できる内容が変わる。
-- =====================================================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. subs_select_public の削除（あるときだけ）
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'game_substitutions' AND policyname = 'subs_select_public'
  ) THEN
    DROP POLICY "subs_select_public" ON public.game_substitutions;
    RAISE NOTICE 'ポリシーを削除しました: game_substitutions.subs_select_public';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. pbp_select_team / subs_select_team を在籍中メンバーのみに
--    ポリシーが無い、または式が is_active を見ていないときだけ作り直す。
--    DROP と CREATE は同じトランザクション内で行うため、ポリシーが無い瞬間は外から見えない。
-- ------------------------------------------------------------
DO $$
DECLARE
  v_target RECORD;
  v_qual TEXT;
  v_found BOOLEAN;
BEGIN
  FOR v_target IN
    SELECT * FROM (VALUES
      ('game_play_by_play',  'pbp_select_team'),
      ('game_substitutions', 'subs_select_team')
    ) AS v(table_name, policy_name)
  LOOP
    SELECT true, qual INTO v_found, v_qual
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = v_target.table_name AND policyname = v_target.policy_name;

    IF v_found IS TRUE AND position('is_active' IN coalesce(v_qual, '')) > 0 THEN
      CONTINUE;
    END IF;

    IF v_found IS TRUE THEN
      EXECUTE format('DROP POLICY %I ON public.%I', v_target.policy_name, v_target.table_name);
    END IF;
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         FOR SELECT USING (
           team_id IN (
             SELECT team_id FROM team_members
             WHERE user_id = auth.uid() AND is_active = true
           )
         )',
      v_target.policy_name, v_target.table_name
    );
    RAISE NOTICE 'ポリシーを在籍中メンバーのみに作り直しました: %.%', v_target.table_name, v_target.policy_name;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 3. team_members_permission_group_check の追加（無いときだけ）
--    追加の前に違反する行を数え、1 件でもあれば例外で止める（トランザクションごと取り消される）。
-- ------------------------------------------------------------
DO $$
DECLARE
  v_violations BIGINT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_members'::regclass AND conname = 'team_members_permission_group_check'
  ) THEN
    SELECT count(*) INTO v_violations
    FROM public.team_members
    WHERE permission_group::text NOT IN (
      'director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity', 'parent'
    );
    IF v_violations > 0 THEN
      RAISE EXCEPTION
        'team_members に 8 種以外の役割の行が % 件あります。制約 team_members_permission_group_check を追加できません。該当の行を確認してください。',
        v_violations;
    END IF;

    ALTER TABLE public.team_members ADD CONSTRAINT team_members_permission_group_check
      CHECK (permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity', 'parent'));
    RAISE NOTICE '制約を追加しました: team_members_permission_group_check';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 4. バケット albums / scorebooks のサイズ上限を 10MB に（違うときだけ）
-- ------------------------------------------------------------
DO $$
DECLARE
  v_updated INTEGER;
BEGIN
  UPDATE storage.buckets
  SET file_size_limit = 10485760
  WHERE id IN ('albums', 'scorebooks')
    AND file_size_limit IS DISTINCT FROM 10485760;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated > 0 THEN
    RAISE NOTICE 'バケットのサイズ上限を 10MB にしました: % 件', v_updated;
  END IF;
END $$;

COMMIT;
