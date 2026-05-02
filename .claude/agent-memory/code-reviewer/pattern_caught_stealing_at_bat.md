---
name: caught_stealing の打数除外漏れパターン
description: scoresheet の countsAsAtBat が caught_stealing を除外していないため打数に誤カウントされるバグ
type: project
---

## 内容

`src/app/(main)/games/[gameId]/scoresheet/page.tsx` の `countsAsAtBat` 関数は四球・死球・犠打・犠飛のみを除外しており、`stolen_base` と `caught_stealing` を除外していない。

`accumulateBatting` では `stolen_base` のみ `continue` で除外しているため、`caught_stealing` は `countsAsAtBat` に渡り `true` を返し、打数にカウントされてしまう。

**Why:** 野球規則上、盗塁死（caught_stealing）は打数にカウントしない（走者としての結果であり打席ではない）。

**How to apply:** scoresheet の countsAsAtBat 関数の修正、または accumulateBatting の continue 条件に caught_stealing を追加する提案を行う。

## 解消状況
b1585ae にて修正済み。
- `countsAsAtBat` に `result !== "caught_stealing"` を追加
- `accumulateBatting` の continue 条件に `caught_stealing` を追加（2重ガード）
- 以降このパターンの再発は検出不要
