---
name: forms-no-rhf-zod
description: フォーム実装は React Hook Form + Zod ではなく既存の手書き state 方式に合わせる（リポジトリに RHF/Zod の使用箇所が無い）
metadata:
  type: feedback
---

フォームは React Hook Form + Zod を新規導入せず、既存ページ（admin/shop、albums の報告フォーム等）と同じ
「useState + 送信前の手動チェック + 日本語エラー文言 + isSubmitting で二重送信防止 + 送信失敗はフォーム内に表示」方式で書く。

**Why:** CLAUDE.md / エージェント指示には「React Hook Form + Zod」とあるが、2026-09-23 時点でリポジトリ内に
`useForm(` / `zodResolver` の使用箇所は 1 つも無い（`src/lib/validations/messages.ts` のメッセージ定数のみ存在）。
1 機能のためにライブラリを導入すると既存フォームと流儀が割れ、レビューで指摘される。

**How to apply:** 新しいフォーム（バグ報告・商品リクエスト等）を作るときは、まず `grep -rn "useForm(" src/` で
導入状況を確認し、未導入なら既存の手書き方式に合わせる。上限文字数は DB の CHECK 制約と同じ値を定数にして
`maxLength` と送信前チェックの両方に使う。完了通知は albums ページと同じ固定位置トースト（role="status"、3 秒で自動消去）。
