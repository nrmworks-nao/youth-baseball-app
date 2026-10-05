---
name: query-simulation-jiti
description: src/lib/supabase/queries の関数を本番に触れずに実行して突き合わせる方法（jiti で @/lib/supabase/client をモックに差し替え、in-memory テーブルで乱数データを流す）
metadata:
  type: reference
---

クエリ関数（例: getEventAttendanceCounts / getEventAttendanceSummary / getAttendances + countFathersByEvent）が同じ値を返すかは、scratchpad の jiti スクリプトで実関数をそのまま呼んで確かめられる。2026-09-24 の父の人数の統一で、3画面の値と「ユーザー定義をそのまま書いた参照実装」を 2000 イベント分の乱数データで突き合わせた（不一致 0）。

- `createJiti(import.meta.url, { alias: { "@/lib/supabase/client": <scratchpad>/mock-client.ts, "@": "/home/appadmin/youth-baseball-app/src" } })`。jiti 2.6.1 は長い alias を優先するので、client だけモックに差し替わる。
- モックは `supabase.from(table)` が select / eq / in / is / order / single と thenable を持つクラスを返し、in-memory の `tables[table]` にフィルタを適用する。`select(..., { head: true })` は count を返す。返す行はコピーしてシャッフルすると順序依存のバグも拾える。
- RLS は再現しないので、閲覧者による差は migration の SELECT ポリシーを読んで別途判断する（SQL の挙動は [[local-sql-verification]]）。

**Why:** `.db-url` や本番 MCP はレビュアーが使わない。一方で「複数画面で同じ値になるか」は読むだけだと入力の形（dedupe の有無・status 絞り込み済みか）の見落としが起きやすい。
**How to apply:** 集計関数の共通化や画面間の値の一致がレビュー観点に挙がったときに使う。関連: [[review-conventions]]
