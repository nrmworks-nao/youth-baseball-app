-- 請求の更新（請求本体の更新 + 明細の置き換え）を 1 トランザクションで行う関数 update_invoice_with_items を追加
--
-- 背景:
--   請求編集（src/lib/supabase/queries/accounting.ts の updateInvoice）は
--   「invoices の update → invoice_items の既存件数取得 → delete → insert」を別々のリクエストで実行しており、
--   途中で失敗すると中途半端な状態が残っていた（例: 請求本体だけ更新されて明細は古いまま、
--   既存明細を削除した後に insert が失敗して明細が消える）。
--
-- 方針:
--   - 一連の処理を PL/pgSQL 関数にまとめ、PostgREST の RPC として 1 リクエストで呼ぶ。
--     関数全体が 1 トランザクションで実行され、途中の例外で全体がロールバックされる。
--   - SECURITY INVOKER とし、呼び出したユーザーの RLS（invoices_update / invoice_items_delete /
--     invoice_items_insert など）をそのまま効かせる。権限判定を関数内で重複実装しない。
--   - 対象請求は SELECT ... FOR UPDATE で行ロックしてから status を確認する（入金処理などとの競合で
--     支払済みになった請求を書き換えない）。RLS 下の FOR UPDATE は SELECT と UPDATE の両方の USING を
--     満たす行だけを返すため、保護者本人（invoices_select_own のみ）などは「見つからない」扱いになる。
--   - 支払済み（status = 'paid'）の請求は関数側でも更新不可にする（編集画面でも弾いているが、
--     RPC を直接呼ばれた場合の歯止め）。cancelled は今回の対象外で止めない。
--   - p_items が NULL（JSON の null を含む）のときは明細を触らない。配列のときは既存明細を全削除して作り直す。
--     RLS で削除できない行があっても DELETE は 0 行で終わりエラーにならないため、削除件数が既存件数と
--     一致しなければ例外にする（明細の重複防止。従来 TS 側にあった安全策を関数側に移したもの）。
--   - 関数が意図的に投げる業務エラーは ERRCODE = 'P0001'（raise_exception）で、MESSAGE は画面に
--     そのまま表示できる日本語にする（アプリ側は code = 'P0001' のときメッセージをそのまま表示する）。
--   - updated_at はトリガ（set_updated_at_invoices）が付けるため関数では触らない。
--
-- 権限の扱い:
--   authenticated のみ EXECUTE 可。Supabase の default privileges で anon にも付与されるため、
--   PUBLIC と anon から明示的に剥がす。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   20260923000004 の後に適用すること。

BEGIN;

CREATE OR REPLACE FUNCTION public.update_invoice_with_items(
  p_invoice_id uuid,
  p_title text,
  p_total_amount integer,
  p_due_date date,
  p_notes text,
  p_items jsonb
)
RETURNS public.invoices
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status text;
  v_team_id uuid;
  v_invoice public.invoices;
  v_existing_count bigint;
  v_deleted_count bigint;
BEGIN
  -- 1. 対象請求を行ロックして status・team_id を取得（RLS で見えない・更新できない場合も「見つからない」）
  SELECT i.status, i.team_id
    INTO v_status, v_team_id
  FROM public.invoices AS i
  WHERE i.id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '請求が見つかりません（権限がない可能性があります）';
  END IF;

  -- 2. 支払済みの請求は更新不可
  IF v_status = 'paid' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '支払済みの請求は編集できません';
  END IF;

  -- 3. 請求本体を更新（updated_at はトリガで更新される）
  UPDATE public.invoices
  SET title = p_title,
      total_amount = p_total_amount,
      due_date = p_due_date,
      notes = p_notes
  WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = '請求を更新できませんでした（権限がない可能性があります）';
  END IF;

  -- 4. 明細の置き換え（p_items が NULL / JSON の null のときは明細を触らない）
  IF p_items IS NOT NULL AND jsonb_typeof(p_items) <> 'null' THEN
    IF jsonb_typeof(p_items) <> 'array' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = '明細の形式が正しくありません';
    END IF;

    -- RLS で削除できない明細があっても DELETE はエラーにならないため、削除件数を既存件数と突き合わせる
    SELECT count(*)
      INTO v_existing_count
    FROM public.invoice_items
    WHERE invoice_id = p_invoice_id;

    DELETE FROM public.invoice_items
    WHERE invoice_id = p_invoice_id;
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    IF v_deleted_count <> v_existing_count THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = '既存の明細を削除できませんでした（権限がない可能性があります）';
    END IF;

    INSERT INTO public.invoice_items (invoice_id, team_id, description, amount, quantity)
    SELECT p_invoice_id, v_team_id, x.description, x.amount, x.quantity
    FROM jsonb_to_recordset(p_items) AS x(description text, amount integer, quantity integer);
  END IF;

  RETURN v_invoice;
END;
$$;

COMMENT ON FUNCTION public.update_invoice_with_items(uuid, text, integer, date, text, jsonb) IS
  '請求本体の更新と明細の置き換えを 1 トランザクションで行う（SECURITY INVOKER・RLS 適用）。支払済みは更新不可。p_items が NULL なら明細は変更しない';

REVOKE ALL ON FUNCTION public.update_invoice_with_items(uuid, text, integer, date, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_invoice_with_items(uuid, text, integer, date, text, jsonb) TO authenticated;

COMMIT;
