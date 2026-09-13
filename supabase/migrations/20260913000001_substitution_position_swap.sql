-- 出場中の選手同士のポジション交換を交代記録に残せるようにする
--
-- 学童野球では投球数制限のため試合中の投手交代が多く、前の投手が野手（ショートなど）に回り、
-- 野手が投手になるケースが頻繁にある。これは控えとの入れ替えではなく出場中の選手同士の
-- 守備位置の交換なので、sub_type に 'position_swap' を追加する。
--   player_out_id / player_in_id: 守備位置を入れ替える2人（打順・出場状態は変わらない）
--   new_position: player_in_id の新しい守備位置（表示用。復元時は現在の守備位置を交換する）
-- 交換後に投手（P）になった選手がいれば、その選手が現在の投手になる（rebuildStateFromPlays）。

ALTER TABLE game_substitutions DROP CONSTRAINT IF EXISTS game_substitutions_sub_type_check;
ALTER TABLE game_substitutions
  ADD CONSTRAINT game_substitutions_sub_type_check
  CHECK (sub_type IN ('pinch_hitter', 'pinch_runner', 'defensive', 'pitcher', 'position_swap'));
