# Youth Baseball Team Hub — 設計判断記録（ADR）

> 最終更新: 2026-05-02（ADR-0012/0013 スコアブックエンジン・速報ポーリング設計判断追加）

Architecture Decision Records (ADR) 形式で重要な設計判断を記録します。
既存ADRは無断で変更しません。

---

## ADR-0001: 認証方式として LINE LIFF + メール/パスワードの2方式を採用

- **ステータス**: Accepted
- **日付**: 2026-03-30

### コンテキスト

少年野球チームの保護者・監督は全員が LINE を利用している前提があり、LINEログインによる参入障壁の低減が求められた。一方、テスト用途や LINE を利用しないケースに備えてメール/パスワード認証も必要だった。

### 決定

Supabase Auth をベースに、LINE LIFF SDK による OAuth 認証と、Supabase Auth 標準のメール/パスワード認証の2方式を並行して提供する。

- LINE認証: `src/app/(auth)/login/page.tsx` + `src/app/api/auth/line/route.ts`
- メール/パスワード: `src/app/(auth)/login/page.tsx` + `src/app/api/auth/email/route.ts`
- 後からのLINE連携: マイページからいつでも紐づけ可能

### 結果

- **メリット**: LINEユーザーにとって摩擦の少いログイン体験。テスト・開発時はメール認証で代用可能。
- **デメリット**: 2方式の維持コスト。LINE認証はLIFF SDKの仕様変更リスクあり。
- **代替案**: LINEのみ（保護者以外が利用しにくい）、Supabase Auth のみ（LINEグループとの統合弱）

---

## ADR-0002: ロール設計を8役割 + is_admin フラグに簡素化（v3.0）

- **ステータス**: Accepted
- **日付**: 2026-04-01

### コンテキスト

v2.0以前は `system_admin`、`team_admin`、`manager` 等のロール名と `display_title`（表示呼称）の2段階管理があり、RLSポリシーの記述が複雑になっていた。v3.0でロール設計を全面的に見直した。

### 決定

`permission_group` を8種類の役割（`director`/`president`/`vice_president`/`captain`/`coach`/`treasurer`/`publicity`/`parent`）に整理し、サイト管理者フラグは `is_admin` カラムで独立管理する。

- 旧ロール廃止: `system_admin`, `team_admin`, `manager`, `display_title` カラム
- 権限チェック: `permission_group` の値で判定
- UI表示: `getRoleLabel(permission_group)` ユーティリティで日本語ラベルに変換
- マイグレーション: `20260401000001_redesign_role_system.sql`

### 結果

- **メリット**: RLSポリシーの記述が単純化。サイト管理者の付与・剥奪が独立して行える。
- **デメリット**: マイグレーション前後でロール名が変わるため、既存データへの移行が必要。
- **代替案**: RBAC ライブラリ導入（オーバーエンジニアリングと判断）

---

## ADR-0003: 1ユーザー1チーム制限を採用

- **ステータス**: Accepted
- **日付**: 2026-03-30

### コンテキスト

v2.0では複数チーム所属を許可していたが、マルチチーム対応により認証フロー・RLSポリシー・UIの複雑度が大幅に増加することが判明した。初期運用（自チーム1つ）には不要な複雑性だった。

### 決定

1ユーザーは1チームにのみ所属可能とする制限を採用。別チームへの参加には先に現在のチームを退会する必要がある。

- チーム作成時: 既にチーム所属中なら作成不可
- 招待参加時: 既にチーム所属中なら参加不可（メッセージ表示）
- 退会機能: `src/app/api/teams/leave/route.ts`

### 結果

- **メリット**: 認証・RLS・UIが大幅に単純化。`useCurrentTeam` フックで常に単一チームを返せる。
- **デメリット**: 将来の複数チーム対応時に設計変更が必要。監督が複数チームを掛け持ちするケースに対応できない。
- **代替案**: 複数チーム許可（将来の拡張として保留）

---

## ADR-0004: マルチテナント設計として team_id + RLS を採用

- **ステータス**: Accepted
- **日付**: 2026-03-30

### コンテキスト

複数チームが同一のSupabaseプロジェクト（同一DB）を利用するため、チーム間のデータ漏洩を防ぐ仕組みが必要だった。

### 決定

全テーブルに `team_id` カラムを持たせ、PostgreSQL RLS（Row Level Security）で `team_id` が一致するレコードのみアクセス可能とする。

- 全テーブルで `ENABLE ROW LEVEL SECURITY`
- SELECT/INSERT/UPDATE/DELETE ポリシーに `team_id` 条件を記述
- チームを横断するデータ（`shop_products` 等）は `team_id` なし（全員閲覧可）
- 中央集権ポリシー: `20260330100001_rls_policies_all_idempotent.sql` で全ポリシーをべき等に管理

### 結果

- **メリット**: DB層でデータ分離が保証される。アプリ層のバグでも他チームデータへのアクセスが防止される。
- **デメリット**: RLSポリシーの記述・管理コストが高い。ポリシーの誤設定がデータ漏洩リスクになる。
- **代替案**: テナントごとの別スキーマ（Supabase の制約上困難）、別プロジェクト（コスト増）

---

## ADR-0005: Claude Code サブエージェント開発体制への移行（2026-05-01）

- **ステータス**: Accepted
- **日付**: 2026-05-01

### コンテキスト

これまで Claude.ai 上でのコピペ開発を行ってきたが、コードレビュー・セキュリティ審査・ドキュメント更新が属人的かつ非体系的だった。品質と安全性を担保しながら開発速度を上げるため、Claude Code のサブエージェント体制への移行を決定した。

### 決定

8つのサブエージェント（`programmer-1`, `programmer-2`, `code-reviewer`, `ui-reviewer`, `security-auditor`, `migration-reviewer`, `child-safety-reviewer`, `doc-updater`）を `.claude/agents/` に定義し、GitHub Flow に組み込んだ開発体制を確立する。

- 全レビュワーが純粋 APPROVE（Warning 0件）になるまで反復
- 最後に `doc-updater` がドキュメントを更新してからPRマージ
- 全エージェントに `sonnet` モデル（Sonnet 4.6）を使用（コスト最適化）

### 結果

- **メリット**: レビューの属人化排除。セキュリティ・子供データ保護の専任レビュワーによる品質担保。ドキュメントの自動更新。
- **デメリット**: エージェント起動コスト。反復によりPRのリードタイムが増加する場合がある。
- **代替案**: 人間によるコードレビュー（スケールしない）、CI/CDのみ（LLMによる品質チェックなし）

---

## ADR-0006: Supabase クエリのリレーション構文回避（分割クエリパターン）

- **ステータス**: Accepted
- **日付**: 2026-03-31（コードから読み取り）

### コンテキスト

Supabase の PostgREST リレーション構文（`select("*, related_table(*)")`）が一部のケースで型エラーや実行時エラーを引き起こすことが判明した。特に多対多リレーションや複雑な JOIN で問題が顕在化した。

### 決定

複雑なリレーションを持つクエリは、複数の単純クエリに分割し JavaScript 側でマージするパターン（分割クエリパターン）を採用する。

例: `getPosts()`, `getAttendances()`, `getPost()` 等で実装済み。

### 結果

- **メリット**: TypeScript の型安全性が維持できる。PostgREST のリレーション構文バグを回避できる。
- **デメリット**: ラウンドトリップ数が増加してレスポンスが遅くなる可能性がある。コード量が増える。
- **代替案**: PostgREST リレーション構文（型エラーリスクあり）、Supabase の RPC（ストアドプロシージャ）

---

## ADR-0008: スコアブックAI解析エンジンとして Google Gemini API を採用（Claude API から変更）

- **ステータス**: Accepted
- **日付**: 2026-05-02

### コンテキスト

仕様書（F-SCR-002）ではスコアブック解析AIエンジンとして Claude API（Anthropic）を想定していたが、実装にあたりエンジン選定を再検討した。スコアブック画像は最大20枚を一括送信するため、大量の画像をコンテキストに含められるマルチモーダル性能と、JSON Schema による構造化出力の強制（`responseSchema`）が必要だった。

### 決定

Claude API に代えて Google Gemini API（`gemini-2.5-flash`）を採用し、REST API を直接呼び出す方式とする。

- エンドポイント: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`
- 認証: `x-goog-api-key` ヘッダー（`GEMINI_API_KEY` 環境変数）
- `generationConfig.responseSchema` で構造化JSON出力を強制
- `temperature: 0.1`（解析結果の安定性重視）
- SDK は使用せず、ネイティブ `fetch` による REST 直接呼び出し

### 結果

- **メリット**: `responseSchema` による構造化JSON出力の強制で後処理が安定する。大量の画像を1リクエストで処理できる（インライン base64 送信）。SDK依存がなく実行環境の制約が少ない。
- **デメリット**: Gemini API の仕様変更を自前で追従する必要がある。Claude API との一貫性が失われる（他機能はAnthropicを使用する設計だった）。
- **代替案**: Claude API（Anthropic）— 仕様書記載のエンジン。claude-3-7-sonnet 等のビジョンモデルで画像解析可能だが、responseSchema 相当の機能が当時は不安定だった。

---

## ADR-0009: 権限定数の集約パターン（usePermission.ts エクスポート方式）

- **ステータス**: Accepted
- **日付**: 2026-05-02

### コンテキスト

`canManageMembers` や `canInterTeam` 等の権限チェック関数が、同一のロールグループ配列（`["director", "president", "vice_president"]` 等）を各関数内でリテラルとして重複定義しており、変更時に複数箇所を修正する必要があった。また `canDeleteAnyPhoto` のような UI 側の権限ロジックがページコンポーネント内にインラインで実装されており、再利用できない状態だった。

### 決定

`usePermission.ts` から権限グループ定数（`INTER_TEAM_PERMISSION_GROUPS`, `MANAGEMENT_TIER_GROUPS`）をファイルスコープの定数としてエクスポートし、各権限チェック関数・ページコンポーネントから参照する形に統一する。合わせて `canDeleteAnyPhoto()` を `usePermission` フックの返却値に追加し、写真削除権限チェックを一元管理する。

### 結果

- **メリット**: 権限グループの変更が1箇所で完結する。ページコンポーネントの権限ロジック依存が `usePermission` フックに集約され、テスト容易性が向上する。
- **デメリット**: `usePermission.ts` が肥大化するリスクがある。
- **代替案**: 別ファイル `src/lib/permissions.ts` への定数分離（フック内での参照構造は同じ）

---

## ADR-0010: アルバム機能フィーチャーフラグ廃止による正式有効化

- **ステータス**: Accepted
- **日付**: 2026-05-02

### コンテキスト

アルバム機能（F-ALB-001〜003）は Phase 5 のマイグレーションと基本実装が完了していたが、ALBUM_ENABLED フラグによりページ全体が非表示状態だった。レビュー（code-reviewer・ui-reviewer・child-safety-reviewer）で純粋 APPROVE が得られたため、フラグを削除して正式有効化する判断をした。有効化にあたり EXIF メタデータ除去・権限チェック統一・ARIA 対応の品質補強を同時実施した。

### 決定

`ALBUM_ENABLED` フィーチャーフラグを `src/app/(main)/albums/` 配下の全ページから削除し、アルバム機能を本番有効にする。併せて以下を実施する：
- アップロード時の EXIF 除去（Canvas 再描画方式）— 選手写真の位置情報漏洩防止
- アップロード権限チェック（`canManageAlbums`）の追加
- ライトボックスへの ARIA 属性付与（アクセシビリティ）
- 写真削除権限を `canDeleteAnyPhoto()` フック経由に統一

### 結果

- **メリット**: 子供の写真に含まれる EXIF 位置情報の漏洩リスクを除去した上で有効化できる。権限チェックが明示化され、保護者が誤って他者の写真を削除するリスクを排除。
- **デメリット**: HEIC 形式の写真は Canvas での EXIF 除去ができないため、リサイズと同様にスキップされる（ADR-0007 と同じ制約）。
- **代替案**: サーバーサイドでの EXIF 除去（Sharp.js）— より確実だがサーバーコスト増。

---

## ADR-0011: dangerouslySetInnerHTML のサニタイズに DOMPurify を採用

- **ステータス**: Accepted
- **日付**: 2026-05-02

### コンテキスト

ショップ機能（F-SHOP-001〜004）では、管理者がアフィリエイトリンクのHTML（バナー・ボタン等）を自由に入力し、`dangerouslySetInnerHTML` で商品詳細画面・管理画面プレビューに直接埋め込む仕様となっていた。管理者が悪意あるHTMLを入力した場合、または管理者アカウントが侵害された場合に、全ユーザーのブラウザで任意スクリプトが実行されるXSS脆弱性が存在していた。また href 属性に `javascript:` スキームを埋め込むことでも任意スクリプトが実行可能な状態だった。

### 決定

クライアントサイドHTMLサニタイザとして `dompurify@^3.4.2` を採用し、`dangerouslySetInnerHTML` に渡す全てのHTMLを事前にサニタイズする。型定義は `@types/dompurify` を `devDependencies` に配置する。

- `src/app/(main)/shop/[productId]/page.tsx`: `DOMPurify.sanitize(html)` 適用
- `src/app/(main)/admin/shop/page.tsx`: プレビュー表示の `DOMPurify.sanitize(html)` 適用
- `src/app/(main)/shop/[productId]/page.tsx`: URLモード `href` に `https?://` スキームチェックを追加し `javascript:` プロトコルを無効化

### 結果

- **メリット**: script タグ・イベントハンドラ属性・`javascript:` URL 等の危険なコンテンツをブラウザ実行前に除去できる。軽量かつブラウザネイティブの DOM パーサをベースにした実績あるライブラリ。
- **デメリット**: サーバーサイドレンダリング（SSR）時には `window` オブジェクトが存在しないため、SSR環境では別途 `isomorphic-dompurify` 等の対応が必要になる場合がある（現状はクライアントコンポーネントのため問題なし）。
- **代替案**: sanitize-html（サーバーサイド向け、より高機能だが依存が重い）、手動ホワイトリストフィルタ（メンテナンスコストが高く漏れが発生しやすい）

---

## ADR-0012: スコアブックゲームエンジンを React に依存しない純粋関数として実装

- **ステータス**: Accepted
- **日付**: 2026-05-02

### コンテキスト

リアルタイムスコアブック入力（F-SCR-004）では、投球カウント・打席結果・走塁・選手交代・Undo・試合終了判定など、複雑な試合状態の遷移ロジックが必要だった。このロジックを React コンポーネントや hooks 内に直接記述すると、テストが困難になり、状態の再現（中断・再開）や将来の機能追加（undo履歴管理等）の保守コストが高くなることが予測された。

### 決定

`src/lib/scorebook/game-engine.ts` として、React に依存しない純粋関数群でゲームエンジンを実装する。入力として「現在の試合状態（LiveGameState）」と「操作パラメータ」を受け取り、新しい状態を返す immutable な設計とする。

- `createInitialState`: 初期試合状態の生成
- `recordPitch`: 投球カウントの記録
- `recordAtBatResult`: 打席結果の記録・走者状態の更新
- `recordStolenBase`: 盗塁の記録
- `recordSubstitution`: 選手交代の記録
- `advanceInning`: イニング進行
- `isGameOver`: 試合終了判定
- `undoLastPlay`: 直前プレーの取消
- `rebuildStateFromPlays`: DBのプレーバイプレーから状態を再構築（中断・再開対応）

### 結果

- **メリット**: 純粋関数のため単体テストが容易。React ライフサイクルに依存しないため、状態の再現・Undo実装が明確。`rebuildStateFromPlays` でDB上の記録から状態を完全復元できるため、中断・再開対応がシンプルになる。
- **デメリット**: コンポーネントとエンジン間の状態受け渡しにボイラープレートが増える。
- **代替案**: useReducer でゲームロジックを hooks 内に記述（テスト困難・再利用不可）、XState等の状態機械ライブラリ（オーバーエンジニアリング）

---

## ADR-0013: 試合速報ページのデータ更新方式としてポーリング（30秒間隔）を採用

- **ステータス**: Accepted
- **日付**: 2026-05-02

### コンテキスト

試合速報ページ（F-SCR-005）では、外部ユーザー（認証不要）がリアルタイムに近い形で試合の進行を確認できる必要がある。Supabase Realtime（WebSocket）を使えばリアルタイム配信が可能だが、認証不要の公開ページへの適用には追加のアクセス制御設計が必要で、実装コストが高い。また、速報ページへの同時アクセス数が増加した場合の WebSocket 接続数のコスト・スケーラビリティも考慮が必要だった。

### 決定

段階的実装として、まず30秒間隔のポーリング（`setInterval` + API Route呼び出し）を採用する。将来 Supabase Realtime への移行を前提としたコンポーネント設計（`live-game-content.tsx` にデータ取得ロジックを集約）とする。

### 結果

- **メリット**: 実装がシンプルで認証不要の公開ページにも容易に適用できる。接続管理が不要でサーバーへの負荷が予測しやすい。試合中（最大3時間程度）の利用が前提のため、30秒の遅延は許容範囲内。
- **デメリット**: リアルタイム更新ではなく最大30秒の遅延が発生する。アクセス数が多い場合にAPIへの不必要なリクエストが発生する。
- **代替案**: Supabase Realtime（WebSocket）— より低遅延だが認証不要ページへの適用に追加設計が必要。将来の移行先として保留。Server-Sent Events — Vercel Edge Functionでの長時間接続に制約あり。

---

## ADR-0007: 選手写真の自動リサイズ実装

- **ステータス**: Accepted
- **日付**: 2026-03-31（コードから読み取り）

### コンテキスト

スマートフォンで撮影した写真は数MB〜10MB超になることがあり、Supabase Storage のコストとロード時間の問題が見込まれた。

### 決定

`src/lib/supabase/storage.ts` でブラウザ側の Canvas API を使い、長辺 800px にリサイズしてからアップロードする。HEIC 形式はリサイズをスキップ（変換ライブラリなし）。

### 結果

- **メリット**: ストレージコスト削減。アップロード時間・表示速度の改善。
- **デメリット**: HEIC 画像はリサイズされない（Apple 端末からのアップロード）。Canvas API はブラウザ依存。
- **代替案**: Supabase Storage Transform（有料プラン）、サーバーサイドリサイズ（Sharp.js）
