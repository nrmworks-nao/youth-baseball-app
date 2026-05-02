---
name: F-SCR-002 レビュー修正の知見
description: scorebook/page.tsx の大規模レビュー修正で得たパターン（alert/confirm置き換え・アクセシビリティ・EXIF）
type: project
---

## alert/confirm をインラインUIに置き換えるパターン

state で管理するもの:
- `deleteConfirmTarget: T | null` — 削除確認対象
- `showUnmatchedConfirm: boolean` / `pendingUnmatchedCount: number` — 条件分岐確認
- `saveSuccessCount: number | null` — 成功通知
- `saveError: string | null` — 処理エラー

ボタンクリック時は state をセットするだけ、実処理は別関数（confirmXxx / doXxx）に分離する。

**Why:** alert/confirm はモバイルでUXが悪く、shadcn/uiのAlertDialogがない環境でも同等の確認UIを実現するため。

**How to apply:** 今後も同様の確認UIが必要な場合はこのパターンで統一する。

## アクセシビリティ対応（クリック可能divの改善）

`<div onClick>` をキーボード操作可能にするには:
```tsx
role="button"
tabIndex={0}
aria-label="説明テキスト"
onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); action(); } }}
```

テーブルの `<th>` には必ず `scope="col"` を追加する。

## EXIF削除ユーティリティ

`src/lib/utils/image-resize.ts` に `stripExif(file: File): Promise<Blob>` を実装済み。
Canvas経由の再描画でEXIF自動削除。HEIC/HEIFはそのまま返す。
スコアブック画像のように全解像度が必要な場合はリサイズせず（MAX_DIMENSIONで上限のみ設定）。

## URL.createObjectURL のリーク防止（useRef パターン）

`deps=[stateVar]` で useEffect cleanup を書くと、state が変化するたびに cleanup が走り既存の ObjectURL を誤って revoke してしまう。
アンマウント時のみ実行するには `deps=[]` + ref 経由で最新値にアクセスする:

```typescript
const imageListRef = useRef(imageList);
imageListRef.current = imageList;  // レンダリングのたびに最新化

useEffect(() => {
  return () => {
    imageListRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl));
  };
}, []);  // アンマウント時のみ
```

個別削除時は `removeXxx` 関数内でも即座に revoke する。

## モーダルの ARIA 属性

```tsx
<div role="dialog" aria-modal="true" aria-labelledby="dialog-title">
  <h3 id="dialog-title">タイトル</h3>
```

aria-label が適切な場合（画像拡大など）は `aria-labelledby` の代わりに `aria-label` を使う。
閉じるボタンには必ず `aria-label="閉じる"` を付ける。

## saveSuccessCount のゼロ値バグ

`!saveSuccessCount` は 0 のとき true になるため、`saveSuccessCount === null` と明示的に比較する。
同様に数値 state を boolean として使う場合は必ず null チェックを使う。

## HEIC ファイルの EXIF 削除不可警告

HEIC/HEIF ファイルはブラウザ Canvas API で EXIF 削除できないため、アップロード時にユーザーに警告する:
- ファイル選択時に `hasHeic` を判定して `heicWarning` state をセット
- 全画像削除時に `heicWarning` をリセット（`remaining.length === 0` のとき）

## composite key でのリスト key

AI 解析結果など `batting_order` が重複しうる場合は `key={batting_order-raw_name}` のように composite key にする。
