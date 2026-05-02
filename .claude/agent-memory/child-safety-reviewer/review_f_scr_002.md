---
name: F-SCR-002 Scorebook AI Analysis Review Patterns
description: F-SCR-002でのCritical/Warning発見パターン — SSRF・rawText露出・EXIF未削除・imageUrls無検証の再発パターン（2回目レビュー追記）
type: project
---

## 2026-05-02: F-SCR-002 スコアブックAI解析で発見したパターン（1回目）

### Critical: imageUrls 無検証 SSRF
- `src/app/api/scorebook/analyze/route.ts` の fetchImageAsBase64() がクライアント提供 URL をそのまま fetch する
- URLの Allowlist（Supabase Storage ドメイン + teamId パス一致）検証が必須
- **Why:** コーチがAWSメタデータエンドポイント等の内部URLをimageUrlsに渡せる

### Critical: rawText の 500 エラーレスポンス露出
- JSON パース失敗時に `rawText` をそのままレスポンスに含めて返す（route.ts 112-115行）
- AI の生レスポンスに選手名や成績データが含まれるため外部漏洩リスク
- **Why:** 開発用デバッグコードが本番コードに残留

### Warning: スコアブック画像のEXIF削除なし（1回目）
- scorebook/page.tsx は File を直接 Supabase Storage へアップロード（Canvas リサイズなし）
- albums/upload/page.tsx はCanvas再描画でEXIF自動削除しているが scorebook には未適用
- HEIC ファイルは albums でも TODO 残存

### Warning: Storage アップロードポリシーとUIの権限不整合（1回目）
- Storage RLS: `scorebooks: team members can upload` は全チームメンバーが対象（parent含む）
- UI（page.tsx）: `canManage = canManageScorebook()` = director/coachのみ
- DBテーブル RLS（game_scorebook_images INSERT）: director/coachのみ
- Storage だけ権限が広い → UIバイパスでparentが画像アップロード可能

### Good: 権限チェックの多層防御は機能している（1回目）
- API Route: user を JWT で検証 → team_members で permission_group チェック
- DB RLS: player_game_stats INSERT/UPDATE も director/coach のみ
- upsertPlayerGameStats はクライアント側から呼ばれるが RLS が最後の砦として機能

---

## 2026-05-02: F-SCR-002 2回目レビューで発見したパターン

### Critical-3（新規）: imageUrls の storagePath が teamId と未照合
- route.ts の SSRF 対策で Supabase hostname + /storage/v1/object/ 以下の URL のみ許可（OK）
- しかし storagePath の先頭セグメント（チームID）をリクエストの teamId と照合していない
- service_role で createSignedUrl を生成するため Storage RLS をバイパス
- 別チームの director が自分のチームIDを teamId に指定しつつ、imageUrls に別チームの画像パスを送れる
- 結果として他チームの子供（スコアブック画像）を AI に送信できる経路が残存
- **Why:** SSRF 対策でホスト名検証を追加したが、パスのチームIDと teamId パラメータの照合を漏らした

### Warning-3（新規）: 新マイグレーションのアップロードポリシーで team_id_from_path を削除
- 旧ポリシー: `WHERE team_members.team_id = storage.team_id_from_path(name)` でパスのチームIDを検証
- 新ポリシー（20260502000001）: permission_group のみ検証、team_id_from_path なし
- → 別チームの director/coach が他チームの `scorebooks/{otherTeamId}/...` にアップロード可能
- DB INSERT の RLS でチームIDが検証されるため成績登録自体は防げるが、Storage の汚染は防げない
- DELETE ポリシーは team_id_from_path を維持 → アップロードとの非対称性

### Warning-4（新規）: HEIC ファイルの EXIF 削除は未適用のまま
- image-resize.ts の stripExif() は HEIC/HEIF をそのまま返す（Canvas 変換困難）
- iOS で撮影したスコアブック写真（HEIC）の位置情報が削除されない
- 少年野球の練習場所・自宅付近の位置情報が漏洩するリスクが残存

### 修正済み確認（2回目）
- Critical-1 SSRF: Supabase hostname + /storage/v1/object/ 検証、署名付きURL生成 → 解消
- Critical-2 rawText露出: catch ブロックで rawText をサーバーログのみ出力、クライアント返却なし → 解消
- Warning-1 EXIF: stripExif() を handleUpload で呼び出し（JPEG/PNG に有効） → 部分解消（HEIC残存）
- Warning-2 権限整合: 新マイグレーションで director/coach のみに制限 → しかし team_id_from_path 削除で新 Warning 発生

**How to apply:** 外部 AI API 経由の機能で imageUrls を受け取る場合、
ホスト名検証に加えてパスの先頭セグメント（teamId）とリクエストパラメータの照合を必ず確認すること。
Storage ポリシー変更時は team_id_from_path(name) の照合が削除されていないかを確認すること。

---

## 2026-05-02: F-SCR-002 3回目レビューで発見したパターン

### Critical-4（新規）: route.ts が bucketName を scorebooks に制限していない
- route.ts の pathMatch 正規表現 `/^\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)$/` で
  bucketName（グループ1）を抽出するが、scorebooks 以外のバケットを拒否する検証がない
- `supabase.storage.from(bucketName)` でそのまま署名URL生成に使用
- 悪意ある director/coach が imageUrls に albums/{teamId}/photo.jpg や avatars/{teamId}/child.jpg を送ると
  同チームの子供のアルバム写真・選手カード写真を Gemini AI に送信できる
- service_role により Storage RLS をバイパスするため、albums/avatars RLS が守りにならない
- **Why:** SSRF対策でホスト名+teamId照合を追加したが、バケット名の制限を見落とした
- **修正方針:** route.ts の pathMatch 後に `if (bucketName !== 'scorebooks') throw new Error(...)` を追加

### 修正済み確認（3回目）
- Critical-3 teamId照合: `storagePath.startsWith(teamId + "/")` を追加 → 解消
- Warning-3 team_id_from_path: マイグレーションに team_id_from_path を追加 → 解消
- Warning-4 HEIC警告: heicWarning state + 警告UI を実装 → 解消（EXIF未削除はuser告知で許容）

**How to apply:** 外部 AI API に Storage URL を渡す機能では、
ホスト名・teamId・バケット名の3点を必ず検証すること。
バケット名の制限は見落としやすいため、pathMatch の直後に明示的な allowlist チェックを置くこと。

---

## 2026-05-02: F-SCR-002 4回目レビュー（最終確認）

### 修正済み確認（4回目）
- Critical-4 bucketName制限: `if (bucketName !== "scorebooks") throw new Error("無効なStorageバケットです")` を
  pathMatch の直後（storagePath.startsWith チェックの前）に追加 → 解消
- ObjectURLリーク: `newImagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl))` を
  handleUpload 完了後に追加 → 解消

### 最終検証済みの防御層（4回目時点）
1. ホスト名検証: Supabase Storage ドメイン + /storage/v1/object/ 限定（Critical-1）
2. バケット名検証: scorebooks バケットのみ許可（Critical-4）
3. teamId照合: storagePath.startsWith(teamId + "/") でチームをまたいだアクセスを防止（Critical-3）
4. 署名付きURL生成: service_role で生成し、fetchImageAsBase64 に渡す（公開URLを使わない）
5. rawText非露出: JSON parseエラー時にサーバーログのみ出力（Critical-2）

**結論:** F-SCR-002 に関する子供データ保護上のBlocker/Critical/Warningは全て解消。APPROVE。
