-- =====================================================================================
-- 収支台帳の登録済みの収支の削除（DELETE ポリシーの追加）と、修正・削除できる人の絞り込み
-- （2026-12-19、Issue #147）
--
-- 目的:
--   1. 収支台帳（F-ACC-003）で登録した収支を、登録後に削除できるようにする。
--      誤って登録した収支（重複登録、存在しない取引など）は修正（20261219000001、Issue #145）では
--      取り消せず、反対の収支を登録して相殺するしかなかった。
--      削除できるのは手入力の収支（payment_id が NULL の行）だけ。
--      入金記録から自動計上された行（payment_id あり）は削除できない。
--   2. 登録済みの収支の修正・削除ができる人を、会計（treasurer）と、個別付与のチーム管理者だけに絞る。
--      監督・会長・副会長は修正・削除できない（閲覧と新規記入は従来どおりできる）。ADR-0130。
--
-- 「個別付与のチーム管理者」について:
--   チーム管理者（team_members.is_admin）は、役員（監督 director / 会長 president / 副会長 vice_president）に
--   自動で付く（20260928000001。is_admin = is_active AND (役員 OR is_admin_manual)）。
--   そのため条件を「会計 または is_admin」にすると、監督・会長・副会長も通り、従来の会計の5ロールと
--   同じ集合のままになる。オーナー決定（2026-12-19）: 修正・削除は「会計」と「役員以外で is_admin の人
--   （= 個別付与のチーム管理者）」だけにする。
--   条件は次のとおり（3 つのポリシーで共通）:
--     在籍中（is_active = true）で、
--       permission_group = 'treasurer'
--       または (is_admin = true かつ permission_group が director / president / vice_president 以外)
--   役員に is_admin_manual が残っていても（個別付与の人を後から役員にした場合など）、役員である間は通らない。
--
-- 追加・変更するもの（3 つとも上の条件 + TO authenticated）:
--   1. ledger_entries_delete      … 新規。上の条件に加えて payment_id IS NULL
--   2. ledger_entries_update      … 作り直し（従来は会計の5ロール。20260923000006）
--   3. ledger_entry_items_delete  … 作り直し（従来は会計の5ロール。20261219000001）。親台帳との team_id 一致の確認は残す
--
-- 変更しないもの:
--   - ledger_entries の SELECT / INSERT、ledger_entry_items の SELECT / INSERT（会計の5ロールのまま。
--     閲覧と新規記入は変えない。明細の INSERT はレシート読取りつきの新規記入で使う）
--   - 関数 update_ledger_entry_with_items（20261219000001）の定義。SECURITY INVOKER のため、
--     ledger_entries_update を絞ることで、監督などの修正は関数経由でも通らなくなる
--     （FOR UPDATE で行が返らず「見つからない」になる）。
--     会計・個別付与のチーム管理者が関数で明細を作り直すときの INSERT は、従来の ledger_entry_items_insert
--     （会計の5ロール）で通る（会計はロールで、個別付与のチーム管理者は is_admin で含まれる）
--   - Storage（receipts バケット）のポリシー（20261121000001）。レシート画像は、台帳の削除後にアプリが
--     後始末を試みる（アップロードした本人だけが、台帳から参照されていない画像を削除できる。
--     本人以外が収支を削除したときは、画像が private バケットに参照なしで残ることがある）
--   - 削除用の関数（RPC）は作らない。台帳 1 行の削除だけで、明細は外部キー
--     （ledger_entry_id ... ON DELETE CASCADE）で一緒に消える。CASCADE による削除は明細の RLS を通らない
--
-- 補足:
--   - RLS で対象外の行の UPDATE / DELETE は、エラーにならず 0 行で終わる。アプリは削除件数が 1 件で
--     なければエラーとして扱う。
--   - ledger_entries_update は従来どおり WITH CHECK を付けない（USING が更新後の行にも適用される）。
--   - 物理削除で、復元（ゴミ箱）はない。
--
-- 冪等性:
--   ポリシーは「無いとき、または定義が違うときだけ」作り直す。定義の確認は、式に役員を除く条件
--   （<> ALL）があること（ledger_entries_delete は加えて payment_id IS NULL があること）と、
--   対象のロールが authenticated だけであることで行う。適用済みの環境では DDL を 1 つも実行しない
--   （何度流しても同じ結果）。DROP と CREATE は同じトランザクション内で行うため、ポリシーが無い瞬間は
--   外から見えない。
--   作成後に定義を変えるときは、本ファイルを書き換えず新しいマイグレーションで行う（ADR-0125）。
--
-- 適用手順（本番・開発）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   20261219000001 の後に適用すること。
--   デプロイ（マージ）より先に適用すること。未適用のままデプロイすると、削除が失敗する
--   （DELETE ポリシーが無いため）。また、画面は監督・会長・副会長に修正ボタンを出さなくなるが、
--   DB 側は従来どおり会計の5ロールが修正できる状態のまま残る。
--   適用の前に、修正・削除ができる人（在籍中の会計、または個別付与のチーム管理者）がチームに
--   いることを確認すること（いないチームでは、適用後は誰も修正・削除できない）:
--     SELECT team_id, count(*) FROM public.team_members
--     WHERE is_active AND (permission_group = 'treasurer'
--           OR (is_admin AND permission_group NOT IN ('director', 'president', 'vice_president')))
--     GROUP BY team_id;
-- =====================================================================================

BEGIN;

DO $$
DECLARE
  -- 修正・削除ができる人（3 つのポリシーで共通）: 在籍中の会計、または個別付与のチーム管理者（役員以外で is_admin）
  v_editors CONSTANT TEXT := $editors$
        team_id IN (
          SELECT team_id FROM public.team_members
          WHERE user_id = auth.uid()
            AND is_active = true
            AND (
              permission_group = 'treasurer'
              OR (is_admin = true AND permission_group NOT IN ('director', 'president', 'vice_president'))
            )
        )$editors$;
  v_target RECORD;
  v_found BOOLEAN;
  v_qual TEXT;
  v_roles TEXT;
BEGIN
  FOR v_target IN
    SELECT * FROM (VALUES
      ('ledger_entries', 'ledger_entries_delete', 'DELETE',
       'payment_id IS NULL AND ' || v_editors),
      ('ledger_entries', 'ledger_entries_update', 'UPDATE',
       v_editors),
      ('ledger_entry_items', 'ledger_entry_items_delete', 'DELETE',
       v_editors || '
        AND EXISTS (
          SELECT 1 FROM public.ledger_entries AS e
          WHERE e.id = ledger_entry_items.ledger_entry_id
            AND e.team_id = ledger_entry_items.team_id
        )')
    ) AS v(table_name, policy_name, command, using_expr)
  LOOP
    v_found := NULL;
    SELECT true, qual, roles::text INTO v_found, v_qual, v_roles
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = v_target.table_name AND policyname = v_target.policy_name;

    -- すでに新しい定義なら何もしない
    IF v_found IS TRUE
       AND v_roles = '{authenticated}'
       AND position('<> ALL' IN coalesce(v_qual, '')) > 0
       AND position('treasurer' IN coalesce(v_qual, '')) > 0
       AND (v_target.policy_name <> 'ledger_entries_delete'
            OR position('payment_id IS NULL' IN coalesce(v_qual, '')) > 0) THEN
      CONTINUE;
    END IF;

    IF v_found IS TRUE THEN
      EXECUTE format('DROP POLICY %I ON public.%I', v_target.policy_name, v_target.table_name);
    END IF;
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR %s TO authenticated USING (%s)',
      v_target.policy_name, v_target.table_name, v_target.command, v_target.using_expr
    );
    RAISE NOTICE 'ポリシーを%しました: %.%',
      CASE WHEN v_found IS TRUE THEN '作り直' ELSE '作成' END, v_target.table_name, v_target.policy_name;
  END LOOP;
END $$;

COMMIT;
