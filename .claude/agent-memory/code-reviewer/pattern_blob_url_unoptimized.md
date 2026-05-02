---
name: blob URL に unoptimized が必要
description: next/image で blob: URL を src に使う場合は unoptimized が必須。remotePatterns に blob は登録できないため。
type: feedback
---

## ルール

`next/image` の `<Image>` コンポーネントで `src` に `blob:` URL（`URL.createObjectURL()` の戻り値）を渡す場合、必ず `unoptimized` prop を付ける。

**Why:** `next/image` はデフォルトで `/_next/image?url=...` 経由で最適化を試みるが、`blob:` URL は外部ホスト不要の一時URLのため `remotePatterns` に登録できず、ランタイムエラーまたは最適化失敗になる。

**How to apply:** ファイルプレビュー（`URL.createObjectURL`）を `<Image>` に渡すすべての箇所で確認。例: invite/[code]/page.tsx の `player.photoPreview`、scorebook/page.tsx の `img.previewUrl`（こちらは既に unoptimized あり）。

## 発見箇所

- `src/app/(auth)/invite/[code]/page.tsx` 688行目: `player.photoPreview`（blob URL）に `unoptimized` なし（cafbf16/6adbb79 時点で検出）→ **6adbb79 コミットで修正済み（unoptimized 追加）**
- `src/app/(main)/games/[gameId]/scorebook/page.tsx` 619行目: 同じく `previewUrl` だが `unoptimized` あり（正しい）
- `src/app/(main)/albums/upload/page.tsx`: `fp.preview` に `unoptimized` あり（正しい）
