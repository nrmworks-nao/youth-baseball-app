-- =====================================================================================
-- 本番にだけあったスキーマをマイグレーションに取り込む（2026-12-13、Issue #141）
--
-- 背景:
--   #135（PR #136）のスキーマ照合で、本番 DB にだけあり、マイグレーションに無いものが見つかった
--   （本番に SQL Editor から手動で追加され、マイグレーションとして残っていなかったもの）。
--   マイグレーションから作る環境（開発プロジェクト・新規環境）には無く、アプリが参照している
--   team_members.experience / motivation と team_favorites は、Preview で問い合わせが失敗していた。
--
-- 方針（本番の現行スキーマを正とする）:
--   本番の定義（2026-12-13 に本番の列の型・既定値・制約・インデックス・ポリシー・関数本体を
--   読み取って確認）と同じものを、「無ければ作る」形で追加する。
--   - 本番: すべて存在するため、本ファイルを流しても DDL は 1 つも実行されず、何も変わらない
--   - 開発プロジェクト・新規環境: 不足分が作られる
--   - 何度流しても同じ結果になる
--
-- 取り込むもの:
--   1. team_favorites テーブル（インデックス 2、RLS、ポリシー 3）            … アプリが使用
--   2. team_members.experience / motivation                                    … アプリが使用
--      team_members.profile_photo_url                                          … アプリは未使用（本番に合わせる）
--   3. team_profiles の public_page_enabled / public_page_slug /
--      show_player_stats / show_player_names と public_page_slug の一意制約   … アプリは未使用（本番に合わせる）。
--      公開ページの設定は teams 側の同名の列を使っている（20260502000005、20261004000005）
--   4. games.share_token の型を uuid から text へ、一意制約 games_share_token_key を追加
--   5. 関数 generate_share_token()                                             … アプリは未使用（本番に合わせる）
--   6. games の既定値: is_home は true、inning_scores は '[]'（マイグレーションは false / 既定値なし）
--      アプリは is_home を必ず指定して登録し、inning_scores は読むときに正規化するため、動作は変わらない
--   7. インデックスの名前と列を本番に合わせる（マイグレーション 20260502000005 の定義と違っていた）
--        game_play_by_play : idx_pbp_game (game_id)、idx_pbp_game_inning (game_id, inning, half, play_number)
--        game_substitutions: idx_subs_game (game_id)
--      6・7 は Issue #141 の一覧には無く、今回、既定値とインデックスの定義まで照合して見つかったもの
--
-- games.share_token の型について:
--   マイグレーション（20260502000005）は UUID、本番は text。マイグレーション側を本番（text）に合わせる。
--   - 本番の games は 15 件で、share_token はすべて NULL、一般公開（is_public）の試合も 0 件
--     （2026-12-13 確認）。どちらの型に寄せても本番のデータは壊れないが、本番を uuid に変えるには
--     本番で ALTER TABLE（テーブルの書き換え）が必要になる。text に寄せれば本番は何も変えずに済む
--   - アプリは crypto.randomUUID() の文字列を書き込み、文字列として読むだけなので、text で動作は変わらない
--   - uuid → text の変換は値を失わない（開発プロジェクトの既存の値はそのまま文字列になる）
--
-- 取り込まないもの（理由は docs/OPERATIONS.md 6.5）:
--   - game_substitutions のポリシー subs_select_public（未ログインで読める旧ポリシー。同種のポリシーは
--     20261005000002 / 20261005000003 で削除しており、マイグレーションに足すと開発側の保護が弱くなる）
--   - 関数 rls_auto_enable()（Supabase 側の機能が作ったイベントトリガ用の関数。本番でもイベントトリガが
--     無く、使われていない）
-- =====================================================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. team_favorites（他チームのお気に入り）
--    自分のお気に入りだけを読み書きできる。UPDATE はしない（ポリシーなし）。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, team_id)
);

-- インデックスと RLS は「まだ無い・まだ有効でないときだけ」実行する（本番では何も実行しない。
-- IF NOT EXISTS 付きの CREATE INDEX / ALTER TABLE は、対象が既にあってもテーブルのロックを取るため使わない）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'team_favorites' AND indexname = 'idx_team_favorites_user_id'
  ) THEN
    CREATE INDEX idx_team_favorites_user_id ON public.team_favorites (user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'team_favorites' AND indexname = 'idx_team_favorites_team_id'
  ) THEN
    CREATE INDEX idx_team_favorites_team_id ON public.team_favorites (team_id);
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.team_favorites'::regclass) THEN
    ALTER TABLE public.team_favorites ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_favorites' AND policyname = 'team_favorites_select'
  ) THEN
    CREATE POLICY "team_favorites_select" ON public.team_favorites
      FOR SELECT USING (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_favorites' AND policyname = 'team_favorites_insert'
  ) THEN
    CREATE POLICY "team_favorites_insert" ON public.team_favorites
      FOR INSERT WITH CHECK (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_favorites' AND policyname = 'team_favorites_delete'
  ) THEN
    CREATE POLICY "team_favorites_delete" ON public.team_favorites
      FOR DELETE USING (user_id = auth.uid());
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. team_members: スタッフ紹介の項目
-- ------------------------------------------------------------
DO $$
DECLARE
  v_column TEXT;
BEGIN
  FOREACH v_column IN ARRAY ARRAY['profile_photo_url', 'experience', 'motivation'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'team_members' AND column_name = v_column
    ) THEN
      EXECUTE format('ALTER TABLE public.team_members ADD COLUMN %I TEXT', v_column);
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 3. team_profiles: 公開ページ用の列（アプリは未使用。本番に合わせる）
-- ------------------------------------------------------------
DO $$
DECLARE
  v_column RECORD;
BEGIN
  FOR v_column IN
    SELECT * FROM (VALUES
      ('public_page_enabled', 'BOOLEAN NOT NULL DEFAULT false'),
      ('public_page_slug',    'TEXT'),
      ('show_player_stats',   'BOOLEAN NOT NULL DEFAULT true'),
      ('show_player_names',   'BOOLEAN NOT NULL DEFAULT true')
    ) AS v(name, definition)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'team_profiles' AND column_name = v_column.name
    ) THEN
      EXECUTE format('ALTER TABLE public.team_profiles ADD COLUMN %I %s', v_column.name, v_column.definition);
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_profiles'::regclass AND conname = 'team_profiles_public_page_slug_key'
  ) THEN
    ALTER TABLE public.team_profiles
      ADD CONSTRAINT team_profiles_public_page_slug_key UNIQUE (public_page_slug);
  END IF;
END $$;

-- ------------------------------------------------------------
-- 4. games.share_token: uuid → text（本番は text のため、本番では何も実行しない）と一意制約
-- ------------------------------------------------------------
DO $$
BEGIN
  IF (
    SELECT atttypid FROM pg_attribute
    WHERE attrelid = 'public.games'::regclass AND attname = 'share_token' AND NOT attisdropped
  ) = 'uuid'::regtype THEN
    ALTER TABLE public.games ALTER COLUMN share_token TYPE TEXT USING share_token::text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.games'::regclass AND conname = 'games_share_token_key'
  ) THEN
    ALTER TABLE public.games ADD CONSTRAINT games_share_token_key UNIQUE (share_token);
  END IF;
END $$;

-- ------------------------------------------------------------
-- 5. generate_share_token()（アプリは未使用。本番に合わせる）
--    本番の定義をそのまま使う。既にある場合は作り直さない（本番では何も実行しない）。
--    gen_random_bytes は pgcrypto（Supabase では extensions スキーマ。既定の search_path に含まれる）。
-- ------------------------------------------------------------
DO $do$
BEGIN
  IF to_regprocedure('public.generate_share_token()') IS NULL THEN
    CREATE FUNCTION public.generate_share_token()
    RETURNS text
    LANGUAGE sql
    AS $function$
  SELECT encode(gen_random_bytes(16), 'hex');
$function$;
  END IF;
END $do$;

-- ------------------------------------------------------------
-- 6. games の既定値を本番に合わせる（既に同じなら何も実行しない）
-- ------------------------------------------------------------
DO $$
DECLARE
  v_default TEXT;
BEGIN
  SELECT pg_get_expr(d.adbin, d.adrelid) INTO v_default
  FROM pg_attribute a
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attrelid = 'public.games'::regclass AND a.attname = 'is_home';
  IF v_default IS DISTINCT FROM 'true' THEN
    ALTER TABLE public.games ALTER COLUMN is_home SET DEFAULT true;
  END IF;

  SELECT pg_get_expr(d.adbin, d.adrelid) INTO v_default
  FROM pg_attribute a
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attrelid = 'public.games'::regclass AND a.attname = 'inning_scores';
  IF v_default IS DISTINCT FROM $v$'[]'::jsonb$v$ THEN
    ALTER TABLE public.games ALTER COLUMN inning_scores SET DEFAULT '[]'::jsonb;
  END IF;
END $$;

-- ------------------------------------------------------------
-- 7. game_play_by_play / game_substitutions のインデックスを本番の名前・列に合わせる
--    本番の名前のインデックスが既にあれば何も実行しない。
--    マイグレーション（20260502000005）の名前で作られている環境では、同じ列のものは名前を変え、
--    列が違うもの（idx_game_play_by_play_order）は本番の定義で作り直す。
-- ------------------------------------------------------------
DO $$
BEGIN
  -- game_play_by_play (game_id)
  IF to_regclass('public.idx_pbp_game') IS NULL THEN
    IF to_regclass('public.idx_game_play_by_play_game_id') IS NOT NULL THEN
      ALTER INDEX public.idx_game_play_by_play_game_id RENAME TO idx_pbp_game;
    ELSE
      CREATE INDEX idx_pbp_game ON public.game_play_by_play (game_id);
    END IF;
  END IF;

  -- game_play_by_play (game_id, inning, half, play_number)
  IF to_regclass('public.idx_pbp_game_inning') IS NULL THEN
    CREATE INDEX idx_pbp_game_inning ON public.game_play_by_play (game_id, inning, half, play_number);
  END IF;
  IF to_regclass('public.idx_game_play_by_play_order') IS NOT NULL THEN
    DROP INDEX public.idx_game_play_by_play_order;
  END IF;

  -- game_substitutions (game_id)
  IF to_regclass('public.idx_subs_game') IS NULL THEN
    IF to_regclass('public.idx_game_substitutions_game_id') IS NOT NULL THEN
      ALTER INDEX public.idx_game_substitutions_game_id RENAME TO idx_subs_game;
    ELSE
      CREATE INDEX idx_subs_game ON public.game_substitutions (game_id);
    END IF;
  END IF;
END $$;

COMMIT;
