-- =====================================================================================
-- 旧い共有署名URLの保存先 shared_signed_urls と照会関数 get_shared_avatar_urls を削除する（2026-10-25、ADR-0111）
--
--   20261025000001 の avatar_signed_urls（パスごとに 1 行）に置き換えた。/api/storage/avatar-urls の
--   新しいコードがデプロイされてから適用する（先に消すと、デプロイ前のコードが写真を読み込めなくなる）。
--   行は署名URLのキャッシュだけで、消しても次の表示で署名し直すだけ。
-- =====================================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.get_shared_avatar_urls(uuid, text[]);
DROP TABLE IF EXISTS public.shared_signed_urls;

COMMIT;
