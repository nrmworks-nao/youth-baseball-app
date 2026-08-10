-- ⚠️ このマイグレーションは署名URL対応のコード（20260810000005 と同時期のアプリ変更）が
--    本番デプロイされた後に手動適用すること。デプロイ前に適用すると全画像が表示されなくなる。
-- 適用方法: Supabase SQL Editor で本ファイルの内容を実行する
UPDATE storage.buckets SET public = false WHERE id IN ('albums', 'avatars', 'scorebooks');
