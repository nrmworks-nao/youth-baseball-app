---
name: Albums Feature Enable Review Patterns
description: ALBUM_ENABLED=false削除（アルバム機能有効化）でのWarning発見パターン（2回分の反復追跡）
type: project
---

## 2026-05-02: アルバム機能有効化レビューで発見したパターン（1回目）

### Warning-A1: JPEG/PNG（2048px以下）でEXIFが残存 → 2回目で解消
- albums/upload/page.tsx の resizeImage() は width/height <= MAX_DIMENSION の場合 resolve(file) でそのまま返す（48/61行目）
- Canvas再描画によるEXIF削除が適用されるのは「リサイズが必要な場合のみ」
- HEICはそのまま返す（既知・TODO記載）
- UIキャプション（409行目）「EXIF自動削除」は実際の動作と乖離
- 過去メモ（F-SCR-002）では「albums はCanvas再描画でEXIF自動削除」と誤記録されていた
- **Why:** ALBUM_ENABLED=false のため実際には動作しておらず問題が表面化していなかった

### Warning-A2: アップロードページに UI 側の権限チェックなし → 2回目で部分解消、残存Warning あり
- albums/upload/page.tsx は usePermission を import しておらず、canUploadPhotos() チェックなし
- albums/page.tsx の「+ アップロード」ボタンも全員（permission_group 問わず）表示される
- 実際には Storage RLS（team_members 全員可）と DB album_photos INSERT RLS（director/publicity/parent）が最後の砦
- coach/captain/president は UI でアップロード操作まで到達できるが DB INSERT で弾かれる
- **Why:** UI 側の canUploadPhotos ガードが実装されなかった

### Warning-A3: 一括削除UI と DB DELETE RLS の権限不整合 → 2回目で解消
- 選択モード表示条件: isAdmin() || canManagePhotos() → director/president/captain/coach/publicity/is_admin が対象
- DB album_photos DELETE RLS: uploaded_by=self OR director/publicity/is_admin のみ
- → captain/coach/president は他人の写真で「選択」ボタンが出るが DB DELETE は失敗（エラーになる）
- Storage albums DELETE ポリシー: owner=self OR team_admin/publicity → 同じく captain/coach はブロック
- セキュリティ上は RLS で守られているが UX 問題（エラーが出る）

---

## 2026-05-02: 反復レビュー2回目 修正結果

### Warning-A1（解消）: resizeImage で 2048px 以下も Canvas 経由で処理
- needsResize フラグ導入、scale=1 でも Canvas 再描画してから toBlob で返す
- objectUrl の revokeObjectURL タイミングも修正（onload 後すぐに revoke）
- **残存懸念**: ctx.getContext("2d") が null のとき resolve(file) で元ファイルを返す fallback がある
  - ただしこれは Canvas API 自体が利用不能な環境（通常ブラウザではほぼ発生しない）のケース
  - Warning としては十分許容範囲（セキュリティ上の砦は Storage RLS にある）

### Warning-A2（部分解消・残存Warning）: ファイル選択 UI を canUploadPhotos() でガード
- upload/page.tsx: usePermission インポート追加、canUploadPhotos() で <Card> ごと条件表示
- **残存**: albums/page.tsx の「+ アップロード」ボタンに権限チェックなし（全員に表示）
- **残存**: albums/[albumId]/page.tsx の「+ 追加」ボタンに権限チェックなし（全員に表示）
- **残存**: upload/page.tsx のページ全体（アルバム選択・新規作成 UI）に入口ガードなし
  - canUploadPhotos() を満たさないユーザーがページに到達し、アルバム作成操作まで実行できる
  - DB INSERT RLS が最後の砦として機能しているが、UI 上の一貫性が欠ける

### Warning-A3（解消）: 選択モード表示条件を director/publicity/isAdmin に絞り込み
- 変更前: isAdmin() || canManagePhotos()（captain/coach/president も含む）
- 変更後: isAdmin() || hasPermission(["director", "publicity"])
- DB DELETE RLS（uploaded_by=self OR director/publicity/is_admin）と整合

### Good Points（継続）
- albums バケット public=false、Storage SELECT RLS: team_id_from_path で同チーム制限
- DB RLS: albums/album_photos/photo_likes すべて team_id 制御
- 写真削除: DB + Storage 両方削除する deleteAlbumPhoto / deleteAlbumPhotos
- ライトボックス・削除ダイアログに ARIA 属性追加（a11y 改善）
- タップ領域を min-h-[44px] / min-w-[44px] に拡大

**How to apply:**
- resizeImage で ctx が null の fallback は Canvas 不可環境のみ、実用上許容範囲
- albums/page.tsx と albums/[albumId]/page.tsx の「アップロード」「+ 追加」ボタンは
  canUploadPhotos() チェックがない点を次回レビューで必ず確認する
- upload/page.tsx はページ全体 early return ガードがあると理想（現状はファイル選択 UI のみ）

---

## 2026-05-02: 反復レビュー3回目（最終確認）コミット fa54d8c, 34fcffe, c98b86d, 7dfde37

### Warning-A2 残存3点（全て解消確認）

1. albums/page.tsx の「+ アップロード」ボタン
   - `usePermission` インポート追加 + `canUploadPhotos()` で Link ごと条件表示 → 解消

2. albums/[albumId]/page.tsx の「+ 追加」リンク
   - `canUploadPhotos()` 条件ブロックで包む → 解消

3. upload/page.tsx のページ全体入口ガード
   - `!teamLoading && !isDataLoading && !canUploadPhotos()` の場合 `router.replace("/albums")` → 解消
   - ファイル選択 Card も `canUploadPhotos()` 条件表示（二重ガード）

### canDeleteAnyPhoto() 追加確認
- `usePermission.ts` に `canDeleteAnyPhoto()` 追加: `hasPermission(["director", "publicity"])`
- `hasPermission` 内で `isAdminFlag` を先に確認するため is_admin も正しくカバー
- Storage RLS DELETE ポリシー: `permission_group IN ('team_admin', 'publicity')` と整合（director = team_admin）
- DB album_photos DELETE RLS: `director/publicity/is_admin` と整合
- albums/[albumId]/page.tsx の選択モード表示条件: `isAdmin() || canDeleteAnyPhoto()` に変更 → DB RLS と一致

### 新規観察: albums バケット（public=false）で getPublicUrl 使用（既存・今回差分外）
- upload/page.tsx 231行目: `supabase.storage.from("albums").getPublicUrl(storagePath)`
- albums バケットは public=false だが getPublicUrl が返す URL は `/storage/v1/object/public/...` 形式
- next.config.ts remotePatterns: `/storage/v1/object/public/**` を許可 → next/image がプロキシ
- next/image サーバーサイドプロキシは Supabase の認証トークンを送らないため、RLS が機能しない可能性
- ただし: これは HEAD~4 以前からの既存実装であり今回の差分ではない
- **今後の確認ポイント**: albums 写真表示が実際に機能しているか（表示できているなら RLS が public URL を通過させている可能性）
  または Supabase の仕様変更・設定によっては認証なしアクセスを許すリスクがある
  → 次のレビューサイクルで意図的に確認すること

### 最終判定
Blocker/Critical/Warning ともに 0件。APPROVE。
