---
name: F-SCR-003 試合結果登録拡張の実装知見
description: games関連ファイル実装パターン、POSITIONS定数の使い方、控え選手UIのステート設計
type: project
---

## F-SCR-003 実装時の知見（2026-05-01）

### 事前確認で判明したこと
- `deleteGameLineups`は`games.ts`に既に存在していた（Step B-5の「追加」は不要だった）
- `edit/page.tsx`でもimport済みだった
- 既存のPOSITIONS定数は短縮系（投/捕/一...）のstring配列で、構造体ではなかった

**Why:** 実装前にファイルを読むことで重複実装を避けられた

**How to apply:** 担当ファイルは必ず実装前に読んで現状把握してから着手する

### games関連ファイル構成
- `src/lib/supabase/queries/games.ts` — DB操作（getGame, updateGame, createGame, getGameLineups, upsertGameLineup, deleteGameLineups）
- `src/lib/constants/baseball.ts` — 新規作成: POSITIONS定数（value/label/short）、POSITION_LABEL_MAP、POSITION_SHORT_MAP
- `src/app/(main)/games/[gameId]/edit/page.tsx` — 編集画面（控え選手substitutes state追加）
- `src/app/(main)/games/[gameId]/page.tsx` — 詳細表示（守備位置をフルネーム+短縮で表示）
- `src/app/(main)/games/create/page.tsx` — 新規作成（editと同等のUI）

### 守備位置コードの移行
- 旧: short文字列を直接DB保存（"投", "捕"...）
- 新: value コード（"P", "C", "1B"...）でDB保存し、表示時にPOSITION_LABEL_MAP/POSITION_SHORT_MAPで変換
- 後方互換性のため `POSITION_SHORT_MAP[pos] ?? pos` パターンを使用

### 控え選手のステート設計
- `substitutes: LineupEntry[]` を別stateで管理（lineup配列とは分離）
- is_starter: false で upsertGameLineup を呼ぶ
- batting_order: undefined（DB側でnull許容）
