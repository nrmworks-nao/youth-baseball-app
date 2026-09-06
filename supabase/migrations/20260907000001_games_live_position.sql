-- games にライブスコア入力中の現在位置（live_inning / live_half）を追加
--
-- 背景:
--   ライブスコア入力（F-SCR-004）では自チームの打席のみを game_play_by_play に記録し、相手チームの攻撃は
--   得点だけを games.inning_scores / score_* に都度保存している（ADR-0043）。そのため相手の攻撃が終わって
--   「攻守交代」を押した直後（次の自チームのプレーがまだ無い時点）に再開すると、プレー記録からは
--   相手の攻撃が終わったことが分からず、「相手の攻撃中」として復元されていた（既知の制約）。
--
-- 方針:
--   - ライブ入力中の現在の半イニングを games.live_inning（INTEGER）/ live_half（'top' | 'bottom'）に保存する。
--     得点欄の都度保存（persistLineScore）と同じタイミングで更新し、試合開始時に 1回表を書き、
--     試合終了時（finalizeGameStats）に NULL に戻す。
--   - 再開時（rebuildStateFromPlays）は、プレー記録から求めた位置より進んでいる場合にのみこの値を採用する
--     （保存に失敗した場合はプレー記録側の復元にフォールバックする）。
--   - どちらも NULL 許容。RLS ポリシーの変更は不要（列に依存しない）。games_select_public 経由で anon にも
--     露出するが、進行中の公開試合のイニング・表裏は公開速報ページに表示している情報と同じ。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

ALTER TABLE games ADD COLUMN IF NOT EXISTS live_inning INTEGER;
ALTER TABLE games ADD COLUMN IF NOT EXISTS live_half TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'games_live_half_check' AND conrelid = 'public.games'::regclass
  ) THEN
    ALTER TABLE games ADD CONSTRAINT games_live_half_check CHECK (live_half IS NULL OR live_half IN ('top', 'bottom'));
  END IF;
END $$;

COMMENT ON COLUMN games.live_inning IS 'ライブスコア入力中の現在のイニング（進行中のみ。終了時に NULL）';
COMMENT ON COLUMN games.live_half IS 'ライブスコア入力中の現在の表裏 top / bottom（進行中のみ。終了時に NULL）';
