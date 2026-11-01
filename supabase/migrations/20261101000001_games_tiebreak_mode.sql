-- =====================================================================================
-- 延長のタイブレーク設定 games.tiebreak_mode（2026-11-01）
--
--   ライブ入力で規定イニングの最終回裏が同点で終わったとき、延長（タイブレークの有無）か
--   引き分けかを選べるようにした。延長でタイブレークを選んだ場合、延長回の自チームの攻撃を
--   走者を置いた状態から始める。その設定を試合ごとに保存する。
--     first         1塁に走者を置く（その回の先頭打者の1つ前の打者）
--     first_second  1塁・2塁に走者を置く（1塁＝1つ前、2塁＝2つ前の打者）
--     null          タイブレークなし（既定）
--
--   RLS: 既存テーブルへの列追加のため、games の既存ポリシー（games_select_team / games_insert /
--   games_insert_member / games_update / games_delete）がそのまま適用される。新しいポリシーは不要。
-- =====================================================================================

ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS tiebreak_mode text NULL
  CHECK (tiebreak_mode IN ('first', 'first_second'));

COMMENT ON COLUMN public.games.tiebreak_mode IS
  '延長のタイブレーク設定（first: 1塁から / first_second: 1・2塁から / null: なし）';
