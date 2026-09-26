-- 退団済みメンバーが同じチームの招待リンクから再参加できるようにする。
--
-- 背景:
--   team_members には UNIQUE (team_id, user_id) があり、退会（/api/teams/leave・deactivateMember）は行を消さず
--   is_active = false・left_at 設定の論理削除にしている。/api/teams/join は常に INSERT していたため、
--   退団済みの人が同じチームの招待リンクから参加し直すと一意制約違反（23505）で 500 になっていた。
--   また 20260830000002 の left_at 正規化トリガは「退団済み → 承認待ち」（is_active = false のまま left_at を NULL に戻す）を
--   偽装防止のため禁止しているため、承認制チーム（require_approval）では既存行を承認待ちに戻す手段がなかった。
--
-- 方針:
--   1. left_at 正規化トリガに「service_role（サーバー API）による非在籍行どうしの遷移」の枝を追加し、
--      left_at を明示的に解除・設定できるようにする。
--      - 再参加（退団済み → 承認待ち）: left_at を NULL に戻す
--      - 再参加処理の途中失敗時の巻き戻しと、再参加の申請の拒否（承認待ち → 退団済み）: 元の left_at を書き戻す
--      authenticated（管理職のクライアント直接更新）には従来どおり (c)(d) の制約が掛かるため、
--      「在籍者を承認待ちに偽装して拒否 API の物理削除を向ける」経路は開かない。
--      service_role はそもそも RLS をバイパスし行の削除もできる信頼済みのサーバー経路であり、権限の拡大にはならない。
--      判定は current_user で行う（PostgREST は JWT の role で SET ROLE するため、SECURITY INVOKER の
--      トリガ関数内の current_user は service_role になる）。
--   2. 再参加用の関数 rejoin_team_member(team_id, user_id, is_active) を追加する（service_role 専用）。
--      退団済み（is_active = false かつ left_at IS NOT NULL）の行だけを条件付き UPDATE で再利用し、
--      以前のロール・管理者権限・役職由来の情報をリセットして新規参加と同じ状態にする。
--      - joined_at / created_at を DB の now() に更新する。承認 API（approve）・拒否 API（reject）は
--        team_members.created_at を「申請日時」とみなし、それ以降に作成された未承認選手だけを有効化・削除する。
--        created_at が初回入会時のままだと、退団中に非在籍になった子（選手）まで承認で再有効化されたり、
--        拒否で物理削除の候補になったりする。アプリサーバーの時刻を使うと DB 時刻とのずれで
--        直後に INSERT される選手の created_at を上回り得るため、DB 側の now() で設定する。
--      - SECURITY INVOKER のため関数内の UPDATE は service_role として実行され、1. のトリガの枝に入る。
--      - 条件に left_at IS NOT NULL を含めるため、同時実行や状態の変化（別リクエストが先に再参加した等）では
--        0 行となり、呼び出し側は 409 を返す。
--   3. previous_left_at 列を追加し、再参加で解除する前の退団日時を保存する。
--      再参加の申請が拒否されたとき、拒否 API（/api/teams/members/reject）は行を物理削除せず、
--      この値を left_at に書き戻して退団済みの状態に戻す（退団の記録を失わないため。
--      新規の申請の拒否は従来どおり行を物理削除する）。承認待ちの行で previous_left_at が
--      NULL でなければ再参加の申請、NULL なら新規の申請と判定できる。
--      承認待ちの行でのみ意味を持つ（承認後・再退団後の値は参照しない。次の再参加で上書きされる）。
--
-- 適用手順（本番）: Supabase SQL Editor / apply_migration で本ファイルをそのまま実行する（冪等）。
--   20260830000002 の後に適用すること。アプリの /api/teams/join は本関数を呼ぶため、push より先に適用する。

-- ============================================================
-- 0. 再参加前の退団日時
-- ============================================================
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS previous_left_at TIMESTAMPTZ;

COMMENT ON COLUMN team_members.previous_left_at IS
  '再参加（rejoin_team_member）で解除する前の退団日時。承認待ちの行で NULL 以外なら再参加の申請。拒否時はこの値を left_at に書き戻して退団済みに戻す';

-- ============================================================
-- 1. left_at 正規化トリガ（service_role の枝を追加）
-- ============================================================
CREATE OR REPLACE FUNCTION public.team_members_normalize_left_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.is_active = true THEN
    NEW.left_at := NULL;                          -- 在籍中は常に NULL（承認・再入団）
  ELSIF OLD.is_active = true THEN
    NEW.left_at := LEAST(COALESCE(NEW.left_at, now()), now());  -- 退会（承認済み → 退団済み）。クライアント時刻は未来にしない
  ELSIF current_user = 'service_role' THEN
    -- サーバー API（/api/teams/join の再参加とその失敗時の巻き戻し、/api/teams/members/reject の
    -- 再参加の申請の拒否）のみ、非在籍行どうしの遷移で
    -- left_at を明示的に解除・設定できる。未来時刻にはしない
    IF NEW.left_at IS NOT NULL THEN
      NEW.left_at := LEAST(NEW.left_at, now());
    END IF;
  ELSIF OLD.left_at IS NOT NULL THEN
    NEW.left_at := OLD.left_at;                   -- 退団済み → 承認待ちへは戻せない（偽装防止）
  ELSE
    NEW.left_at := NULL;                          -- 承認待ち行に left_at は付けない（承認も拒否もできない塩漬け防止）
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON COLUMN team_members.left_at IS
  '退団日時。トリガで正規化: is_active = true の行は常に NULL、true → false の遷移で自動設定、退団済み行の値は NULL に戻せない（service_role による再参加・その巻き戻しを除く）。NULL かつ is_active = false は承認待ち';

-- ============================================================
-- 2. 退団済みメンバーの再参加（service_role 専用）
-- ============================================================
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
  '退団済み（is_active = false かつ left_at あり）の team_members 行を再参加用にリセットする（/api/teams/join 専用、service_role のみ）。対象がなければ 0 行';

REVOKE ALL ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) FROM public;
REVOKE EXECUTE ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rejoin_team_member(uuid, uuid, boolean) TO service_role;
