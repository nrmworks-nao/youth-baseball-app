---
name: saveMessage 表示位置・色分け・setTimeout の扱い
description: settings/page.tsx の saveMessage に関する既知パターン（修正履歴含む）
type: project
---

## 修正済み（F-SCR-004 最終修正で対応）

### W-A: text-green-600 固定 → 動的色分けに修正済み
`saveMessage.includes("失敗") ? "text-red-600" : "text-green-600"` で動的切り替え。

### W-B: 特定カード内のみ表示 → トップレベルへ移動済み
`div.space-y-4` 内の最上部（全カードより前）に配置。

### W-1: handleSaveTeamInfo の catch 節 setTimeout 追加 → 修正済み（9513173）
コミット 9513173 で catch 内の `setSaveMessage("保存に失敗しました")` の直後に
`setTimeout(() => setSaveMessage(null), 2000)` が追加され、全ハンドラ統一。

## 全 saveMessage 関連指摘の状態（F-SCR-004 最終確認 2026-05-02）
W-A / W-B / W-1 すべて修正済み。settings/page.tsx の saveMessage ハンドリングは全ハンドラ統一。
