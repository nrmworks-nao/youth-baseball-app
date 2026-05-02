---
name: パターン: ObjectURL ライフサイクル管理の誤り
description: useEffect cleanup の deps に state 配列を指定すると、追加時に既存URLを誤ってrevokeするパターン
type: project
---

## 状況

F-SCR-002 2回目レビュー（2026-05-02）にて2件発見。3回目レビューで修正確認済み。
4回目レビュー（2026-05-02）にて W-NEW-2 の修正を確認済み。全指摘解消・APPROVE。

### C-NEW-1: useEffect([newImages]) の cleanup によるURL無効化バグ（3回目で修正確認済み）

`scorebook/page.tsx` の以下のパターン:

```ts
useEffect(() => {
  return () => {
    newImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
  };
}, [newImages]);
```

**Why:** deps に `[newImages]` を指定すると、newImages が変化するたびに「前の newImages 全体」をrevokeする。
`setNewImages((prev) => [...prev, ...previews])` で画像を追加した場合、cleanup が前の [A, B] のURLをrevokeするが、
新しいレンダリングでも A, B のプレビューURLを表示に使っているためサムネイルが表示されなくなる。

**正しい修正例:**
- `useEffect(() => { return () => { newImages.forEach(revoke) } }, [])` でアンマウント時のみrevokeする
- または、追加された新しいURLのみをrevokeするよう差分管理する

### W-NEW-1: stripExif での URL.createObjectURL 後の revoke 漏れ（3回目で修正確認済み）

`src/lib/utils/image-resize.ts` の `img.src = URL.createObjectURL(file)` の後、
`img.onload` / `img.onerror` コールバックで `URL.revokeObjectURL(img.src)` を呼んでいない。
最大20枚のアップロードループで呼ばれるため、最大20個のObjectURLがリークする。

**How to apply:** 新規実装でObjectURLを作成した場合は、
必ず使用後（onload/onerror）に revoke しているかをチェックする。

### W-NEW-2 (3回目で新規発見、4回目で修正確認済み): handleUpload 完了後の setNewImages([]) で previewUrl を revoke していない

`scorebook/page.tsx` の `handleUpload` 完了後、`setNewImages([])` を呼ぶ前に各 previewUrl を revoke していない。
アンマウント時の useRef cleanup でカバーされるが、ページに残ったまま複数回アップロードした場合にリークが蓄積する。

**4回目修正内容:** `newImagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl))` を
`getScorebookImages` await より前（317行目）に追加。`setNewImages([])` は320行目で呼ばれるため、
revoke から state クリアまでの間に async があるが、state 変化がないため React 再レンダリングは発生せず実害なし。

**注意事項（Suggestion レベル）:** より厳密には `setNewImages([])` を revoke の直後に置くと
「revoke 済み URL を UI が参照する期間」を完全にゼロにできる。ただし実際的な影響はなく APPROVE。

---

## アルバム upload/page.tsx での再発（2026-05-02 確認）→ fa54d8c で修正確認済み

**W-ALBUMS-1（修正済み）:** `resizeImage()` の `objectUrl` を `onload`/`onerror` の両方で revoke するよう修正された。

**W-ALBUMS-2（修正済み）:** `filesRef` パターン（`useRef` + `useEffect([])`）でアンマウント時に全 `preview` ObjectURL を revoke するよう修正された。
