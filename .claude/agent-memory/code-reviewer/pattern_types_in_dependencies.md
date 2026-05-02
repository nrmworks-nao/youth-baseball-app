---
name: @types/xxx を dependencies に置くべきでない
description: @types/* パッケージは TypeScript コンパイル時のみ必要で実行時不要のため devDependencies が正しい
type: feedback
---

@types/* は TypeScript の型情報のみを提供するパッケージであり、ランタイムには不要。
そのため `devDependencies` に置くのが正しい。
`dependencies` に置くと本番バンドルのサイズに影響するわけではないが、npm の慣習違反であり
Vercel 等の本番環境でインストール範囲が広がる副作用がある。

**検出ケース**: 3885f3c で `@types/dompurify` が `dependencies` に配置された。5c33064 で `devDependencies` へ正しく移動済み（修正確認完了）。

**Why:** @types/* は tsc / IDE の型チェックにしか使われない。Node.js 実行時・ブラウザ実行時には読み込まれない。

**How to apply:** 新規パッケージ追加レビュー時に package.json の dependencies / devDependencies 区分を必ず確認する。@types/* が dependencies にあれば Warning として指摘する。
