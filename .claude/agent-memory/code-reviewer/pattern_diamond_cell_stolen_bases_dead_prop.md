---
name: DiamondCell stolenBases prop（修正済み・削除）
description: DiamondCell に stolenBases dead prop が存在したが削除済み（W-2）
type: project
---

早稲田式スコアシート初回レビューで `DiamondCell` に `stolenBases` prop が定義されていたが `ScoresheetGrid` から渡されておらず dead prop だった（stolen_base は playMap でスキップ）。

修正済み（W-2）: `DiamondCellProps` から `stolenBases` を削除。盗塁の視覚化は未実装のままだが dead prop は解消。

**Why:** dead prop は混乱のもとであり、未実装機能であることを明示するために削除が適切。
**How to apply:** 将来盗塁視覚化を実装する際は prop 追加 + ScoresheetGrid からの渡し + stolen_base プレーの playMap スキップ解除をセットで行う。
