---
name: レビュー指摘修正パターン（Critical/Warning）
description: Criticalおよびwarning修正で得たパターンと注意事項
type: feedback
---

## Supabase join の型アサーション削除パターン

`players!player_id(...)` で join した場合、レスポンスは `players` フィールド（複数形）になる。
`GameLineup.player` など単数形で定義した場合は型が合わないため、`players` フィールドも型定義に追加する。

**Why:** `as unknown as { players: ... }` が至る所に出現するのを防ぐ。
**How to apply:** `src/types/index.ts` の結合データインターフェースに `players?: { ... } | null` を追加し、型アサーション不要にする。

## buildRRule 共有化パターン

複数ページで重複する関数は `src/lib/utils/` にエクスポートして共有する。
型（RecurrenceType, RecurrenceEndType）も同ファイルにエクスポートする。
引数が多い関数はオブジェクトパラメータにする（`params: { ... }` 形式）。

## RLS policies の WITH CHECK

UPDATE ポリシーには USING だけでなく WITH CHECK も必ず追加する。
USING: 更新対象の行の読み取り可否を制御
WITH CHECK: 更新後の行が条件を満たすかを制御
両方なければ、権限外の team_id に書き換えできてしまう。

## フロントエンドとRLSの権限グループ統一

usePermission.ts と RLS ポリシーの許可グループは必ず同一にする。
不一致があると UI では許可されているがDBで拒否される（またはその逆）バグが発生する。

## 共有フック（useLineupEditor）パターン

同じロジックを複数ページで使う場合は `src/hooks/useXxx.ts` に抽出する。
編集ページでは初期データのセットに setLineup/setSubstitutes が必要なため、これらもフックから返す。

## 共有定数は lib/utils に一元化するパターン

複数ファイルで同一の定数（例: 曜日ラベル配列）が重複定義される場合、
`src/lib/utils/recurrence.ts` 等の関連ユーティリティに `export const` で追加し、
各ファイルでは import して使用する。`as const` で型を絞る。

## Supabase クエリ関数の戻り値型明示パターン

`getLatestPosts` のように `any` ベースのクエリ結果を返す関数は:
1. `src/types/index.ts` にインターフェースを定義する
2. 関数の戻り値型を `Promise<MyType[]>` と明示する
3. `return posts.map((p: any): MyType => ({ ... }))` で明示的にマッピングする
4. 呼び出し側の `posts as MyType[]` 型アサーションが不要になる

## LINE Webhook 署名検証の必須化パターン

`if (channelSecret && signature)` の条件付き検証は NG。
必ず以下の順で早期リターンする:
1. `if (!channelSecret)` → 500（設定エラー）
2. `if (!signature || hash !== signature)` → 401（認証失敗）

## RLS ポリシーの権限グループ追加パターン

既存ポリシーに新しいロール（例: captain）を追加する場合:
- 既存マイグレーションを直接編集しない
- 新規マイグレーションファイルを作成し、DROP IF EXISTS + CREATE でポリシーを上書きする
- ファイル名: `YYYYMMDDHHMMSS_fix_<table>_rls.sql`

## shadcn/ui コンポーネントの cn import パス

本プロジェクトでは `cn` は `@/lib/utils/cn` に存在する（`@/lib/utils` ではない）。
`npx shadcn@latest add` でコンポーネントを追加すると `@/lib/utils` でインポートされるため、
必ず `@/lib/utils/cn` に手動修正する。

## API Route に認証チェックを追加する標準パターン

1. `request.headers.get("authorization")` でトークン取得
2. `supabase.auth.getUser(token)` でユーザー検証
3. `team_members` テーブルで `team_id` のメンバーシップ確認（`is_active = true`）
4. 呼び出し側 `sendNotification` では `supabase.auth.getSession()` でトークンを取得し
   `Authorization: Bearer {token}` ヘッダーを付与する

## 浮動 Promise の void 付与パターン

`sendNotification` のように「失敗しても良い非同期処理」を `await` なしで呼ぶ場合、
`void sendNotification({...})` とすることで ESLint の `no-floating-promises` 指摘を解消できる。
onClick ハンドラー内でも同様に `void` を付与する。

## confirm() → AlertDialog 置き換えパターン

1. state: `confirmDialog: { open: boolean; message: string; onConfirm: () => void } | null`
2. 削除ハンドラーを async から通常関数に変え、`setConfirmDialog({ ... })` を呼ぶ
3. JSX 末尾に `AlertDialog` を配置し `onConfirm` の実処理（async）を実行
4. `onOpenChange={(open) => { if (!open) setConfirmDialog(null); }}` で閉じる制御

## モーダル・ダイアログの ARIA 属性パターン

モーダルには必ず以下を追加する:
- `role="dialog"` + `aria-modal="true"` + `aria-label="..."` または `aria-labelledby="..."`
- タイトル要素に `id="xxx-title"` を付与し `aria-labelledby="xxx-title"` で参照
- ライトボックス内の閉じる・前へ・次へボタンには `aria-label` を追加

## ObjectURL リーク防止パターン

1. `URL.createObjectURL()` した直後に変数に保持し `img.src = objectUrl` とする
2. `img.onload` 内で `URL.revokeObjectURL(objectUrl)` を呼ぶ（ロード完了後すぐに revoke）
3. `img.onerror` でも revoke を忘れずに追加
4. コンポーネントのアンマウント時クリーンアップ: `filesRef = useRef<FilePreview[]>([])` で最新を保持し、
   `useEffect(() => { return () => { filesRef.current.forEach((fp) => URL.revokeObjectURL(fp.preview)); }; }, [])` で revoke

## Canvas 再描画による EXIF 削除の徹底

- リサイズ不要なファイル（2048px以下）でも EXIF を削除するには Canvas 経由で再描画する必要がある
- 「リサイズ不要なら元ファイルをそのまま返す」処理は EXIF が残るため NG
- `needsResize ? MAX_DIMENSION / Math.max(width, height) : 1` でスケール 1 のまま Canvas に描画すれば
  EXIF 削除しつつ元サイズを保持できる

## 一括削除権限は canManagePhotos より絞るパターン

「全写真管理」権限（director/president/captain/coach/publicity）と
「一括削除」権限（director/publicity のみ）は別物。
一括削除ボタンの表示条件は `hasPermission(["director", "publicity"])` で判定する。

## カスタムフックの引数化パターン（useCurrentUserDisplay）

フック内で別フックを呼んでいる場合、レビュー指摘（Warning: 冗長なフック呼び出し）を受けることがある。
解決策: データをフック内部で取得せず、引数として受け取る形に変更する。
- 変更前: `function useCurrentUserDisplay() { const { currentMembership } = useCurrentTeam(); }`
- 変更後: `function useCurrentUserDisplay(currentMembership: { ... } | null | undefined) { /* useCurrentTeam() 削除 */ }`
- 呼び出し側でも引数を渡す: `useCurrentUserDisplay(currentMembership)`
- フックを呼ぶコンポーネント（TeamBrandingHeader 等）は props で currentMembership を受け取る形に変更

## Supabase クエリ結果の any 型除去パターン（posts.ts 等）

`.select("*")` の戻り値を `any[]` でアクセスしている場合、ファイル内にローカル型を定義して対処する。
- `type PostRow = { id: string; author_id: string; [key: string]: unknown };`
- `const typedPosts = posts as PostRow[];` の形で一度型アサーションし、以降は `p.id` 等を `any` なしで参照
- `UserRow` 等も同様に定義し、`(users as UserRow[])` でキャストしてから `map()` する

**Why:** `posts.map((p: any) => ...)` の `any` は型安全でなく lint error になる。
**How to apply:** 使用フィールドを網羅した型を定義し、配列レベルで1回だけ型アサーション。

## SupabaseClient 型で any を置き換えるパターン（route.ts の関数引数）

`createClient()` の戻り値を関数引数として渡す場合、`any` の代わりに `SupabaseClient` を使う。
```ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
async function determineRedirect(supabaseAdmin: SupabaseClient, ...) {}
```
eslint-disable-next コメントも削除できる。

## 重複配列リテラルは named 定数に集約するパターン

`["director", "president", "vice_president"]` のように複数箇所で同じ配列が登場する場合、
named 定数（`MANAGEMENT_TIER_GROUPS`）を定義して参照する。
既存の `INTER_TEAM_PERMISSION_GROUPS` と値が同じでも、意味が異なる概念は別定数とする。
これにより将来的な値の分岐に耐えられる設計になる。
