-- =====================================================================================
-- 収支台帳のレシート読取り（明細テーブル・登録関数・レシート画像バケット）の追加（2026-11-21）
--
-- 目的:
--   収支台帳（F-ACC-003）の登録時に、レシートを読み取った明細（品名・金額）とレシート画像を保存する。
--   台帳は従来どおり 1 件 = 1 金額（ledger_entries）で、明細は ledger_entry_items に別に持つ。
--
-- 追加するもの:
--   1. ledger_entry_items テーブル（台帳 1 件に対する明細行。値引きは負の金額）
--   2. create_ledger_entry_with_items 関数（台帳 1 件と明細を 1 トランザクションで登録）
--   3. Storage バケット receipts（private。パスは {teamId}/{ファイル名}）とそのポリシー
--
-- 権限（RLS）:
--   - ledger_entry_items の閲覧・登録は ledger_entries（20260923000006）と同じ条件:
--     在籍中（is_active = true）の director / president / vice_president / treasurer、またはチーム管理者（is_admin）。
--     登録時は、明細の team_id が親の台帳の team_id と一致することも確認する。
--   - ledger_entries に UPDATE 以外の変更経路（DELETE ポリシー）がないのに合わせ、明細にも UPDATE / DELETE の
--     ポリシーは作らない（登録後の明細は変更・削除できない。台帳の行が消えるときだけ CASCADE で消える）。
--   - receipts バケットの閲覧・アップロードも同じ 5 つの条件（パス先頭の teamId で判定）。
--     削除は、アップロードした本人が、台帳から参照されていない画像に対してだけ行える
--     （画像のアップロード後に台帳の登録が失敗したときの後始末用。登録済みのレシート画像は削除できない）。
--   - 関数は SECURITY INVOKER とし、呼び出したユーザーの RLS をそのまま効かせる（権限判定を関数内で重複実装しない）。
--     recorded_by はクライアントから受け取らず auth.uid() に固定する。
--     authenticated のみ EXECUTE 可（Supabase の default privileges で anon にも付くため明示的に剥がす）。
--
-- receipt_url の扱い:
--   ほかの private バケット（albums / avatars / scorebooks）と同じく、「バケット + パスの識別子」として
--   public URL 形式（.../storage/v1/object/public/receipts/{teamId}/{ファイル名}）の文字列を保存し、
--   表示側が署名URLに解決する。関数では、自チームの receipts のパス以外の URL を受け付けない。
--
-- 適用手順（本番）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   アプリは収支台帳の一覧取得で ledger_entry_items を参照するため、デプロイ（push）より先に適用すること。
-- =====================================================================================

BEGIN;

-- ============================================================
-- 1. 明細テーブル
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ledger_entry_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_entry_id UUID NOT NULL REFERENCES public.ledger_entries(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  amount INTEGER NOT NULL, -- 金額（円）。値引きは負の値
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entry_items_entry
  ON public.ledger_entry_items (ledger_entry_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_ledger_entry_items_team_id
  ON public.ledger_entry_items (team_id);

COMMENT ON TABLE public.ledger_entry_items IS
  '収支台帳の明細（レシートの品名・金額）。値引きは負の金額。登録後の変更・削除は不可';

ALTER TABLE public.ledger_entry_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ledger_entry_items_select" ON public.ledger_entry_items;
CREATE POLICY "ledger_entry_items_select" ON public.ledger_entry_items
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "ledger_entry_items_insert" ON public.ledger_entry_items;
CREATE POLICY "ledger_entry_items_insert" ON public.ledger_entry_items
  FOR INSERT TO authenticated
  WITH CHECK (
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

-- ============================================================
-- 2. 台帳 1 件と明細を 1 トランザクションで登録する関数
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_ledger_entry_with_items(
  p_team_id uuid,
  p_entry_type text,
  p_category text,
  p_description text,
  p_amount integer,
  p_entry_date date,
  p_receipt_url text,
  p_items jsonb
)
RETURNS public.ledger_entries
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_entry public.ledger_entries;
  v_item_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ログインが必要です';
  END IF;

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

  -- レシート画像は、自チームの receipts バケットのパスだけを受け付ける
  IF p_receipt_url IS NOT NULL
     AND position(('/storage/v1/object/public/receipts/' || p_team_id::text || '/') IN p_receipt_url) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'レシート画像の指定が正しくありません';
  END IF;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) <> 'null' THEN
    IF jsonb_typeof(p_items) <> 'array' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '明細の形式が正しくありません';
    END IF;
    v_item_count := jsonb_array_length(p_items);
    IF v_item_count > 100 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '明細は 100 行までです';
    END IF;
  END IF;

  -- 台帳の登録（RLS の ledger_entries_insert で権限を判定する。権限がなければここで失敗する）
  INSERT INTO public.ledger_entries
    (team_id, entry_type, category, description, amount, entry_date, receipt_url, recorded_by)
  VALUES
    (p_team_id, p_entry_type, btrim(p_category), btrim(p_description), p_amount, p_entry_date,
     p_receipt_url, auth.uid())
  RETURNING * INTO v_entry;

  -- 明細の登録（配列の順番を sort_order にする）
  IF v_item_count > 0 THEN
    INSERT INTO public.ledger_entry_items (ledger_entry_id, team_id, name, amount, sort_order)
    SELECT v_entry.id, p_team_id, btrim(x.value ->> 'name'), (x.value ->> 'amount')::integer, x.ordinality::integer
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(value, ordinality);
  END IF;

  RETURN v_entry;
END;
$$;

COMMENT ON FUNCTION public.create_ledger_entry_with_items(uuid, text, text, text, integer, date, text, jsonb) IS
  '収支台帳 1 件と明細を 1 トランザクションで登録する（SECURITY INVOKER・RLS 適用）。recorded_by は auth.uid() に固定';

REVOKE ALL ON FUNCTION public.create_ledger_entry_with_items(uuid, text, text, text, integer, date, text, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_ledger_entry_with_items(uuid, text, text, text, integer, date, text, jsonb)
  TO authenticated;

-- ============================================================
-- 3. レシート画像の Storage バケット（private）
--    パス構成: {teamId}/{ファイル名}
-- ============================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('receipts', 'receipts', false, 10485760, ARRAY['image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

-- SELECT: 会計を管理できる在籍中のメンバー（パス先頭セグメントの teamId で判定）
DROP POLICY IF EXISTS "receipts: accounting managers can read" ON storage.objects;
CREATE POLICY "receipts: accounting managers can read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group IN ('director', 'president', 'vice_president', 'treasurer')
          OR team_members.is_admin = TRUE
        )
    )
  );

-- INSERT: 同上
DROP POLICY IF EXISTS "receipts: accounting managers can upload" ON storage.objects;
CREATE POLICY "receipts: accounting managers can upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'receipts'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group IN ('director', 'president', 'vice_president', 'treasurer')
          OR team_members.is_admin = TRUE
        )
    )
  );

-- DELETE: アップロードした本人が、台帳から参照されていない画像だけ削除できる
--         （アップロード後に台帳の登録が失敗したときの後始末用）
DROP POLICY IF EXISTS "receipts: uploader can delete unreferenced" ON storage.objects;
CREATE POLICY "receipts: uploader can delete unreferenced"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (owner = auth.uid() OR owner_id = auth.uid()::text)
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group IN ('director', 'president', 'vice_president', 'treasurer')
          OR team_members.is_admin = TRUE
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.ledger_entries AS e
      WHERE e.receipt_url IS NOT NULL
        AND position(('/storage/v1/object/public/receipts/' || storage.objects.name) IN e.receipt_url) > 0
    )
  );

COMMIT;
