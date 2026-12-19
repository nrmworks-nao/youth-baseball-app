-- =====================================================================================
-- 収支台帳の登録済みの収支を修正できるようにする（更新関数・明細の DELETE ポリシー）の追加
-- （2026-12-19、Issue #145）
--
-- 目的:
--   収支台帳（F-ACC-003）で登録した収支を、登録後に修正できるようにする。
--   修正できるのは手入力の収支（payment_id が NULL の行）の、区分・カテゴリ・説明・金額・日付・明細
--   （追加・変更・削除。明細なしへの変更も可）。
--   入金記録から自動計上された行（payment_id あり）は修正できない。削除と、レシート画像の
--   差し替え・削除・追加は対象外（ADR-0129）。
--
-- 追加するもの:
--   1. ledger_entry_items の DELETE ポリシー ledger_entry_items_delete（明細の置き換えに必要）
--   2. update_ledger_entry_with_items 関数（台帳本体の更新と明細の置き換えを 1 トランザクションで行う）
--   3. ledger_entry_items のテーブルコメントの更新（「登録後の変更・削除は不可」の記述を実態に合わせる）
--
-- 変更しないもの:
--   - ledger_entries_update ポリシー（20260923000006）。台帳本体の更新はこの既存ポリシーで判定する
--   - ledger_entries の DELETE ポリシーは作らない（収支の削除は対象外）
--   - ledger_entry_items の UPDATE ポリシーは作らない（明細は全削除して作り直す）
--
-- 権限（RLS）:
--   - ledger_entry_items_delete は、閲覧・登録（20261121000001）と同じ条件:
--     在籍中（is_active = true）の director / president / vice_president / treasurer、またはチーム管理者（is_admin）。
--     明細の team_id が親の台帳の team_id と一致することも確認する。
--   - 関数は SECURITY INVOKER とし、呼び出したユーザーの RLS（ledger_entries_update /
--     ledger_entry_items_delete / ledger_entry_items_insert）をそのまま効かせる。
--     権限判定を関数内で重複実装しない。
--   - 対象行は SELECT ... FOR UPDATE で行ロックする。RLS 下の FOR UPDATE は SELECT と UPDATE の両方の
--     USING を満たす行だけを返すため、権限がない場合は「見つからない」扱いになる。
--   - 入金自動計上の行（payment_id あり）は関数側でも拒否する（画面では編集ボタンを出さないが、
--     RPC を直接呼ばれた場合の歯止め。支払済み請求を update_invoice_with_items で拒否しているのと同じ考え方）。
--   - receipt_url は引数に取らない（編集で変更できないことを関数の引数で保証する）。
--     team_id / recorded_by / created_at / payment_id も変更しない。updated_at は既存トリガ
--     （set_updated_at_ledger_entries）が付ける。
--   - 関数が意図的に投げる業務エラーは ERRCODE = 'P0001' で、MESSAGE は画面にそのまま表示できる日本語にする。
--   - authenticated のみ EXECUTE 可（Supabase の default privileges で anon にも付くため明示的に剥がす）。
--
-- 明細（p_items）の扱い:
--   - 配列のときは既存の明細を全削除して作り直す（配列の順番を sort_order にする）。空配列は「明細なし」。
--   - NULL（JSON の null を含む）も「明細なし」として扱う（登録関数 create_ledger_entry_with_items と同じ）。
--   - RLS で削除できない行があっても DELETE は 0 行で終わりエラーにならないため、削除件数が既存件数と
--     一致しなければ例外にする（請求編集と同じ安全策）。
--
-- 冪等性:
--   すべての文を存在・定義の確認で囲み、適用済みの環境では DDL を 1 つも実行しない（何度流しても同じ結果）。
--   関数は「無いときだけ作る」。作成後に定義を変えるときは、本ファイルを書き換えず新しいマイグレーションで行う
--   （ADR-0125）。
--
-- 適用手順（本番・開発）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   20261121000001 の後に適用すること。
--   アプリは収支の修正の保存でこの関数を呼ぶため、デプロイ（マージ）より先に適用すること
--   （未適用のままデプロイすると、修正の保存だけが失敗する。新規の記入・一覧表示には影響しない）。
-- =====================================================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. 明細の DELETE ポリシー（無いときだけ作る）
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'ledger_entry_items' AND policyname = 'ledger_entry_items_delete'
  ) THEN
    CREATE POLICY "ledger_entry_items_delete" ON public.ledger_entry_items
      FOR DELETE TO authenticated
      USING (
        team_id IN (
          SELECT team_id FROM public.team_members
          WHERE user_id = auth.uid()
            AND is_active = true
            AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
        )
        AND EXISTS (
          SELECT 1 FROM public.ledger_entries AS e
          WHERE e.id = ledger_entry_items.ledger_entry_id
            AND e.team_id = ledger_entry_items.team_id
        )
      );
    RAISE NOTICE 'ポリシーを作成しました: ledger_entry_items.ledger_entry_items_delete';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. 台帳本体の更新と明細の置き換えを 1 トランザクションで行う関数（無いときだけ作る）
-- ------------------------------------------------------------
DO $do$
BEGIN
  IF to_regprocedure('public.update_ledger_entry_with_items(uuid, text, text, text, integer, date, jsonb)') IS NULL THEN
    CREATE FUNCTION public.update_ledger_entry_with_items(
      p_entry_id uuid,
      p_entry_type text,
      p_category text,
      p_description text,
      p_amount integer,
      p_entry_date date,
      p_items jsonb
    )
    RETURNS public.ledger_entries
    LANGUAGE plpgsql
    VOLATILE
    SECURITY INVOKER
    SET search_path = pg_catalog, public
    AS $function$
DECLARE
  v_team_id uuid;
  v_payment_id uuid;
  v_entry public.ledger_entries;
  v_item_count integer := 0;
  v_existing_count bigint;
  v_deleted_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ログインが必要です';
  END IF;

  -- 入力検証（登録関数 create_ledger_entry_with_items と揃える）
  IF p_entry_type IS NULL OR p_entry_type NOT IN ('income', 'expense') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '収支の区分が正しくありません';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '金額は 1 円以上で入力してください';
  END IF;

  IF p_category IS NULL OR btrim(p_category) = '' OR p_description IS NULL OR btrim(p_description) = ''
     OR p_entry_date IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'カテゴリ・説明・日付を入力してください';
  END IF;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) <> 'null' THEN
    IF jsonb_typeof(p_items) <> 'array' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '明細の形式が正しくありません';
    END IF;
    v_item_count := jsonb_array_length(p_items);
    IF v_item_count > 100 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '明細は 100 行までです';
    END IF;

    -- 品名は 1〜200 文字、金額は 0 以外の整数（値引きは負）
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) AS x(value)
      WHERE jsonb_typeof(x.value) <> 'object'
         OR x.value ->> 'name' IS NULL
         OR char_length(btrim(x.value ->> 'name')) NOT BETWEEN 1 AND 200
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '明細の品名は 1〜200 文字で入力してください';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) AS x(value)
      WHERE x.value ->> 'amount' IS NULL
         OR (x.value ->> 'amount') !~ '^-?[0-9]{1,9}$'
         OR (x.value ->> 'amount')::integer = 0
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '明細の金額は 0 以外の整数で入力してください（値引きはマイナス）';
    END IF;
  END IF;

  -- 1. 対象の収支を行ロックして取得（RLS で見えない・更新できない場合も「見つからない」）
  SELECT e.team_id, e.payment_id
    INTO v_team_id, v_payment_id
  FROM public.ledger_entries AS e
  WHERE e.id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '収支記録が見つかりません（権限がない可能性があります）';
  END IF;

  -- 2. 入金記録から自動計上された収支は編集不可
  IF v_payment_id IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '入金記録から自動計上された収支は編集できません';
  END IF;

  -- 3. 台帳本体を更新（receipt_url・recorded_by などは変更しない。updated_at はトリガで更新される）
  UPDATE public.ledger_entries
  SET entry_type = p_entry_type,
      category = btrim(p_category),
      description = btrim(p_description),
      amount = p_amount,
      entry_date = p_entry_date
  WHERE id = p_entry_id
  RETURNING * INTO v_entry;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '収支記録を更新できませんでした（権限がない可能性があります）';
  END IF;

  -- 4. 明細の置き換え（既存の明細を全削除して作り直す）
  --    RLS で削除できない明細があっても DELETE はエラーにならないため、削除件数を既存件数と突き合わせる
  SELECT count(*)
    INTO v_existing_count
  FROM public.ledger_entry_items
  WHERE ledger_entry_id = p_entry_id;

  DELETE FROM public.ledger_entry_items
  WHERE ledger_entry_id = p_entry_id;
  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  IF v_deleted_count <> v_existing_count THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '既存の明細を削除できませんでした（権限がない可能性があります）';
  END IF;

  IF v_item_count > 0 THEN
    INSERT INTO public.ledger_entry_items (ledger_entry_id, team_id, name, amount, sort_order)
    SELECT p_entry_id, v_team_id, btrim(x.value ->> 'name'), (x.value ->> 'amount')::integer, x.ordinality::integer
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(value, ordinality);
  END IF;

  RETURN v_entry;
END;
$function$;

    COMMENT ON FUNCTION public.update_ledger_entry_with_items(uuid, text, text, text, integer, date, jsonb) IS
      '収支台帳 1 件の更新と明細の置き換えを 1 トランザクションで行う（SECURITY INVOKER・RLS 適用）。入金自動計上の行（payment_id あり）は更新不可。receipt_url は変更しない';

    REVOKE ALL ON FUNCTION public.update_ledger_entry_with_items(uuid, text, text, text, integer, date, jsonb)
      FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.update_ledger_entry_with_items(uuid, text, text, text, integer, date, jsonb)
      TO authenticated;

    RAISE NOTICE '関数を作成しました: update_ledger_entry_with_items';
  END IF;
END $do$;

-- ------------------------------------------------------------
-- 3. 明細テーブルのコメントを実態に合わせる（違うときだけ）
-- ------------------------------------------------------------
DO $$
DECLARE
  v_comment CONSTANT TEXT :=
    '収支台帳の明細（レシートの品名・金額）。値引きは負の金額。変更は update_ledger_entry_with_items による置き換え（全削除して作り直し）のみ';
BEGIN
  IF obj_description('public.ledger_entry_items'::regclass, 'pg_class') IS DISTINCT FROM v_comment THEN
    EXECUTE format('COMMENT ON TABLE public.ledger_entry_items IS %L', v_comment);
    RAISE NOTICE 'テーブルコメントを更新しました: ledger_entry_items';
  END IF;
END $$;

COMMIT;
