-- =====================================================================================
-- permission_group enum に新ロール体系の 4 値を追加する（2026-12-10、Issue #135）
--
-- 背景:
--   20260401000001_redesign_role_system.sql は team_members.permission_group を
--   'director' / 'coach' へ書き換え、8 役割の CHECK 制約を付けるが、enum 型 permission_group
--   （20260330000001 で作成）には director / president / captain / coach が無い。
--   本番ではこの 4 値が SQL Editor から手動で追加されており、その操作がマイグレーションとして
--   残っていなかったため、新規 DB では 20260401000001 が
--   「invalid input value for enum permission_group: "director"」で失敗していた。
--
-- 方針:
--   20260401000001 の直前に並ぶ本ファイルで 4 値を追加する。
--   ALTER TYPE ... ADD VALUE で追加した値は同じトランザクション内では使えないため、
--   20260401000001 には書き足さず、別ファイル（別トランザクション）にしている。
--
-- 適用済みの環境:
--   本番・開発とも 4 値は追加済みのため、本ファイルを流しても何も変わらない（IF NOT EXISTS）。
--   流さなくてもスキーマは同じ。
-- =====================================================================================

ALTER TYPE permission_group ADD VALUE IF NOT EXISTS 'director';
ALTER TYPE permission_group ADD VALUE IF NOT EXISTS 'president';
ALTER TYPE permission_group ADD VALUE IF NOT EXISTS 'captain';
ALTER TYPE permission_group ADD VALUE IF NOT EXISTS 'coach';
