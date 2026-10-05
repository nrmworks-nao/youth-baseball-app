---
name: local-sql-verification
description: RLS・PL/pgSQL 関数を本番に触れずに検証する方法（Docker の postgres:16 イメージで使い捨てコンテナを立てる）。マイグレーションのレビューで挙動を確かめたいときに使う
metadata:
  type: reference
---

マイグレーション（RLS ポリシー・RPC 関数）の挙動は、ローカルの Docker で使い捨てコンテナを立てて確かめられる。2026-09-23 の第3弾で、update_invoice_with_items の RLS・ロールバック・行ロックをこの方法で検証した。

- ローカルにあるイメージ: `postgres:16`、`public.ecr.aws/supabase/postgres:17.6.1.084`。ホストの psql は `/usr/bin/psql`（サーバーは入っていない）。
- `docker run -d --rm --name reviewer-pgtest-<日付> -e POSTGRES_PASSWORD=... postgres:16` で起動し、ポートは公開せず `docker exec -i ... psql -U postgres` で流し込む。終わったら `docker stop` する（--rm なので自動で削除される）。
- 既に動いている `smart-ai-studio-*` のコンテナは別プロジェクトのものなので触らない。
- Supabase の再現に必要な最小限: anon / authenticated ロール、`auth.uid()` を `current_setting('request.jwt.claim.sub', true)::uuid` で定義、`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated`（anon からの REVOKE が効くかを確かめるため）。ユーザーの切り替えは `SET ROLE authenticated` と `set_config('request.jwt.claim.sub', ...)` で行う。
- テスト用の SQL は scratchpad に置き、プロジェクト内には作らない。
- 会計まわりの RLS は、teams / users / team_members の最小テーブルを作ったうえで `20260330000006_phase6_accounting.sql` の 1〜249 行目（トリガーより前）→ `20260403000001` の 415〜495 行目（会計の節）→ `20260923000003`〜`000006` の順に流すと本番相当になる（第4弾で使用）。ロールごとの確認は DO ブロック内で各操作を BEGIN/EXCEPTION で包み、結果を RAISE NOTICE で1行に出すと一覧しやすい。

**Why:** `.db-url` は本番 DB の接続文字列なので、レビュアーが使ってはいけない。一方で RLS 下の `SELECT ... FOR UPDATE` の絞り込みやロールバックは、読むだけでは確証が持てない。
**How to apply:** SECURITY INVOKER の RPC や、ポリシーを付け替えるマイグレーションのレビューで、推論だけでは判定がぶれそうなときに使う。関連: [[review-conventions]]
