-- =====================================================================================
-- 予定詳細の取得を 1 回のリクエストにまとめる関数 get_event_detail（2026-10-15）
--
--   予定詳細（/calendar/[eventId]）を開くたびに events・event_attachments・event_attendances・
--   players（件数）・team_members・user_children を別々のリクエストで取得しており、
--   参加者リスト・出欠回答でも events・event_attendances・players・users を取り直していた。
--   これらを 1 つの関数で jsonb として返す（Supabase の Log Ingestion 削減）。
--
--   SECURITY INVOKER: 呼び出した人の権限で各テーブルを読むため、今と同じ RLS がそのまま効く
--   （見えない予定は NULL、見えない選手・ユーザーは null になる）。
--
--   集計（同じ選手の行の重複排除〔最新の回答を採用〕・区分の振り分け・父の人数）は今と同じ
--   TypeScript 側の関数で行い、この関数は集計に必要な行だけを返す:
--     event          予定本体（events の全列）。予定が見えなければ関数全体が NULL
--     attachments    添付画像（sort_order → created_at 順）
--     attendance     出欠関係。「練習なし」（day_off）は出欠を取らないため NULL
--                    （p_include_day_off_attendance = true のときは練習なしでも返す。参加者リスト・出欠回答用）
--       rows           出欠の全行（event_attendances の全列）＋ players（名前・背番号・学年・カード写真）
--                      ＋ users（表示名・写真）。並び順は以前の REST の取得（order 指定なし）と同じく指定しない
--       active_players 在籍中の選手（出欠の対象者・未回答の母数）
--       active_members 在籍中のメンバーの user_id・permission_group（監督・コーチ / 保護者の振り分けと母数）
--       relationships  選手以外で回答した人の続柄（user_children。父の人数・続柄バッジ用）
-- =====================================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_event_detail(
  p_event_id uuid,
  p_include_day_off_attendance boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ev AS (
    SELECT e.* FROM events e WHERE e.id = p_event_id
  ),
  -- 出欠を返す予定（練習なしは p_include_day_off_attendance のときだけ）
  att_event AS (
    SELECT ev.id, ev.team_id FROM ev
    WHERE p_include_day_off_attendance OR ev.event_type <> 'day_off'
  ),
  att AS (
    SELECT a.* FROM event_attendances a JOIN att_event t ON a.event_id = t.id
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM ev) THEN NULL ELSE jsonb_build_object(
    'event', (SELECT to_jsonb(ev) FROM ev),
    'attachments', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.sort_order, x.created_at)
      FROM event_attachments x
      WHERE x.event_id = p_event_id
    ), '[]'::jsonb),
    'attendance', CASE WHEN NOT EXISTS (SELECT 1 FROM att_event) THEN NULL ELSE jsonb_build_object(
      'rows', COALESCE((
        SELECT jsonb_agg(
          to_jsonb(a) || jsonb_build_object(
            'players', (
              SELECT jsonb_build_object(
                'name', p.name, 'number', p.number, 'grade', p.grade, 'card_photo_url', p.card_photo_url
              )
              FROM players p WHERE p.id = a.player_id
            ),
            'users', (
              SELECT jsonb_build_object('display_name', u.display_name, 'avatar_url', u.avatar_url)
              FROM users u WHERE u.id = a.user_id
            )
          )
        )
        FROM att a
      ), '[]'::jsonb),
      'active_players', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', p.id, 'name', p.name, 'number', p.number, 'grade', p.grade, 'card_photo_url', p.card_photo_url
          )
          ORDER BY p.number NULLS LAST, p.id
        )
        FROM players p JOIN att_event t ON p.team_id = t.team_id
        WHERE p.is_active = true
      ), '[]'::jsonb),
      'active_members', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('user_id', m.user_id, 'permission_group', m.permission_group))
        FROM team_members m JOIN att_event t ON m.team_id = t.team_id
        WHERE m.is_active = true
      ), '[]'::jsonb),
      'relationships', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('user_id', c.user_id, 'relationship', c.relationship))
        FROM user_children c JOIN att_event t ON c.team_id = t.team_id
        WHERE c.user_id IN (
          SELECT a.user_id FROM event_attendances a JOIN att_event t2 ON a.event_id = t2.id
          WHERE a.player_id IS NULL AND a.user_id IS NOT NULL
        )
      ), '[]'::jsonb)
    ) END
  ) END;
$$;

REVOKE ALL ON FUNCTION public.get_event_detail(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_event_detail(uuid, boolean) TO authenticated;

COMMIT;
