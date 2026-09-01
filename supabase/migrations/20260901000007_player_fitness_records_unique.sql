-- 体力測定の一括入力（UPSERT）用に (player_id, measured_at) の一意制約を追加
--
-- 背景:
--   体力測定は「1選手 × 1測定日 = 1行」で種目ごとのカラムに値を持つ設計だが、
--   一意制約がなく、同一選手・同一日の行が重複し得た。
--   一括入力 API（POST /api/players/fitness/bulk）は
--   ON CONFLICT (player_id, measured_at) の UPSERT で既存行の該当種目カラムのみを
--   上書きするため、一意制約が必須になる。
--
-- 事前クリーンアップ:
--   万一の重複行は updated_at が新しいもの（同値なら created_at 新しいもの）を残して削除する。
--   本番は重複0件を確認済み（2026-09-01）。ローカル/開発環境向けの安全策。
--
-- 冪等性: DELETE は対象行がなければ何もしない。制約は DROP してから張り直す。

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY player_id, measured_at
      ORDER BY updated_at DESC, created_at DESC, id
    ) AS rn
  FROM player_fitness_records
)
DELETE FROM player_fitness_records
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

ALTER TABLE player_fitness_records
  DROP CONSTRAINT IF EXISTS player_fitness_records_player_measured_unique;

ALTER TABLE player_fitness_records
  ADD CONSTRAINT player_fitness_records_player_measured_unique
  UNIQUE (player_id, measured_at);
