---
name: recurrenceCount サーバーサイドバリデーション欠落（解決済み）
description: COUNT上限がHTMLのmax="52"のみでサーバーサイド未検証。20260501コミットで修正済み
type: project
---

2回目レビューで解決済み（2026-05-01）。

`src/lib/utils/recurrence.ts` の buildRRule 内で `const safeCount = Math.min(Math.max(1, params.recurrenceCount), 52);` によりクライアント側でクリップされる。
さらに `src/lib/supabase/queries/events.ts` の createEvent / updateEvent が `validateRRule()` を呼び出し、RRule.fromString でRRULE文字列の構文検証を実施。

**Why:** HTMLのmax属性はバイパス可能。buildRRuleでのクリップ + validateRRuleでの構文検証の二重防御。

**How to apply:** 繰り返し関連のフィールドを扱う場合は COUNT/UNTIL のサーバーサイド上限チェックを確認する。今後RRULE関連の変更時も validateRRule の呼び出しが維持されているか確認する。
