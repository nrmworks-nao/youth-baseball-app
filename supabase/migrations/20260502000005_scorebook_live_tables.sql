-- F-SCR-004: リアルタイムスコアブック入力テーブル
--
-- ※ 本ファイルのうち、後続マイグレーションで置換されたポリシー定義（書き込み系は 20260906000002、
--    公開 SELECT 系は 20260502000006）は削除し注記に置き換えてある。これにより本ファイルを単独で
--    再適用しても後続マイグレーションの是正（is_admin 追加・game_id ↔ team_id 検証・status 制限）が
--    巻き戻ることはない。本ファイルに残っている定義（テーブル・インデックス・pbp_select_team /
--    subs_select_team / games_select_public / games_select_public_live / teams_select_public）は最新定義。
BEGIN;

-- game_play_by_play テーブル
-- ※ 列名は本番（SQL Editor で手動作成）の実スキーマに合わせている（2026-09-06 に information_schema で確認）。
--    TypeScript 型 PlayByPlay（inning_half / play_result / rbis / outs_before 等）とは名前が異なり、
--    src/lib/supabase/queries/scorebook-live.ts の PlayByPlayRow ↔ PlayByPlay の双方向マッピングが唯一の整合点。
--    列を追加・変更する場合は本番・本ファイル・scorebook-live.ts の3か所を揃えること。
--    旧定義（inning_half / play_result 等）で作成済みの開発環境には列名の移行パスが無いため、作り直すこと。
CREATE TABLE IF NOT EXISTS game_play_by_play (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  game_id       UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id       UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  inning        INTEGER NOT NULL,
  half          TEXT NOT NULL CHECK (half IN ('top', 'bottom')),
  batter_id     UUID NOT NULL REFERENCES players(id),
  pitcher_id    UUID NOT NULL REFERENCES players(id),
  batting_order INTEGER NOT NULL,
  balls         INTEGER NOT NULL DEFAULT 0,
  strikes       INTEGER NOT NULL DEFAULT 0,
  pitch_count   INTEGER NOT NULL DEFAULT 0,
  pitch_sequence TEXT,
  result        TEXT NOT NULL,
  result_detail TEXT,
  bases_reached INTEGER DEFAULT 0,
  rbi           INTEGER NOT NULL DEFAULT 0,
  scored        BOOLEAN NOT NULL DEFAULT false,
  stolen_bases  INTEGER NOT NULL DEFAULT 0,
  caught_stealing BOOLEAN DEFAULT false,
  fielding_sequence TEXT,
  error_by      UUID REFERENCES players(id),
  outs_on_play  INTEGER NOT NULL DEFAULT 0,
  outs_after    INTEGER NOT NULL DEFAULT 0,
  runners_before JSONB,
  runners_after  JSONB,
  score_team_after     INTEGER,
  score_opponent_after INTEGER,
  play_number   INTEGER NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- game_substitutions テーブル
-- ※ 列名は本番の実スキーマに合わせている（half / sub_type / new_batting_order / new_position）。
--    TypeScript 型 Substitution（inning_half / substitution_type / batting_order / position）との対応は
--    scorebook-live.ts の SubstitutionRow ↔ Substitution マッピングを参照。
CREATE TABLE IF NOT EXISTS game_substitutions (
  id                UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  game_id           UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id           UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  inning            INTEGER NOT NULL,
  half              TEXT NOT NULL CHECK (half IN ('top', 'bottom')),
  player_out_id     UUID NOT NULL REFERENCES players(id),
  player_in_id      UUID NOT NULL REFERENCES players(id),
  sub_type          TEXT NOT NULL CHECK (sub_type IN ('pinch_hitter','pinch_runner','defensive','pitcher')),
  new_batting_order INTEGER,
  new_position      TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- games テーブルへのカラム追加（まだない場合）
ALTER TABLE games ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled'
  CHECK (status IN ('scheduled','in_progress','completed','cancelled'));
ALTER TABLE games ADD COLUMN IF NOT EXISTS total_innings INTEGER NOT NULL DEFAULT 7;
ALTER TABLE games ADD COLUMN IF NOT EXISTS is_home BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE games ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE games ADD COLUMN IF NOT EXISTS share_token UUID;

-- teams テーブルへのカラム追加（まだない場合）
-- ※ show_player_names / show_player_stats の既定値は 20261004000005 で false に変更している
ALTER TABLE teams ADD COLUMN IF NOT EXISTS public_page_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS show_player_names BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS show_player_stats BOOLEAN NOT NULL DEFAULT true;

-- インデックス
CREATE INDEX IF NOT EXISTS idx_game_play_by_play_game_id ON game_play_by_play(game_id);
CREATE INDEX IF NOT EXISTS idx_game_play_by_play_order ON game_play_by_play(game_id, inning, play_number);
CREATE INDEX IF NOT EXISTS idx_game_substitutions_game_id ON game_substitutions(game_id);

-- RLS 有効化
ALTER TABLE game_play_by_play ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_substitutions ENABLE ROW LEVEL SECURITY;

-- =====================
-- game_play_by_play RLS
-- =====================

-- チームメンバーのみ SELECT（認証済み）
DROP POLICY IF EXISTS "pbp_select_team" ON game_play_by_play;
CREATE POLICY "pbp_select_team" ON game_play_by_play
  FOR SELECT USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_active = true
    )
  );

-- ※ 公開 SELECT ポリシー（pbp_select_public）の最新定義は 20260502000006_fix_public_rls_status_check.sql
--    （games.status IN ('in_progress', 'completed') の制限あり）。本ファイルの旧定義（is_public のみ）は削除済み。

-- ※ 書き込みポリシー（pbp_insert_team / pbp_delete_team）の最新定義は
--    20260906000002_fix_pbp_write_policies_admin.sql（is_admin 追加・game_id ↔ team_id の整合性検証・
--    TO authenticated）。本ファイルの旧定義（director / coach のみ）は削除済みで、本ファイルを単独で
--    再適用しても書き込みポリシーは変わらない（新規環境では 20260906000002 で作成される）。

-- ========================
-- game_substitutions RLS
-- ========================

-- チームメンバーのみ SELECT
DROP POLICY IF EXISTS "subs_select_team" ON game_substitutions;
CREATE POLICY "subs_select_team" ON game_substitutions
  FOR SELECT USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_active = true
    )
  );

-- ※ 書き込みポリシー（subs_insert_team）の最新定義は 20260906000002_fix_pbp_write_policies_admin.sql
--    （is_admin 追加・game_id ↔ team_id の整合性検証・TO authenticated）。本ファイルの旧定義
--    （director / coach のみ）は削除済み。

-- ==========================
-- games テーブルの RLS 追加
-- ==========================

-- 公開試合は anon も SELECT 可能（is_public=true かつ completed）
-- ※ 20261005000003 で削除している（公開ページの試合は公開 API が service role で取得する）
DROP POLICY IF EXISTS "games_select_public" ON games;
CREATE POLICY "games_select_public" ON games
  FOR SELECT USING (
    is_public = true AND status = 'completed'
  );

-- 速報（in_progress）も公開（is_public=true なら anon が見られる）
-- ※ 20261005000003 で削除している（公開ページの試合は公開 API が service role で取得する）
DROP POLICY IF EXISTS "games_select_public_live" ON games;
CREATE POLICY "games_select_public_live" ON games
  FOR SELECT USING (
    is_public = true AND status = 'in_progress'
  );

-- ※ game_lineups / player_game_stats / players の公開 SELECT ポリシー（lineups_select_public /
--    stats_select_public / players_select_public）の最新定義は 20260502000006_fix_public_rls_status_check.sql
--    （games.status IN ('in_progress', 'completed') の制限あり。試合予定の段階で選手情報が anon に
--    露出しないようにする）。本ファイルの旧定義（is_public のみ）は削除済み。

-- teams テーブルの公開 SELECT ポリシー（公開ページ向け）
-- ※ 20261004000005 で削除している（チームの公開設定は公開 API がサーバー側で取得する）
DROP POLICY IF EXISTS "teams_select_public" ON teams;
CREATE POLICY "teams_select_public" ON teams
  FOR SELECT USING (
    public_page_enabled = true
  );

-- ==========================
-- games_update WITH CHECK 追加（Critical C-1）
-- ==========================
-- ※ ここにあった games_update の再作成（WITH CHECK 追加）は、20260403000001 で追加した is_admin 枝を
--    落としていたため削除した。games_update / games_insert の最新定義は
--    20260906000002_fix_pbp_write_policies_admin.sql（is_active + (director / coach OR is_admin)、
--    USING / WITH CHECK 明示、TO authenticated）。本ファイルを単独で再適用しても games の
--    書き込みポリシーは変わらない。

COMMIT;
