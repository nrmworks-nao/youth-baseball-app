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

## 2026-08-30: メンバー管理ページ（president の宙ぶらりん）

- UI ゲート `usePermission.canManageMembersPage` = `MANAGEMENT_TIER_GROUPS`
  = `["director", "president", "vice_president"]` + is_admin
- API `requireMemberManager`（src/lib/supabase/api-auth.ts）= director / vice_president / is_admin
- DB `team_members_update_admin_vp` / `team_members_delete_admin_vp`（20260403000001）
  = `permission_group IN ('director','vice_president') OR is_admin`

→ **president だけがページに入れるのに、承認・拒否・退会・役割変更のすべてが通らない。**
拒否は新 API が 403 を返すのでまだ気づけるが、承認・退会・役割変更は RLS の UPDATE が
0 行更新になるだけでエラーが返らないため、UI は「承認しました」と表示して何も起きない
（サイレント成功）。

## 2026-08-31: 投稿作成（canPost vs posts_insert）

- UI `usePermission.canPostAnnouncements`（= canPost）: 「parent 以外全員」
  = director / president / vice_president / captain / coach / treasurer / publicity + is_admin（7役割）
- RLS `posts_insert`（20260403000001）: director / vice_president / coach / publicity + is_admin（4役割）
- Storage `post-images` INSERT（20260831000002, 2af9d96 で posts_insert に揃えて絞り込み）: 同4役割

→ **president / captain / treasurer は投稿ボタンが見え作成ページに入れるが、
送信時に RLS エラーで失敗する**（fail-closed → Warning）。2af9d96 の2回目レビューで
Warning として指摘（storage を posts_insert に揃えた際、第3層の UI が未整合のまま残った）。

**→ bc2d7d0 で解消済み（3回目レビューで APPROVE）**: roles.ts に `canPostRole(permissionGroup, isAdmin)`
を新設し、usePermission.canPostAnnouncements を委譲に置換（UI を RLS 側の4役割に揃える方向を採用）。
副次効果: 旧実装は `if (!currentPermission) return false` が isAdmin 判定より先だったため
「is_admin=true かつ permission_group null」で拒否していたが、新実装は許可
（RLS の `OR is_admin = true` と一致する方向の改善）。

## 重大度の付け方（方向で分ける）

- **API のほうが緩い**（UI に出ないのに API は通る）→ 権限昇格。**Critical**。
- **API のほうが厳しい**（UI にボタンは出るが API/RLS で弾かれる）→ fail-closed なので
  セキュリティ問題ではない。**Warning**（UX 破綻・サイレント成功の温床）。

## 確認手順

`usePermission` の該当 can*() → API route の認可ヘルパー → 対応する RLS ポリシー、
の3点を必ず並べて突き合わせる。roles.ts の `canManagePlayersRole` のように
1関数に集約してある領域は既に整合しているので、集約されていない領域を優先的に見る。
