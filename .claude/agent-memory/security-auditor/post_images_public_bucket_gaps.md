---
name: post-images-public-bucket-gaps
description: post-images ポリシー新設（20260831000002）レビュー。C-1（EXIF未除去）・W-1（INSERT過広）は 2af9d96 で解決。残: バケット public 継続・HEIC パススルー・孤児画像等の Suggestion 級ウォッチ + posts_update author 枝の team_id 付替（既存・別対応）
metadata:
  type: project
---

## 2026-08-31: カレンダー・連絡・通知5コミット（d85456d..3d67be3）レビューで発見

20260831000002_post_images_storage_policies.sql は post-images に SELECT/INSERT/DELETE を新設。
team_id 照合（第2セグメント・text 比較で fail-closed）、is_active、DELETE の
director/is_admin 枝（posts_delete と整合）は正しい。upsert 不使用なので UPDATE 不要も確認済み。

### 指摘と解決（2af9d96 で解決・雛形として参照可）
1. **C-1（解決）: EXIF 未除去のまま公開バケットへの添付が有効化**
   → posts/create・posts/[postId]/edit の handleImageUpload に共有 `stripExif`
   （src/lib/utils/image-resize.ts）を適用。`converted = processed !== file` で
   変換判定し、変換時は ext=jpg / contentType=image/jpeg。post-images への
   アップロード箇所は全2箇所で網羅確認済み。
   **教訓（再発パターン）**: ポリシー0本で死んでいた機能を「RLS エラー修正」で
   有効化する場合、その機能自体のセキュリティ準拠（EXIF・アクセス制御）まで審査対象。
2. **W-1（解決）: INSERT が全在籍メンバーに開放**
   → 「post-images: posters can upload」に改名し posts_insert と同一集合
   （director/vice_president/coach/publicity OR is_admin）に絞り込み。
   旧ポリシー名も DROP IF EXISTS で掃除（本番未適用のため同一ファイル修正で妥当）。
   [[permission_mismatch_pattern]] の permissive 方向の実例。
3. **既存（別マイグレーション要・未解決）: posts_update の author 枝が team_id を制約しない**
   → 詳細は [[events_update_rls_pattern]] の 2026-08-31 追記参照。

### 併せて確認済み（2026-08-31 再レビュー）
- canManagePostRole（roles.ts）= author OR is_admin OR director。
  RLS の posts_update / posts_delete（20260403000001）と一致。
  hasPermission も is_admin で全権 true のため挙動等価。RLS 整合の権限述語集約の雛形。

### 残ウォッチ（Suggestion 扱い・未解決）
- バケット public=true 継続（本番既存状態の踏襲。private 化+署名URL は別途 TODO、
  storage.ts の TODO コメント・production-storage-security-gaps と同件）
- HEIC/HEIF は stripExif がパススルー（EXIF/GPS 残存のまま公開バケットへ。
  albums/scorebook と同挙動のプロジェクト既知残存だが、public バケットでは
  private の albums よりリスク高。private 化 or サーバーサイド除去で将来解消）
- stripExif は getContext("2d") 失敗時に resolve(file) の fail-open（共有 util 既存挙動・極稀）
- buckets に file_size_limit / allowed_mime_types なし
- 編集で image_urls から外した画像は storage に孤児として公開のまま残る
- DELETE の owner 枝は is_active なし（プロジェクト慣行どおり・自分のアップロード分のみ）
- /api/notifications/line の `link` は `${appUrl}${link}` 連結のみで
  「/ 始まりかつ // 始まりでない」検証がない（認証済みメンバーによる
  公式 LINE 経由フィッシングリンクの余地。既存・低優先）
