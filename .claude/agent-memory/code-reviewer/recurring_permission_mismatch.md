---
name: 繰り返しパターン: フロントとAPIの権限グループ不一致
description: フロントエンドの usePermission と API route の allowedGroups が乖離するパターン
type: project
---

## 状況

F-SCR-002 (2026-05-02) にて発見。

`usePermission.ts` の `canManageScorebook` は `["director", "coach"]` のみを許可しているが、
`src/app/api/scorebook/analyze/route.ts` の `allowedGroups` は `["director", "captain", "vice_president", "coach"]` と異なる定義になっていた。

**Why:** フロントエンドのボタン表示とAPIのアクセス制御を別々に実装したため、定義が乖離した。
captain / vice_president はフロントでは解析ボタン自体が表示されないが、APIを直接叩けば解析できてしまう（または逆に、APIで想定している権限者がフロントから操作できない）。

**How to apply:** 次回以降、新機能実装時は usePermission のグループ定義と API の allowedGroups が一致しているかを必ずチェック。Critical 指摘として報告する。

## 2026-05-02: F-SCR-002 での状況

- `usePermission.canManageScorebook`: `["director", "coach"]`
- `route.ts allowedGroups`: `["director", "captain", "vice_president", "coach"]`
- captain / vice_president がフロントから見えない（ボタン非表示）が API は叩ける状態

要修正: どちらを正とするかを統一する必要あり。
