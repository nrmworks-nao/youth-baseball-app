---
name: share_token RLS ポリシー欠落による設計コメントとの乖離
description: share_token 向けRLSポリシーが未設定のため、is_public=false+share_tokenで非公開試合へのアクセスが実現できない。コードの意図と実動作の乖離（Warning）
type: project
---

## 発見: F-SCR-004 再レビュー（2026-05-02）

### 問題内容（当初）
`supabase/migrations/20260502000005_scorebook_live_tables.sql` に `share_token` カラムは追加されているが、share_token のみで非公開試合（is_public=false）にアクセス許可するRLSポリシーが存在しない。

### route.ts の .or() クエリ削除による解消（2026-05-02、W-A 修正）
`/api/public/games/[gameId]/route.ts` の share_token を使う `.or()` クエリが削除され、
`is_public=true` のみの単純クエリに統一。コードの意図と実動作の乖離が解消された。
現在の実装は「is_public=true かつ RLS ポリシー（status=in_progress/completed）を満たす試合のみ公開」として一貫している。

### 実際の動作
- is_public=true の試合: token なしでもアクセス可能（設計通り）
- is_public=false の試合 + share_token: RLS でブロックされ 404 が返る

### セキュリティ影響
安全側への乖離（非公開試合が漏洩するわけではない）。ただし share_token で非公開試合を共有したい要件がある場合は実現できていない。

**Why:** games テーブルの anon ポリシーが is_public=true のみを許可する設計のため。

**How to apply:** 非公開試合にも share_token でアクセスさせたい場合は、
`CREATE POLICY "games_select_token" ON games FOR SELECT USING (share_token = auth.jwt() ->> 'token')` のような
share_token 向けRLSポリシーを追加する必要がある。ただしこれはJWTクレームではなくURLパラメータなので
サービスロールを使ったサーバーサイド検証が適切。
