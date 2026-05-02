---
name: useCurrentTeam は Context 非使用・各呼び出しが独立フェッチ
description: useCurrentTeam は React Context / Provider を持たず各コンポーネントで独立した Supabase クエリを発行する設計
type: project
---

## 現状

`src/hooks/useCurrentTeam.ts` は useState + useEffect でデータを管理しており、React Context / Provider は使用していない。

そのため `layout.tsx` 内で複数のコンポーネント・フックが `useCurrentTeam()` を呼ぶと、**それぞれが独立した `team_members` クエリを発行する**。

### b8b1833 時点での呼び出し箇所（layout.tsx 内）

| 呼び出し元 | 目的 |
|-----------|------|
| `useTeamMembershipGuard` | teams・currentMembership・isLoading |
| `SidebarTeamBanner` | currentTeam（チーム名・ロゴ）|
| `TeamBrandingHeader` | currentTeam（チーム名・ロゴ）|
| `useUnreadPostCount` | currentTeam（team_id） |

W-2 の対応（b8b1833）で `useCurrentUserDisplay` 内の重複呼び出しは削除されたが、他の4箇所は残存する。

**Why:** W-1 修正の指摘スコープは `useCurrentUserDisplay` 内の1重複のみだったため、他の重複は対象外とした。全体的な Context 化は別タスク。

**How to apply:** layout.tsx 内の複数 useCurrentTeam 呼び出しは既知の N+1 クエリパターン。同一レビューで複数回指摘されている場合は Warning として継続して記録する。Context Provider 化（useCurrentTeamContext）を中期改善として提案してよい。
