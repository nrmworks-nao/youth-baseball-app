-- =====================================================================================
-- avatars の共有署名URLの保存先を「パスごとに 1 行」にする avatar_signed_urls と、
-- 照会関数 get_avatar_signed_urls（2026-10-25、ADR-0111）
--
--   20261020000002 の shared_signed_urls は「パス＋?t=」ごとの行だったため、写真を差し替えるたびに行が増え、
--   /api/storage/avatar-urls は署名し直すたびに保存（upsert）と古い行の削除（DELETE）の 2 回を投げていた
--   （2026-10-24 の edge_logs: DELETE 16・POST 16）。
--   パス（バケット内のパス）を主キーにし、?t= は版（version）として持つ。差し替え後は新しい版で同じ行を
--   上書きするので、行は増えず削除も要らない（保存は 1 回の upsert）。
--
--   avatar_signed_urls
--     path        avatars バケット内のパス（{teamId}/{ファイル名}。署名する対象）
--     version     保存済み URL の ?t= の値（なければ空文字）。登録時刻のミリ秒で、大きいほど新しい写真
--     signed_url  署名URL。NULL = ファイルがない（サムネイル未作成など。短い期間だけ覚える）
--     expires_at  この行を使ってよい期限（署名URLの有効期限、ファイルがない行は覚えておく期限）
--     updated_at  最後に署名し直した時刻
--   RLS を有効にし、anon / authenticated には常に false のポリシーだけを付け、テーブルの権限も外す
--   （利用者は読み書きできない）。読み書きは API Route の service_role だけ（service_role は RLS を通らない）。
--
--   get_avatar_signed_urls(p_user_id, p_paths)
--     API が本人確認（getClaims。検証済みトークンの sub だけを渡す）のあとに 1 回呼ぶ。
--     認可も関数の中で行い、avatars の storage の SELECT ポリシー「avatars: team members can read」と
--     同じ条件（パスの先頭がチーム ID で、そのチームの在籍中〔is_active〕のメンバー）を満たすパスの行だけを返す
--     （満たさないパスは行ごと返さない）。保存済みの行がなければ has_entry = false。
--     SECURITY INVOKER（SECURITY DEFINER は使わない）。service_role だけが実行できる（anon・authenticated は不可）。
--
--   旧テーブル shared_signed_urls と旧関数 get_shared_avatar_urls は、新しいコードのデプロイ後に
--   20261025000002 で削除する（先に消すと、デプロイ前のコードが写真を読み込めなくなるため）。
-- =====================================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.avatar_signed_urls (
  path text PRIMARY KEY,
  version text NOT NULL DEFAULT '',
  signed_url text,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.avatar_signed_urls ENABLE ROW LEVEL SECURITY;
-- 利用者（anon / authenticated）は読み書きできないことを明示するポリシー（常に false）
DROP POLICY IF EXISTS avatar_signed_urls_no_user_access ON public.avatar_signed_urls;
CREATE POLICY avatar_signed_urls_no_user_access ON public.avatar_signed_urls
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);
REVOKE ALL ON TABLE public.avatar_signed_urls FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.avatar_signed_urls TO service_role;

COMMENT ON TABLE public.avatar_signed_urls IS
  'avatars の署名URLを全員で共有するための保存先（パスごとに 1 行）。読み書きは /api/storage/avatar-urls の service_role のみ（RLS 有効。anon / authenticated は常に false のポリシーのみ）';

CREATE OR REPLACE FUNCTION public.get_avatar_signed_urls(
  p_user_id uuid,
  p_paths text[]
)
RETURNS TABLE (
  path text,
  version text,
  signed_url text,
  expires_at timestamptz,
  has_entry boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    k.p,
    s.version,
    s.signed_url,
    s.expires_at,
    s.path IS NOT NULL
  FROM unnest(p_paths) AS k(p)
  LEFT JOIN avatar_signed_urls s ON s.path = k.p
  -- avatars の storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）。
  -- パスの先頭が UUID でなくてもエラーにしないよう、文字列で比べる
  WHERE EXISTS (
    SELECT 1 FROM team_members m
    WHERE m.user_id = p_user_id
      AND m.is_active = true
      AND m.team_id::text = split_part(k.p, '/', 1)
  );
$$;

REVOKE ALL ON FUNCTION public.get_avatar_signed_urls(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_avatar_signed_urls(uuid, text[]) TO service_role;

COMMIT;
