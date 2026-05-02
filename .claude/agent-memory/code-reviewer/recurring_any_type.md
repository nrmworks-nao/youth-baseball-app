---
name: 繰り返しパターン: any型の使用
description: src/lib/supabase/queries/ 以下のevents.ts・posts.ts・shop.tsでSupabaseレスポンスのマッピング時にany型が広範に使われている既存パターン
type: project
---

## 状況

`src/lib/supabase/queries/events.ts`、`posts.ts`、`shop.ts` において、Supabaseクエリの結果をマッピングする際に `: any` が広く使われている。

これらは **今回のPRで初めて追加されたわけではなく**、過去のコミット（5ada6e8 以前）から存在する既存パターン。

**Why:** Supabase の型生成（Database型）を使わずに手動で型を定義しているため、クエリ結果の型が `PostgrestSingleResponse` の data に対して適切な型を付けられていない。

**How to apply:** 次回レビュー時に再発していないかチェック。新規追加のany型は Blocker として指摘する。既存ファイルのany型（posts.ts・shop.ts）は今回のPR範囲外なので別PRとして扱う。

## 2026-05-01: e6abb42 での修正状況

### 解消済み
- `games/[gameId]/page.tsx`: `as unknown as` 型アサーション削除済み。`GameLineup` 型に `players` フィールドを追加して型安全化。
- `home/page.tsx`: `as unknown as LatestPost[]` → `as LatestPost[]` に改善。

### 残存 Warning（当時）
- `home/page.tsx:116`: `posts as LatestPost[]` のキャストが残存。
- `calendar/[eventId]/page.tsx:44`: `WEEKDAY_LABELS` が独自定義のまま DRY 違反。
- `games/create/page.tsx:16`: `LineupEntry` 未使用 import。

## 2026-05-01: e9f06bf（3回目レビュー）での修正状況

### 解消済み（3件 Warning すべて解消）
- W-NEW-1: `WEEKDAY_LABELS` を `recurrence.ts` にエクスポート追加、`calendar/page.tsx` と `[eventId]/page.tsx` 両ファイルで `import` に統一。ローカル定義は完全削除。
- W-NEW-2: `games/create/page.tsx` の `LineupEntry` 未使用 import 完全削除。grep でも確認済み（0件）。
- W-NEW-3: `getLatestPosts` の戻り値型を `Promise<LatestPost[]>` に明示（posts.ts:63）。`home/page.tsx` の型アサーションは除去済み（grep 0件）。

### 残存課題（既存のany型パターン、別PR扱い）
- `posts.ts` の `(p: any)` `(u: any)` 等、Supabase レスポンスマッピング時の any 型は依然残存。別PR対応方針維持。

## 2026-05-02: acbada3 での修正状況（反復2回目）

### 解消済み
- `posts.ts`: `(p: any)` `(u: any)` `(c: any)` 等 → `PostRow / UserRow / CommentRow / ReadStatusRow` の内部型を定義し、`as PostRow[]` でキャストする方式に移行。ESLint no-explicit-any エラーは解消。
- `api/auth/line/route.ts`: `supabaseAdmin: any` → `SupabaseClient` 型インポートに変更。eslint-disable コメントも削除。

### 新たに発見された残存 any（eslint-disable コメントで抑制中）
- `src/app/api/users/children/route.ts:9`: `supabaseAdmin: any`（`// eslint-disable-next-line` で抑制）→ `SupabaseClient` 型に変更すべき
- `src/app/api/teams/join/route.ts:9`: 同上
- `src/lib/supabase/queries/shop.ts:57,276`: `mapProductRelations(row: any)` および `(row: any) =>` の2箇所（eslint-disable で抑制）

これらは今回の修正対象ファイルではないため、別PR扱いを継続。

### 新たに発見された問題
- `posts.ts:2`: `PostComment` を import しているが実際には未使用（ESLint no-unused-vars warning）。any型修正時に不要な import を残してしまった。

## 2026-05-02: 反復3回目での修正状況（全 Warning 解消確認）

### 解消済み（W-NEW-1 〜 W-NEW-4 全4件）
- W-NEW-1: `posts.ts` の未使用 `PostComment` import 削除。grep 0件確認済み。
- W-NEW-2: `shop.ts` の `eslint-disable` + any 型 → `ProductRow`（Record<string,unknown> 拡張）/ `PinnedProductRow`（関数ローカルで定義）に置換。eslint-disable コメント完全削除確認済み。
- W-NEW-3: `users/children/route.ts`・`teams/join/route.ts` の `supabaseAdmin: any` → `import { type SupabaseClient } from "@supabase/supabase-js"` で型付け。eslint-disable 削除確認済み。
- W-NEW-4: `fees/page.tsx` の未使用 `CardHeader`・`CardTitle`・`CardContent` import 削除。ESLint 0 errors/warnings 確認済み。

### 補足
- `shop.ts` の `PinnedProductRow` は関数 `getTeamPinnedProducts` のローカルスコープに型定義（279行目）。`ProductRow` はファイルレベルで定義（56行目）。
- `tsc --noEmit` pass / ESLint 0 errors（warnings は全て既存ファイルの別箇所）。
