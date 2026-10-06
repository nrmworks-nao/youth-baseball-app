-- 選手ごとの「取り組み中の課題」（cleared_at が空）の件数だけを返す。
-- 課題の中身（content など）は返さないので、player_tasks の RLS は変えずに、
-- 在籍中のメンバー全員がメンバー画面で件数を見られるようにする。
-- 呼び出した人がそのチームの在籍中メンバーでなければ0行を返す。

BEGIN;

CREATE OR REPLACE FUNCTION public.get_open_player_task_counts(p_team_id uuid)
RETURNS TABLE (player_id uuid, open_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.player_id, count(*)::integer AS open_count
  FROM player_tasks t
  WHERE t.team_id = p_team_id
    AND t.cleared_at IS NULL
    AND EXISTS (
      SELECT 1 FROM team_members m
      WHERE m.team_id = p_team_id
        AND m.user_id = auth.uid()
        AND m.is_active = true
    )
  GROUP BY t.player_id;
$$;

REVOKE ALL ON FUNCTION public.get_open_player_task_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_open_player_task_counts(uuid) TO authenticated;

COMMIT;
