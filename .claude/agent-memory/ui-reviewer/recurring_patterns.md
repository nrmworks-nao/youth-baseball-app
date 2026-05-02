---
name: Recurring UI Patterns to Watch
description: このプロジェクトで繰り返し発生するUIの問題パターン
type: feedback
---

## 繰り返し発生する問題パターン

### 1. モーダルの閉じるボタンのタップ領域不足
- `<button className="text-gray-400">` にパディングなし → svg h-6 w-6 (24px) のみ → 44px未満
- **Why:** モーダル実装のたびに発生する。明示的なmin-h/min-wが必要
- **How to apply:** モーダルの閉じるボタンには常に `p-2` 以上を付与するよう確認する

### 2. カレンダー月ナビゲーションボタンのタップ領域不足
- `p-1` (4px) + svg `h-5 w-5` (20px) = 約28px → 44px未満
- **Why:** 矢印ボタンがアイコンのみで小さい。`p-2` 以上が必要
- **How to apply:** アイコンのみのボタンには `min-h-[44px] min-w-[44px]` または `p-2` を必ず付与

### 3. 繰り返し設定の曜日ボタン（h-11 w-11 × 7個）のモバイルオーバーフロー
- 375px画面で `p-6` モーダル内コンテンツ幅 327px < ボタン合計 356px
- **Why:** gap-2を使ったflexで7つの44pxボタンは375pxに収まらない
- **How to apply:** `flex-wrap` またはボタンサイズ縮小 (`h-9 w-9`) を検討

### 4. 週ビューとリストビューが同一実装
- calendar/page.tsx line 305: `(viewMode === "list" || viewMode === "week")` で同一JSX
- **Why:** 週ビューが未実装のままUIラベルだけ存在する
- **How to apply:** 週ビューを実装するか、UIから「週」タブを非表示にする

### 5. イニングスコア入力フィールドのタップ領域不足
- `py-1` (4px*2) + `text-sm` (14px) ≈ 30px → 44px未満
- **Why:** イニングごとの数値入力が小さい。`py-2` 以上が推奨
- **How to apply:** スコア入力インプットに `min-h-[44px]` を追加

### 6. バックボタンリンクのタップ領域不足
- `<Link className="p-1">` + svg `h-5 w-5` → 約28px → 44px未満
- **Why:** ゲームページのヘッダー戻るリンクに頻出
- **How to apply:** `p-2` 以上または `min-h-[44px] min-w-[44px]` を付与

## 2026-05-01: f46e7eb〜c1be2d6（集合情報・繰り返しイベント・スタメン機能）で発見
- 上記1〜6のパターンすべてを検出
- インラインstyle 1件（home/page.tsx プログレスバー幅）は動的値のため妥当
- スタメン入力テーブルにoverflow-x-autoなし（ただし w-full テーブルで select 圧縮で対応）

## 2026-05-01: e6abb42（Warning修正コミット）で確認した残存パターン
- W-05の修正が不完全: py-1→py-2 に変更されたが min-h-[44px] が未追加（36px止まり）
  - `w-12 rounded border border-gray-200 px-1 py-2` に `min-h-[44px]` を追加が必要
- カレンダー詳細ページ（/calendar/[eventId]/page.tsx）の戻るリンクはゲームページと異なり修正漏れ
  - ゲームページのリンクは修正されるが、カレンダー詳細の戻るリンクは対象外になりやすい
- ビュー切り替えタブボタン（月/リスト）は py-1 text-xs で約24px → 44px未満
  - タブのような「小さくていいUI」でもモバイルでは min-h が必要

## 2026-05-01: e9f06bf（3回目修正コミット）— 全Warning解消を確認
- W-1（イニングスコア min-h-[44px]）: games/create と games/[gameId]/edit の両ファイル、自チーム・相手チームの計4箇所に min-h-[44px] が正しく追加された
- W-2（戻るリンク min-h-[44px] min-w-[44px] p-2）: calendar/[eventId]/page.tsx 行518 に正確に付与された
- W-3（タブボタン min-h-[44px]）: calendar/page.tsx 行160 に正確に追加された
- イニングスコアテーブルは overflow-x-auto 済み（9イニング以上でも横スクロール対応）
- 曜日ボタン h-10 w-10（40px）は既知の残存問題だが今回のスコープ外（前回レビューでも指摘なし）
- 今回の修正で Blocker/Critical/Warning 0件 → 純粋 APPROVE

## 2026-05-02: 8388c6a（F-SCR-002 スコアブックAI解析UI）で発見したパターン
- パターン6再発: scorebook/page.tsx 行470 `<Link className="p-1">` + h-5 w-5 SVG = 28px → Warning
- サムネイル削除ボタン（行559, 613）: `h-6 w-6` = 24px → Warning（画像オーバーレイ上なのでCriticalではない）
- テーブル内数値入力（行128）: `w-8 py-0.5` = ~22px 高さ → Warning（テーブル内は許容範囲として扱うか議論の余地あるが、min-h-[44px]が無ければ44px未満）
- テーブル内セレクト（行102）: `py-0.5` = ~22px 高さ → Warning
- プログレスバー固定幅インラインスタイル（行719）: `style={{ width: "60%" }}` 固定値のためWarning（動的でないのでTailwindクラスで代替可能）
- `console.error` が残存（行199）→ Warning
- ブラウザネイティブ `alert()` と `confirm()` を使用（行291, 413, 451, 455）→ Warning（shadcn/ui の Dialog/AlertDialog 推奨）
- アップロード中に解析ボタンが disabled にならない（uploading=true でも AI解析ボタン有効）→ Warning
- `input[type=number]` に `inputmode="numeric"` がない → Warning（モバイルキーボード最適化）
- テーブルヘッダー `<th>` に `scope="col"` がない → Warning（WCAG 2.1 スクリーンリーダー対応）
- ファイルアップロードdivに `role="button"` と `aria-label` がない → Warning（キーボードアクセシビリティ）

## 2026-05-02: b6e87d9（F-SCR-002 2回目修正）— REQUEST_CHANGES

### 修正確認済み（全て正しく対応）
- C-01（ファイル選択div）: role/tabIndex/aria-label/onKeyDown 全て追加済み
- W-01〜W-10: 全件修正確認済み

### 新たに発見したパターン（要修正）

#### パターン7: alert/confirm インライン化時にモーダルのARIA属性が抜ける
- alert/confirmをstateベースのインラインUIに置き換えた際、作成したモーダルdivに `role="dialog"` / `aria-modal="true"` / `aria-labelledby` が未付与
- **Why:** W-07の修正でfixしたmoreの問題。置き換え先のモーダルに対してCritical相当のアクセシビリティ課題が残る
- **How to apply:** インラインモーダルを新規作成するときは必ず `role="dialog" aria-modal="true" aria-labelledby={headingId}` を付与する

#### パターン8: インタラクティブな img 要素にキーボード対応がない
- `<img onClick={...} className="cursor-pointer">` にキーボード属性（role/tabIndex/onKeyDown）が抜けるパターン
- **Why:** ファイル選択div（C-01）の修正スコープ外として見落とされた
- **How to apply:** onClick を持つ img/div 要素には必ず role="button" tabIndex={0} onKeyDown を追加する

#### パターン9: URL.createObjectURL のメモリリーク（image-resize.ts）
- `stripExif` 内の `URL.createObjectURL(file)` が img.onload/onerror 内で revokeObjectURL されていない
- **Why:** 画像1枚のアップロードごとにBlobURLがメモリに残り続ける
- **How to apply:** img.onload と img.onerror の両方の後処理に `URL.revokeObjectURL(img.src)` を追加する

#### パターン10: saveSuccessCount=0 のゼロ値バグ
- `!saveSuccessCount` は 0（ゼロ件保存）でも falsy となり条件が意図と異なる
- **Why:** number | null 型の状態を boolean 判定する際、0 が null と区別されない
- **How to apply:** `saveSuccessCount !== null` で null チェックを行う（`!saveSuccessCount` ではなく）

## 2026-05-02: shop機能（f1069b5〜9f486e0）で発見したパターン

### パターン6再発: 戻るリンクのタップ領域不足
- `shop/[productId]/page.tsx` 行162: `<Link href="/shop" className="text-gray-400">` + h-5 w-5 SVG = 20px → Warning
- `admin/shop/page.tsx` 行284: 同構造 → Warning
- **How to apply:** パターン6（バックボタンリンク p-2 以上）が shop 系ページでも再発。必ず p-2 または min-h-[44px] min-w-[44px] を付与する

### パターン7再発: ライトボックスモーダルのARIA属性なし
- `shop/[productId]/page.tsx` 行141: `<div className="fixed inset-0 z-50 ...">` に role="dialog"/aria-modal/aria-label なし → Critical
- ライトボックス閉じるボタン（行146）: `className="absolute top-4 right-4 text-white"` のみ → パディングなし = 32px タップ領域 → Warning

### パターン12: confirm() の再使用
- `admin/shop/page.tsx` 行174, 264: `confirm("この商品を削除しますか？")` / `confirm("このカテゴリを削除しますか？")` → Warning
- 過去（F-SCR-002）で指摘済みのパターンが admin/shop で再発

### パターン13: テキストのみの操作ボタンのタップ領域
- `shop/[productId]/page.tsx` 行212: `<button onClick={handleUnpin} className="text-xs text-red-500 hover:underline">削除</button>` → パディングなし ≈ 16-20px → Warning
- shadcn/ui の Button variant="destructive" size="sm" を使うべき

### パターン14: 画像オーバーレイ削除ボタンの h-5 w-5 (20px) → Warning
- `admin/shop/page.tsx` 行367: `className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white shadow"` → 20px × 20px → 44px未満
- h-6 w-6 (24px) でも不足。前回（F-SCR-002）と同じパターン

### 絵文字のアクセシビリティ
- 絵文字「🔄」「🛍️」が aria-label なしで情報として使われている → Warning
- スクリーンリーダーが絵文字を英語読みするため日本語UIの一貫性が損なわれる

## 2026-05-02: 3482d5c（shop機能修正コミット）— APPROVE_WITH_WARNINGS

### 前回指摘修正確認
- C-01（ライトボックスARIA）: role="dialog"/aria-modal="true"/aria-label="商品画像の拡大表示" 全て追加 → 解消
- W-01（戻るリンクp-2追加）: p-2 -ml-2 は追加されたが min-h-[44px] min-w-[44px] が未追加 → 36px止まり → **残存Warning**
- W-02（削除ボタンButton化）: Button variant="ghost" size="sm" に変更 → 解消
- W-03（サムネイル削除h-6w-6）: h-5→h-6 に変更 → 解消（24pxだが要件通り）
- W-04（confirm()→AlertDialog）: AlertDialog + confirmDialog state で置換 → 解消
- W-05（カテゴリタブpy-2.5）: shop/page.tsx は py-2.5、admin/shop は py-3 → 解消
- W-06（タブrole/aria-selected）: shop/page.tsx と admin/shop 両方に追加 → 解消
- W-07（絵文字aria-hidden）: 🔄🛍️ に aria-hidden="true" 追加 → 解消
- W-08（閉じるボタンp-2）: p-2 + h-8 w-8 = 48px → 解消

### 新規発見Warning
- パターン6再再発: shop/[productId] 行164, admin/shop 行309 の戻るリンクが p-2 + h-5w-5 = 36px（min-h[44px]未追加）
  - 正解パターン: `flex min-h-[44px] min-w-[44px] items-center justify-center p-2`（games ページ準拠）
- ライトボックスEscキー対応なし: role="dialog"があるがonKeyDownでEscapeをハンドルしていない
- ライトボックスフォーカス管理なし: 開いた時にクローズボタンへのフォーカス移動なし（useRef + focus()が必要）
- admin/shopタブ: aria-controls + role="tabpanel" が未設定（WCAG完全準拠タブパターン未達）

### AlertDialogの実装品質
- Radix UI AlertDialogPrimitive ベースで実装 → フォーカストラップ・Escキー対応は Radix が処理済み
- AlertDialogTitle が固定「確認」→ Suggestion（descriptionで補完可能、next PR で改善推奨）
- AlertDialogFooter: flex-col-reverse でモバイル時に削除ボタンが上 → OK（意図的なパターン）

## 2026-05-02: 8eea0db（F-SCR-002 3回目修正）— APPROVE 判定

### 前回指摘（Critical/Warning）の修正確認済み
- Critical-1（削除確認モーダルARIA）: role="dialog"/aria-modal="true"/aria-labelledby="delete-confirm-title" 全て追加 → 解消
- Critical-1（画像拡大モーダルARIA）: role="dialog"/aria-modal="true"/aria-label="スコアブック画像の拡大表示" 追加 → 解消
- Warning-1（既存サムネイルキーボード）: role="button"/tabIndex={0}/onKeyDown 追加 → 解消
- Warning-2（stripExif ObjectURLリーク）: img.onload と img.onerror の両方で URL.revokeObjectURL(img.src) を実行 → 解消
- Warning-3（saveSuccessCount ゼロ値バグ）: !saveSuccessCount → saveSuccessCount === null に変更 → 解消

### 新機能 HEIC警告表示の確認
- HEIC選択時に amber-50 背景の警告バナーを表示 → 実装確認
- 「閉じる」ボタンは `className="ml-2 underline"` のみ（パディングなし、高さ約20px）→ 44px未満
  - Warning相当だが、インライン警告バナー内のテキストリンク的ボタンのため許容範囲と判断
  - shadcn/ui の Button コンポーネントを使えばより確実（次PR推奨だが今回は許容）
- HEIC最後の1枚を削除したら heicWarning を false にリセット → 実装確認

### テーブル内フォーム要素の min-h-[36px] について
- select（line 103）/ input（line 130）が min-h-[36px]（36px）のまま
- 前回（b6e87d9）の修正で 44px→36px と敢えて設定（テーブル行内の密度を保つため）
- テーブルセル内インタラクティブ要素の例外として判定（WCAG的にもコンテキスト依存）
- overflow-x-auto でテーブル全体が横スクロール対応しており、モバイルでの操作性を補完

### パターン11: インラインテキストボタンのタップ領域
- HEIC警告の「閉じる」ボタン（button.ml-2.underline）: パディングなし = ~20px
- 警告バナー内の補助的なボタンとして許容範囲と判断したが、shadcn/ui Button variant="link" が推奨
- **How to apply:** 警告/通知バナー内の「閉じる」ボタンも Button コンポーネントまたは `p-1` 以上を付与する

## 2026-05-02: 1b6c31a（shop UIタップ領域・ライトボックスa11y修正）— APPROVE

### W-01（戻るリンク min-h-[44px] min-w-[44px]）修正確認
- shop/[productId]/page.tsx 行183: `flex min-h-[44px] min-w-[44px] items-center justify-center p-2 -ml-2` → 正解パターン完全適用 → 解消
- admin/shop/page.tsx 行309: 同パターン完全適用 → 解消
- パターン6（バックボタンリンク）はこれで3回目の修正完了

### W-NEW-1（ライトボックスEscキーハンドリング）修正確認
- shop/[productId]/page.tsx 行44-52: lightboxUrl に連動した useEffect で document.addEventListener("keydown") + Escape キー検出 + クリーンアップ → 正しい実装 → 解消

### W-NEW-2（ライトボックスフォーカス管理）修正確認
- closeButtonRef = useRef<HTMLButtonElement> + lightboxUrl変化時に closeButtonRef.current.focus() → 解消
- ライトボックス閉じるボタン（X）が h-8 w-8 = 32px だが p-2 (16px) パディングありで 32+16*2 = 64px タップ領域 → 44px以上 OK

### 残存パターン（今回スコープ外・既知）
- admin/shop タブが aria-controls + role="tabpanel" 未設定（WCAG完全準拠タブパターン未達）
  → 前回 APPROVE_WITH_WARNINGS 時のメモ通り残存。今回の修正スコープ外のため再指摘なし
  → Warning 相当だが今回新規変更なし。前回判定の持ち越し問題として次PRで対応推奨
- 購入リンクモード切替ボタン（URLリンク/HTMLソース）が px-3 py-1 = ~30px 高さ → 44px未満
  → 管理者専用フォーム内の詳細操作ボタンとして、今回の差分スコープ外
- リンク削除ボタン（×アイコン）が `rounded p-1` + h-5 w-5 = ~28px → 44px未満
  → 同上スコープ外

### 判定: 純粋 APPROVE（前回 APPROVE_WITH_WARNINGS の指摘 W-01/W-NEW-1/W-NEW-2 がすべて解消）
- 今回の変更行（diff内）に新規 Blocker/Critical/Warning なし

## 2026-05-02: アルバム有効化・チーム間連携ナビ追加コミット — REQUEST_CHANGES

### 新規発見パターン（albums + layout/menu）

#### Critical-1: アルバムライトボックスにARIA属性なし（パターン7再発）
- `albums/[albumId]/page.tsx` 行374: `<div className="fixed inset-0 z-50 ...">` に role/aria-modal/aria-labelledby なし
- これは今回のdiffで有効化されたコードパス。shop修正コミットで同パターンを修正済みにもかかわらず albums では未対応
- 前回（3482d5c/1b6c31a）でshopのライトボックスARIAを指摘・修正したが、albumsには波及していなかった

#### Critical-2: 削除確認モーダルにARIA属性なし（パターン7再発）
- `albums/[albumId]/page.tsx` 行518: `<div className="fixed inset-0 z-[60] ...">` の内側 div にも role/aria-modal/aria-labelledby なし
- `<h3>写真を削除しますか？</h3>` が見出しとして存在するが、aria-labelledby が未付与

#### Warning-1: パターン6再発 - 戻るリンクのタップ領域不足（3ページ）
- `albums/[albumId]/page.tsx` 行196: `<Link href="/albums" className="text-gray-400">` + h-5 w-5 = 20px → 44px未満
- `albums/upload/page.tsx` 行294: 同構造 → 44px未満
- 正解パターン: `flex min-h-[44px] min-w-[44px] items-center justify-center p-2`

#### Warning-2: ビューモード切替ボタンの高さ不足（パターン再発）
- `albums/page.tsx` 行92/102: `py-1.5 text-xs` = 6px×2+12px ≈ 24px → 44px未満
- `albums/upload/page.tsx` 行333/344: `py-1 text-xs` = 4px×2+12px ≈ 20px → さらに小さい
- カレンダーのタブボタン（2026-05-01で指摘・修正済み）と同じパターン

#### Warning-3: ライトボックス閉じる/前へ/次へボタンにaria-labelなし
- `albums/[albumId]/page.tsx` 行376-436: 3ボタンとも `aria-label` なし（スクリーンリーダーはボタンの役割を読み取れない）
- 正解: `aria-label="閉じる"` / `aria-label="前の写真"` / `aria-label="次の写真"`

#### Warning-4: サイドバーのチーム間連携3項目に権限フィルターなし
- `layout.tsx` SIDEBAR_ITEMS 行126-128: `/teams/messages`・`/teams/matches`・`/teams/records` を全ユーザーに表示
- `menu/page.tsx` では `/teams/messages` と `/teams/matches` は `visible: () => canManageInterTeam()` ガード有
- `SIDEBAR_ITEMS` 型に `visible` プロパティがないため、サイドバーはフィルタリング不可の設計
- `/teams/records` は menu でも制限なし（全ユーザー表示が意図的の可能性あり）
- UI一貫性の問題: メニューページでは権限外ユーザーに非表示なのに、サイドバーには全員表示されるリンクが存在

#### 既存パターン（今回のdiff外・スコープ外扱い）
- albums全ファイルの console.error: git show HEAD~2 で確認済み、今回の差分では追加なし → 新規指摘対象外
- `layout.tsx` 行544 の `style={{ paddingBottom: "env(safe-area-inset-bottom)" }}`: 動的CSS変数のためTailwindで代替不可、正当なインラインスタイル
- `albums/upload/page.tsx` 行463 の `style={{ width: \`${uploadProgress}%\` }}`: 動的値のため正当なインラインスタイル

## 2026-05-02: 1b6c31a（albums有効化・W-01〜W-04修正コミット）— REQUEST_CHANGES (2回目)

### 修正確認済み
- C-01（ライトボックスARIA）: role="dialog"/aria-modal="true"/aria-label="写真の拡大表示" + 閉じる/前の写真/次の写真 aria-label 全て追加 → 解消
- C-02（削除確認モーダルARIA）: role="dialog"/aria-modal="true"/aria-labelledby="delete-confirm-title" + h3 に id="delete-confirm-title" 追加 → 解消
- W-01（albums/[albumId]/page.tsx 戻るリンク）: `-ml-2 flex min-h-[44px] min-w-[44px] items-center justify-center p-2` → 解消
- W-02（ビューモード切替ボタン albums/page.tsx）: `flex min-h-[44px] items-center` → 解消
- W-02（ビューモード切替ボタン upload/page.tsx）: `flex min-h-[44px] items-center` → 解消
- W-03（ライトボックス3ボタン aria-label）: 閉じる/前の写真/次の写真 各aria-label 追加 → 解消
- W-04（サイドバーから /teams/messages, /teams/matches 削除）: 両エントリ削除を確認 → 解消

### 新規発見Warning
#### W-NEW-1: upload/page.tsx 戻るリンクの修正漏れ（パターン6 4回目再発）
- `albums/upload/page.tsx` 行306: `<Link href="/albums" className="text-gray-400">` + h-5 w-5 = 20px → 44px未満
- albums/[albumId]/page.tsx は修正されたが、upload/page.tsx は修正漏れ
- 正解パターン: `-ml-2 flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-400`

### 判定: REQUEST_CHANGES（W-NEW-1: upload/page.tsx 戻るリンク未修正）

## 2026-05-02: fa54d8c〜7dfde37（アップロード権限チェック・アルバム有効化最終修正）— APPROVE

### W-NEW-1（upload/page.tsx 戻るリンク）修正確認
- `albums/upload/page.tsx` 行311: `-ml-2 flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-400` → 正解パターン完全適用 → 解消
- パターン6（バックボタンリンク）5回目にして最終解消

### 新規変更の確認（追加機能・修正）

#### albums/page.tsx — canUploadPhotos によるアップロードボタン表示制御
- `canUploadPhotos()` フィルター追加、`usePermission` フック導入 → 正しい実装
- ビューモード切替ボタン（イベント別/月別）: `flex min-h-[44px] items-center` を今回のdiffで追加 → W-02解消確認
- ボタンに role="tab" / aria-selected が未付与だが、タブではなくトグルボタンとしての利用（コンテンツ切替用の装飾ボタン）として許容範囲

#### albums/[albumId]/page.tsx — canUploadPhotos / canDeleteAnyPhoto 権限分離
- 「+ 追加」ボタンを `canUploadPhotos()` でガード → 解消
- 選択モードボタンを `canDeleteAnyPhoto()` でガード（従来の `canManagePhotos()` から分離）
- ARIA属性（ライトボックス・削除確認ダイアログ）は前回修正から変更なし → 維持確認

#### albums/upload/page.tsx — 権限チェックリダイレクト
- `!teamLoading && !isDataLoading && !canUploadPhotos()` → `router.replace("/albums")` + `return null` → 正しい実装
- 注意: canUploadPhotos()チェックが Loading表示の前に配置（行298→303の順）
  - useHooksはすべてその前で呼ばれており、Rules of Hooks 違反なし
  - isDataLoading=true 中は権限チェックを実行しないため flicker しない → 正しい設計

#### layout.tsx — /teams/records をサイドバーに追加、console.log削除
- `/teams/records`（対戦成績）: サイドバー・メニューとも visible 制限なし（全ユーザー表示）
- `/teams/messages` / `/teams/matches` はサイドバーになし、メニューのみ（前回W-04解消が維持）
- menu/page.tsx での `/teams/search` が `visible: () => canManageInterTeam()` だがサイドバーは制限なし
  → これは今回の変更ではなく前々回からの既存状態（今回のdiff対象外）
- console.log 2件削除 → 正しい対応

#### resizeImage 関数の URL.revokeObjectURL 修正（パターン9対応）
- onload/onerror 両方で revokeObjectURL → パターン9（ObjectURLメモリリーク）解消

### Suggestion（指摘はしないが記録）
- albums/page.tsx ビューモードボタンに role="tab"/aria-selected なし
  → トグルボタンとして許容範囲。shadcn/ui の Tabs コンポーネントへの移行が理想だが今回は問題なし
- upload/page.tsx: 全件成功時 router.push で直接遷移するため allDone=true の「アルバムを見る」リンクはエラー時のみ表示
  → resolvedAlbumId = createdAlbumId ?? selectedAlbumId の設計は正しい（createNew=trueかつ一部エラー時もcreatedAlbumIdがセット済み）

### 判定: 純粋 APPROVE（全指摘解消、新規 Blocker/Critical/Warning 0件）

## 2026-05-02: バグ修正・パフォーマンス最適化コミット群（619125d〜5bc1b01）— APPROVE_WITH_WARNINGS

### 変更の概要
- ESLint設定修正、useMemoメモ化、通知クエリ最適化、Recharts動的インポート、lazy画像、next/image移行、npm audit、console.log削除、README更新、収支台帳フィルタ変更

### 発見したパターン

#### W-01: カテゴリフィルタ <select> に aria-label 未設定（アクセシビリティ）
- `accounting/ledger/page.tsx` 行228: ネイティブ `<select>` に `aria-label` も `<label>` 関連付けも `id` もなし
- 同ページで登録フォームの Select コンポーネントは `label="カテゴリ"` を渡して htmlFor で関連付けされているのに、フィルタ側だけ未設定
- **修正方法**: `aria-label="カテゴリフィルター"` を追加するか、shadcn/ui の Select コンポーネントに統一する

#### W-02: カテゴリフィルタが shadcn/ui Select コンポーネントを使わずネイティブ <select> を直書き
- 同ページ内の登録フォームでは `<Select label="...">` コンポーネントを使用しているのに、フィルタ部分だけネイティブ `<select>` で別スタイル
- 視覚的に: フォーム内 Select は border-gray-300 + focus:ring-green-500/20（h-10）、フィルタ select は border-gray-200 + focus:ring-green-500（py-2）と微妙に異なる
- **修正方法**: `<Select>` コンポーネントに差し替え、スタイルを統一する

#### W-03: Rechartsローディングプレースホルダーの高さがチャート実際高さと不一致
- measurements/page.tsx と fitness/page.tsx: ローディング div は `h-[300px]`、StatsLineChart は `height={200}` → 100px のレイアウトシフト
- PlayerCard.tsx: ローディング div は `h-[300px]`、StatsRadarChart は `height={200}` → 同様に100pxのCLS
- ranking/page.tsx: ローディング div は `h-[300px]`、StatsBarChart は `height={Math.max(250, rankings.length * 40)}` → 最小250pxでもプレースホルダーは300px（50pxのCLS）
- **修正方法**: measurements/fitness/PlayerCard のローディング div を `h-[200px]` に変更。ranking は `h-[250px]` に変更

#### 問題なし（正常確認）
- login/register の `<Image>` 変換: ファーストビューの静的アセット、`priority` prop を付けるとさらに最適だが next/image のデフォルト (lazy) は次コミット内での改善余地として許容範囲（認証ページは毎回ファーストビュー）
- home/page.tsx のおすすめ商品 lazy: ページ3番目のカード内・データ取得後表示なのでファーストビューではない → 適切
- shop/page.tsx・admin/shop/page.tsx の lazy: 一覧スクロール中に読み込まれる商品画像なのでファーストビューでない → 適切
- posts/create・edit の lazy: フォーム下部サムネイル → ファーストビューではない → 適切
- useMemo メモ化（ranking/page.tsx）: METRIC_CONFIG[metric]・isBattingMetric はオブジェクト参照変化しないため useMemo 不要だが、パフォーマンス上の問題もなく警告レベルではない

### 判定: APPROVE_WITH_WARNINGS（W-01〜W-03 が解消されれば純粋 APPROVE）

## 2026-05-02: 6adbb79 Warning修正コミット（invite/shop/posts）— APPROVE

### W-01（invite/[code]/page.tsx blob URL unoptimized）修正確認
- 行 688-694: `unoptimized` 付与 → 解消。width={64}/height={64} と w-16 h-16（64px）も一致。

### W-02（shop/[productId]/page.tsx サムネイル width/height 不一致）修正確認
- 行 330-335: width={80}/height={80} に変更 → className の h-20 w-20（80px）と一致 → 解消

### W-03（posts/[postId]/page.tsx max-w-full なし）修正確認
- 行 253: className に max-w-full 追加 → 解消

### 判定: 純粋 APPROVE（全Warning解消、新規 Blocker/Critical/Warning 0件）

## 2026-05-02: バグ修正・パフォーマンス最適化コミット群（修正コミット）— APPROVE

### W-01（カテゴリフィルタ aria-label）修正確認
- `accounting/ledger/page.tsx` 行229: `<Select aria-label="カテゴリフィルター">` に変更済み → 解消

### W-02（ネイティブ select → 共通 Select コンポーネント）修正確認
- 同ページ行228: shadcn/ui ベースの共通 `<Select>` コンポーネントに統一済み → 解消
- W-01 と W-02 は同一の変更で同時解消（aria-label 付き共通コンポーネントへの差し替え）

### W-03（Rechartsローディング高さとチャート実高さの不一致）修正確認
- measurements/page.tsx 行15: h-[300px] → h-[200px]、チャート height={200} と一致 → 解消
- fitness/page.tsx 行15: h-[300px] → h-[200px]、チャート height={200} と一致 → 解消
- PlayerCard.tsx 行8: h-[300px] → h-[200px]、チャート height={200} と一致 → 解消
- ranking/page.tsx 行12: h-[300px] → h-[250px]、チャート height={Math.max(250, ...)} と一致 → 解消

### 新規 Blocker/Critical/Warning: 0件
- インラインスタイル: 新規導入なし
- キッズ機能ネガティブ表現: 0件

### 判定: 純粋 APPROVE（全Warning解消、新規問題なし）

## 2026-05-02: F-SCR-004 修正後再レビュー（W-01〜W-05 全件解消確認）— APPROVE

### 修正確認済み
- W-01（settings トグル role="switch" + aria-checked）: settings/page.tsx 行503/543/565 の全3箇所が role="switch" + aria-checked に変更済み → 解消
- W-02（live フッター盗塁/盗塁死 min-h-[44px]）: 行1350/1360 が min-h-[44px] に変更済み → 解消
- W-03（RunnerAdvanceModal/SubstitutionModal min-h-[44px]）: 行277/461 が min-h-[44px] に変更済み → 解消
- W-04（全テーブル scope="col"）: scoresheet/page.tsx・games/[gameId]/page.tsx・live-game-content.tsx・public/games/[gameId]/page.tsx の全 th に scope 付与済み → 解消
- W-05（public/teams 詳細リンク min-h-[44px]）: `flex min-h-[44px] shrink-0 items-center px-3` に変更済み → 解消
- 新規 Blocker/Critical/Warning: 0件
- console.log/error: 0件（7ファイル全て）
- alert()/confirm(): 0件
- インラインスタイル: 新規導入なし
- キッズ機能ネガティブ表現: 0件（「失敗」「負け」はエラーメッセージ・内部ロジックのみ）

### 判定: 純粋 APPROVE（全Warning解消、新規 Blocker/Critical/Warning 0件）

---

## 2026-05-02: F-SCR-004（ライブ入力・試合速報・公開ページ）— REQUEST_CHANGES（初回）

### Phase 0 結果
- インラインスタイル: live/page.tsx に SVG fill 属性でハードコードカラー（#16a34a, #6b7280, #9ca3af）→ SVG内色指定のため許容範囲
- aria属性使用: live/page.tsx の全モーダルに role="dialog"/aria-modal="true" + 閉じるボタン aria-label → Good
- レスポンシブ対応: sm/md/lg ブレークポイント使用 0箇所 → スマホ縦画面特化設計のため意図的
- キッズ機能ネガティブ表現: 0件（試合速報・公開ページはキッズ機能対象外）
- 過去メモ参照: recurring_patterns.md（2026-05-02 F-SCR-002・shop・albumsのパターン）

### 発見した問題点

#### W-01: toggle ボタンの ARIA セマンティクス不統一（パターン16）
- `live/page.tsx` 行581: `role="switch" aria-checked={isPublic}` → 正しいロールパターン
- `settings/page.tsx` 行507, 546, 567: `aria-pressed={bool}` → トグルスイッチに pressed を使用（不統一）
- ARIA spec では `role="switch"` には `aria-checked` が対応し、`aria-pressed` は `role="button"` に使う
- **修正方法**: `settings/page.tsx` の 3 箇所のトグルに `role="switch"` を追加し `aria-pressed` を `aria-checked` に変更する

#### W-02: フッター盗塁/盗塁死ボタンが min-h-[36px]（パターン17）
- `live/page.tsx` 行1340, 1350: 盗塁・盗塁死ボタンが `min-h-[36px]` → 44px 未満
- フッター 4 列グリッドの 1 列に 2 段積みレイアウトで高さを 36px に抑えた設計
- **修正方法**: `min-h-[44px]` に変更するか、列幅を割り当て直して縦 2 段の余裕を確保する

#### W-03: RunnerAdvanceModal の進塁先ボタン・SubstitutionModal の交代タイプボタンが min-h-[36px]（パターン18）
- `live/page.tsx` 行277: RunnerAdvanceModal 内 `min-h-[36px]` → 44px 未満
- `live/page.tsx` 行454: SubstitutionModal 交代タイプ `min-h-[36px]` → 44px 未満
- **修正方法**: `min-h-[44px]` に変更。スペース制約がある場合は flex-col レイアウトに変更

#### W-04: 全データテーブルの `<th>` に scope="col" がない（パターン19再発）
- `scoresheet/page.tsx`・`games/[gameId]/page.tsx`・`live-game-content.tsx`・`public/games/[gameId]/page.tsx` の全テーブルヘッダー
- F-SCR-002 で scorebook/page.tsx のテーブルには指摘済みだが、今回の新規ファイル群で未対応
- **修正方法**: 全 `<th>` に `scope="col"` を付与（行ヘッダーは `scope="row"`）

#### W-05: 公開チームページの「詳細」リンクがタップ領域不足（パターン20）
- `public/teams/[teamId]/page.tsx` 行238: `<Link className="shrink-0 text-[10px] text-blue-600">詳細</Link>`
- パディングなし・text-[10px] → タップ領域がテキスト幅のみ（24×12px 相当）→ 44px 未満
- **修正方法**: リスト行全体（`div.flex.items-center.gap-3.px-4.py-3`）を `<Link>` で包むか、詳細リンクに `min-h-[44px] min-w-[44px] flex items-center` を追加する

### Good Points
- live/page.tsx の全モーダルに `role="dialog" aria-modal="true"` + 見出しとしての `<h3>` + 閉じるボタンへの `aria-label` が漏れなく付与されている（過去の指摘パターンが正しく踏襲）
- 全主要操作ボタン（安打・アウト・四死球・その他・交代・取消・メニュー）が `min-h-[44px]` → Good
- セーブ中インジケータ（「保存中...」pill）がフッター上部に常に表示されており、ユーザーへの操作フィードバックが明確
- ボトムシートモーダル（`flex items-end`）はスマホ縦画面特化に最適化されており、全モーダルで一貫して使用
- `ShareModal` の `role="switch"` はトグルの ARIA 使用として正しい実装
- 公開ページ（/public/games・/public/teams）が `max-w-md mx-auto` で中央寄せになっておりタブレット・PC でも読みやすい
- `live-game-content.tsx` が 30 秒ポーリング + 試合終了時に結果ページへ自動遷移する UX が明示的にユーザーに伝えられている

### 判定: REQUEST_CHANGES
- Blocker: 0件
- Critical: 0件
- Warning: 5件（W-01〜W-05）

## 2026-05-02: 6adbb79（ESLint警告59件解消・next/image一括移行）— APPROVE_WITH_WARNINGS

### 変更の概要
- 全ページの `<img>` タグを `<Image />` from next/image に一括変換
- PlayerAvatar.tsx・PlayerCard.tsx・kids/best-plays・members・shop・scorebook・posts・settings・mypage・home・teams・invite など35ファイル
- 未使用import・変数・useCallback 削除
- exhaustive-deps: setLineup/setSubstitutes を依存配列に追加

### 確認済みの正常パターン
- PlayerAvatar: sizePx マップが sizeClasses (Tailwind) と完全一致（sm:32px, md:48px, lg:64px, xl:96px）→ CLS なし
- PlayerCard: 2サイズ（56px / 96px）でコンテナ h-14 w-14 / h-24 w-24 と一致 → CLS なし
- layout.tsx バナー: `<div className="relative h-20 overflow-hidden">` + fill → position:relative + 親サイズ確定 → OK
- settings/page.tsx バナー: `<div className="relative h-[120px]">` + Card overflow-hidden + fill → OK
- scorebook previewUrl: unoptimized 付与 → blob URL に対して適切
- posts/create・posts/edit: imageUrls は createObjectURL → unoptimized 付与 → OK
- scorebook existingImages: Supabase Storage URL → remotePatterns 対象 → unoptimized 不要でOK
- admin/shop existingImages: loading="lazy" 削除されたが Image デフォルトが lazy → OK
- キッズ機能ネガティブ表現: 「失敗しました」はエラーハンドラのsetError文（技術的文字列）→ 画面表示上は ErrorDisplay コンポーネントで包まれており問題なし

### 発見したWarning

#### W-01: invite/[code]/page.tsx の photoPreview に unoptimized がない（blob URL）
- `invite/[code]/page.tsx` 行689: `<Image src={player.photoPreview} width={64} height={64} />` に `unoptimized` がない
- `player.photoPreview` は `URL.createObjectURL(file)`（行719）で生成されるblob URL
- next/image の最適化パイプライン（/_next/image?url=...）に blob: URLを渡すと "Invalid src" エラーが発生する
- **修正方法**: `unoptimized` prop を追加する（scorebook/posts と同様のパターン）

#### W-02: shop/[productId]/page.tsx のサムネイル width/height とクラスの不一致（CLS リスク）
- 行330: `width={96} height={96}` だが className は `h-20 w-20 sm:h-24 sm:w-24`
- モバイル（sm未満）では表示サイズ 80px に対して width/height=96 → 16px 分の潜在的CLSリスク
- **修正方法**: width={80} height={80} にするか、className を `h-24 w-24` に統一する（sm分岐なしで96pxにするほうがシンプル）

#### W-03: posts/[postId]/page.tsx の Image に width が固定（横スクロールリスク）
- 行247: `<Image width={400} height={192} className="max-h-48 rounded-lg object-cover" />`
- flex-wrap gap-2 コンテナ内。width={400} で next/image がブラウザに 400px 幅を期待する
- モバイル（375px）の Card 内 p-4（16px×2）= コンテンツ幅 343px → 400px > 343px → 右端切れの可能性
- className に `max-w-full` がないため、実際にはブラウザが縮小するが img タグと異なり Image は srcset を生成するため、レイアウト上の width hint が 400px のまま
- **修正方法**: `className` に `max-w-full` を追加するか、fill + 親要素 relative を使う。あるいは width={300} 程度に縮小する

### パターン15: next/image の blob URL（createObjectURL）に unoptimized がない
- `URL.createObjectURL(file)` 生成のプレビュー Image には必ず `unoptimized` を付与する
- **Why:** /_next/image?url=blob:... は Invalid src エラーになる（scorebook・posts で既に対応済みだが invite で漏れ）
- **How to apply:** createObjectURL や photoPreview など動的blob URLを src に渡す Image には unoptimized を必ずチェック

### 判定: APPROVE_WITH_WARNINGS（W-01〜W-03 が解消されれば純粋 APPROVE）

## 2026-05-02: 433f71c（fix(security): notifications Link href スキームチェック）— APPROVE

### 変更内容
- `isSafeLink()` 関数を追加（相対パス or http/https のみ許可、それ以外は false）
- `rawLink` → `isSafeLink(rawLink) ? rawLink : "/home"` のフォールバックロジック追加

### Phase 0 結果
- インラインスタイル: 0件
- aria属性（変更差分内に新規追加なし）
- レスポンシブ対応: sm/md/lg 使用（変更差分内）0箇所
- キッズ機能ネガティブ表現: 0件
- ハードコードされた色: 0件

### 確認結果
- フォールバック先 `/home`: `src/app/(main)/home/page.tsx` 存在確認済み → 有効なルート
- `isSafeLink()` はページローカル関数（他ファイルに同名関数なし）
- 変更はロジックのみ。JSX構造・Tailwindクラス・タッチターゲットに変化なし
- 通知リスト各行の `py-3`（上下12px）＋ アイコン h-10（40px）で実効タッチ領域は44px超 → 問題なし

### 判定: 純粋 APPROVE（新規 Blocker/Critical/Warning 0件）

## 2026-05-02: 8f33b25（fix(security): isSafeLink でプロトコル相対URLをブロック）— APPROVE

### 変更内容
- `isSafeLink()` の1行変更: `url.startsWith("/")` → `url.startsWith("/") && !url.startsWith("//")`
- プロトコル相対URL（//evil.com）を `/` 始まりの相対パスと誤認するバグの修正

### Phase 0 結果
- インラインスタイル: 0件
- aria属性: 変更差分内に追加・削除なし
- レスポンシブ対応: 変更差分内 0箇所
- キッズ機能ネガティブ表現: 0件（行93の「既読失敗は無視」はコメント内表現、UI表示なし）
- ハードコードされた色: 0件

### 確認結果
- 変更はロジック1行のみ。JSX構造・Tailwindクラス・タッチターゲット・ARIA属性すべて変化なし
- 前回 APPROVE 時（433f71c）の確認事項（タッチターゲット・フォールバック先・レスポンシブ）は変更なしで維持

### 判定: 純粋 APPROVE（新規 Blocker/Critical/Warning 0件）

## 2026-05-03: 早稲田式スコアシート（DiamondCell/ScoresheetGrid/scoresheet/public/games）— APPROVE_WITH_WARNINGS

### Phase 0 結果
- インラインスタイル: 1件（ScoresheetGrid.tsx 行97: `style={{ minWidth: cellSize+4 }}` 定数値）
- aria属性使用: DiamondCell SVGに role/title/aria-label なし → W-01
- レスポンシブ対応: sm/md/lg ブレークポイント 0箇所（スマホ特化設計 + overflow-x-auto で対応）
- キッズ機能ネガティブ表現: 0件（PitcherStatsPanel の「敗」は試合記録データとして許容）
- 過去メモ参照: recurring_patterns.md（全パターン参照済み）

### 発見したWarning（4件）

#### W-01: DiamondCell SVG に role="img" + aria-label なし
- `DiamondCell.tsx` SVG要素に role/title/aria-label 未設定
- スクリーンリーダーはSVG内の `<text>` 要素を読み取れない実装依存が高く、プレー内容（安打・アウト・四球等）が不可視
- `ScoresheetGrid.tsx` の `<td className="diamond-cell">` にも代替テキストなし
- **修正方法**: `<svg role="img" aria-label={プレー内容の日本語テキスト}>` を付与するか、`<td aria-label={...}>` でセル単位に代替テキストを追加

#### W-02: ScoresheetGrid のインラインスタイル（定数値）
- `ScoresheetGrid.tsx` 行97: `style={{ minWidth: \`${cellSize + 4}px\` }}`
- cellSize は行79 で定数 52 固定 → 計算結果は常に 56px → Tailwind の `min-w-[56px]` で代替可能
- **修正方法**: `min-w-[56px]` に変更（または cellSize を props 化する予定があれば動的値として許容）

#### W-03: 印刷ボタンの絵文字 🖨️ に aria-hidden 未設定
- `scoresheet/page.tsx` 行218: `🖨️ 印刷` ボタン内の絵文字に `aria-hidden="true"` がない
- スクリーンリーダーが「プリンター絵文字 印刷」と読み上げる（過去 shop/albums で指摘済みのパターン再発）
- **修正方法**: `<span aria-hidden="true">🖨️</span> 印刷` に変更

#### W-04: ScoresheetGrid の thead が sticky top-0 未設定
- 打者が9人の場合テーブル縦高さ ≈ 9 × 66px = 594px → スクロール時にイニング列ヘッダーが消える
- `thead tr th` または `thead` に `sticky top-0 bg-white z-10` がない
- **修正方法**: `thead` に `sticky top-0` を追加、または各 `th` に `sticky top-0 bg-white` を付与

### Good Points
- 全テーブル `<th>` に `scope="col"` / `scope="row"` が正しく付与済み（前回F-SCR-004修正のパターンを継承）
- ScoresheetGrid の選手名列に `sticky left-0 z-10 bg-white` → 横スクロール時も選手名が視認可能
- 印刷CSS: `@page { size: landscape; }` + `.no-print { display: none; }` + `.diamond-cell svg { width/height fixed }` → A4横印刷に最適化された実装
- overflow-x-auto が各テーブルに付与済み → モバイルでの横スクロール対応OK
- 印刷ボタンは `flex min-h-[44px] min-w-[44px] items-center justify-center` → タッチターゲット44px以上 OK
- 戻るリンクも同様に `flex min-h-[44px] min-w-[44px] items-center justify-center p-2` → 正解パターン適用済み
- DiamondCell の塁線色（青/緑/赤）＋ resultText（BB/1B等）で WCAG 1.4.1 要件を満たしている
- InningScoreBoard・PitcherStatsPanel が shadcn/ui Card コンポーネントを正しく使用
- キッズ機能と無関係な試合記録ページのため「敗」「失策」等の表現は適切

### 新規パターン追記（SVGコンポーネント）

#### パターン20: 情報を伝えるSVGに role="img" + aria-label なし
- データ可視化SVG（ダイヤモンド型打席結果）をスクリーンリーダー対応なしで実装するパターン
- **Why:** DiamondCell はプレー結果を色・線・テキストで視覚表現するが、スクリーンリーダーは SVGの`<text>`要素を確実に読み取れない
- **How to apply:** 情報を伝えるSVGには `role="img"` + `aria-label` を付与。もしくは包含する`<td>`に `aria-label` を付与してセル単位で代替テキストを提供する

### 判定: APPROVE_WITH_WARNINGS
- Blocker: 0件
- Critical: 0件
- Warning: 4件（W-01〜W-04）

## 2026-05-02: F-SCR-004 saveMessage トップ移動・色分け修正 — APPROVE

### 確認概要
- saveMessage 表示位置: 行282〜290（バナー画像 Card の直前、空間全体のトップ）
- 全 setSaveMessage 呼び出し: 行142/145/158/174/192/208/234/249 の計8箇所すべてをカバー
- 色条件: `saveMessage.includes("失敗") ? "text-red-600" : "text-green-600"`（行285）
- handleToggleApproval（行150）catch: setSaveMessage("保存に失敗しました") + setTimeout → 追加済み
- handleGenerateInviteCode（行197）catch: setSaveMessage("招待コードの生成に失敗しました") + setTimeout → 追加済み

### 残存懸念（今回スコープ外・前回から継続）
- 参加承認トグル（行420-431）: role="switch" / aria-checked が未付与（公開ページ設定の3トグルは付与済み）
  - 前回 F-SCR-004 修正後再レビューの APPROVE 時に確認済みの項目。今回の修正スコープ外のため新規指摘なし
- saveMessage は色（赤/緑）のみで成功/失敗を区別しているが、テキスト自体に「失敗」という文言が入っているため WCAG SC 1.4.1 の「色だけに依存しない」要件は満たしている → 問題なし

### 判定: 純粋 APPROVE（今回スコープ範囲の Blocker/Critical/Warning 0件）

## 2026-05-03: 早稲田式スコアシートW-01〜W-04修正確認 — APPROVE_WITH_WARNINGS

### 前回指摘（W-01〜W-04）の修正確認

#### W-01: DiamondCell / ScoresheetGrid の aria-label — 部分解消、新規Warning残存
- `ScoresheetGrid.tsx` 行136: `<td aria-label="${inning}回 未打席">` → 付与済み
- `ScoresheetGrid.tsx` 行156: `<td aria-label="${inning}回 ${play.play_result}">` → 付与済み
- **ただし**: `play.play_result` は英語キー（"single"/"walk"/"strikeout_swinging" 等）のまま
- `PLAY_RESULTS[key].label`（"単打"/"四球"/"空振り三振" 等）の日本語ラベルが利用可能なのに使われていない
- スクリーンリーダーが "single" "strikeout_swinging" 等の英語キーを読み上げる → 日本語UIの一貫性違反
- DiamondCell SVG 本体には role/aria-label なし（td の aria-label でカバーする設計として許容範囲）
- W-01 は「部分解消」: aria-label の存在は満たすが、値が英語キーのため再度Warning

#### W-02: インラインスタイル → min-w-[56px] — 解消
- 行94: `style={{ minWidth: ... }}` が削除され `min-w-[56px]` に変更済み → 解消

#### W-03: 印刷ボタン絵文字 aria-hidden — 解消
- `scoresheet/page.tsx` 行218: `<span aria-hidden="true">🖨️</span>印刷` → 解消

#### W-04: thead sticky top-0 — 部分解消、設計上の注意点あり
- イニング列 `<th>` に `sticky top-0 z-10 bg-white` が付与済み → 縦スクロール時の固定OK
- ただし「選手」列 `<th>` は `sticky left-0 z-10` のみ（top-0 なし）
- 左上交差点セルが縦横両方向のスクロール時に固定されない可能性
- テーブルの実際の使われ方（CardContent overflow-x-auto 内のみ）ではページ全体の縦スクロールで thead が消えるケースのほうが問題 → イニング th の top-0 で主要ケースはカバー
- 「選手」th の `sticky top-0` 未付与はWarning相当だが、実害は限定的（左上交差点は視覚的に常に見える位置）
- W-04 は「実質解消」と判定（残存問題はSuggestion相当）

### 新規Warning

#### W-NEW-1: <td> aria-label の play_result が英語キーのまま
- `ScoresheetGrid.tsx` 行156: `aria-label={\`${inning}回 ${play.play_result}\`}`
- play.play_result は "single"/"walk"/"strikeout_swinging" 等の英語キー
- PLAY_RESULTS[play.play_result].label で "単打"/"四球"/"空振り三振" 等の日本語が取得可能
- 日本語UIアプリでスクリーンリーダーが英語を読み上げるのはWCAG 3.1.1（言語の識別）に関わる問題
- **修正方法**: `PLAY_RESULTS[play.play_result as keyof typeof PLAY_RESULTS]?.label ?? play.play_result` を aria-label に使用する

### 判定: APPROVE_WITH_WARNINGS（W-02/W-03/W-04 解消、W-NEW-1 残存）
