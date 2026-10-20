-- =====================================================================================
-- カレンダー画面の取得を 1 回のリクエストにまとめる関数 get_calendar_data（2026-10-20）
--
--   カレンダー（/calendar）を開くたびに、予定一覧（events。全列・開始順）・参加人数の元になる
--   「参加」の出欠（event_attendances）・父の人数を数えるための続柄（user_children）を別々のリクエストで
--   取得していた（2026-10-19: events 64・user_children 67 件）。これらを 1 つの関数で jsonb として返す
--   （Supabase の Log Ingestion 削減）。
--
--   SECURITY INVOKER: 呼び出した人の権限で各テーブルを読むため、今と同じ RLS がそのまま効く。
--
--   集計（繰り返し予定の展開・同じ選手は 1 人として数える参加人数・父の人数・表示フィルタ）は今と同じ
--   TypeScript 側の関数（calendar-attendance.ts / event-attendance-summary.ts / recurrence.ts）で行い、
--   この関数は集計に必要な行だけを返す:
--     events            events（全列。start_at の昇順）
--     attendances       上の予定の出欠のうち status が p_attending_statuses（「参加」の表記。TypeScript の
--                       ATTENDING_DB_STATUSES を渡す）の行の event_id・player_id・user_id・status
--                       （並び順は以前の REST の取得と同じく指定しない）
--     father_user_ids   「参加」と回答した保護者（player_id なし・user_id あり）のうち、このチームの
--                       user_children.relationship = '父' の行を持つ人の user_id
-- =====================================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_calendar_data(
  p_team_id uuid,
  p_attending_statuses text[]
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ev AS (
    SELECT e.* FROM events e WHERE e.team_id = p_team_id
  ),
  att AS (
    SELECT a.event_id, a.player_id, a.user_id, a.status
    FROM event_attendances a
    WHERE a.event_id IN (SELECT ev.id FROM ev)
      AND a.status = ANY (p_attending_statuses)
  )
  SELECT jsonb_build_object(
    'events', COALESCE((SELECT jsonb_agg(to_jsonb(ev) ORDER BY ev.start_at) FROM ev), '[]'::jsonb),
    'attendances', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'event_id', att.event_id, 'player_id', att.player_id, 'user_id', att.user_id, 'status', att.status
      ))
      FROM att
    ), '[]'::jsonb),
    'father_user_ids', COALESCE((
      SELECT jsonb_agg(DISTINCT c.user_id)
      FROM user_children c
      WHERE c.team_id = p_team_id
        AND c.relationship = '父'
        AND c.user_id IN (SELECT att.user_id FROM att WHERE att.player_id IS NULL AND att.user_id IS NOT NULL)
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_calendar_data(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_calendar_data(uuid, text[]) TO authenticated;

COMMIT;
