---
name: formatInningsPitched の重複定義（修正済み）
description: PitcherStatsPanel と public page に同一関数が重複していたが src/lib/utils/baseball.ts に共通化済み
type: project
---

早稲田式スコアシート初回レビューで、`PitcherStatsPanel.tsx` と `src/app/public/games/[gameId]/page.tsx` に `formatInningsPitched` が重複定義されていたことを検出。

修正済み（W-1）: `src/lib/utils/baseball.ts` に共通化し両ファイルから import する設計に統一。重複ゼロを確認済み。

**Why:** DRY 原則。同一ロジックの乖離リスク排除。
**How to apply:** 今後同種の変換ロジックは `src/lib/utils/` 下の機能別ファイルに配置する。
