-- =====================================================================================
-- get_home_summary の進行中の試合に tiebreak_mode を追加（2026-11-01）
--
--   ホーム画面のライブスコアボードは、ライブ入力の再開時と同じ状態復元（rebuildStateFromPlays）を通す。
--   延長回のタイブレークの走者を復元するため、20261101000001 で追加した games.tiebreak_mode を
--   in_progress_games の各試合に含めて返す。それ以外は 20261020000001 と同じ
--   （SECURITY INVOKER のため、呼び出した人の権限で RLS がそのまま効く）。
-- =====================================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_home_summary(
  p_team_id uuid,
  p_today_start timestamptz,
  p_post_limit integer DEFAULT 3,
  p_event_limit integer DEFAULT 3,
  p_game_limit integer DEFAULT 3,
  p_goal_limit integer DEFAULT 3
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'latest_posts', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', p.id, 'title', p.title, 'priority', p.priority, 'category', p.category,
          'created_at', p.created_at, 'author_id', p.author_id,
          'author', (
            SELECT jsonb_build_object('display_name', u.display_name, 'avatar_url', u.avatar_url)
            FROM users u WHERE u.id = p.author_id
          )
        )
        ORDER BY p.created_at DESC
      )
      FROM (
        SELECT * FROM posts
        WHERE team_id = p_team_id
        ORDER BY created_at DESC
        LIMIT p_post_limit
      ) p
    ), '[]'::jsonb),

    'upcoming_events', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', e.id, 'title', e.title, 'event_type', e.event_type, 'start_at', e.start_at,
          'end_at', e.end_at, 'is_all_day', e.is_all_day, 'location', e.location,
          'location_map_url', e.location_map_url, 'meeting_time', e.meeting_time,
          'meeting_place', e.meeting_place, 'meeting_place_map_url', e.meeting_place_map_url
        )
        ORDER BY e.start_at
      )
      FROM (
        SELECT * FROM events
        WHERE team_id = p_team_id AND start_at >= p_today_start
        ORDER BY start_at
        LIMIT p_event_limit
      ) e
    ), '[]'::jsonb),

    'in_progress_games', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', g.id, 'opponent_name', g.opponent_name, 'game_date', g.game_date,
          'start_time', g.start_time, 'game_type', g.game_type, 'status', g.status,
          'result', g.result, 'score_team', g.score_team, 'score_opponent', g.score_opponent,
          'is_home', g.is_home, 'team_id', g.team_id, 'total_innings', g.total_innings,
          'live_inning', g.live_inning, 'live_half', g.live_half, 'live_balls', g.live_balls,
          'live_strikes', g.live_strikes, 'inning_scores', g.inning_scores,
          'tiebreak_mode', g.tiebreak_mode,
          'lineups', COALESCE((
            SELECT jsonb_agg(
              to_jsonb(l) || jsonb_build_object(
                'players', (
                  SELECT jsonb_build_object('id', pl.id, 'name', pl.name, 'number', pl.number, 'position', pl.position)
                  FROM players pl WHERE pl.id = l.player_id
                )
              )
              ORDER BY l.batting_order
            )
            FROM game_lineups l WHERE l.game_id = g.id
          ), '[]'::jsonb),
          'plays', COALESCE((
            SELECT jsonb_agg(
              to_jsonb(pbp) || jsonb_build_object(
                'batter', (
                  SELECT jsonb_build_object('id', pl.id, 'name', pl.name, 'number', pl.number)
                  FROM players pl WHERE pl.id = pbp.batter_id
                ),
                'pitcher', (
                  SELECT jsonb_build_object('id', pl.id, 'name', pl.name, 'number', pl.number)
                  FROM players pl WHERE pl.id = pbp.pitcher_id
                )
              )
              ORDER BY pbp.inning, pbp.play_number
            )
            FROM game_play_by_play pbp WHERE pbp.game_id = g.id
          ), '[]'::jsonb),
          'subs', COALESCE((
            SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at, s.id)
            FROM game_substitutions s WHERE s.game_id = g.id
          ), '[]'::jsonb)
        )
        ORDER BY g.game_date DESC, g.start_time DESC NULLS LAST, g.created_at DESC
      )
      FROM games g
      WHERE g.team_id = p_team_id AND g.status = 'in_progress'
    ), '[]'::jsonb),

    'recent_games', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', g.id, 'opponent_name', g.opponent_name, 'game_date', g.game_date,
          'start_time', g.start_time, 'game_type', g.game_type, 'status', g.status,
          'result', g.result, 'score_team', g.score_team, 'score_opponent', g.score_opponent,
          'is_home', g.is_home
        )
        ORDER BY g.game_date DESC, g.start_time DESC NULLS LAST, g.created_at DESC
      )
      FROM (
        SELECT * FROM games
        WHERE team_id = p_team_id AND status = 'completed'
        ORDER BY game_date DESC, start_time DESC NULLS LAST, created_at DESC
        LIMIT p_game_limit
      ) g
    ), '[]'::jsonb),

    'pinned_products', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(pin) || jsonb_build_object(
          'shop_products', to_jsonb(sp) || jsonb_build_object(
            'shop_categories', (
              SELECT jsonb_build_object('name', c.name) FROM shop_categories c WHERE c.id = sp.category_id
            ),
            'shop_product_images', COALESCE((
              SELECT jsonb_agg(jsonb_build_object('image_url', i.image_url, 'sort_order', i.sort_order))
              FROM shop_product_images i WHERE i.product_id = sp.id
            ), '[]'::jsonb),
            'shop_product_links', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', k.id, 'store_name', k.store_name, 'url', k.url, 'price', k.price, 'sort_order', k.sort_order
              ))
              FROM shop_product_links k WHERE k.product_id = sp.id
            ), '[]'::jsonb)
          ),
          'users', (
            SELECT jsonb_build_object('display_name', u.display_name) FROM users u WHERE u.id = pin.pinned_by
          )
        )
        ORDER BY pin.sort_order
      )
      FROM team_pinned_products pin
      JOIN shop_products sp ON sp.id = pin.product_id AND sp.is_active = true
      WHERE pin.team_id = p_team_id
    ), '[]'::jsonb),

    'team_challenges', COALESCE((
      SELECT jsonb_agg(to_jsonb(tc) ORDER BY tc.start_date DESC)
      FROM team_challenges tc
      WHERE tc.team_id = p_team_id
    ), '[]'::jsonb),

    'my_child_goals', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(pg) || jsonb_build_object(
          'player', (
            SELECT jsonb_build_object('id', pl.id, 'name', pl.name, 'number', pl.number)
            FROM players pl WHERE pl.id = pg.player_id
          )
        )
        ORDER BY pg.created_at DESC
      )
      FROM (
        SELECT * FROM player_goals
        WHERE status = 'active'
          AND player_id IN (
            SELECT uc.player_id FROM user_children uc
            WHERE uc.user_id = auth.uid() AND uc.team_id = p_team_id
          )
        ORDER BY created_at DESC
        LIMIT p_goal_limit
      ) pg
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_home_summary(uuid, timestamptz, integer, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_home_summary(uuid, timestamptz, integer, integer, integer, integer) TO authenticated;

COMMIT;
