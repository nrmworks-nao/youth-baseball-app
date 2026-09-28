-- 退団者の再参加（rejoin_team_member）で、チーム管理者の個別付与（is_admin_manual）を引き継がない。
--
-- 背景:
--   20260928000001 で is_admin を「is_active AND (役員 OR is_admin_manual)」に自動計算する BEFORE トリガ
--   （sync_is_admin_team_members）を追加した。同マイグレーションは退団済み行の is_admin_manual を保持し、
--   「再入団時に復帰」する方針としていた。
--   一方 rejoin_team_member（20260926000001）は再参加時に「以前のロール・管理者権限・役職由来の情報をリセットし、
--   新規参加と同じ状態にする」ことを意図し、is_admin = false を書いている。しかし退団済み行は既に is_admin = false
--   （is_active = false のため）であり、トリガの互換の読み替え（is_admin_manual を触らずに is_admin が変わった
--   場合だけ is_admin_manual に反映する）が働かない。その結果 is_admin_manual = true が残り、
--   承認不要のチームでは再参加した時点で、承認制のチームでは承認した時点で、チーム管理者に戻ってしまう。
--
-- 方針（決定: 以前の管理者権限は引き継がない）:
--   - 再参加の経路では 20260928000001 の「is_admin_manual は保持し、再入団時に復帰」を採らない。
--     再参加は招待リンクからの本人操作であり、チームの現在のチーム管理者の判断を経ずに管理者権限
--     （メンバー管理・チーム設定・会計など）が戻るのは権限昇格になるため。
--     ロール（permission_group = 'parent' に戻す）と同じく、新規参加と同じ状態から始め、
--     必要なら現在のチーム管理者が改めて「管理者設定」で付与する。
--   - rejoin_team_member の SET に is_admin_manual = false を追加する。それ以外は 20260926000001 と同じ。
--     is_admin = false は従来どおり残す（最終値はトリガが is_active と役員・is_admin_manual から再計算する）。
--   - 再参加処理の途中失敗時の巻き戻し（/api/teams/join の restoreRetiredMembership）は、再参加前に取得した
--     is_admin_manual を明示的に書き戻す（退団済みの状態を再参加前と同一に戻すため）。
--   - 退団済み行の is_admin_manual を false にする既存データの UPDATE は行わない。
--     退団済み行は is_active = false のため is_admin は常に false で、アプリ上で在籍に戻る経路は本関数（再参加）のみであり、
--     本関数が is_admin_manual を false にするため、残っている値が権限に影響することはない。
--     （クライアントからの直接 UPDATE で退団済み行を在籍に戻せるのは team_members_update_site_admin を持つ
--     チーム管理者だけで、その者は is_admin_manual 自体を付与できるため権限昇格にはならない。
--     team_members_update_admin_vp の枝は WITH CHECK の is_admin = false により、トリガで is_admin が true に
--     再計算される更新を拒否する）
--
-- 適用手順（本番）: Supabase SQL Editor / apply_migration で本ファイルをそのまま実行する（冪等）。
--   20260926000001・20260928000001 の後に適用すること。

CREATE OR REPLACE FUNCTION public.rejoin_team_member(
  p_team_id uuid,
  p_user_id uuid,
  p_is_active boolean
)
RETURNS SETOF team_members
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RETURN QUERY
  UPDATE team_members
  SET is_active = p_is_active,
      previous_left_at = left_at,
      left_at = NULL,
      permission_group = 'parent',
      is_admin = false,
      is_admin_manual = false,
      display_title = NULL,
      experience = NULL,
      motivation = NULL,
      joined_at = now(),
      created_at = now()
  WHERE team_id = p_team_id
    AND user_id = p_user_id
    AND is_active = false
    AND left_at IS NOT NULL
  RETURNING *;
END;
$$;

COMMENT ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) IS
  '退団済み（is_active = false かつ left_at あり）の team_members 行を再参加用にリセットする（/api/teams/join 専用、service_role のみ）。ロール・チーム管理者の個別付与（is_admin_manual）は引き継がない。対象がなければ 0 行';

REVOKE ALL ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) FROM public;
REVOKE EXECUTE ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) TO service_role;
