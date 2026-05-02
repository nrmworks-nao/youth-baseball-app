---
name: パターン: usePermission 内の権限定義と UI 利用時の不一致
description: canManagePhotos 等の関数を使わず hasPermission([...]) を直接書いた結果、定義と乖離する
type: project
---

## 状況

34fcffe（2026-05-02）にて発見。fa54d8c にて修正確認済み（C-1）。

**修正内容（fa54d8c）:** `hasPermission(["director", "publicity"])` の直書きを廃止し、
`usePermission.ts` に `canDeleteAnyPhoto()` 関数を追加（DB RLS と整合: director/publicity/is_admin）。
`[albumId]/page.tsx` の「選択」ボタンを `isAdmin() || canDeleteAnyPhoto()` に変更。

なお `isAdmin() || canDeleteAnyPhoto()` の `isAdmin()` チェックは `hasPermission` が `isAdminFlag` を自動包含するため冗長だが、害はなく読みやすさのための明示と見なす。

**How to apply:** 権限チェックには必ず `usePermission` が返す関数（`canManagePhotos()` 等）を使い、`hasPermission([...])` を UI コードに直書きしない。直書きが必要な場合は `usePermission.ts` に新規関数として追加する。
