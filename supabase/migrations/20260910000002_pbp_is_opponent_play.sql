-- game_play_by_play に相手チームの打席（自チーム守備時の記録）を区別するフラグを追加
--
-- 背景:
--   ライブスコアブックは自チームの攻撃時のみプレーを記録しており、相手の攻撃中は
--   得点の増減と攻守交代しか入力できなかった。相手打席（投球内容・打席結果）も記録して
--   投手成績（投球数・被安打・奪三振・与四球・失点）を集計できるようにする。
--
-- 方針:
--   - batter_id は players(id) への FK かつ NOT NULL のため、相手打席の行では
--     batter_id に自チームの投手（pitcher_id と同じ）を入れ、本フラグで区別する。
--     batting_order は 0。
--   - 打撃成績・スコアシート（早稲田式）は is_opponent_play = false の行のみを対象にし、
--     投手成績は is_opponent_play = true の行のみを対象にする（stats-calculator.ts）。
--   - 相手の得点は「+1点」操作で同じ半イニングの直近の相手打席行の rbi に加算し、
--     投手ごとの失点として集計する（打席が未記録なら games.inning_scores のみに反映）。
--   - 既存行は DEFAULT false で自チームの打席のまま。RLS ポリシーは変更なし
--     （pbp_* は team_id / games の整合のみを見ており batter_id を検証しない）。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   ※ 本列がない状態で守備時の記録を保存すると 42703 で失敗するため、デプロイ前に適用すること
--     （自チーム攻撃時の記録は本列を送らないため影響しない）。

ALTER TABLE game_play_by_play
  ADD COLUMN IF NOT EXISTS is_opponent_play BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN game_play_by_play.is_opponent_play IS
  '相手チームの打席（自チーム守備時の記録）。true の行は batter_id に自チーム投手が入る（players FK 制約のためのプレースホルダ）';
