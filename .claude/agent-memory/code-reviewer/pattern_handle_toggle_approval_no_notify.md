---
name: handleToggleApproval と handleGenerateInviteCode のユーザー通知（修正済み）
description: settings/page.tsx で catch 節にユーザー通知がなかった問題（F-SCR-004 最終修正で解消）
type: project
---

## 修正済み（F-SCR-004 最終修正で対応）

### W-C: handleToggleApproval の catch にユーザー通知追加済み
157〜159行目に `setSaveMessage("保存に失敗しました")` + `setTimeout(() => setSaveMessage(null), 2000)` が追加された。

### W-D: handleGenerateInviteCode の catch（空コメント）を実処理に変更済み
207〜209行目に `setSaveMessage("招待コードの生成に失敗しました")` + `setTimeout(() => setSaveMessage(null), 2000)` が追加された。

**Why:** 初回実装時に楽観的更新のロールバックのみ実装し、ユーザーへのフィードバックを忘れていた。

**How to apply:** 楽観的更新パターンの catch 節は「ロールバック + ユーザー通知 + setTimeout での消去」の3点セットで実装されているか確認する。
