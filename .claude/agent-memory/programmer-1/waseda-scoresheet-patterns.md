---
name: 早稲田式スコアシート実装パターン
description: DiamondCell SVG・ScoresheetGrid・公開ページへの型変換パターン
type: project
---

## 早稲田式スコアシート実装パターン（2026-05-03）

### ファイル構成
- `src/components/scorebook/DiamondCell.tsx` — SVGコンポーネント
- `src/components/scorebook/ScoresheetGrid.tsx` — グリッド表示
- `src/components/scorebook/PitcherStatsPanel.tsx` — 投手成績（PlayerGameStats[]使用）
- `src/components/scorebook/InningScoreBoard.tsx` — イニングスコアボード（Game型使用）
- `src/app/globals.css` — @media print スタイル追加済み

### DiamondCell の scored 判定
homerun（bases=4）のみ scored=true とするシンプル実装。

### 公開ページ（Server Component）での型変換
- `plays`（部分型）→ `PlayByPlay[]`：`game_id`, `team_id`, `pitcher_id`, `balls_before` 等はデフォルト値で補完
- `lineups`（`LineupRow[]`）→ `GameLineup[]`：`id` に `player_id` を使い `as GameLineup[]` でキャスト
- `show_player_names` フラグは gameLineups 変換時に `players.name` を `#${number}` に置換して完結させる
- `ScoresheetGrid` には `showPlayerNames` prop を渡さない（変換時点でのマスキングのみで制御）

### formatInningsPitched の配置
- `src/lib/utils/baseball.ts` に共通化（innings_pitched 小数→表示文字列変換）
- `PitcherStatsPanel.tsx` と `public/games/[gameId]/page.tsx` の両方でここから import する

### DiamondCell の注意点
- `"use client"` は不要（親 ScoresheetGrid が "use client" のため自動的にクライアントツリーに含まれる）
- `stolenBases` prop は Dead prop のため実装しない（将来必要なら追加）

### lint で引っかかるパターン
- `scoresheet/page.tsx` で `PLAY_RESULTS` を import したが ScoresheetGrid 側で使うので page 側では不要 → import 削除
- フォールバックテーブルがある場合、既存の集計関数も残す

**Why:** 公開ページは Server Component なので Client Components（ScoresheetGrid）を import して渡すだけでOK
**How to apply:** 型変換は JSX の return より前のロジック部分で行う
