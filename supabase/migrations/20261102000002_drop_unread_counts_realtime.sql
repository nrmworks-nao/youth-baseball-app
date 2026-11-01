-- =====================================================================================
-- 未読件数の Realtime 化（20261026000001）で追加したものを削除する（2026-11-02、ADR-0113 の改訂）
--
--   未読件数は get_unread_counts（20261102000001）のポーリングに戻したため、Realtime 用の設定を外す。
--   旧デプロイのブラウザが購読している間は外さない（新しいコードのデプロイ後、Realtime の接続が
--   止まったことを確かめてから本番に適用する）。
--
--   1. posts のトリガ posts_broadcast_change とトリガ関数 broadcast_team_post_change
--   2. realtime.messages の SELECT ポリシー team_posts_broadcast_read_active_member
--   3. publication supabase_realtime から notifications を外す（20261026000001 の前は publication は空だった）
--
--   notifications・posts・post_read_status の RLS は Realtime 化の前から必要なものなので変更しない。
--   realtime.messages のパーティションは Realtime が管理するため触らない。
-- =====================================================================================

BEGIN;

-- 1. 連絡の追加・削除の Broadcast
DROP TRIGGER IF EXISTS posts_broadcast_change ON public.posts;
DROP FUNCTION IF EXISTS public.broadcast_team_post_change();

-- 2. team-posts:{team_id} の Broadcast を受け取るためのポリシー
DROP POLICY IF EXISTS team_posts_broadcast_read_active_member ON realtime.messages;

-- 3. notifications を Realtime の publication から外す（入っていなければ何もしない）
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.notifications;
  END IF;
END
$$;

COMMIT;
