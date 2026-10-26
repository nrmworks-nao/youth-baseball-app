-- =====================================================================================
-- ヘッダーの未読件数を Supabase Realtime で更新するための設定（2026-10-26、ADR-0113）
--
--   未読通知件数（notifications）と未読連絡件数（posts）を、60 秒ごとのポーリング
--   （2026-10-24 の edge_logs: HEAD notifications 223・HEAD posts 191）ではなく、変更があったときだけ取り直す。
--
--   1. notifications を publication supabase_realtime に追加する（postgres_changes で INSERT・UPDATE を受け取る）。
--      ブラウザは filter user_id=eq.{自分} で購読し、Realtime は購読者ごとに RLS（notifications_select_own:
--      user_id = auth.uid()）を確かめてから届けるため、他人の通知の変更は届かない。
--
--   2. posts は postgres_changes を使わない。DELETE は filter が効かず RLS も確かめられない（行が消えているため）ので、
--      postgres_changes で購読すると他チームの連絡の削除（主キー）まで届く。代わりに、posts の INSERT・DELETE の
--      トリガで private の Broadcast（トピック team-posts:{team_id}、イベント post_changed）を送る（realtime.send）。
--      送る内容は操作の種類（INSERT / DELETE）だけで、連絡の中身・ID は送らない。
--      受け取れるのは realtime.messages の SELECT ポリシーで、そのチームの在籍中のメンバーだけ
--      （他チームのトピックには参加できない）。利用者向けの INSERT ポリシーは作らない（利用者からは送れない）。
--
--   broadcast_team_post_change は SECURITY DEFINER にする（理由）:
--     トリガは連絡を書き込んだ利用者（authenticated）の権限で動く。realtime.send は SECURITY INVOKER で
--     realtime.messages に INSERT するため、INVOKER のままだと利用者向けの INSERT ポリシーが必要になり、
--     そのポリシーで利用者が Realtime 経由でも任意のメッセージを送れてしまう。関数の所有者（postgres。RLS を通らない）
--     の権限で送り、利用者には送らせない。search_path を固定し、EXECUTE は PUBLIC・anon・authenticated から外す
--     （トリガからの呼び出しには EXECUTE 権限は要らない）。
-- =====================================================================================

BEGIN;

-- 1. notifications を Realtime の publication に追加（追加済みなら何もしない）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END
$$;

-- 2. posts の追加・削除をチームの private トピックに送る
CREATE OR REPLACE FUNCTION public.broadcast_team_post_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_team_id := OLD.team_id;
  ELSE
    v_team_id := NEW.team_id;
  END IF;
  -- realtime.send は失敗しても例外にせず WARNING を出すだけなので、連絡の書き込みは失敗しない
  PERFORM realtime.send(
    jsonb_build_object('op', TG_OP),
    'post_changed',
    'team-posts:' || v_team_id::text,
    true
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_team_post_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS posts_broadcast_change ON public.posts;
CREATE TRIGGER posts_broadcast_change
  AFTER INSERT OR DELETE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.broadcast_team_post_change();

-- 3. team-posts:{team_id} の Broadcast を受け取れるのは、そのチームの在籍中のメンバーだけ
DROP POLICY IF EXISTS team_posts_broadcast_read_active_member ON realtime.messages;
CREATE POLICY team_posts_broadcast_read_active_member ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND EXISTS (
      SELECT 1 FROM public.team_members m
      WHERE m.user_id = (SELECT auth.uid())
        AND m.is_active = true
        AND 'team-posts:' || m.team_id::text = (SELECT realtime.topic())
    )
  );

COMMIT;
