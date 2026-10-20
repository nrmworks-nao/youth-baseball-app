-- =====================================================================================
-- avatars の署名URLを全員で共有するための保存テーブル shared_signed_urls と、
-- 署名URLの API（/api/storage/avatar-urls）が使う照会関数 get_shared_avatar_urls（2026-10-20）
--
--   avatars（選手の写真・サムネイル。private バケット）の署名URLは、利用者ごと・1 時間ごとに
--   ブラウザで発行していたため、同じ写真でも利用者ごとに URL が違い、Vercel の画像最適化の
--   キャッシュが利用者をまたいで効かなかった（2026-10-19: 写真 16 枚を画像最適化経由で 281 回取得）。
--   署名URLをサーバー側で画像ごとに 1 つだけ発行してここに保存し、全員が同じ URL を使う。
--   バケットは非公開のまま（署名URLの有効期限は 1 日。期限が近づいたら API が作り直す）。
--
--   shared_signed_urls
--     bucket      バケット（現在は avatars のみ）
--     cache_key   バケット内のパス＋保存済み URL の ?t=（写真を差し替えると変わるため、別のキー＝別の URL になる）
--     path        バケット内のパス（署名する対象）
--     signed_url  署名URL。NULL = ファイルがない（サムネイル未作成など。毎回問い合わせないよう短い期間だけ覚える）
--     expires_at  この行を使ってよい期限（署名URLの有効期限、ファイルがない行は覚えておく期限）
--   RLS を有効にし、anon / authenticated には常に false のポリシーだけを付け、テーブルの権限も外す
--   （利用者は読み書きできない）。
--   読み書きは API Route の service_role だけ（service_role は RLS を通らない）。
--
--   get_shared_avatar_urls(p_user_id, p_cache_keys)
--     API が本人確認（getUser）のあとに 1 回呼ぶ。キーごとに
--       allowed     そのユーザーが見てよいか。avatars の storage の SELECT ポリシー
--                   「avatars: team members can read」と同じ条件（パスの先頭がチーム ID で、
--                   そのチームの在籍中〔is_active〕のメンバー）
--       signed_url / expires_at / has_entry   保存済みの行（なければ has_entry = false）
--     を返す。SECURITY INVOKER（SECURITY DEFINER は使わない）。service_role だけが実行できる
--     （anon・authenticated からは実行できない）。
-- =====================================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.shared_signed_urls (
  bucket text NOT NULL,
  cache_key text NOT NULL,
  path text NOT NULL,
  signed_url text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket, cache_key)
);

ALTER TABLE public.shared_signed_urls ENABLE ROW LEVEL SECURITY;
-- 利用者（anon / authenticated）は読み書きできないことを明示するポリシー（常に false）
DROP POLICY IF EXISTS shared_signed_urls_no_user_access ON public.shared_signed_urls;
CREATE POLICY shared_signed_urls_no_user_access ON public.shared_signed_urls
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);
REVOKE ALL ON TABLE public.shared_signed_urls FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_signed_urls TO service_role;

COMMENT ON TABLE public.shared_signed_urls IS
  'avatars の署名URLを全員で共有するための保存先。読み書きは /api/storage/avatar-urls の service_role のみ（RLS 有効。anon / authenticated は常に false のポリシーのみ）';

CREATE OR REPLACE FUNCTION public.get_shared_avatar_urls(
  p_user_id uuid,
  p_cache_keys text[]
)
RETURNS TABLE (
  cache_key text,
  allowed boolean,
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
    k.key,
    -- avatars の storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）。
    -- パスの先頭が UUID でなくてもエラーにしないよう、文字列で比べる
    EXISTS (
      SELECT 1 FROM team_members m
      WHERE m.user_id = p_user_id
        AND m.is_active = true
        AND m.team_id::text = split_part(k.key, '/', 1)
    ),
    s.signed_url,
    s.expires_at,
    s.cache_key IS NOT NULL
  FROM unnest(p_cache_keys) AS k(key)
  LEFT JOIN shared_signed_urls s ON s.bucket = 'avatars' AND s.cache_key = k.key;
$$;

REVOKE ALL ON FUNCTION public.get_shared_avatar_urls(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_shared_avatar_urls(uuid, text[]) TO service_role;

COMMIT;
