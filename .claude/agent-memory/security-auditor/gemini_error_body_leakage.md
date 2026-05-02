---
name: Gemini API エラーボディのクライアント漏洩パターン
description: callGemini が throw する Error.message に Gemini API レスポンスボディが含まれ、それが err.message としてクライアントに返るパターン
type: project
---

`src/lib/gemini/client.ts` の `callGemini` は API エラー時に `errorBody` (Gemini の生レスポンステキスト) を `Error.message` に含めて throw する。

`src/app/api/scorebook/analyze/route.ts` の catch ブロックは `err instanceof Error ? err.message : "..."` をクライアントに返すため、Gemini の内部エラーメッセージ（モデル名・クォータ情報等）がクライアントに漏洩する。

**修正方法:** catch ブロックで Gemini 固有エラーを識別し、ジェネリックなメッセージに置換する。またはサーバーログのみに詳細を残し、クライアントには `"AI解析中にエラーが発生しました"` 固定を返す。

**Why:** エラーメッセージには使用モデル名、クォータ残量、APIキー種別のヒントが含まれる場合があり、攻撃者の情報収集に利用される。

**How to apply:** 外部 API（Gemini・LINE 等）のエラーを catch して直接 err.message をクライアントに返す実装を見たら必ず確認する。
