---
name: プロジェクト概要
description: Youth Baseball Team Hub の技術スタックとコーディング規約の要点
type: project
---

## 技術スタック

- Next.js 15 App Router + TypeScript strict mode
- Supabase (PostgreSQL + Auth + Storage)
- Tailwind CSS 4 + shadcn/ui
- rrule ^2.8.1 (繰り返しイベント用)

## コーディング規約

- any型禁止（unknown推奨）
- console.log はコミットに残さない
- ファイル名 kebab-case、コンポーネント名 PascalCase
- Supabaseクエリは src/lib/supabase/queries/ に集約

## 既知の技術的負債

- `src/lib/supabase/queries/` 以下でSupabaseレスポンスにany型が広範使用（既存問題）
- `getEventAttendanceCounts` のステータス文字列が "present"/"attend" になっているが AttendanceStatus は "attending"/"absent"/"undecided" → 既存バグ（今回PR以前から）
