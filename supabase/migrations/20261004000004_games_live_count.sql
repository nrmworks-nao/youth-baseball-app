-- games に進行中の打席のボール・ストライク数（live_balls / live_strikes）を追加（2026-10-04）
--
-- 目的:
--   ホーム画面の実況中継（ライブスコアボード）にボール・ストライクが表示されない問題の修正。
--   ライブ入力（F-SCR-004）では投球を打席結果の確定時にまとめて game_play_by_play に保存するため、
--   進行中の打席のカウントは DB のどこにも無く、プレー記録からの復元（rebuildStateFromPlays）では
--   B / S が常に 0 になっていた。
--
-- 方針:
--   - ライブ入力画面でカウントが変わるたび（投球・カウント修正・三振/四球の確認待ち・「カウントを戻す」）に
--     games.live_balls / live_strikes を更新する。打席確定・攻守交代・取消では現在位置（live_inning / live_half、
--     20260907000001）と同じ保存（persistLineScore）に含める。試合開始時は 0 で初期化する。
--   - 表示・再開時は live_inning / live_half がプレー記録から復元した現在位置と一致する場合のみ使い、
--     一致しなければ 0 とする（古いカウントを出さない）。
--   - 三振・四球の確認待ち中は画面表示と同じ値（2ストライク・3ボール）を保存するため、上限は 3 / 2 とする。
--   - NOT NULL DEFAULT 0 のため既存行は 0 で埋まる。RLS ポリシーの変更は不要（games_update は行単位で、
--     live_inning / live_half と同じ権限で更新できる）。games_select_public 経由で anon にも露出するが、
--     進行中の公開試合のカウントは速報として公開している情報と同じ性質で、個人情報を含まない。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API（apply_migration）で本ファイルをそのまま実行する。
--   ADD COLUMN IF NOT EXISTS のため何度実行してもよい（冪等。2回目以降は列定義ごとスキップされる）。
--   アプリはこの列を select・update するため、コードを push する前に本番へ適用すること。

ALTER TABLE games
  ADD COLUMN IF NOT EXISTS live_balls SMALLINT NOT NULL DEFAULT 0 CHECK (live_balls BETWEEN 0 AND 3),
  ADD COLUMN IF NOT EXISTS live_strikes SMALLINT NOT NULL DEFAULT 0 CHECK (live_strikes BETWEEN 0 AND 2);

COMMENT ON COLUMN games.live_balls IS '進行中の打席のボール数（ライブ入力で投球ごとに更新。実況中継の表示用）';
COMMENT ON COLUMN games.live_strikes IS '進行中の打席のストライク数（同上）';
