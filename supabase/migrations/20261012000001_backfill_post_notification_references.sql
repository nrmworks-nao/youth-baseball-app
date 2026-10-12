-- =====================================================================================
-- 連絡（投稿）の通知に投稿IDを補完し、既に読んだ連絡の通知を既読にする（2026-10-12）
--   背景: これまで投稿作成時の通知は link = '/posts' 固定で reference_type / reference_id も未設定だったため、
--   連絡詳細画面から該当通知を特定できず、詳細を開いてもヘッダーのベルの未読が残り続けていた。
--   今回からコード側で link = '/posts/{postId}'・reference_type = 'post'・reference_id = postId を保存し、
--   詳細画面を3秒表示したら該当通知を既読にする。本ファイルは既存の通知データを補正する。
--   (a) link = '/posts' かつ reference_id IS NULL の投稿通知を、同じチームの投稿のうち
--       タイトル（'新しい投稿: ' || posts.title）が一致し、投稿の作成から10分以内に作られたものと突き合わせ、
--       投稿IDを補完する。複数の投稿に一致する通知は更新しない
--   (b) reference_type = 'post' で未読の通知のうち、同じユーザーがその投稿を既読（post_read_status）にしている
--       ものを既読にする（read_at は post_read_status.read_at）
--   冪等: (a) は link = '/posts' の行だけ、(b) は is_read = false の行だけを対象にするため、再実行しても変わらない
--
-- 適用手順（本番）: Supabase SQL Editor で本ファイルをそのまま実行する
-- =====================================================================================

-- (a) 投稿IDの補完
WITH candidates AS (
  SELECT n.id AS notification_id, p.id AS post_id
  FROM notifications n
  JOIN posts p
    ON p.team_id = n.team_id
   AND n.title = '新しい投稿: ' || p.title
   AND n.created_at >= p.created_at
   AND n.created_at <= p.created_at + INTERVAL '10 minutes'
  WHERE n.notification_type = 'post'
    AND n.link = '/posts'
    AND n.reference_id IS NULL
),
unique_matches AS (
  SELECT notification_id, (array_agg(post_id))[1] AS post_id
  FROM candidates
  GROUP BY notification_id
  HAVING COUNT(*) = 1
)
UPDATE notifications n
SET link = '/posts/' || u.post_id,
    reference_type = 'post',
    reference_id = u.post_id
FROM unique_matches u
WHERE n.id = u.notification_id;

-- (b) 既に読んだ連絡の通知を既読にする
UPDATE notifications n
SET is_read = true,
    read_at = prs.read_at
FROM post_read_status prs
WHERE n.reference_type = 'post'
  AND n.is_read = false
  AND prs.user_id = n.user_id
  AND prs.post_id = n.reference_id;
