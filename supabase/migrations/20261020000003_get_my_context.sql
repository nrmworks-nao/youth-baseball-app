-- =====================================================================================
-- アプリ起動時の自分の情報を 1 回のリクエストにまとめる関数 get_my_context（2026-10-20）
--
--   アプリを開くたび（ページの開き直し・新しいタブ）に、自分の所属チーム（team_members + teams）・
--   自分のプロフィール（users）・自分の子供（user_children + players + teams の名前）を
--   別々のリクエストで取得していた（2026-10-19: 76 / 72 / 57 件）。これらを 1 つの関数で jsonb として返す
--   （Supabase の Log Ingestion 削減）。ブラウザ側は以前と同じ 30 分のキャッシュ（my-data.ts）に入れて使い回す。
--
--   SECURITY INVOKER: 呼び出した人の権限で各テーブルを読むため、今と同じ RLS がそのまま効く。
--   対象は auth.uid()（ログインしていなければ空）。返すものは以前の REST の取得と同じ:
--     user_id      auth.uid()（ブラウザがキャッシュのキーのユーザーと一致するか確かめる）
--     memberships  在籍中（is_active）の team_members の id・permission_group・is_admin ＋ teams（全列）
--     profile      users（全列）。行がなければ null
--     children     user_children（全列）＋ players（全列）＋ teams（name）。チームをまたいで全部
--   並び順は以前の REST の取得（order 指定なし）と同じく指定しない（所属が複数あるときの既定のチームを変えない）。
-- =====================================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_my_context()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'user_id', auth.uid(),
    'memberships', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'permission_group', m.permission_group,
          'is_admin', m.is_admin,
          'teams', (SELECT to_jsonb(t) FROM teams t WHERE t.id = m.team_id)
        )
      )
      FROM team_members m
      WHERE m.user_id = auth.uid() AND m.is_active = true
    ), '[]'::jsonb),
    'profile', (SELECT to_jsonb(u) FROM users u WHERE u.id = auth.uid()),
    'children', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(c) || jsonb_build_object(
          'players', (SELECT to_jsonb(p) FROM players p WHERE p.id = c.player_id),
          'teams', (SELECT jsonb_build_object('name', t.name) FROM teams t WHERE t.id = c.team_id)
        )
      )
      FROM user_children c
      WHERE c.user_id = auth.uid()
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_my_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_context() TO authenticated;

COMMIT;
