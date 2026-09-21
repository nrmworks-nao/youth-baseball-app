-- =====================================================================================
-- 練習試合用の審判役割チェック（2026-09-21）
--   練習試合（event_type = 'practice_game'）では審判をチーム内の保護者が務めるため、
--   出欠回答時に「球審」「塁審」を担当可能かどうかを記録できるようにする。
--   can_score / can_first_aid / can_pitch_count（20260912000002）と同じ仕組み。
-- =====================================================================================

ALTER TABLE event_attendances ADD COLUMN IF NOT EXISTS can_plate_umpire BOOLEAN DEFAULT false;
ALTER TABLE event_attendances ADD COLUMN IF NOT EXISTS can_base_umpire BOOLEAN DEFAULT false;

COMMENT ON COLUMN event_attendances.can_plate_umpire IS '球審を担当可能（練習試合の保護者参加回答時に指定）';
COMMENT ON COLUMN event_attendances.can_base_umpire IS '塁審を担当可能（練習試合の保護者参加回答時に指定）';
