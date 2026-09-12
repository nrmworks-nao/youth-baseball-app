-- =====================================================================================
-- 出欠回答の機能追加（2026-09-12）
--   1) 選手の出欠回答の重複防止（同一選手1行の保証）
--   2) 保護者の役割チェック（スコアラー・救護係・投球数カウント）
-- =====================================================================================

-- ------------------------------------------------------------------
-- 1) 選手の出欠回答の重複防止
--    (event_id, player_id) の部分 UNIQUE インデックスは 20260331000004 で作成済みだが、
--    未適用の環境でも安全に通るよう、重複行の解消 → 冪等な再作成の順で残す。
--    同じ選手の行が複数ある場合は最新の回答（responded_at が最も新しい行）を残し、古い行を削除する
-- ------------------------------------------------------------------
DELETE FROM event_attendances
WHERE id IN (
  SELECT id
  FROM (
    SELECT
      id,
      row_number() OVER (
        PARTITION BY event_id, player_id
        ORDER BY responded_at DESC NULLS LAST, updated_at DESC, id DESC
      ) AS rn
    FROM event_attendances
    WHERE player_id IS NOT NULL
  ) ranked
  WHERE ranked.rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_attendances_event_player
  ON event_attendances (event_id, player_id)
  WHERE player_id IS NOT NULL;

-- ------------------------------------------------------------------
-- 2) 保護者の役割チェック
--    can_help_setup（20260901000008）と同じ仕組みで、参加回答時に担当可能な役割を記録する
-- ------------------------------------------------------------------
ALTER TABLE event_attendances ADD COLUMN IF NOT EXISTS can_score BOOLEAN DEFAULT false;
ALTER TABLE event_attendances ADD COLUMN IF NOT EXISTS can_first_aid BOOLEAN DEFAULT false;
ALTER TABLE event_attendances ADD COLUMN IF NOT EXISTS can_pitch_count BOOLEAN DEFAULT false;

COMMENT ON COLUMN event_attendances.can_score IS 'スコアラーを担当可能（保護者の参加回答時に指定）';
COMMENT ON COLUMN event_attendances.can_first_aid IS '救護係を担当可能（保護者の参加回答時に指定）';
COMMENT ON COLUMN event_attendances.can_pitch_count IS '投球数カウントを担当可能（保護者の参加回答時に指定）';
