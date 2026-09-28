-- =====================================================================================
-- 選手（players）: マイ選手カード専用の写真 card_image_url の追加（2026-09-29）
--
-- 背景:
--   マイ選手カード（/kids/card/[playerId]）を縦長（2:3）の写真のトレーディングカード型にする。
--   既存の players.card_photo_url は丸いアイコン画像としてメンバー一覧・ランキング等で使っており、
--   正方形寄りの顔写真が前提のため、カードの縦長写真とは分けて持たせる。
--
-- 方針:
--   - players に card_image_url（TEXT、NULL 可）を追加する。card_photo_url は従来どおり残す。
--   - 値は card_photo_url と同じく、avatars バケット（private）の public URL 形式文字列
--     （.../storage/v1/object/public/avatars/{teamId}/{playerId}-card.jpg?t=...）を
--     「バケット+パスの識別子」として保存し、表示時に署名 URL へ解決する（アプリ側）。
--   - RLS は変更しない。書き込みは既存の players UPDATE ポリシー
--     （players_update_admin_manager / players_update_admin_manager_parent: 管理者・監督・コーチ・
--     副会長、または user_children で紐づく保護者）と、avatars バケットの INSERT / UPDATE
--     ポリシー（パス先頭の teamId に在籍中のメンバー）で許可される。本番の pg_policies で確認済み。
--   - 冪等（ADD COLUMN IF NOT EXISTS）。
-- =====================================================================================

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS card_image_url TEXT;

COMMENT ON COLUMN public.players.card_image_url IS
  'マイ選手カード専用の縦長（2:3）写真。avatars バケットの {teamId}/{playerId}-card.{ext} を public URL 形式で保存し、表示時に署名URLへ解決する。アイコン画像は card_photo_url';
