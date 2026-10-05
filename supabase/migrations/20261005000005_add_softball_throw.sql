-- 体力測定にソフトボール投げ（文部科学省 新体力テスト・小学生種目）を追加
--
-- 背景:
--   これまで体力テストのソフトボール投げを「遠投（throw_distance）」として記録していた。
--   ソフトボール投げと遠投を別種目として保存できるよう softball_throw カラムを追加し、
--   既存の throw_distance の値はすべてソフトボール投げの記録として移行する。
--
-- 移行内容:
--   1. softball_throw NUMERIC(5,1) を追加（throw_distance と同じ型・単位 m）
--   2. throw_distance の値を softball_throw にコピー
--   3. 移行した行の throw_distance を NULL にする
--
-- 冪等性:
--   カラムの追加と値の移行は、softball_throw カラムがまだ無いとき（初回適用時）だけ行う。
--   2回目以降はカラムがあるため何もしない。本マイグレーション適用後に入力された
--   「遠投」の記録が、再実行でソフトボール投げに移ることはない。

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'player_fitness_records'
      AND column_name = 'softball_throw'
  ) THEN
    ALTER TABLE public.player_fitness_records
      ADD COLUMN softball_throw NUMERIC(5,1); -- ソフトボール投げ（m）

    UPDATE public.player_fitness_records
    SET
      softball_throw = throw_distance,
      throw_distance = NULL
    WHERE throw_distance IS NOT NULL;
  END IF;
END
$$;
