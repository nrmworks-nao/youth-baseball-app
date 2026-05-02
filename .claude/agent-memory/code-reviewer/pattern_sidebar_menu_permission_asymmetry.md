---
name: パターン: サイドバーと Menu ページの権限ガード非対称
description: Menu ページは visible() で権限ガードするが sidebar の SIDEBAR_ITEMS は全件表示するため設計上の非対称がある
type: project
---

## 状況

c98b86d（2026-05-02）にて確認。fa54d8c レビューでも未修正を再確認。

0c43dfc（2026-05-02）にて `/teams/search` の権限フィルタリング修正済み。
`requiredPermissions: ["director", "president", "vice_president"]` を SIDEBAR_ITEMS に追加し、
MainLayout 内で currentMembership をもとに visibleSidebarItems フィルタリングを実装。

`menu/page.tsx` はメニュー項目に `visible: () => canManageInterTeam()` を持ち、権限外ロールには表示されない。

- `/teams/search`: menu の canManageInterTeam() と layout の requiredPermissions が整合済み（["director", "president", "vice_president"]）
- `/teams/records`: menu でも visible なし（全員表示）、サイドバーもガードなし、ページ本体もガードなし → 3層整合。対戦成績閲覧は全員可という設計

**Why:** サイドバーは「全機能へのナビゲーション」として設計された可能性があるが、チーム間連携系はチーム管理権限者のみ使う機能であり、parent に見せるとUX的に混乱を招く。

**How to apply:**
- 新しいチーム間連携ページをサイドバーに追加するときは、SIDEBAR_ITEMS に requiredPermissions を設定し、usePermission の対応する canXxx 関数のロール定義と必ず照合する。
- `teams/search` は既修正。次回は teams/messages なども同じ方式でガードが必要か確認する。
- `teams/records` は menu/sidebar/page の3層すべてガードなし → 「全員閲覧可」として整合しているが、要件定義との照合が必要。
