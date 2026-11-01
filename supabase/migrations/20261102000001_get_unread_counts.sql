-- =====================================================================================
-- ヘッダーの未読件数（通知・連絡）を 1 回のリクエストで返す関数 get_unread_counts（2026-11-02、ADR-0113 の改訂）
--
--   未読通知件数（HEAD notifications）と未読連絡件数（HEAD posts）を別々に取得していたものを 1 つにまとめる。
--   Realtime による取り直し（20261026000001）はやめ、表示中のタブだけ 60 秒ごと・ページの読み込み・
--   アプリに戻ったとき・既読にした直後に、この関数を 1 回呼ぶ（Realtime のテナントの起動・停止で
--   Supabase のログが増えたため。ADR-0113）。
--
--   SECURITY INVOKER: 呼び出した人の権限で読むため、今と同じ RLS がそのまま効く。対象は auth.uid()。
--   数え方は以前の 2 つの HEAD と同じ:
--     notifications  自分（user_id = auth.uid()）の is_read = false の通知（チームを問わない）
--     posts          p_team_id の連絡のうち、自分の post_read_status がないもの
--                    （以前の「post_read_status を自分の行に絞って左結合し、結合先がないもの」と同じ）。
--                    p_team_id が NULL なら 0
--   他人の通知・他チームの連絡は RLS（notifications_select_own・posts_select_team_member）で数えられない。
-- =====================================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_unread_counts(p_team_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'notifications', (
      SELECT count(*)
      FROM notifications n
      WHERE n.user_id = auth.uid() AND n.is_read = false
    ),
    'posts', (
      SELECT count(*)
      FROM posts p
      WHERE p.team_id = p_team_id
        AND NOT EXISTS (
          SELECT 1 FROM post_read_status r
          WHERE r.post_id = p.id AND r.user_id = auth.uid()
        )
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_unread_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unread_counts(uuid) TO authenticated;

COMMIT;
