---
name: INTER_TEAM_PERMISSION_GROUPS と MANAGEMENT_TIER_GROUPS の同値定数共存
description: 意味的に別概念だが現時点では同一内容の権限定数を2つ定義する意図的設計
type: project
---

## 内容

`src/hooks/usePermission.ts` に以下の2定数が共存している。

```ts
export const INTER_TEAM_PERMISSION_GROUPS: PermissionGroup[] = ["director", "president", "vice_president"];
export const MANAGEMENT_TIER_GROUPS: PermissionGroup[]       = ["director", "president", "vice_president"];
```

コメントに「同一グループだが意味的に別概念」と明記されている。

**Why:** 将来的にチーム間連携権限とメンバー管理権限のグループが分岐する可能性を想定し、意図的に分離して定義している。

**How to apply:** 同一内容定数の DRY 違反を指摘する前に、このコメントを確認する。意図的設計と確認できれば Warning は不要。ただし将来グループが分岐した際に片方のみ更新し忘れるリスクがあるため、ユニットテストで両者の一致を保証することを Suggestion として提案してよい。

## 確認日

2026-05-02（コミット b8b1833）
