-- =====================================================================================
-- 会計期間（期）・学年別の会費・期の会費の請求（2026-11-21）
--
-- 目的:
--   1. チームごとに会計期間（例: 前期 = 4〜9 月、後期 = 10〜3 月）を設定し、期ごとの収支を見られるようにする。
--   2. 会費を期の単位で設定し、学年ごとに金額を変えられるようにする。
--   3. 期の会費の請求を、選手ごと（学年別の金額）に計算して、保護者 1 人あてにまとめて作れるようにする。
--
-- 追加・変更するもの:
--   1. accounting_periods テーブル（期の名前と始まりの月）と、置き換え用の関数 set_accounting_periods
--   2. fee_settings.frequency に 'per_period'（期ごと）を追加（CHECK 制約を新設）
--   3. fee_setting_grade_amounts テーブル（会費設定の学年別の金額）と、保存用の関数 save_fee_setting
--   4. invoices に period_label / period_start / period_end、invoice_items に player_id を追加
--   5. update_invoice_with_items が明細の fee_setting_id / player_id を引き継ぐように変更
--      （従来は明細を作り直すときに落としていた。引数は同じで、キーがなければ従来どおり NULL）
--   6. create_period_invoices 関数（期の会費の請求を 1 トランザクションでまとめて作る）
--
-- 権限（RLS）:
--   - accounting_periods: 閲覧・変更とも会計の5ロール（在籍中の director / president / vice_president /
--     treasurer、またはチーム管理者 is_admin）。20260923000006 の会計テーブルと同じ条件。
--   - fee_setting_grade_amounts: 閲覧は fee_settings と同じ在籍中のチームメンバー全員
--     （fee_settings_select_team と同じ）、変更は会計の5ロール。
--   - 関数はすべて SECURITY INVOKER とし、呼び出したユーザーの RLS をそのまま効かせる。
--     作成者は auth.uid() に固定する。authenticated のみ EXECUTE 可。
--
-- 期の会費の請求（create_period_invoices）の検証:
--   - 請求先は、その選手に user_children で紐づく、在籍中のチームメンバーであること
--   - 選手は同じチームの在籍中の選手であること
--   - 同じ期・同じ会費設定・同じ選手の請求（キャンセル済みを除く）が既にあれば作らない（二重請求の防止）
--
-- 適用手順（本番）:
--   apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   アプリは会計トップで accounting_periods を参照するため、デプロイ（push）より先に適用すること。
-- =====================================================================================

BEGIN;

-- ============================================================
-- 1. 会計期間（期）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 20),
  start_month INTEGER NOT NULL CHECK (start_month BETWEEN 1 AND 12), -- 期が始まる月
  sort_order INTEGER NOT NULL DEFAULT 0, -- 年度内の順番（0 が年度の始まり）
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT accounting_periods_team_month_key UNIQUE (team_id, start_month),
  CONSTRAINT accounting_periods_team_name_key UNIQUE (team_id, name)
);

COMMENT ON TABLE public.accounting_periods IS
  '会計期間（期）の定義。期は start_month から次の期の始まりの前月末まで。sort_order = 0 の期の始まりが年度の始まり';

DROP TRIGGER IF EXISTS set_updated_at_accounting_periods ON public.accounting_periods;
CREATE TRIGGER set_updated_at_accounting_periods BEFORE UPDATE ON public.accounting_periods
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "accounting_periods_select" ON public.accounting_periods;
CREATE POLICY "accounting_periods_select" ON public.accounting_periods
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "accounting_periods_insert" ON public.accounting_periods;
CREATE POLICY "accounting_periods_insert" ON public.accounting_periods
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "accounting_periods_delete" ON public.accounting_periods;
CREATE POLICY "accounting_periods_delete" ON public.accounting_periods
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

-- 期の定義をまとめて置き換える（配列の順番を年度内の順番にする。空の配列なら設定なしに戻す）
CREATE OR REPLACE FUNCTION public.set_accounting_periods(p_team_id uuid, p_periods jsonb)
RETURNS SETOF public.accounting_periods
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_existing_count bigint;
  v_deleted_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ログインが必要です';
  END IF;

  IF p_periods IS NULL OR jsonb_typeof(p_periods) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '会計期間の形式が正しくありません';
  END IF;

  IF jsonb_array_length(p_periods) > 12 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '期は 12 個までです';
  END IF;

  -- 権限がないと RLS で 1 行も見えず、下の INSERT が RLS エラーになる
  SELECT count(*) INTO v_existing_count FROM public.accounting_periods WHERE team_id = p_team_id;
  DELETE FROM public.accounting_periods WHERE team_id = p_team_id;
  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  IF v_deleted_count <> v_existing_count THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '会計期間を更新できませんでした（権限がない可能性があります）';
  END IF;

  RETURN QUERY
  INSERT INTO public.accounting_periods (team_id, name, start_month, sort_order)
  SELECT p_team_id, btrim(x.value ->> 'name'), (x.value ->> 'start_month')::integer, (x.ordinality - 1)::integer
  FROM jsonb_array_elements(p_periods) WITH ORDINALITY AS x(value, ordinality)
  RETURNING *;
END;
$$;

COMMENT ON FUNCTION public.set_accounting_periods(uuid, jsonb) IS
  '会計期間（期）の定義をまとめて置き換える（SECURITY INVOKER・RLS 適用）。配列の順番が年度内の順番';

REVOKE ALL ON FUNCTION public.set_accounting_periods(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_accounting_periods(uuid, jsonb) TO authenticated;

-- ============================================================
-- 2. 会費設定の頻度に「期ごと」を追加
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fee_settings_frequency_check' AND conrelid = 'public.fee_settings'::regclass
  ) THEN
    ALTER TABLE public.fee_settings
      ADD CONSTRAINT fee_settings_frequency_check
      CHECK (frequency IN ('monthly', 'yearly', 'one_time', 'per_period'));
  END IF;
END $$;

-- ============================================================
-- 3. 会費設定の学年別の金額
-- ============================================================
CREATE TABLE IF NOT EXISTS public.fee_setting_grade_amounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_setting_id UUID NOT NULL REFERENCES public.fee_settings(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 6), -- 学年
  amount INTEGER NOT NULL CHECK (amount >= 0), -- 金額（円）
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fee_setting_grade_amounts_fee_grade_key UNIQUE (fee_setting_id, grade)
);

CREATE INDEX IF NOT EXISTS idx_fee_setting_grade_amounts_team_id
  ON public.fee_setting_grade_amounts (team_id);

COMMENT ON TABLE public.fee_setting_grade_amounts IS
  '会費設定の学年別の金額。行のない学年は fee_settings.amount（基本の金額）を使う';

ALTER TABLE public.fee_setting_grade_amounts ENABLE ROW LEVEL SECURITY;

-- 閲覧は fee_settings（fee_settings_select_team）と同じく、在籍中のチームメンバー全員
DROP POLICY IF EXISTS "fee_setting_grade_amounts_select_team" ON public.fee_setting_grade_amounts;
CREATE POLICY "fee_setting_grade_amounts_select_team" ON public.fee_setting_grade_amounts
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid() AND is_active = true
    )
  );

DROP POLICY IF EXISTS "fee_setting_grade_amounts_insert" ON public.fee_setting_grade_amounts;
CREATE POLICY "fee_setting_grade_amounts_insert" ON public.fee_setting_grade_amounts
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM public.fee_settings AS f
      WHERE f.id = fee_setting_grade_amounts.fee_setting_id
        AND f.team_id = fee_setting_grade_amounts.team_id
    )
  );

DROP POLICY IF EXISTS "fee_setting_grade_amounts_delete" ON public.fee_setting_grade_amounts;
CREATE POLICY "fee_setting_grade_amounts_delete" ON public.fee_setting_grade_amounts
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM public.team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

-- 会費設定と学年別の金額を 1 トランザクションで保存する（p_id が NULL なら新規作成）
CREATE OR REPLACE FUNCTION public.save_fee_setting(
  p_id uuid,
  p_team_id uuid,
  p_name text,
  p_amount integer,
  p_frequency text,
  p_description text,
  p_grade_amounts jsonb
)
RETURNS public.fee_settings
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_fee public.fee_settings;
  v_existing_count bigint;
  v_deleted_count bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ログインが必要です';
  END IF;

  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '名称を入力してください';
  END IF;

  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '金額は 0 円以上で入力してください';
  END IF;

  IF p_grade_amounts IS NOT NULL AND jsonb_typeof(p_grade_amounts) NOT IN ('array', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '学年別の金額の形式が正しくありません';
  END IF;

  IF p_id IS NULL THEN
    IF p_frequency IS NULL OR p_frequency NOT IN ('monthly', 'yearly', 'one_time', 'per_period') THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '頻度が正しくありません';
    END IF;

    INSERT INTO public.fee_settings (team_id, name, amount, frequency, description, created_by)
    VALUES (p_team_id, btrim(p_name), p_amount, p_frequency, NULLIF(btrim(coalesce(p_description, '')), ''), auth.uid())
    RETURNING * INTO v_fee;
  ELSE
    -- 頻度は作成後に変えない（従来の画面と同じ）
    UPDATE public.fee_settings
    SET name = btrim(p_name),
        amount = p_amount,
        description = NULLIF(btrim(coalesce(p_description, '')), '')
    WHERE id = p_id AND team_id = p_team_id
    RETURNING * INTO v_fee;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '会費設定を更新できませんでした（権限がない可能性があります）';
    END IF;
  END IF;

  -- 学年別の金額を置き換える
  SELECT count(*) INTO v_existing_count FROM public.fee_setting_grade_amounts WHERE fee_setting_id = v_fee.id;
  DELETE FROM public.fee_setting_grade_amounts WHERE fee_setting_id = v_fee.id;
  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  IF v_deleted_count <> v_existing_count THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '学年別の金額を更新できませんでした（権限がない可能性があります）';
  END IF;

  IF p_grade_amounts IS NOT NULL AND jsonb_typeof(p_grade_amounts) = 'array' THEN
    INSERT INTO public.fee_setting_grade_amounts (fee_setting_id, team_id, grade, amount)
    SELECT v_fee.id, v_fee.team_id, x.grade, x.amount
    FROM jsonb_to_recordset(p_grade_amounts) AS x(grade integer, amount integer);
  END IF;

  RETURN v_fee;
END;
$$;

COMMENT ON FUNCTION public.save_fee_setting(uuid, uuid, text, integer, text, text, jsonb) IS
  '会費設定と学年別の金額を 1 トランザクションで保存する（SECURITY INVOKER・RLS 適用）。p_id が NULL なら新規作成';

REVOKE ALL ON FUNCTION public.save_fee_setting(uuid, uuid, text, integer, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_fee_setting(uuid, uuid, text, integer, text, text, jsonb) TO authenticated;

-- ============================================================
-- 4. 請求に期の情報、明細に選手を持たせる
-- ============================================================
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS period_label TEXT,
  ADD COLUMN IF NOT EXISTS period_start DATE,
  ADD COLUMN IF NOT EXISTS period_end DATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoices_period_check' AND conrelid = 'public.invoices'::regclass
  ) THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_period_check
      CHECK (
        (period_label IS NULL AND period_start IS NULL AND period_end IS NULL)
        OR (period_label IS NOT NULL AND period_start IS NOT NULL AND period_end IS NOT NULL
            AND period_start <= period_end)
      );
  END IF;
END $$;

COMMENT ON COLUMN public.invoices.period_label IS '期の会費の請求のとき、対象の期の表示名（例: 2026年度 後期）';
COMMENT ON COLUMN public.invoices.period_start IS '期の会費の請求のとき、対象の期の最初の日';
COMMENT ON COLUMN public.invoices.period_end IS '期の会費の請求のとき、対象の期の最後の日';

CREATE INDEX IF NOT EXISTS idx_invoices_team_period
  ON public.invoices (team_id, period_start)
  WHERE period_start IS NOT NULL;

ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS player_id UUID REFERENCES public.players(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.invoice_items.player_id IS '選手ごとの会費の明細のとき、対象の選手';

CREATE INDEX IF NOT EXISTS idx_invoice_items_player_id
  ON public.invoice_items (player_id)
  WHERE player_id IS NOT NULL;

-- ============================================================
-- 5. 請求の更新で、明細の会費設定・選手を引き継ぐ
--    （引数は 20260923000005 と同じ。p_items の各要素に fee_setting_id / player_id があれば保存し、
--      なければ従来どおり NULL。期の会費の請求を編集しても二重請求の判定が効き続けるようにする）
-- ============================================================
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

    -- 会費設定・選手は、同じチームのものだけを引き継ぐ（ほかのチームの ID は NULL にする）
    INSERT INTO public.invoice_items (invoice_id, team_id, description, amount, quantity, fee_setting_id, player_id)
    SELECT p_invoice_id, v_team_id, x.description, x.amount, x.quantity,
           (SELECT f.id FROM public.fee_settings AS f WHERE f.id = x.fee_setting_id AND f.team_id = v_team_id),
           (SELECT p.id FROM public.players AS p WHERE p.id = x.player_id AND p.team_id = v_team_id)
    FROM jsonb_to_recordset(p_items)
      AS x(description text, amount integer, quantity integer, fee_setting_id uuid, player_id uuid);
  END IF;

  RETURN v_invoice;
END;
$$;

COMMENT ON FUNCTION public.update_invoice_with_items(uuid, text, integer, date, text, jsonb) IS
  '請求本体の更新と明細の置き換えを 1 トランザクションで行う（SECURITY INVOKER・RLS 適用）。支払済みは更新不可。p_items が NULL なら明細は変更しない。明細の fee_setting_id / player_id は引き継ぐ';

REVOKE ALL ON FUNCTION public.update_invoice_with_items(uuid, text, integer, date, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_invoice_with_items(uuid, text, integer, date, text, jsonb) TO authenticated;

-- ============================================================
-- 6. 期の会費の請求をまとめて作る
--    p_invoices: [{ "target_user_id": uuid, "items": [{ "player_id": uuid, "description": text, "amount": integer }] }]
--    請求 1 通 = 保護者 1 人あて。合計は明細から計算する。1 件でも検証に失敗したら何も作らない
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_period_invoices(
  p_team_id uuid,
  p_fee_setting_id uuid,
  p_title text,
  p_due_date date,
  p_notes text,
  p_period_label text,
  p_period_start date,
  p_period_end date,
  p_invoices jsonb
)
RETURNS SETOF public.invoices
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_invoice_json jsonb;
  v_item_json jsonb;
  v_target uuid;
  v_player uuid;
  v_player_name text;
  v_amount integer;
  v_description text;
  v_total integer;
  v_invoice public.invoices;
  v_seen_players uuid[] := ARRAY[]::uuid[];
  v_seen_targets uuid[] := ARRAY[]::uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ログインが必要です';
  END IF;

  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '件名を入力してください';
  END IF;

  IF p_period_label IS NULL OR btrim(p_period_label) = '' OR p_period_start IS NULL OR p_period_end IS NULL
     OR p_period_start > p_period_end THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '請求する期が正しくありません';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.fee_settings AS f WHERE f.id = p_fee_setting_id AND f.team_id = p_team_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '会費設定が見つかりません';
  END IF;

  IF p_invoices IS NULL OR jsonb_typeof(p_invoices) <> 'array' OR jsonb_array_length(p_invoices) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '請求する選手を選んでください';
  END IF;

  IF jsonb_array_length(p_invoices) > 300 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '一度に作れる請求は 300 通までです';
  END IF;

  -- 同じチーム・同じ期の請求を同時に作らせない（二重請求の判定のため）
  PERFORM pg_advisory_xact_lock(hashtextextended(p_team_id::text || ':' || p_period_start::text, 0));

  FOR v_invoice_json IN SELECT value FROM jsonb_array_elements(p_invoices)
  LOOP
    v_target := (v_invoice_json ->> 'target_user_id')::uuid;

    IF v_target IS NULL OR v_target = ANY (v_seen_targets) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '請求先の指定が正しくありません';
    END IF;
    v_seen_targets := v_seen_targets || v_target;

    IF NOT EXISTS (
      SELECT 1 FROM public.team_members AS tm
      WHERE tm.team_id = p_team_id AND tm.user_id = v_target AND tm.is_active = true
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '請求先が在籍中のメンバーではありません';
    END IF;

    IF jsonb_typeof(v_invoice_json -> 'items') IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_invoice_json -> 'items') = 0
       OR jsonb_array_length(v_invoice_json -> 'items') > 20 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '請求の明細が正しくありません';
    END IF;

    -- 明細の検証と合計の計算
    v_total := 0;
    FOR v_item_json IN SELECT value FROM jsonb_array_elements(v_invoice_json -> 'items')
    LOOP
      v_player := (v_item_json ->> 'player_id')::uuid;
      v_amount := (v_item_json ->> 'amount')::integer;
      v_description := btrim(coalesce(v_item_json ->> 'description', ''));

      SELECT p.name INTO v_player_name
      FROM public.players AS p
      WHERE p.id = v_player AND p.team_id = p_team_id AND p.is_active = true;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '在籍中の選手ではない選手が含まれています';
      END IF;

      IF v_player = ANY (v_seen_players) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('同じ選手が 2 回含まれています（%s）', v_player_name);
      END IF;
      v_seen_players := v_seen_players || v_player;

      IF v_amount IS NULL OR v_amount < 0 OR v_description = '' THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('明細の金額・名前が正しくありません（%s）', v_player_name);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM public.user_children AS uc
        WHERE uc.player_id = v_player AND uc.user_id = v_target AND uc.team_id = p_team_id
      ) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('請求先がその選手の保護者ではありません（%s）', v_player_name);
      END IF;

      -- 二重請求の防止: 同じ期・同じ会費設定・同じ選手の請求（キャンセル済みを除く）
      IF EXISTS (
        SELECT 1
        FROM public.invoice_items AS ii
        JOIN public.invoices AS i ON i.id = ii.invoice_id
        WHERE i.team_id = p_team_id
          AND i.period_start = p_period_start
          AND i.status <> 'cancelled'
          AND ii.fee_setting_id = p_fee_setting_id
          AND ii.player_id = v_player
      ) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('この期の請求は作成済みです（%s）', v_player_name);
      END IF;

      v_total := v_total + v_amount;
    END LOOP;

    IF v_total <= 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '合計が 0 円の請求は作れません';
    END IF;

    -- 請求の登録（RLS の invoices_insert で権限を判定する。権限がなければここで失敗する）
    INSERT INTO public.invoices
      (team_id, target_user_id, title, total_amount, due_date, notes, created_by, period_label, period_start, period_end)
    VALUES
      (p_team_id, v_target, btrim(p_title), v_total, p_due_date, NULLIF(btrim(coalesce(p_notes, '')), ''), auth.uid(),
       btrim(p_period_label), p_period_start, p_period_end)
    RETURNING * INTO v_invoice;

    INSERT INTO public.invoice_items (invoice_id, team_id, fee_setting_id, player_id, description, amount, quantity)
    SELECT v_invoice.id, p_team_id, p_fee_setting_id, (x.value ->> 'player_id')::uuid,
           btrim(x.value ->> 'description'), (x.value ->> 'amount')::integer, 1
    FROM jsonb_array_elements(v_invoice_json -> 'items') WITH ORDINALITY AS x(value, ordinality)
    ORDER BY x.ordinality;

    RETURN NEXT v_invoice;
  END LOOP;

  RETURN;
END;
$$;

COMMENT ON FUNCTION public.create_period_invoices(uuid, uuid, text, date, text, text, date, date, jsonb) IS
  '期の会費の請求を 1 トランザクションでまとめて作る（SECURITY INVOKER・RLS 適用）。請求先は選手の保護者に限り、同じ期・会費設定・選手の二重請求は作らない';

REVOKE ALL ON FUNCTION public.create_period_invoices(uuid, uuid, text, date, text, text, date, date, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_period_invoices(uuid, uuid, text, date, text, text, date, date, jsonb)
  TO authenticated;

COMMIT;
