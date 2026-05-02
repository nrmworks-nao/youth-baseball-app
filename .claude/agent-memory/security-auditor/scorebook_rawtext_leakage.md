---
name: rawText のクライアント漏洩パターン（F-SCR-002）
description: Gemini のレスポンス rawText を JSON.parse 失敗時にクライアントに返す実装。内部 AI 出力の漏洩
type: project
---

`src/app/api/scorebook/analyze/route.ts` の JSON.parse catch ブロックで `{ error: "...", rawText }` をクライアントに返している（112行目）。

rawText には Gemini の生レスポンスが含まれており、デバッグ目的で追加されたと思われるが本番環境では情報漏洩となる。

**修正方法:** `rawText` フィールドをレスポンスから除去し、サーバーログのみに出力する。

**Why:** rawText にはプロンプトの反映・選手名一覧・スコアブックの内容が含まれる可能性があり、チームの個人情報が漏洩する。

**How to apply:** AI API のレスポンスを直接クライアントに返す実装を見たら必ず確認する。
