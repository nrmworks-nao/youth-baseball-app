-- F-SCR-004: リアルタイムスコアブック入力テーブル
BEGIN;

-- game_play_by_play テーブル
CREATE TABLE IF NOT EXISTS game_play_by_play (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  game_id       UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id       UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  inning        INTEGER NOT NULL CHECK (inning >= 1 AND inning <= 20),
  inning_half   TEXT NOT NULL CHECK (inning_half IN ('top', 'bottom')),
  play_number   INTEGER NOT NULL,
  batter_id     UUID NOT NULL REFERENCES players(id),
  pitcher_id    UUID NOT NULL REFERENCES players(id),
  play_result   TEXT NOT NULL,
  balls_before  INTEGER NOT NULL DEFAULT 0 CHECK (balls_before >= 0 AND balls_before <= 3),
  strikes_before INTEGER NOT NULL DEFAULT 0 CHECK (strikes_before >= 0 AND strikes_before <= 2),
  outs_before   INTEGER NOT NULL DEFAULT 0 CHECK (outs_before >= 0 AND outs_before <= 2),
  runners_before JSONB NOT NULL DEFAULT '{"first":null,"second":null,"third":null}',
  runners_after  JSONB NOT NULL DEFAULT '{"first":null,"second":null,"third":null}',
  outs_after    INTEGER NOT NULL CHECK (outs_after >= 0 AND outs_after <= 3),
  score_team_after     INTEGER NOT NULL DEFAULT 0,
  score_opponent_after INTEGER NOT NULL DEFAULT 0,
  rbis          INTEGER NOT NULL DEFAULT 0,
  pitch_count   INTEGER NOT NULL DEFAULT 0,
  fielding_sequence TEXT,
  error_by      UUID REFERENCES players(id),
  notes         TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- game_substitutions テーブル
CREATE TABLE IF NOT EXISTS game_substitutions (
  id                  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  game_id             UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id             UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  inning              INTEGER NOT NULL,
  inning_half         TEXT NOT NULL CHECK (inning_half IN ('top', 'bottom')),
  substitution_type   TEXT NOT NULL CHECK (substitution_type IN ('pinch_hitter','pinch_runner','defensive','pitcher')),
  player_out_id       UUID NOT NULL REFERENCES players(id),
  player_in_id        UUID NOT NULL REFERENCES players(id),
  batting_order       INTEGER,
  position            TEXT,
  created_at          TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- games テーブルへのカラム追加（まだない場合）
ALTER TABLE games ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled'
  CHECK (status IN ('scheduled','in_progress','completed','cancelled'));
ALTER TABLE games ADD COLUMN IF NOT EXISTS total_innings INTEGER NOT NULL DEFAULT 7;
ALTER TABLE games ADD COLUMN IF NOT EXISTS is_home BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE games ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE games ADD COLUMN IF NOT EXISTS share_token UUID;

-- teams テーブルへのカラム追加（まだない場合）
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

-- 公開試合は anon も SELECT 可能
DROP POLICY IF EXISTS "pbp_select_public" ON game_play_by_play;
CREATE POLICY "pbp_select_public" ON game_play_by_play
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM games
      WHERE games.id = game_play_by_play.game_id
        AND games.is_public = true
    )
  );

-- チームメンバー（director/coach）のみ INSERT
DROP POLICY IF EXISTS "pbp_insert_team" ON game_play_by_play;
CREATE POLICY "pbp_insert_team" ON game_play_by_play
  FOR INSERT WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director','coach')
    )
  );

-- チームメンバー（director/coach）のみ DELETE
DROP POLICY IF EXISTS "pbp_delete_team" ON game_play_by_play;
CREATE POLICY "pbp_delete_team" ON game_play_by_play
  FOR DELETE USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director','coach')
    )
  );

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

-- チームメンバー（director/coach）のみ INSERT
DROP POLICY IF EXISTS "subs_insert_team" ON game_substitutions;
CREATE POLICY "subs_insert_team" ON game_substitutions
  FOR INSERT WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director','coach')
    )
  );

-- ==========================
-- games テーブルの RLS 追加
-- ==========================

-- 公開試合は anon も SELECT 可能（is_public=true かつ completed）
DROP POLICY IF EXISTS "games_select_public" ON games;
CREATE POLICY "games_select_public" ON games
  FOR SELECT USING (
    is_public = true AND status = 'completed'
  );

-- 速報（in_progress）も公開（is_public=true なら anon が見られる）
DROP POLICY IF EXISTS "games_select_public_live" ON games;
CREATE POLICY "games_select_public_live" ON games
  FOR SELECT USING (
    is_public = true AND status = 'in_progress'
  );

-- game_lineups の公開 SELECT ポリシー
DROP POLICY IF EXISTS "lineups_select_public" ON game_lineups;
CREATE POLICY "lineups_select_public" ON game_lineups
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM games
      WHERE games.id = game_lineups.game_id
        AND games.is_public = true
    )
  );

-- player_game_stats の公開 SELECT ポリシー
DROP POLICY IF EXISTS "stats_select_public" ON player_game_stats;
CREATE POLICY "stats_select_public" ON player_game_stats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM games
      WHERE games.id = player_game_stats.game_id
        AND games.is_public = true
    )
  );

-- players テーブルの公開 SELECT ポリシー
-- （公開試合に出場している選手のデータは anon が閲覧可能）
DROP POLICY IF EXISTS "players_select_public" ON players;
CREATE POLICY "players_select_public" ON players
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM game_lineups
      JOIN games ON games.id = game_lineups.game_id
      WHERE game_lineups.player_id = players.id
        AND games.is_public = true
    )
  );

-- teams テーブルの公開 SELECT ポリシー（公開ページ向け）
DROP POLICY IF EXISTS "teams_select_public" ON teams;
CREATE POLICY "teams_select_public" ON teams
  FOR SELECT USING (
    public_page_enabled = true
  );

-- ==========================
-- games_update WITH CHECK 追加（Critical C-1）
-- ==========================
-- 既存の games_update ポリシーを差し替えて WITH CHECK を追加

DO $$
BEGIN
  -- 既存 games_update を drop して再作成
  DROP POLICY IF EXISTS "games_update" ON games;
  CREATE POLICY "games_update" ON games
    FOR UPDATE
    USING (
      team_id IN (
        SELECT team_id FROM team_members
        WHERE user_id = auth.uid()
          AND is_active = true
          AND permission_group IN ('director','coach')
      )
    )
    WITH CHECK (
      team_id IN (
        SELECT team_id FROM team_members
        WHERE user_id = auth.uid()
          AND is_active = true
          AND permission_group IN ('director','coach')
      )
    );
END $$;

COMMIT;
