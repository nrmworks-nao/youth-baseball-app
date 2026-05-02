---
name: F-SCR-002 AIスコアブック解析パターン
description: AI解析UI・選手マッチング・player-matching関数名・cn importパス・型安全実装パターン
type: project
---

## 2026-05-02: F-SCR-002 で得た学び

### 関数名の注意点
- タスク指示では `autoMatchPlayers` と書かれていたが、実際のファイル（`src/lib/utils/player-matching.ts`）では `matchAnalyzedPlayers` が正式な関数名
- 実装前に必ず実際のソースを読んでエクスポート名を確認する

### cn のインポートパス
- `@/lib/utils` は存在しない（`@/lib/utils.ts` がない）
- 正しいインポートパス: `@/lib/utils/cn`

### StatsField の型安全な管理
- `as const` 配列でフィールド名を管理し、型を `(typeof STATS_FIELDS)[number]` として導出
- `handleUpdateStats` のシグネチャで `field: string` ではなく `field: StatsField` を使う
- これにより `ms.stats[field]` が型エラーなくアクセス可能

### 複数 useEffect の設計
- `gameId` に依存する初期データ取得と、`currentTeam` に依存する選手取得は別 useEffect に分離
- 選手取得の useEffect は `currentTeam` が `null` の場合に early return でガード

### API レスポンスの型アサーション
- `response.json()` の結果は `unknown` なので明示的な型を付与する
  ```typescript
  const data = (await response.json()) as { result?: ScorebookAnalysisResult; error?: string };
  ```
- `data.result` の存在チェックも行ってから `setAnalysisResult` を呼ぶ

### satisfies MatchedPlayerStats の使い方
- `handleUpdateMatch` 内で返すオブジェクトに `satisfies MatchedPlayerStats` を使って型チェックを強制

**Why:** 実際のコードと指示書の乖離は実装前の調査で必ず発見できる
**How to apply:** タスク指示に登場するユーティリティ関数・インポートパスは、実装前に必ずソースで確認する

## 2026-05-02: F-SCR-002 レビュー指摘対応で得た学び

### API Route のセキュリティパターン
- UUID バリデーションは `gameId`/`teamId` の存在チェック直後に追加する
- SSRF 対策: imageUrls は `new URL()` で parse し、hostname が Supabase Storage に限定されるか確認する
- `process.env.NEXT_PUBLIC_SUPABASE_URL` から `new URL(...).hostname` で比較対象ホスト名を取得する
- エラーレスポンスに内部情報（rawText, err.message）を含めない。console.error でサーバー側ログのみ出力する

### インメモリレート制限パターン
- `Map<string, { count: number; resetAt: number }>` をモジュールスコープで定義
- 定数 `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS` も同じモジュールスコープで定義
- ユーザーID確定直後（権限チェック前）に呼び出す
- Vercel 複数インスタンスには対応しないが基本的な保護として有効

### 署名付きURL並列取得パターン
- Storage パスを正規表現 `/^\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)$/` でバケット名とパスに分解
- `supabase.storage.from(bucketName).createSignedUrl(storagePath, 300)` で署名付きURL生成
- `Promise.allSettled()` で並列実行し、失敗分はコンソールエラーのみ記録
- fulfilled 結果のみフィルタリングして `imageParts` に変換

### 選手マッチングの重複排除
- `matchAnalyzedPlayers` 内で `Set<string>` で使用済み player_id を追跡
- `matchPlayerByName` に渡す players を `availablePlayers`（未使用のみ）にフィルタリングする
- 姓マッチングは先頭2文字の部分一致ではなく、`p.name.split(/\s/)[0] === normalizedRaw` または `p.name.startsWith(normalizedRaw + " ")` で完全な姓一致に限定する

## 2026-05-02: F-SCR-002 レビュー指摘対応（3回目）で得た学び

### Storage パスとテナントIDの照合（child-safety Critical）
- `Promise.allSettled` のコールバック内で `storagePath.startsWith(teamId + "/")` を確認する
- これによりリクエストの teamId と画像ストレージパスの整合性を検証し、チームをまたいだ画像送信を防止
- `throw new Error(...)` は `Promise.allSettled` 内なので rejected になり、その URL はスキップされる

### Storage ポリシーで team_id_from_path を使う理由
- `COUNT(*) > 0` や `EXISTS` に `team_members.team_id = storage.team_id_from_path(name)` を含めないと、
  認証済みの別チームメンバーが他チームの Storage オブジェクトを操作できてしまう（テナント分離の欠落）
- 既存の `20260330000005b_storage_buckets.sql` は `team_id_from_path` を使っているが、
  修正ファイル `20260502000001` の初版では落とされていた。マイグレーション修正時は必ず元ファイルのパターンを継承する

### ObjectURL のリーク防止
- `URL.createObjectURL(file)` は使用後に `URL.revokeObjectURL(url)` で必ず解放する
- `onload` だけでなく `onerror` でも revoke すること（エラーパスでのリーク防止）
- revoke のタイミング: コールバック内の先頭（画像情報参照の前）で実行する

### Content-Type のパース
- `response.headers.get("content-type")` は `image/jpeg; charset=utf-8` のようにパラメータを含む場合がある
- Gemini API の `mime_type` フィールドにはピュアな MIME タイプのみ渡す必要があるため `.split(";")[0].trim()` で除去する
