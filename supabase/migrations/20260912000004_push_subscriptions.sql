-- =====================================================================================
-- Web Push 通知の購読（push_subscriptions）
--
-- 背景:
--   連絡（投稿）・イベントの作成・編集時に、同チームのメンバーへブラウザのプッシュ通知
--   （Web Push / VAPID）を送る。ブラウザごとの購読情報（endpoint と暗号鍵）をユーザー・
--   チームに紐づけて保存し、送信 API（/api/push/send、service_role）がチーム単位で読み出す。
--
-- 方針:
--   - endpoint はブラウザ（端末）ごとに一意。同じ endpoint の再登録は upsert で user_id /
--     team_id / 鍵を更新する（チーム切替時は現在のチームに付け替わる）。
--   - 登録・解除・送信はすべて service_role API 経由（/api/push/subscribe, unsubscribe, send）で、
--     API 側でリクエスタの在籍（team_members.is_active）を検証する。
--   - RLS は本人の行のみ操作可（将来クライアントから直接扱う場合の多層防御）。
--     endpoint と鍵は「その端末へ通知を送るための資格情報」に当たるため、同チームのメンバーにも
--     SELECT を開放しない（送信は service_role で読むので不要）。
--   - ユーザー・チーム削除時は購読も削除（ON DELETE CASCADE）。
--   - 送信時に push サービスが 404 / 410 を返した購読（ブラウザ側で解除済み）は API が削除する。
--
-- 適用手順（本番）: Supabase SQL Editor で本ファイルをそのまま実行する（冪等）。
-- =====================================================================================

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  keys_p256dh TEXT NOT NULL,
  keys_auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_team ON push_subscriptions(team_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);

COMMENT ON TABLE push_subscriptions IS 'Web Push 通知の購読（ブラウザごとの endpoint と暗号鍵。API 経由で登録・解除・送信）';
COMMENT ON COLUMN push_subscriptions.endpoint IS 'push サービスの購読 URL（端末・ブラウザごとに一意）';
COMMENT ON COLUMN push_subscriptions.keys_p256dh IS '購読の公開鍵（PushSubscription.keys.p256dh）';
COMMENT ON COLUMN push_subscriptions.keys_auth IS '購読の認証シークレット（PushSubscription.keys.auth）';

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

-- 本人の購読のみ参照・登録・更新・削除できる
DROP POLICY IF EXISTS "push_subscriptions_own" ON push_subscriptions;
CREATE POLICY "push_subscriptions_own" ON push_subscriptions
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
