# Youth Baseball Team Hub — 設計判断記録（ADR）

> 最終更新: 2026-10-04 第5弾（ADR-0079 を追加。公開ページの選手名は公開試合 API がサーバー側〔service role〕で取得して `show_player_names` に従い、未ログインで `players` / `teams` を読めるポリシーは使わない。公開設定3列の既定値は false。交代で入った選手は退いた選手の直後に同じ打順で入れる）。前回更新 2026-10-04 第2弾（ADR-0076・ADR-0077 を追加し、ADR-0075 に注記。課題の本文の編集・削除を登録者本人に許可し、課題の権限にサイト管理者〔`public.is_site_admin()`〕を加えた。体力測定の最新結果を新体力テストの得点でレーダーチャート表示し、`players.sex` を追加、anon の `players` の SELECT を列単位に絞った）。前回更新 2026-10-04（ADR-0075 を追加。選手の課題は監督・コーチだけが登録・コメント・クリアし、`is_admin` を条件にしない。閲覧は監督・コーチとその選手の保護者。削除・編集なし、日時は DB の `now()`）。前回更新 2026-09-29 第4弾（ADR-0074 に注記。マイ選手カードをスマホの1画面に収まる大きさにし、画像化の倍率を表示幅から決める）。前回更新 2026-09-29 第3弾（ADR-0074 に注記。カード写真はアイコン画像と同じ切り抜き画面 `ImageCropper` を 2:3 で使い、中央の自動切り抜きをやめた）。前回更新 2026-09-29（ADR-0074 を追加。マイ選手カードの縦長トレーディングカード化、カード専用写真、`html-to-image` による画像化と Web Share API での共有）。前回更新 2026-09-28 第12弾（ADR-0072 に注記。場所名・集合場所名の行を文字の高さに詰め、当たり判定を ::after で上下 2px 広げた）。前回更新 2026-09-28 第11弾（ADR-0072 に注記。ホームとカレンダーのリストの地図ボタンを、場所名・集合場所名の地図リンク〔`MapNameLink`〕に置き換えた）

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

## ADR-0014: 個人通知設定は「通知タイプ→設定キー対応表 + 安全側デフォルト」方式（photo_report は非連動）

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

F-NOTIF-002 で `users.notification_settings`（JSONB）による個人の通知ON/OFFを配信時に反映する必要があった。一方、通知タイプ（`post` / `event` / `payment` / `shop` / `match_request` / `badge` / `ranking` / `photo_report` 等）は個人設定のキー（`post` / `schedule` / `accounting` / `ranking`）より種類が多く、1対1に対応しない。また、不適切写真の報告（`photo_report`）は管理者宛のモデレーション通知であり、通知OFF設定によって報告が見逃されると子供の写真保護に関わる。

### 決定

`src/app/api/notifications/line/route.ts` に通知タイプ→個人設定キーの対応表 `NOTIFICATION_TYPE_TO_SETTING_KEY` を定義し、配信時に `notification_settings[settingKey] === false` のユーザーを通知対象から除外する。

| 通知タイプ | 個人設定キー |
|-----------|------------|
| `post` | `post` |
| `event` | `schedule` |
| `payment` | `accounting` |
| `shop` | `post`（ショップ通知は post カテゴリに含める） |
| `match_request` | `schedule`（練習試合は schedule カテゴリ） |
| `badge` | `post`（バッジ通知は post カテゴリ） |
| `ranking` | `ranking`（週次ランキング通知、F-RANK-002） |
| `photo_report` | **対応表に含めない（意図的）** — 管理者宛モデレーション通知のため個人設定に連動させず常時通知 |

- 対応キーのない通知タイプは全員に通知する（安全側デフォルト。設定キーの追加漏れで通知が届かなくなる事故を防ぐ）
- `photo_report` はグループLINEにも送信しない（報告の存在がチーム全員に見えるのを防ぐ）
- 既存ユーザーの JSONB に無いキー（例: `ranking`）はデフォルトONとして補完する

### 結果

- **メリット**: 通知タイプの増加に対して対応表の1行追加で拡張できる。フィルタ漏れが「通知が多い」方向に倒れるため、重要通知の欠落が起きない。子供の写真保護に関わる報告通知が確実に管理者へ届く。
- **デメリット**: 対応表がコード内定義のため、通知カテゴリの変更にデプロイが必要。`photo_report` を受け取らない選択肢を管理者に提供できない。
- **代替案**: 通知タイプごとに独立した設定キーを全て用意（設定UIが煩雑化）、対応キーなしはデフォルトOFF（安全側に反する）

---

## ADR-0015: ベストプレー自動検出は成績保存時のフェイルセーフ付き後処理として実装

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

F-KIDS-009 で試合成績からベストプレーを自動ピックアップする必要があった。検出処理の失敗が成績保存自体を妨げてはならず、また成績の再保存（修正保存）で同じプレーが重複登録されてはならない。

### 決定

`autoDetectBestPlays(gameId, teamId)`（`src/lib/supabase/queries/kids.ts`）を成績入力ページの保存処理後に呼び出す後処理として実装する。

**検出条件（ポジティブ表現の称号として登録）**:

| タイトル | 条件 |
|---------|------|
| 猛打賞 | 3打数3安打以上 |
| 決勝打 | 勝利試合で打点があり、得点差が打点以内 |
| 無失点の好投 | 4イニング以上を自責点0 |
| スピードスター | 1試合2盗塁以上 |

**重複防止**: `best_plays` から `game_id` + `is_auto = true` の既存レコードを取得し、`player_id:title` をキーとして既登録の組み合わせをスキップする（成績の再保存に対して冪等）。

**フェイルセーフ**: 検出・登録の失敗は成績保存の成否に影響させない（成績保存が完了した後に実行し、エラーは握りつぶさずログのみ）。

### 結果

- **メリット**: 成績保存フローの信頼性を損なわずキッズ機能を拡張できる。再保存しても重複登録されない。検出文言はポジティブ表現のみでキッズ機能の安全性要件に適合。
- **デメリット**: 検出条件の変更に対して過去試合への遡及適用はされない。決勝打の判定は簡易ロジック（打席の時系列を見ない）のため厳密な「決勝打」とはずれる場合がある。
- **代替案**: DBトリガーによる検出（ロジックがSQLに分散し保守困難）、CRONによる日次バッチ検出（リアルタイム性が低い）

---

## ADR-0016: ストレージ使用量はクライアントからの storage.list() ページネーション集計で取得

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

F-ALB-003 でチームのアルバムストレージ使用量を表示する必要があった。Supabase の無料プランでは Storage 使用量を取得する管理APIをクライアントから直接利用できず、`storage.objects` テーブルへの直接クエリは RLS・権限設計上の追加考慮が必要だった。

### 決定

`getStorageUsage(teamId)`（`src/lib/supabase/queries/albums.ts`）として、`albums` バケットの `{teamId}/` 配下を `storage.list()` のページネーション（`STORAGE_LIST_PAGE_SIZE` 件ずつ `offset` 送り）で全件走査し、各エントリの `metadata.size` を合計する方式を採用する。アルバムごとのサブフォルダ（`{teamId}/{albumId}/`）も再帰的に集計する。

- 表示は director / is_admin のみ（アルバム一覧ページ上部に MB / 1GB・ファイル数・プログレスバー）
- 80%超で黄・90%超で赤の警告表示

### 結果

- **メリット**: 追加のテーブル・API・サーバー処理が不要。RLS（チームメンバーのみ list 可）の範囲内で完結する。
- **デメリット**: ファイル数に比例して list() のラウンドトリップが増える（ページネーション分）。表示のたびに全件走査するためファイル数が数千を超えると遅くなる可能性がある。
- **代替案**: `storage.objects` への集計クエリ（RPC/ビューの追加が必要）、アップロード/削除時に使用量カラムを増減管理（整合性維持コストが高い）、Supabase 管理API（サーバーサイド実装が必要）

---

## ADR-0017: Storage ポリシーは対応するテーブル RLS と権限を整合させる（対照表をマイグレーションに明記）

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

`20260330000005b_storage_buckets.sql` の DELETE ポリシーに廃止済みロール名 `team_admin`（ADR-0002 で廃止）が残存しており、管理者による Storage 上の実ファイル削除が常に RLS で拒否されていた。ロール名修正マイグレーション（`20260402000001` / `20260403000001`）はテーブル RLS のみ修正し `storage.objects` を見落としていた。さらに `storage.remove()` は RLS 拒否をエラーなしでスキップするため、DB レコードだけ消えて実ファイルが残存するバグが静かに発生していた。

### 決定

Storage の各バケットのポリシーは、対応するテーブル側 RLS ポリシーと権限グループを一致させることを原則とし、その対応関係（対照表）をマイグレーションファイルのコメントに明記する（`20260810000003_fix_storage_delete_policies.sql`）。

| バケット | 対応するテーブル側 RLS | DELETE 可能な権限 |
|---------|---------------------|-----------------|
| `albums` | `album_photos_delete` | director / publicity / is_admin |
| `avatars` | `players_update_admin_manager_parent`（スタッフ枠） | director / coach / vice_president / is_admin |
| `scorebooks` | `game_scorebook_images_delete` | director / coach / is_admin |

いずれも owner（アップロード者本人）は引き続き削除可能。今後ロール設計を変更する際は、テーブル RLS と `storage.objects` ポリシーの両方を修正対象に含める。

### 結果

- **メリット**: 「DB レコードは消せるが実ファイルは消せない」不整合を構造的に防止できる。対照表により将来のロール変更時の見落としを防げる。
- **デメリット**: テーブル RLS を変更するたびに Storage ポリシーの追従確認が必要になる。
- **代替案**: Storage 削除をサーバーサイド（service_role）に集約（APIルート追加が必要でクライアント完結の現行設計から乖離）

---

## ADR-0018: CRON エンドポイントの認証は fail-closed（シークレット未設定時は拒否）

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

CRON エンドポイント（`/api/cron/weekly-ranking`、`/api/cron/monthly-review`）は `Authorization: Bearer {CRON_SECRET}` で認証するが、従来の実装では `CRON_SECRET` 環境変数が未設定の場合に認証チェックが素通しになり、誰でも CRON 処理（全チームへの通知一斉送信等）を起動できる状態だった。

### 決定

`CRON_SECRET` が未設定の場合はリクエストを拒否する fail-closed 方式に統一する。

```typescript
const cronSecret = process.env.CRON_SECRET;
if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
```

環境変数の設定漏れは「CRON が動かない」という気づきやすい形で顕在化させ、「認証なしで動く」という気づきにくい脆弱性にはしない。今後追加する CRON・内部APIも同じ方式に従う。

### 結果

- **メリット**: 設定漏れが脆弱性にならない。挙動が環境変数の有無に依存して暗黙に変わらない。
- **デメリット**: 環境変数の設定漏れ時に CRON が黙って401を返し続ける（Vercel のログ監視で検知する運用が必要）。
- **代替案**: 未設定時は開発環境のみ許可（NODE_ENV 分岐は本番誤判定のリスクがある）

---

## ADR-0019: storage.remove() の結果は削除件数と実在確認で検証する

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

supabase-js の `storage.remove()` は、RLS で削除が拒否された場合もエラーを返さず、削除できなかったファイルを戻り値から除外するだけである。このため呼び出し側が成功と誤認し、DB レコードだけ削除されて実ファイルが Storage に残存する不整合が発生していた（ADR-0017 のバグの温床）。一方、戻り値の件数チェックだけでは「RLS 拒否」と「ファイルが既に存在しない（孤児DBレコード）」を区別できず、孤児レコードが永久に削除できなくなる。

### 決定

`storage.remove()` の呼び出し後は必ず戻り値の削除件数を検証し、削除されなかったパスは `storage.list()` による実在確認で原因を切り分ける（`findExistingStoragePaths`、`src/lib/supabase/queries/albums.ts`）。

- 実在するのに削除されなかった → RLS 拒否等の失敗としてエラーを投げる（fail-closed）
- 実在しない → 削除済みの孤児DBレコードとみなし成功扱いにして DB レコード削除に進む
- 一括削除では部分成功を永続化する（成功分の DB レコードを先に削除し、壊れ画像レコードの残存と再試行不能を防ぐ）

### 結果

- **メリット**: Storage と DB の不整合を検知して利用者にエラーとして提示できる。過去の不具合で生じた孤児レコードも通常の削除操作で解消できる。
- **デメリット**: 削除失敗時に list() の追加ラウンドトリップが発生する。フォルダ内のファイル数が多い場合は実在確認のページネーションコストがかかる。
- **代替案**: 件数チェックのみ（孤児レコードが削除不能になる）、検証なし（従来の静黙失敗）

---

## ADR-0020: RLS マイグレーションの記述規約（冪等スタイル + UPDATE は USING / WITH CHECK 両方明示）

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

適用済み環境への修正（fix マイグレーション）と新規環境の初期構築で同じマイグレーション群を安全に流せる必要がある。また、UPDATE ポリシーで WITH CHECK を省略すると USING と同条件が暗黙適用されるが、暗黙依存はレビューで意図が判別できず、`photo_reports` のレビューでは更新後の行の `team_id` 差し替え防止を明示すべきという指摘があった。

### 決定

RLS・スキーマ関連のマイグレーションは以下の規約に従う（`20260810000002` / `20260810000004` で適用）:

1. **冪等スタイル**: `CREATE TABLE IF NOT EXISTS`、`DROP POLICY IF EXISTS` → `CREATE POLICY`、制約追加は `pg_constraint` の存在チェック付き `DO $$ ... $$` ブロックで記述し、二重実行しても安全にする
2. **UPDATE ポリシーは USING と WITH CHECK を両方明示**: 暗黙の同条件適用に依存せず、更新後の行に対する制約（`team_id` 差し替え防止等）を明文化する
3. **適用済み環境向けの fix は別ファイルで追加しつつ、本体マイグレーションにも同内容を反映**: 新規環境はどちらを実行しても同じ最終状態になる（冪等なので二重実行も安全）
4. **INSERT ポリシーでは外部キー先との整合性を検証**: クライアント入力の `team_id` を信用せず、参照先レコード（例: `album_photos.team_id`）との一致を WITH CHECK で検証する

### 結果

- **メリット**: 適用済み・新規どちらの環境でも同一の最終状態を保証できる。ポリシーの意図がレビューで判別可能になり、暗黙挙動への依存がなくなる。
- **デメリット**: 記述量が増える（同一条件の USING / WITH CHECK 重複等）。fix と本体の二重管理が必要。
- **代替案**: 本体マイグレーションの直接修正のみ（適用済み環境に反映されない）、WITH CHECK 省略（暗黙依存）

---

## ADR-0021: private バケット画像の表示は署名URL方式（DB は public URL 形式文字列を識別子として維持）

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

本番 Storage の `albums` / `scorebooks` / `team-assets` バケットが public 設定のまま運用されており、URL を知っていれば未認証で子供の写真・スコアブック画像を取得できる状態だった。バケットを private 化するには表示方式の変更が必要だが、DB の URL カラム（`album_photos.photo_url`、`players.card_photo_url`、`game_scorebook_images.image_url` 等）には public URL 形式の文字列が保存済みで、全行の一括書き換えはリスクが高い。

### 決定

対象3バケット（`albums` / `avatars` / `scorebooks`）の画像表示を署名URL方式に切り替える（`src/lib/supabase/storage.ts` のユーティリティ + `src/hooks/useSignedImageUrl.ts` フック）。

- **DB 保存形式は変更しない**: public URL 形式（`.../storage/v1/object/public/{bucket}/{path}`）の文字列を「バケット+パスの識別子」として保存し続け、表示時に `parseStorageUrl` でパースして署名URLへ解決する
- **有効期限は3600秒**。失効前（0.9×期限）に自動で再署名し、バックグラウンドタブでの `setTimeout` 停止に備えてタブ復帰時（`visibilitychange`）にも経過時間を確認して再解決する。再解決中は直前の署名URLを表示し続ける（スケルトンに戻さない）
- **署名はクライアントサイド**で行う（anon key + セッション）。`createSignedUrl` には `storage.objects` の SELECT RLS が適用されるため、署名できる範囲は「在籍チームメンバーのみ」の RLS と常に一致する（RLS 準拠。サーバーサイド署名 API は追加しない）
- **対象3バケット以外はパススルー**: `post-images` / `team-assets` 等の public 継続バケット・外部 URL は保存済み URL をそのまま返す
- 一覧表示は `createSignedUrls` によるバケット単位のバッチ署名（`resolveImageUrls` / `useSignedImageUrls`）で解決する

### 結果

- **メリット**: DB 移行なしでバケットを private 化できる。RLS が署名の認可を兼ねるため独自の認可ロジックが不要。失効前リフレッシュにより長時間開いたままのページでも画像が 403 にならない。
- **デメリット**: 表示のたびに署名のラウンドトリップが発生する。public URL 形式の文字列が「実際にはアクセスできない識別子」となりコードを読む際に紛らわしい（保存箇所・解決箇所のコメントで明示して緩和）。
- **代替案**: DB の URL カラムをパス形式へ一括移行（全テーブル書き換えのリスク）、サーバーサイド署名 API（RLS とは別に認可実装が必要でサーバー負荷も増える）、Storage 画像変換プロキシ（有料プラン）

---

## ADR-0022: 選手顔写真を public の team-assets から private の avatars バケットへ移行

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

選手（子供）の顔写真が public バケットの `team-assets/{teamId}/players/{filename}` に保存されており、URL を知っていれば未認証で取得できる状態だった。`team-assets` はチームロゴ・バナー・商品画像という公開用途があるため public を恒久的に継続する必要があり、バケット単位での private 化ができない。

### 決定

選手顔写真の保存先を private の `avatars` バケットに変更する（`uploadPlayerPhoto`、`src/lib/supabase/storage.ts`。バケット作成は `20260810000005`）。

- パス構造は `{teamId}/{playerId}.{ext}`（RLS がパス1階層目の teamId で判定するため。拡張子は jpg / png に正規化し、upsert で差し替え）
- 既存写真はワンオフスクリプト `scripts/migrate-player-photos.mjs`（service_role 実行）で移設する。冪等（移行済み行は対象外・アップロードは upsert）で、`--delete` 指定時のみ元ファイルを削除。移行フェーズにスキップ（失敗）が1件でもあれば削除フェーズに入らず中止する（未コピー元ファイルの恒久喪失防止）
- 移設完了までの間、既存の選手顔写真は public のまま残る（残課題としてマイグレーション・コードの TODO コメントに明記）

### 結果

- **メリット**: 子供の顔写真が未認証で取得できる状態を解消できる。パスが playerId 固定になり写真差し替え時に孤児ファイルが発生しない。
- **デメリット**: 移行スクリプトの本番実行という運用手順が必要で、実施までの間は既存写真の公開状態が継続する。
- **代替案**: `team-assets` 全体の private 化（チームロゴ等の公開用途が壊れる）、`team-assets` 内のパス単位アクセス制御（public バケットはポリシーに関係なく全オブジェクトが公開されるため不可）

---

## ADR-0023: avatars 書き込みポリシーは「在籍メンバー OR 自分の子」（user_children の自己紐づけ枝は削除）

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

招待フロー（`src/app/(auth)/invite/[code]/page.tsx` → `/api/teams/join`）では、承認制チーム（`teams.require_approval = TRUE`）の場合 `team_members` が `is_active = FALSE`（承認待ち）で作成され、その直後にクライアントサイドで選手写真を `avatars` へアップロードする。一方、退団済みメンバー（`is_active = FALSE` で行が残る）による旧チームの子供写真の改ざんは遮断する必要があり、単純な `is_active = TRUE` 条件では前者が壊れ、無条件許可では後者を許してしまう。

### 決定

`avatars` の INSERT / UPDATE ポリシー（`20260810000005`）は「`team_members.is_active = TRUE`、または自分の子（`user_children` で紐づく選手）のパスのみ」を許可する。

- join API（service_role）は写真アップロード前に `user_children` を作成して playerIds を返すため、承認待ちメンバーでも自分の子のパス（`{teamId}/{playerId}.{ext}`）は `user_children` EXISTS 条件で許可される
- 退団済みメンバーは `user_children` の紐づけがない限り書き込み不可となり、旧チームの子供写真の改ざんを遮断する
- あわせて `user_children_insert` ポリシーの無条件自己紐づけ枝（`user_id = auth.uid()`）を削除する（`20260810000007`）。この枝が残っていると PostgREST 直叩きで任意チーム・任意の子への自己紐づけを INSERT でき、avatars ポリシーの `user_children` EXISTS 枝の迂回と、`player_measurements` の越境読取（既存問題）が可能だった。正規の `user_children` INSERT はすべて service_role API（`/api/teams/join`、`/api/users/children`）経由で行われるため、クライアント直接 INSERT の枝は不要（唯一の呼び出し候補だったデッドコード `linkParentToPlayer` も同時削除）

### 結果

- **メリット**: 承認待ちメンバーの招待フロー（自分の子の写真アップロード）と退団者の書き込み遮断を両立できる。RLS 許可枝の根拠である `user_children` 自体をクライアントから偽造できなくなる。
- **デメリット**: ポリシー条件が複雑になり、「`user_children` 作成が写真アップロードより先」という招待フロー実装への暗黙依存が生じる（マイグレーションのコメントに明記して緩和）。
- **代替案**: 写真アップロードをサーバーサイド（service_role）に集約（API・マルチパート処理の追加が必要でクライアント完結の現行設計から乖離）、承認待ち中は写真アップロードを保留（承認後の再操作を保護者に強いる）

---

## ADR-0024: 子供紐づけ系 API の認可は「セッション由来 userId + 招待コードを信頼アンカー」とする

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

`/api/teams/join` と `/api/users/children` は service_role で RLS をバイパスして `user_children` 等を作成するが、従来はリクエストボディの `userId` / `teamId` をそのまま信用しており、認証の有無すら検証していなかった。このため他人の userId へのなりすまし・招待リンクなしの任意チーム参加・`existingPlayerId` 経由の他チームの子供への自己リンクが可能だった。

### 決定

両 API に Bearer 認証（Supabase JWT）を必須化し、認可の根拠を次のとおり一本化する。

1. **userId はセッション由来に一本化**: `auth.getUser(token)` の結果のみを使用する。旧クライアントが body で `userId` / `teamId` を送ってきた場合はセッション・招待コード解決結果との一致を検証し、不一致は 403（後方互換のための検証付き受理）
2. **招待コード = チーム参加権限の信頼アンカー**（`/api/teams/join`）: チームはサーバーサイドで招待コードから解決し、期限（`invite_expires_at`）を検証する。招待コードの所持をもって当該チームへの参加（既存選手との紐づけを含む）を認可する
3. **`/api/users/children` POST は在籍検証**: リクエスタが対象チームの在籍メンバー（`is_active = TRUE`）であることを検証する（承認待ちメンバーの子供登録は招待フロー側で行われるため在籍限定でよい）。PUT は `user_children` の紐づき（自分の子）のみを認可根拠とし `is_active` は課さない（承認待ちメンバーが登録済みの自分の子の情報を修正する正規フローを保つ。ADR-0023 と整合）

### 結果

- **メリット**: なりすまし・任意チーム参加・他チームの子供への自己リンクを遮断できる。認可根拠が「セッション」と「招待コード」に明文化され、レビューで検証可能になる。
- **デメリット**: 旧クライアント互換のための body パラメータ検証コードが残る。招待コードが漏洩した場合は当該チームに限り参加可能（`invite_expires_at` による期限設定で緩和）。
- **代替案**: body パラメータの即時廃止（デプロイ跨ぎで旧クライアントが動作しなくなる）、クライアントサイド + RLS への移行（保護者間の子供情報共有等の処理を RLS では表現しにくい）

---

## ADR-0025: バケット private 化は「コードデプロイ → ポリシー適用 → 写真移設 → private 化」の順で段階適用

- **ステータス**: Accepted
- **日付**: 2026-08-10

### コンテキスト

バケットの private 化（`storage.buckets.public = false`）は適用した瞬間から public URL でのアクセスを全て遮断するため、署名URL対応コードのデプロイ前に適用すると本番の全画像が表示されなくなる。DB マイグレーションの適用とアプリのデプロイはタイミングを同期できないため、通常のマイグレーションファイル群と同列に流すと事故になる。

### 決定

本番適用は次の順序で段階的に行う（完全な手順は `20260810000006` 冒頭コメントに記載）。

1. 署名URL対応のアプリコードを本番にデプロイする（public / 署名URL のどちらの状態でも表示できる）
2. `20260810000005_storage_security_fix.sql` を適用する（旧 broad ポリシー削除・`avatars` バケット作成・チームスコープ RLS 適用）
3. `scripts/migrate-player-photos.mjs` で既存選手写真を `team-assets` から `avatars` へ移設する（表示確認・スキップ0件を確認してから `--delete` で元ファイル削除）
4. `20260810000006_storage_buckets_private.sql`（3バケットの private 化）を **Supabase SQL Editor で手動適用**する
5. 検証クエリで旧ポリシーの残存なし・3バケットの `public = false` を確認する

順序の根拠:

- 署名URL対応コード（1）は public 状態でもパススルーで表示できるため、先行デプロイが安全側
- private 化（4）をコードデプロイ（1）より先に行うと全画像が表示不能になるため、`20260810000006` を単独ファイルに分離して自動適用から切り離し、手動適用とする
- 写真移設（3）は `avatars` バケット作成（2）に依存する

### 結果

- **メリット**: どの段階でも画像表示が壊れない。手動適用への分離により「デプロイ前に private 化が自動適用される」事故を構造的に防げる。
- **デメリット**: `20260810000006` が「ファイルは存在するが自動適用されないマイグレーション」となり適用漏れリスクがある（CHANGELOG の残作業チェックリストとマイグレーションコメントの両方に明記して緩和）。適用完了までは既存画像の公開状態が残る。
- **代替案**: 全手順を1マイグレーションで一括適用（デプロイタイミングと同期できず全画像断が発生）、メンテナンスウィンドウでの一括切替（運用コストが高い）

---

## ADR-0026: メール/パスワードの後設定は確認メールなしのサーバーサイド即時変更とする

- **ステータス**: Accepted
- **日付**: 2026-08-11

### コンテキスト

LINEログインユーザーはダミーメール（`line_*@line.youth-baseball.local`）+ 本人が知らない決定的パスワードで auth ユーザーが作成されるため、LINE が使えない環境（PC 等）からログインできない。実メール・パスワードの後設定機能（F-AUTH-008）が必要になったが、Supabase 標準のメール変更確認フロー（`auth.updateUser` による確認メール送信）は、本番プロジェクトで SMTP 未設定・組み込みメールの送信制限（2通/時）・site_url 未設定のため機能しない。

### 決定

`/api/auth/update-credentials`（PUT）で admin API（`auth.admin.updateUserById`）による即時変更を行う（案B。`email_confirm: true` で確認メールは送信しない）。メールアドレスの所有確認は行わない代わりに、以下で保護する。

- Bearer 認証（Supabase JWT）必須。userId はセッション由来に一本化（body の userId は受理しない）
- `hasOwnPassword()` = true のユーザー（本人がパスワードを把握）には `currentPassword` による現在パスワード検証を必須化（ADR-0028）
- レート制限: ユーザー単位・直近15分で5回まで
- ダミーメールドメイン宛の設定は拒否。メール重複は 409 + 固定文言

将来 SMTP を有効化した際は、確認メールフロー（案A）への移行を検討する。

### 結果

- **メリット**: SMTP 未設定の本番環境でそのまま動作する。保護者にとって確認メール往復のないシンプルな UX。
- **デメリット**: メールアドレスの所有確認がなく、タイプミス・他人のメールアドレスの設定を検出できない（確認用の再入力欄で緩和。誤設定してもLINEログインは `line_id` 逆引きのため影響なし、ADR-0027）。
- **代替案**: 案A: Supabase 標準の確認メールフロー（SMTP 未設定で本番機能しない）、magiclink による所有確認（同様にメール送信が必要）

---

## ADR-0027: LINE ログインのセッション確立は line_id 逆引き + generateLink/verifyOtp 方式とする

- **ステータス**: Accepted
- **日付**: 2026-08-11

### コンテキスト

従来の LINE 認証（`/api/auth/line`）は、ダミーメール + 決定的パスワード（LINE userId の HMAC-SHA256）での `signInWithPassword` でセッションを確立していた。メール/パスワードの後設定（ADR-0026）でダミーメール・決定的パスワードが変更されると、この方式では LINE ログインが成立しなくなる。また旧実装には `lineUserId` を無検証で受理するフォールバック（方式3）が存在し、任意の userId を指定したアカウント乗っ取りが可能だった。

### 決定

1. **受理する認証データを LINE API で検証可能なトークンに限定**: accessToken（`/v2/profile` で検証）を優先し、idToken（`/oauth2/v2.1/verify` で検証）をフォールバックとする。方式3（lineUserId 直送）はサーバー・クライアント（`src/lib/line/liff.ts`）の双方から完全撤去する。LINE userId は公開され得る「識別子」であり、本人性を証明する「資格情報」ではない
2. **セッション確立を magiclink 検証方式に統一**: `users.line_id` で既存ユーザーを逆引き → auth 側の現在メールを取得 → `admin.generateLink(magiclink)` + `verifyOtp`（メール送信なし・SMTP 不要）でセッションを確立する。決定的パスワードは新規 auth ユーザー作成時の初期値としてのみ残し、セッション確立には使用しない（`signInWithPassword` フォールバックは撤去）

### 結果

- **メリット**: メール/パスワード変更後も LINE ログインが動作する。任意アカウント乗っ取り脆弱性（方式3）の解消。決定的クレデンシャルへの依存を撤廃できる。
- **デメリット**: セッション確立に admin API + verifyOtp の2段呼び出しが必要。generateLink のトークン有効期限が GoTrue の OTP 設定に依存する。
- **代替案**: `signInWithPassword` 継続（クレデンシャル変更で破綻）、決定的パスワードの別管理を継続（本人が知らないパスワードでのログイン経路が残る）、lineUserId 直送の受理継続（無検証の識別子でセッション発行 = 乗っ取り可能）

---

## ADR-0028: 認証セキュリティ判定フラグは app_metadata に保存する

- **ステータス**: Accepted
- **日付**: 2026-08-11

### コンテキスト

クレデンシャル更新 API には「本人がパスワードを設定済みか（currentPassword 要求の判定）」「直近の試行回数（レート制限）」の状態が必要。`user_metadata` は本人が `auth.updateUser` で書き換え可能なため、セッションを奪った攻撃者がフラグを消して currentPassword 要求とレート制限の両方をバイパスできてしまう。また Vercel のサーバーレス環境ではインメモリのレート制限カウンタが機能しない。

### 決定

以下の3フラグを `app_metadata`（admin API でのみ書き込み可能・本人は変更不可）に保存する。

- `password_set_at`: 本人がパスワードを設定した日時（update-credentials でのパスワード設定時、またはメール自己登録ユーザーのログイン時に `/api/auth/email` が刻印）
- `email_set_at`: 本人が実メールを設定した日時（update-credentials 経由のメール設定でのみ刻印）
- `credential_attempts`: レート制限用の試行タイムスタンプ配列（試行は currentPassword 検証前に記録、成功時にクリア）

判定は `hasOwnPassword()`（`src/lib/utils/auth.ts`）に一本化する: `password_set_at` 刻印ありなら true。刻印がなくても「実メール + `email_set_at` なし」ならメール自己登録（signUp 時に本人がパスワードを設定済み）と推論して true（刻印開始前に登録したレガシーユーザーの救済）。本機能は未リリースのため、初期実装で `user_metadata` に保存していた旧フラグの二重読み（後方互換）は行わない。

### 結果

- **メリット**: 本人・セッション奪取者によるフラグ改ざんが不可能。API の currentPassword 要求判定とマイページの表示判定が同一関数で一致する。レート制限がサーバーレス環境でも機能する。
- **デメリット**: フラグ更新のたびに admin API 呼び出しが必要。レガシーユーザーの推論ルールが暗黙知になりやすい（`hasOwnPassword()` の doc コメントに根拠を明記して緩和）。
- **代替案**: `user_metadata` 保存（本人が書き換え可能でバイパスされる）、専用テーブル（RLS 設計・マイグレーションが必要でフラグ3件にはオーバーキル）、インメモリレート制限（サーバーレスで機能しない）

---

## ADR-0029: public.users.email へ実メールを同期しない（auth 側を正とする）

- **ステータス**: Accepted
- **日付**: 2026-08-11

### コンテキスト

`users` テーブルの SELECT ポリシー `users_select_team_members` は同一チームメンバーに行レベルで全カラムを公開する（PostgreSQL の RLS はカラム単位の制御ができない）。update-credentials で設定した実メールを `users.email` に同期すると、保護者の個人メールアドレスがチームメンバー全員に閲覧可能になる。

### 決定

実メールは `auth.users` のみに保存し、`public.users.email` への同期は行わない。本人への表示（マイページの「ログイン設定」）は `supabase.auth.getUser()` で auth 側から取得する。メール自己登録ユーザーの `users.email`（登録時に刻印）は既存動作のまま維持する。

### 結果

- **メリット**: 保護者の個人メールアドレスのチーム内露出を防止できる。同期処理・整合性管理が不要。
- **デメリット**: `users.email` が「登録時のメール or ダミーメール」となり実態と乖離し得る（メール表示が必要な箇所は auth 側を参照する必要がある）。メール自己登録ユーザーの `users.email` は従来どおりチーム内から閲覧可能という非対称が残る（既存動作の維持を優先）。
- **代替案**: `users.email` 同期 + カラム秘匿（RLS はカラム単位制御不可、ビュー分離が必要で影響大）、`users` の SELECT ポリシー絞り込み（メンバー一覧等の既存機能が壊れる）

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

---

## ADR-0030: 管理者による選手登録は service_role API 経由とし、退団はソフト削除にする

- **ステータス**: Accepted
- **日付**: 2026-08-12

### コンテキスト

選手（子供）の登録経路は保護者がマイページから行うものだけで、監督が選手を先に登録しておくことができなかった。管理者による選手登録機能を追加するにあたり、次の3点を決める必要があった。

1. 書き込み経路（クライアントから RLS 依存で書くか、service_role API を通すか）
2. 保護者未紐づけの選手を許容するか
3. 「削除」の意味（物理削除かソフト削除か）

`players` の INSERT/UPDATE/DELETE と `user_children` の INSERT/DELETE は、既存 RLS で director / is_admin に許可されており、クライアント直接書き込みでも動作はする。ただし RLS の director 枝には「紐づける保護者が同チームの在籍メンバーか」「選手が同チームか」の検証がない。

### 決定

1. **書き込みは service_role API（`/api/teams/players`、`/api/teams/players/guardians`）に集約する。** `user_children` の INSERT を service_role API 経由に一本化する ADR（20260810000007 の設計判断）に従い、チーム整合性・在籍状態・入力値をサーバー側で検証する。認可は Authorization ヘッダのトークンのみを根拠とし、リクエストボディの userId は信用しない。
2. **保護者未紐づけの選手を許容する。** `players` は `user_children` と独立しており保護者への FK を持たないため、紐づけなしで存在できる。紐づけは後から管理者（編集フォーム）または保護者本人（マイページの既存選手選択）が行える。
3. **退団は `is_active = false` のソフト削除とする。** `players` を物理削除すると `ON DELETE CASCADE` で成績・出欠・測定データが消え、「退団時の成績データは匿名化して保持」（CLAUDE.md）の方針に反するため。
4. **既存選手一覧 API（`GET /api/teams/players`）は認可必須とする。** 在籍メンバーの Bearer トークン、または有効な招待コードの提示を認可根拠とし、返却は選手選択に必要な項目に限定する。招待参加フローは未ログイン・未所属の状態で呼ぶため招待コード枝が必要。

### 結果

- **メリット**: チーム跨ぎの保護者紐づけを API と RLS の二層で遮断できる。保護者が未登録の段階でも名簿を整備できる。退団しても過去の成績・記録が保持される。
- **デメリット**: **退団時の個人情報の匿名化は未実装**。氏名・生年月日・写真・保護者紐づけは `is_active = false` のまま無期限に残る。CLAUDE.md の「個人情報は削除」を満たすには、匿名化バッチまたは運用手順の整備が別途必要（未着手の残課題）。
- **代替案**: クライアントから RLS 依存で直接書き込む（チーム整合性の検証を RLS だけに頼ることになり、director 枝の穴がそのまま残る）、物理削除（成績データが消える）

---

## ADR-0031: team_members の同チーム閲覧 RLS は SECURITY DEFINER 関数（get_my_team_ids）で自己参照を回避する

- **ステータス**: Accepted
- **日付**: 2026-08-30

### コンテキスト

設定→メンバー管理画面で、`team_members.is_active = true` の行が2件あるのに1件しか表示されない不具合が発覚した。原因は本番 `team_members` の SELECT ポリシーが `team_members_select_own`（自分の行のみ）しか有効になっておらず、リポジトリに存在する `team_members_select_same_team`（`team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid())`）が自テーブルへの自己参照サブクエリのため、Postgres が実行時に `infinite recursion detected in policy for relation "team_members"`（42P17）を返し、本番に一度も適用できていなかったことだった。結果としてメンバー一覧・承認待ち一覧・`countAdmins`・同チームの `users` 参照が、在籍人数に関わらず「自分自身」しか返さない状態が続いていた。

RLS 式を `(SELECT team_id FROM team_members WHERE user_id = auth.uid())` の InitPlan 化（Supabase の定石である `(SELECT fn())` 形）で書き直しても、`team_members` の INSERT/UPDATE/DELETE ポリシーが対象テーブルを自己参照するサブクエリを持つ場合、その内側で展開される SELECT ポリシーに SubLink（`IN (SELECT ...)`）が含まれると Postgres は依然として再帰と判定する（本番でロールバック付きトライアルにより実証）。

### 決定

自分の在籍チームIDを返す SECURITY DEFINER 関数 `get_my_team_ids() RETURNS uuid[]` を定義し、ポリシー側は `team_id = ANY (public.get_my_team_ids())` として関数呼び出しのみにする（SubLink を含めない）。

- 関数のオーナーは `postgres`（`team_members` のテーブルオーナー兼 `rolbypassrls`）に固定し、`SET search_path = pg_catalog, public` でサーチパス汚染を防ぐ。`STABLE PARALLEL SAFE` を付与する
- `get_my_team_ids()` は `is_active = true` の行のみ返す。承認待ち・退団済み本人が自分の行を読む経路は従来どおり `team_members_select_own` が担う
- `anon` からは `EXECUTE` を明示的に `REVOKE` する（`authenticated` / `service_role` のみ許可）。public スキーマの関数は Supabase のデフォルト権限で `anon` にも `EXECUTE` が付与されるため、`REVOKE ALL FROM public` だけでは剥がれない
- `team_members_select_same_team` は `TO authenticated` に限定する（未ログインの招待フローで関数が初期化されないようにするため）

### 結果

- **メリット**: 自己参照による無限再帰を発生させずに「同チームメンバーの閲覧」を実現できる。承認待ち一覧・メンバー一覧・管理者数カウントが在籍者全員を正しく返すようになった。同種の「自テーブルへの所属」を条件にする RLS を今後書く際の回避パターンが確立した。
- **デメリット**: SECURITY DEFINER 関数は RLS をバイパスして対象テーブルを読むため、関数のオーナー・search_path・EXECUTE 権限を誤ると意図しない越境読み取りの穴になる（本 ADR の設定値を変更する際は再レビュー必須）。ポリシーの意図を読むには関数定義まで追う必要があり、単一の CREATE POLICY 文だけでは完結しない。
- **代替案**: `(SELECT fn())` の InitPlan 化のみで SECURITY DEFINER を使わない（`team_members` 自体を対象にする限り関数内部で結局自己参照が必要になり同じ問題が残る）、マテリアライズドビューや非正規化列（`users.team_id` 等）で所属を別テーブルに持つ（1ユーザー1チーム制限の前提が崩れた際の移行コストが大きい）、RLS を諦めてアプリ層のみで制御する（CLAUDE.md の必須要件に反する）

---

## ADR-0032: メンバーの承認・拒否は service_role API に一本化し、left_at で承認待ちと退団済みを区別する

- **ステータス**: Accepted
- **日付**: 2026-08-30

### コンテキスト

ADR-0031 の修正で `team_members` の同チーム閲覧が実際に機能するようになったことで、承認待ち一覧（`is_active = false`）が初めて実稼働することになった。ところが `is_active = false` は「承認待ち（未承認の申請）」と「退団済み（退会処理による論理削除）」の両方に使われており、区別する列がなかった。このままでは退団済みメンバーが承認待ち一覧に混入し、「拒否」操作が退団済み児童の成績・出欠等のデータを誤って物理削除しかねなかった。

また、既存の `rejectMember`（クライアント直接 DELETE）には CHANGELOG（2026-08-12）で申し送られていた既知の欠陥があった。

- `user_children` を `player_id` のみで削除しており、同じ子を共有する他の保護者の紐づけまで巻き込んで削除していた
- `players` を無条件削除しており、既存選手・複数保護者が共有する選手まで消えていた
- 削除件数の検証がなく、権限不足で0件更新でも「拒否しました」と表示されていた（RLS の `team_members_delete_admin`/`_vp` が director/is_admin のみで president・vice_president 実行時は無音の no-op、または一部テーブルだけ削除される孤児化が起きていた）

さらに RLS の `team_members` 書き込み系ポリシーは director（監督）のみを対象にしており、仕様書 2.2 の権限マトリクス「メンバー招待・ロール変更 = サイト管理者 / 監督 / 会長 / 副会長」を満たしていなかった（UI とAPIは president を許可するのに RLS だけ拒否し、0件更新の無音失敗になっていた）。

### 決定

1. **`team_members.left_at`（退団日時）を追加し、承認待ちを `is_active = false AND left_at IS NULL` で判定する。** BEFORE UPDATE トリガで (a) 在籍中は常に NULL、(b) 在籍中→退団の遷移で自動設定、(c) 退団済みの `left_at` は NULL に戻せない、(d) 承認待ち行に `left_at` を後付けできない、という不変条件を書き込み経路に依存せず DB 側で強制する。(c) を入れないと、管理職が在籍者を「非アクティブ化 → left_at を NULL に戻す」の2手で承認待ちに偽装し、拒否 API の物理削除を在籍者の子に向けられる。
2. **承認・拒否・退会・プロフィール更新を service_role API（`/api/teams/members/approve`・`/reject`・`/profile`）に一本化する。** `team_members` への自己 UPDATE 枝を RLS に追加すると `permission_group`/`is_admin` の自己変更まで許してしまうため、列を限定したサーバー側検証を経由させる。
3. **拒否は claim-first（先に申請行を削除して確保）にし、`player_has_records()`（service_role 専用、`players` を参照する全 FK テーブルを `pg_constraint` から動的列挙）で記録の有無を確認してから物理削除するかを決める。** 対象は「その申請で新規作成された選手」に限定し、既存選手・他の保護者に紐づく選手・記録のある選手は温存する。選手を物理削除する場合のみ `avatars` の顔写真も削除する。承認は逆に、申請時に `is_active = false` のまま作成された選手を承認と同時に有効化する（`/api/teams/join` 側が承認制チームでは選手を非アクティブのまま作成するため、これを行う処理が他になかった）。
4. **`team_members` の UPDATE/DELETE を「サイト管理者（is_admin）」用と「管理職（director/president/vice_president、非 is_admin）」用の2ポリシーに分割し、後者に仕様書どおり president を追加、実行者に在籍条件（`is_active = true`）を課し、対象行が `is_admin = false` であることを USING と WITH CHECK の両方で強制する。** これにより非サイト管理者の管理職が自分や他人をサイト管理者に昇格させたり、サイト管理者の行を変更・削除したりできないようにする。INSERT ポリシーと DELETE の自己枝（`OR user_id = auth.uid()`）は削除し、`team_members` への INSERT/DELETE は service_role API のみに限定する（旧 INSERT の自己枝は権限を一切制限しておらず、自己 DELETE と組み合わせると任意ユーザーが自分の行を消して director/is_admin として再登録できる権限昇格経路になっていた）。
5. **クライアント側の役割変更・サイト管理者フラグ更新は更新行数を検証し、0件なら fail-loud にする。** RLS 側の条件変更（president 追加、在籍条件追加）に UI 側の権限判定がずれた場合に、無音の失敗として気づけないことを防ぐ。

あわせて `/api/teams/leave`（退会API）を Authorization ヘッダによる本人確認必須に修正する（旧実装は body の `userId` を無認証で信用しており、任意の他人を退会させるなりすましが可能だった）。

### 結果

- **メリット**: 承認待ちと退団済みが常に区別できるようになり、拒否操作による退団済み児童データの誤削除経路が塞がれた。拒否の削除範囲が「その申請で新規作成された選手」に厳密に限定され、既知だった孤児化・巻き込み削除・無音 no-op が解消した。RLS が仕様書の権限マトリクスと一致し、president 実行時の無音失敗もなくなった。
- **デメリット**: 書き込み経路が service_role API 一本になり、クライアント直接更新に比べてネットワーク往復とサーバー側実装が増える。`player_has_records()` は `players` を参照する FK を動的列挙するため、新しいテーブル追加時の考慮が暗黙化しやすい（関数コメントに設計意図を明記して緩和）。拒否 API のレスポンス（`keptPlayers`/`failedPlayers`/`orphanedPlayers`/`cleanupFailed` 等）が多く、呼び出し側の UI 分岐が複雑になった。
- **代替案**: `left_at` を追加せず `updated_at` で退団済みを推測する（承認待ち行が一度も更新されない前提に依存し、将来の仕様変更で壊れやすい）、RLS の自己 UPDATE 枝追加によるクライアント直接更新の継続（列制限ができず自己昇格を防げない）、拒否時に選手を一律温存する（記録のない選手が申請取り消し後も残り続け、名簿の肥大化・個人情報保持期間の観点で不利）

> **2026-09-26 の注記**: 決定1 の正規化トリガの (c)(d) は、ADR-0067 で `current_user = 'service_role'`（サーバー API）の更新に限り緩めた（非在籍の行どうしの遷移で `left_at` を明示的に解除・設定できる。退団済みの人の再参加と、再参加の申請の拒否で退団済みに戻すため）。`authenticated` のクライアント直接更新には従来どおり (c)(d) が掛かる。決定3 の拒否は、再参加の申請（`previous_left_at` あり）では行を削除せず退団済みに戻し、`user_children` の整理を申請日時以降に作られた紐づけに限定した（ADR-0067）。

---

## ADR-0033: 保護者-選手紐づけの POST は insert 専用、続柄変更は PATCH に分離する

- **ステータス**: Accepted
- **日付**: 2026-08-30

### コンテキスト

`/api/teams/players/guardians` の POST は当初 upsert（`ON CONFLICT` で既存行があれば続柄を更新）として実装されていた。メンバー管理画面に続柄変更UIを追加するにあたり、この POST をそのまま流用する案があったが、upsert は「新規追加」と「既存行の更新」を区別しないため、次の問題があった。

- 保護者Aと保護者Bが同じ選手の紐づけ編集画面を同時に開いており、Aが紐づけを解除した直後にBが（画面が更新されないまま）続柄変更を送信すると、upsert が新規行として復活させてしまう。これは「解除された保護者データへのアクセス権」を、続柄変更という一見無害な操作の裏で無言のまま再付与することになる
- 子供データへのアクセス権の付与は、明示的な「+ 保護者を紐づける」操作でのみ発生してほしく、続柄変更の副作用として起こるべきではない

### 決定

`POST` は **insert のみ**に変更し、既存行があれば一意制約違反（23505）を 409 として返す。続柄のみを変更する **PATCH** を新設し、対象行が存在しない場合は 404 とし、新規作成は一切行わない。DELETE は退団済み選手の紐づけも対象にする（PATCH と同様、既存紐づけの後始末は在籍を問わない）。

新規追加（POST）は在籍中（`is_active = true`）の選手のみを対象とし、退団済み選手への新規のアクセス権付与を防ぐ。一方で PATCH・DELETE は退団済み選手の既存紐づけも対象にする（既存のアクセス権の整理・失効はむしろ退団後にこそ必要なため）。

### 結果

- **メリット**: 続柄変更が紐づけの復活を引き起こす経路を構造的に排除できる。POST/PATCH/DELETE の意味が HTTP 動詞の一般的な意味論（作成/部分更新/削除）と一致し、呼び出し側の意図も追いやすい。
- **デメリット**: クライアント側（`src/lib/supabase/queries/players.ts`）に `linkPlayerGuardian`/`updateGuardianRelationship`/`unlinkPlayerGuardian` の3関数が必要になり、upsert 1本より呼び出し側の分岐が増える。
- **代替案**: upsert を維持し、続柄変更フォームからは常に現在の紐づけ一覧を再取得してから送信する（画面を開いたまま長時間放置されるケースでは競合状態を排除しきれず、根本対策にならない）、楽観ロック（バージョン列）を導入する（スキーマ変更が必要でオーバーエンジニアリング）

---

## ADR-0034: `players.is_active = false` の二義性を紐づけUI側の三値状態（active/pending/retired）で解消する

- **ステータス**: Accepted
- **日付**: 2026-08-30

### コンテキスト

メンバー管理画面の保護者-選手紐づけUIをレビューする過程で、`players.is_active = false` が2つの異なる状態を表していることが判明した。

- 「退団済み」（`/api/teams/players` の DELETE によるソフト削除）
- 「承認待ちの新規選手」（承認制チームで `/api/teams/join` が `team_members` と `players` の両方を `is_active = false` のまま作成し、`user_children` だけは即時に作る）

`players` テーブル自体には両者を区別する列がない（`team_members.left_at` に相当する列が `players` にはない）。紐づけUIの初期実装は `is_active = false` を一律「退団済み」として扱い、退団済み選手向けの読み取り専用サブセクションに承認待ちの選手も表示していた。この結果、承認待ちの選手（まだ在籍が確定していない）の紐づけを解除できてしまい、解除すると承認API（`/api/teams/members/approve` が `user_children` 起点で選手を有効化する処理）が対象を見失い、孤児データ化する経路があった（child-safety-reviewer 指摘、REQUEST_CHANGES）。

### 決定

`players` にはスキーマ変更を加えず、紐づけUI側（`src/components/features/members/guardian-links.tsx`）で `getPlayerLinkState(player, pendingUserIds)` を導入し、次の三値で判定する。

- `active`: `is_active = true`
- `pending`: `is_active = false` かつ、紐づく保護者の誰か1人でも承認待ちメンバー（`team_members.is_active = false AND left_at IS NULL`）である
- `retired`: 上記以外（`is_active = false` かつ承認待ちの申請に紐づかない）

保護者側（`team_members`）は既に `left_at` で承認待ち（`left_at IS NULL`）と退会済み（`left_at` あり）を区別できる（ADR-0032）ため、`GuardianLinkState`（active/pending/left）も同じ理屈で導出する。`pending` 判定の選手は紐づけの追加・変更・解除をすべて不可にし、「承認待ち」バッジと「上部の承認待ちから承認/拒否してください」という案内を表示する。

### 結果

- **メリット**: スキーマ変更なしに、承認待ちの選手を退団済みと誤って扱うUI操作（誤解除による承認APIの孤児データ化）を防げる。`team_members.left_at` と対になる考え方をクライアント側に閉じて追加でき、修正範囲が小さい。
- **デメリット**: 判定ロジックが `players` テーブル自体ではなくクライアント側の派生状態（`pendingUserIds` との突合）に依存するため、将来 `players.is_active = false` を書き込む新しい経路が追加されると、この三値判定を見直す必要がある。根治するには `players` にも `left_at` 相当の列を追加し、`team_members` と同様にDB側で不変条件を強制するのが望ましいが、本PRのスコープ外とした。
- **代替案**: `players` に `left_at`（または `retired_at`）列を追加し DB 側で区別する（根治的だがスキーマ変更・マイグレーション・関連 RLS の見直しが必要で、本PRのレビュー範囲を大きく超える）、承認待ちの選手を紐づけUIから一律除外する（承認待ちの保護者-選手関係を可視化できなくなり、管理者が事前に続柄を確認する手段が失われる）

### 関連

- `players.left_at`（または同等の列）の追加は、ADR-0030（管理者による選手登録）の残課題「退団時の個人情報匿名化」ともあわせて、将来のスキーマ改善候補とする

---

## ADR-0035: `post-images`（public バケット）は Storage ポリシー新設 + アップロード権限の絞り込み + EXIF 除去で多層防御する

- **ステータス**: Accepted
- **日付**: 2026-08-31

### コンテキスト

連絡（投稿）の画像添付が本番で常に `new row violates row-level security policy` で失敗していた。原因は、`post-images` バケットに対する `storage.objects` のポリシーが**1本も存在しない**ことだった（`20260330000005b_storage_buckets.sql` は `albums` / `avatars` / `scorebooks` のみを定義しており、`post-images` はバケットもポリシーも一度も定義されず本番で手動作成されていた）。

ポリシーを新設するにあたり、次の前提を考慮する必要があった。

- `post-images` は **public バケット**であり、公開URLでの閲覧は RLS を通らない（閲覧制御はポリシーでは実現できない）
- 既存のアップロードコード（`posts/create`・`posts/[postId]/edit`）のパス構成は `posts/{teamId}/{timestamp}_{random}.{ext}` で、他バケット（`{teamId}/...` が先頭）と異なり **teamId が第2セグメント**にある
- ポリシーがないまま Storage API の INSERT が誰にでも通る状態にすると、投稿機能を持たないロール（保護者等）でも公開URL領域に任意ファイルを設置できる
- 連絡投稿には子供が写り込んだ写真が添付されうるが、public バケットのため URL を知る第三者が閲覧できる

### 決定

`20260831000002_post_images_storage_policies.sql` で以下のポリシーを新設する（バケットの public 設定は変更しない）。

- **SELECT**: 在籍中（`is_active = TRUE`）のチームメンバー（Storage API 経由の list / download 用。公開URL閲覧は RLS 対象外）
- **INSERT**: 在籍中かつ `posts` の `posts_insert` と**同一ロール集合**（director / vice_president / coach / publicity / is_admin）
- **DELETE**: アップロード者本人（`owner`）、または在籍中の director / is_admin（`posts_delete` と整合）

teamId の照合は `::uuid` キャストではなく `split_part(name, '/', 2)` の **text 比較**で行う（`posts/` 以外の形式のオブジェクトが同居してもキャストエラーでクエリ全体が失敗しないようにするため。`avatars` の `player_id` 照合と同じ手法）。

あわせて、アップロード経路（作成・編集の両方）で `stripExif` を適用し、EXIF/GPS を除去してから保存する（public バケットに生ファイルの位置情報が置かれる事故の防止）。

### 結果

- **メリット**: 画像添付の不具合が解消され、同時に「投稿権限のないロールが公開URL領域にファイルを設置する」経路を塞げる。テーブル RLS と Storage ポリシーの権限集合が一致し、ADR-0017 の原則（Storage ポリシーはテーブル RLS と権限整合）を `post-images` にも適用できた。EXIF 除去により位置情報漏洩リスクを低減。
- **デメリット**: バケットが public のままなので、URL を知る第三者による画像閲覧は防げない（private 化 + 署名URL化は別タスク）。`stripExif` は JPEG に再エンコードするため、HEIC/HEIF 以外は元の形式・メタデータが失われる。
- **代替案**: `post-images` を private 化して署名URL方式に移行する（ADR-0021 / ADR-0025 と同じ段階適用が必要で、既存投稿の画像URLの解決経路の変更を伴うため本修正のスコープ外。RLS エラーで機能が停止している状態の解消を優先した）、INSERT を在籍メンバー全員に開放する（保護者を含む全員が公開URL領域にファイルを置けるため不採用）

### 関連

- ADR-0017（Storage ポリシーはテーブル RLS と権限整合させる）、ADR-0021 / ADR-0025（private バケットの署名URL方式・段階適用）
- 本番未適用（手動適用待ち）。適用手順はマイグレーション冒頭コメントおよび CHANGELOG の残作業チェックリストを参照

---

## ADR-0036: カレンダーの表示月は URL クエリ（`?year=&month=`）を単一ソースにする

- **ステータス**: Accepted
- **日付**: 2026-08-31

### コンテキスト

カレンダーの表示月は `useState` のみで保持していたため、次の予定を確認する導線が繰り返し途切れていた。

- 来月の予定を見るために月を送り、予定をタップして詳細を開いたあと「カレンダーに戻る」と、常に**今月**のカレンダーが表示される（ブラウザバックでも状態は失われる）
- 「新しい予定」の通知リンクが `/calendar` 固定だったため、来月以降の予定の通知をタップしても今月のカレンダーが開き、その予定に辿り着けない
- 予定の削除後・複製後も常に今月に戻るため、操作した予定の周辺を確認できない

### 決定

表示月の単一ソースを URL クエリ（`/calendar?year=2026&month=9`）とする。

- 初期表示時はクエリから復元し、不正値・範囲外（`year` 2000〜2100 / `month` 1〜12 以外）は今月にフォールバックする
- 月切替時は `router.replace`（`scroll: false`）で URL に同期する。ユーザーの月送り操作で履歴を積まない（戻るボタンで月が1つずつ巻き戻る挙動を避ける）
- イベント詳細の「カレンダーに戻る」リンク、削除後の遷移、複製後の遷移は、いずれも**対象イベントの日付（JST）**から年月を算出した URL を指す
- 新規予定の通知リンクは `/calendar` から `/calendar/{eventId}`（イベント詳細）に変更する。詳細の戻り先がその予定の月を指すため、通知 → 詳細 → 該当月のカレンダー、と辿れる

`useSearchParams` を使うため、カレンダーページは `Suspense` 境界で内部コンポーネントを包む（Next.js App Router のビルド要件）。

### 結果

- **メリット**: 表示月が URL に載ることで、詳細画面との往復・ブラウザバック・通知からの遷移のいずれでも月が維持される。URL の共有・ブックマークで特定の月を直接開ける。状態復元のための追加ストア（sessionStorage 等）が不要。
- **デメリット**: `useSearchParams` の使用により Suspense 境界が必要になり、ページ構成が2段（`CalendarPage` / `CalendarPageInner`）になる。月送りのたびに `router.replace` が走る。
- **代替案**: sessionStorage に表示月を保存する（URL 共有ができず、通知リンクからの月指定にも使えない）、詳細画面をモーダル化してカレンダーを離れない（既存の詳細ページ・通知リンクの構造を大きく変える必要があり影響範囲が大きい）

---

## ADR-0037: イベント複製は内容のみを引き継ぎ、繰り返し設定・出欠締切は引き継がない

- **ステータス**: Accepted
- **日付**: 2026-08-31

### コンテキスト

毎週の練習など、同じ内容の予定を繰り返し登録する運用負担を減らすため、イベント詳細に「複製」ボタンを追加した。複製元のどの項目を引き継ぐかを決める必要があった。特に次の2項目は、そのままコピーすると事故につながる。

- **繰り返し設定（`recurrence_rule`）**: 繰り返しイベントを複製すると、意図せず新しい繰り返し系列がもう1本生成され、カレンダーが重複した予定で埋まる
- **出欠締切（`rsvp_deadline`）**: 複製元の締切日時をそのままコピーすると、新しい予定の開催日より前（多くは過去日時）の締切になり、複製直後から出欠を回答できない

### 決定

複製時は作成モーダル（`CreateEventModal`）を `duplicateFrom` 付きで開き、次のようにプリセットする。

- **引き継ぐ**: タイトル・イベント種別・場所・開始/終了時刻・集合時刻・集合場所・持ち物・メモ
- **引き継がない**: 繰り返し設定（常に「繰り返しなし」）・出欠締切（未入力）・出欠回答・コメント等の関連データ
- **日付**: 複製元の**翌週同曜日**（JST）を既定値とし、モーダル上部に「『{複製元タイトル}』の内容をコピーしました。日付を確認して作成してください。」と明示する
- 「練習なし」（`day_off`）の複製では固定タイトルを引き継がない
- 作成後は**新しい予定の月**のカレンダーへ遷移する（ADR-0036）

作成モーダルは `src/app/(main)/calendar/page.tsx` 内のローカルコンポーネントから `src/components/features/calendar/create-event-modal.tsx` に抽出し、カレンダーページとイベント詳細で共用する。

### 結果

- **メリット**: 毎週の練習の登録が数タップで済む。繰り返し系列の二重生成・過去日時の締切という2つの事故を構造的に防げる。作成フォームの検証・通知送信ロジックが1箇所に集約され、作成経路が増えても実装が分岐しない。
- **デメリット**: 繰り返しの予定を複製した場合、繰り返し設定は手動で入れ直す必要がある（複製の主用途は「単発の予定をもう1回」であるため許容）。日付の既定値（翌週同曜日）が意図と異なる場合はユーザーが必ず変更する必要がある。
- **代替案**: 繰り返し設定も含めて全項目を複製する（重複系列の生成事故が起きる）、複製元と同じ日付を既定にする（同日に重複した予定を作る誤操作を誘発する）、サーバー側に複製APIを新設する（作成モーダルの検証・通知処理を二重に持つことになる）

> **2026-09-28 の注記**: 出欠締切（`rsvp_deadline`）は ADR-0072 で機能ごと廃止した（列は残し、既存の値は NULL）。複製では、追加した場所・集合場所の地図リンクと終了時間「未定」も引き継ぐ。添付画像は引き継がない。

---

## ADR-0038: 投稿の作成・編集・削除の権限述語を `roles.ts` に集約し、削除は fail-loud・画像削除はベストエフォートにする

- **ステータス**: Accepted
- **日付**: 2026-08-31

### コンテキスト

投稿（連絡）の編集・削除UIを追加するにあたり、UI 側の権限判定が RLS と食い違っていることが判明した。

- 作成: UI は「保護者以外全員」（`permission_group !== "parent"`）で投稿ボタンを表示していたが、RLS の `posts_insert` は director / vice_president / coach / publicity / is_admin のみ。president / captain / treasurer にはボタンが見えるのに、送信すると RLS エラーになっていた
- 編集: UI は「投稿者本人 or サイト管理者（is_admin）」で判定していたが、RLS の `posts_update` は「投稿者本人 or director or is_admin」。director に編集ボタンが出ない一方、RLS では編集できる状態だった

また削除処理では、RLS で拒否された場合に Supabase の `delete()` がエラーではなく0行削除を返すため、「削除しました」と表示しつつ実際には消えていない無音失敗が起こりうる。添付画像（`post-images`）の後始末をどう扱うかも決める必要があった（`storage.remove()` は RLS 拒否をエラーなしでスキップする）。

### 決定

- 権限述語を `src/lib/utils/roles.ts` に集約する。`canPostRole(permissionGroup, isAdmin)`（作成 = `posts_insert` と同一集合）と `canManagePostRole(authorId, userId, permissionGroup, isAdmin)`（編集・削除 = `posts_update` / `posts_delete` と同一条件）を単一ソースとし、`usePermission.canPostAnnouncements`・投稿一覧・詳細・編集ページの表示/ガード判定はすべてこれを参照する
- **UI は RLS より広い集合を許可しない**（広く見せると「ボタンは押せるが RLS エラー」になり、ユーザーには原因が分からない）。この結果、president / captain / treasurer には投稿ボタンを表示しなくなる
- `deletePost` は `.select("id")` で削除行数を検証し、0行なら例外を投げる（fail-loud）。添付画像の削除は**行削除の成功後**にベストエフォートで行い、失敗しても投稿削除自体は成功扱いにする（画像は公開URL文字列から `post-images` のパスを逆算し、`post-images` 以外のURL・形式外のURLは削除対象から除外する）

### 結果

- **メリット**: UI・API・RLS の権限条件が1箇所に集まり、RLS 変更時の追随漏れを防げる。押せないボタンが消え、RLS エラーに遭遇する導線がなくなる。削除の無音失敗がなくなる。
- **デメリット**: 仕様書 2.2 の権限マトリクスでは president（会長）・captain（部長）・treasurer（会計）も「連絡投稿 ○」であるため、**UI を RLS に合わせたことで仕様書との差異が顕在化した**（従来は UI だけ仕様に沿い、実際には RLS で弾かれていた）。RLS を仕様に合わせて広げるか、仕様書を実装に合わせて改訂するかの判断が別途必要（CHANGELOG 2026-08-31 の「既知の課題」に記録）。また画像削除がベストエフォートのため、Storage 側に孤児ファイルが残りうる。
- **代替案**: 画像削除も検証して失敗時に投稿削除をロールバックする（ADR-0019 の方式。投稿本体の削除はユーザーの明示的な意思であり、画像の後始末の失敗で操作全体を失敗させるとリトライ手段がなくなるため不採用。孤児ファイルは将来の掃除バッチで回収可能）、UI 側の判定を RLS より広いまま残す（RLS エラーの原因がユーザーに分からず問い合わせを誘発する）

### 関連

- ADR-0019（`storage.remove()` の削除検証）— 本 ADR は「本体の削除が主目的で、Storage は後始末」という文脈でのみベストエフォートを採用する点で異なる
- ADR-0035（`post-images` の DELETE ポリシーは owner または在籍中の director / is_admin）

---

## ADR-0039: 画像入力は `accept="image/*"` に統一し、HEIC/HEIF の許可はアップロード先バケットの公開設定で決める

- **ステータス**: Accepted
- **日付**: 2026-09-01

### コンテキスト

スマートフォンから写真を登録する際、`accept="image/jpeg,image/png"` のように MIME を列挙していると、OS のファイル選択シートで「カメラで撮影」が出ない・出ても選べない端末があり、その場で撮った写真を登録できなかった。`accept="image/*"` にすると OS がカメラとライブラリの両方を提示するが、代わりに HEIC など想定外の形式も選択され得る。

同時に、設定画面のチームロゴ・バナーは「HEIC/HEIF はブラウザの `<img>` で描画できずクロップできない」という理由でクロッパーを迂回し、生ファイルをそのままアップロードしていた。クロッパーは canvas への再描画 + `toBlob` による再エンコードであり、**EXIF（撮影位置情報）の除去も兼ねている**。迂回すると位置情報を含む生ファイルが public な `team-assets` バケットに載る（公開URLを知る第三者が取得できる）。

### 決定

- 画像の `<input type="file">` は全経路で `accept="image/*"` に統一する。`capture` 属性は付けない（付けるとカメラに固定され、ライブラリから選べなくなる）
- `accept` はあくまで選択シートのヒントであり防御にならないため、**すべての `onChange` ハンドラに MIME allowlist 検証を置き**、除外したファイルがある場合は「JPEG / PNG / HEIC形式の画像を選択してください」等のエラーを画面に表示する（無言で消えないようにする）
- HEIC/HEIF を許可するかは**アップロード先バケットの公開設定**で決める（非対称にする）
  - public バケット行き（`team-assets` のチームロゴ・バナー、商品画像）: **HEIC/HEIF は不許可**。JPEG / PNG / WebP のみとし、必ずクロッパー（= 再エンコードによる EXIF 除去）を通す
  - private バケット行き（`avatars` の選手顔写真、`albums` のアルバム写真、`scorebooks`）: HEIC/HEIF の許可を維持する。閲覧が在籍チームメンバーに限定され、既存の EXIF 除去（`stripExif`）・署名URL方式と組み合わせて保護されているため

### 結果

- **メリット**: どの端末でも「カメラで撮ってそのまま登録」ができる。public バケットに EXIF 未除去のファイルが載る経路がなくなる。private バケット側は従来どおり iPhone 標準形式（HEIC）のまま登録できる。
- **デメリット**: 同じ「画像を選ぶ」操作でも、画面によって受け付ける形式が異なる（設定画面だけ HEIC が弾かれる）。ユーザーにはエラーメッセージでしか伝わらない。
- **代替案**: 全経路で HEIC を許可し、クロップ不可時は素通し（public バケットに位置情報が載るため不採用）。全経路で HEIC を禁止（iPhone のデフォルト形式のため、選手写真・アルバムの登録体験が大きく劣化するため不採用）。サーバー側で HEIC を変換（変換ライブラリの追加とサーバー処理コストが必要で、本 PR の範囲を超えるため見送り）。

### 関連

- ADR-0022 / ADR-0023（選手顔写真の `avatars`〔private〕への移行）
- ADR-0035（`post-images` は public バケットのため `stripExif` を必須にした）

---

## ADR-0040: チームカラーは CSS カスタムプロパティで適用し、意味を持つ色は連動させない

- **ステータス**: Accepted
- **日付**: 2026-09-01

### コンテキスト

チームごとにアプリの見た目を寄せたいという要望に対し、アクセント色（従来は Tailwind の `green-600` 固定）をチーム設定で変更できるようにする必要があった。ユーティリティクラス（`bg-green-600` 等）はビルド時に確定するため、DB から取得した任意の色を後から適用できない。また、色を全面的に差し替えると「エラーは赤」「成功は緑」といった色が持つ意味まで壊れ、淡い色を選んだ場合には文字が読めなくなる懸念があった。

### 決定

- `teams.team_color`（TEXT NOT NULL DEFAULT `#16a34a`）を追加し、6桁 HEX（`#rrggbb`）のみを許可する CHECK 制約を DB に置く。アプリ側にも同一パターンの `isValidTeamColor()` を用意し、二層で検証する（値は CSS カスタムプロパティとして DOM に流し込むため、CSS インジェクションを防ぐ）
- `<TeamTheme />`（`src/components/team-theme.tsx`）が `<html>` の inline style に CSS 変数（`--team-color` / `--team-color-light` / `--team-color-dark` / `--team-color-foreground` と、既存トークンの `--primary` / `--primary-foreground` / `--ring`）を設定する。ユーティリティクラス側は `bg-primary` などトークン参照に変更する
- 明色・暗色は保存せず `lightenColor(0.25)` / `darkenColor(0.15)` で算出する。文字色は WCAG 2.1 の相対輝度から算出し、白文字のコントラストが 3:1（UI コンポーネント基準）を下回る場合のみ暗色へ切り替える。設定画面では白背景で読みづらい色を選んだときに警告を出す（保存はブロックしない）
- **意味を持つ色は連動させない**: エラー赤・成功緑・警告黄・削除ボタンの赤・イベント種別の色分け・LINE ブランド緑（`#06C755`）は固定のまま残す
- 保存の UI ガードは **director / is_admin** に限定する。`teams` の UPDATE RLS（`teams_update_admin` / `teams_update_admin_vp` の2本が permissive に併存）の実効権限は director / vice_president / is_admin であり、**UI の方が DB より狭い**

### 結果

- **メリット**: 1つの列の変更でアプリ全体のアクセント色が切り替わり、リロードなしで反映できる。既定値は従来の緑のため、未設定チームの見た目は変わらない。淡い色を選んでも文字色が自動で切り替わり可読性が保たれる。意味色が固定なので「赤 = 危険」の学習が壊れない。
- **デメリット**: UI（director / is_admin）と RLS（+ vice_president）の権限が一致しない。vice_president は画面には出ないが API・DB 経由では更新できる（ADR-0038 の「UI は RLS より広くしない」原則には反しないが、逆方向の差異が残る）。CSS 変数を経由するため、色の変更がユーティリティクラス名の grep では追えない。
- **代替案**: Tailwind の safelist に候補色を列挙（カスタムカラーが使えない）。色ごとにクラス名を分岐（組み合わせ爆発）。テーマをサーバーサイドで注入（チーム取得が認証後のためレイアウトの分割が必要で、初回描画のちらつき対策としては CSS の既定値で十分と判断）。RLS を UI に合わせて director / is_admin に絞る（既存の `teams` 更新ポリシーの再編が必要で、本 PR の範囲を超えるため見送り）。

### 関連

- ADR-0002（8役割 + is_admin のロール設計）
- ARCHITECTURE 3.3（テーマ適用フロー）

---

## ADR-0041: `games.inning_scores` の形式ゆれは「取得境界での正規化」と「データ移行」の二段構えで解消する

- **ステータス**: Accepted
- **日付**: 2026-09-01

### コンテキスト

`games.inning_scores`（JSONB）に2つの形式が混在していた。

- 正規形式（配列）: `[{"inning":1,"score_team":0,"score_opponent":2}, ...]`
- 旧形式（オブジェクト）: `{"team":[0,0,0],"opponent":[1,0,8]}` — 旧バージョンのライブスコア機能が書き込んだレガシーデータ

旧形式の行に対してスコアシート画面が `.map()` を呼んだ時点で「d.map is not a function」となり、**画面全体が表示できなくなっていた**（該当試合の記録に一切アクセスできない）。現在の書き込み経路（試合作成・編集・ライブスコアの試合終了処理）はすべて正規形式で書くため、旧形式が新たに増えることはない。

### 決定

- `normalizeInningScores()`（`src/lib/utils/inning-scores.ts`、純関数）を用意し、**DB / API からデータを受け取る境界で必ず通す**。適用箇所は `src/lib/supabase/queries/games.ts`（`getGames` / `getGame` / `createGame` / `updateGame`）と公開ページ2本（`/public/games/[gameId]`、同 `/live`）。以降のコンポーネントは常に `InningScore[]` を受け取る
- 不正な要素は落とさずフォールバックする（数値でないスコアは 0、欠損した `inning` は並び順で補完、`null` / 想定外の型は空配列）。表示が落ちるより情報が欠ける方が軽微という判断
- DB 側の表記ゆれも `20260901000003_normalize_inning_scores_data.sql` で解消する（`jsonb_typeof = 'object'` の行のみを対象とする冪等な UPDATE）。破壊的更新のため、適用前に変換前データを控える手順をファイル冒頭に明記する
- マイグレーション適用前でもアプリは正常表示できる（正規化が先に効く）ため、両者に適用順序の依存はない

### 結果

- **メリット**: 本番マイグレーションの適用を待たずに画面が復旧する。将来また別経路の書き込みで形式がぶれても、境界1箇所で吸収できる。DB 側も正規化されるため、SQL での集計時に形式分岐が不要になる。
- **デメリット**: 正規化のコストが毎回の取得にかかる（実データ量では無視できる）。取得境界を増やしたときに `normalizeInningScores` の適用漏れが起こりうる（新しい取得経路を追加する際は要確認）。旧形式では「どちらが先攻か」の情報が失われているため、`team` / `opponent` をそのまま自チーム / 相手チームとして扱う。
- **代替案**: 表示コンポーネント側で都度 `Array.isArray()` 分岐（分岐が散らばり漏れが再発する）。マイグレーションのみで解消（本番適用まで画面が落ちたままになる）。DB に CHECK 制約を追加して配列のみ許可（既存行の移行が完了するまで書き込みが失敗するため、移行後の検討事項とする）。

---

## ADR-0042: 画像ライトボックスのズームは外部ライブラリを使わず自前実装する

- **ステータス**: Accepted
- **日付**: 2026-09-01

### コンテキスト

スコアブック画像は手書きの罫線・数字が細かく、画面幅にフィットさせた表示では判読できない。連絡の添付画像でも同様に拡大の要望があった。ライトボックス（`src/components/ui/image-lightbox.tsx`）は等倍表示のみで、拡大手段がなかった。ズーム機能は `react-zoom-pan-pinch` 等のライブラリで実現できるが、依存追加はバンドルサイズと保守対象を増やす。

### 決定

外部ライブラリを追加せず、CSS `transform`（`scale` + `translate`）ベースで自前実装する。

- ピンチ（2本指、2点の中点を基準）／ホイール（カーソル位置を基準）／ダブルタップ・ダブルクリック（1x ↔ 2.5x のトグル）でズーム、拡大時はドラッグでパン
- 倍率は 1x〜5x にクランプし、等倍に戻したときは位置もリセット。画像を切り替えたときもリセットする
- キーボード操作（`+` / `-` / `0`、`Esc`、左右矢印）に対応し、入力中の要素にフォーカスがある場合はショートカットを無効化する。開いた時点でダイアログにフォーカスを移す
- 表示領域に `touch-action: none` を指定し、ページのスクロール・ブラウザ標準ピンチとの競合を避ける
- 画像は `unoptimized` で表示する（署名URLを Next.js の画像最適化エンドポイントに渡さない。ズームは CSS 変形のみで、高解像度の再取得は行わない）

### 結果

- **メリット**: 依存を増やさずに主要な操作系（タッチ・マウス・キーボード）をカバーできる。ズーム時に画像を再取得しないため、private バケットの署名URLが最適化経路やサーバーログに乗らない。ライトボックスを使う画面（スコアブック・連絡の添付画像）で挙動が統一される。
- **デメリット**: 慣性スクロール・回転・二本指での回転など高度な操作は未対応。ジェスチャ処理を自前で保守する必要がある（ブラウザ差異の追随コスト）。
- **代替案**: `react-zoom-pan-pinch` 等の導入（依存追加とスタイル調整コストに対し、必要な機能が限定的なため不採用）。ブラウザ標準のピンチズーム任せ（モーダル内では効かず、`touch-action` の制御と両立しない）。別タブで原寸表示（署名URLの直接露出と、閲覧体験の分断が発生する）。

### 関連

- ADR-0021（private バケット画像の署名URL方式）

---

## ADR-0043: 相手チームの半イニングはプレー記録に残さず、`games.inning_scores` / `score_*` を復元元にする

- **ステータス**: Accepted
- **日付**: 2026-09-06

### コンテキスト

ライブスコア入力（F-SCR-004）は自チームの打者について打席ごとに `game_play_by_play` へ行を追加し、中断・再開時は `rebuildStateFromPlays` がそのプレー記録から状態を復元する設計だった。一方で相手チームの攻撃は「相手の打者」を選手マスタに持たないため打席単位の記録ができず、後攻（`is_home = true`）の試合ではイニングの表裏と入力対象がずれる不具合の原因にもなっていた。相手の攻撃を扱うには、(a) 相手の得点を記録する場所と、(b) 再開時にその得点を復元する手段が必要になる。

### 決定

相手チームの半イニングはプレー記録に残さず、`games.inning_scores`（イニング別得点表）と `games.score_team` / `games.score_opponent` を「ライブ中の得点表」として都度更新し、再開時の復元元にする。新しいカラム・テーブルは追加しない。

- 相手の攻撃中は打席入力の代わりに得点の簡易入力（+／−）と「攻守交代」ボタンを表示する。自チームの攻撃かどうかは `isTeamBatting(half, isHome)`（先攻=表・後攻=裏）で判定する
- イニング別得点表は累積スナップショット（`LiveGameState.inningScores`）の差分から `toInningScoreTable()` で生成する。半イニングごとの「終了時の累積 − 直前の累積」で求めるため、先攻・後攻に依存しない
- 得点が動いたとき・攻守交代のたびに `updateGame` で `inning_scores` / `score_team` / `score_opponent` を保存する。自チームのプレーに伴う保存の失敗は画面エラーにしない（プレー記録から復元できるため）が、相手得点の増減は楽観更新 + 失敗時ロールバック + エラー表示にする（唯一の記録先のため）
- `rebuildStateFromPlays` は「自チームの得点・走者・打者はプレー記録の最終行、相手の得点は `games.inning_scores`」を突き合わせて復元する

### 結果

- **メリット**: スキーマを増やさずに後攻の試合・相手得点に対応できる。イニング別得点表の生成が先攻／後攻で分岐しなくなり、スコアシート・公開ページ・試合詳細が同じデータを見る。相手の攻撃はプレー記録に混ざらないため、成績集計（`aggregateAllStats`）は自チームのプレーだけを見れば済む。
- **デメリット**: 相手の攻撃終了直後（次の自チームのプレーがまだ無い状態）に再開すると、プレー記録の最終行が相手の攻撃前を指すため「相手の攻撃中」として復元される。この場合は「攻守交代」を押し直して続行する必要がある（既知の制約として画面のコメントとドキュメントに明記）。相手のアウトカウント・走者は保持しないため、相手の攻撃途中の中断は得点までしか復元できない。
- **追記（2026-09-07）**: 上記の「攻守交代直後の再開」の制約は `games.live_inning` / `live_half`（`20260907000001`）で解消した。ライブ入力中の現在の半イニングを得点欄と同じタイミングで保存し、`rebuildStateFromPlays` はプレー記録から求めた位置（3アウトなら次の半イニングへ進めた位置。試合終了条件なら3アウトのまま）より保存位置が進んでいる場合にそれを採用する。保存に失敗していればプレー記録側にフォールバックするため、本 ADR の「プレー記録＋得点表」の構成は維持している。相手のアウトカウント・走者を保持しない点は変わらない。
- **代替案**: 相手打者用のダミー選手行を作って `game_play_by_play` に記録する（選手マスタが汚れ、成績集計・打順表示・RLS の前提が崩れる）。相手の半イニング用の新テーブルを追加する（再開時に2つの時系列をマージする複雑さが増え、既存の `inning_scores` と二重管理になる）。

### 関連

- ADR-0041（`games.inning_scores` の形式ゆれの正規化）

---

## ADR-0044: `game_play_by_play` / `game_substitutions` の列名は本番の実スキーマを正とし、差異はクエリ層で吸収する

- **ステータス**: Accepted
- **日付**: 2026-09-06

### コンテキスト

選手交代の保存が 42703（存在しないカラム）で失敗していた。調査の結果、本番の `game_substitutions` の列は `half` / `sub_type` / `new_batting_order` / `new_position` である一方、TypeScript の `Substitution` 型は `inning_half` / `substitution_type` / `batting_order` / `position` を持ち、型のまま `insert()` していたことが原因だった。`game_play_by_play` にも同様の差異があった（`half` / `result` / `rbi` / `outs_on_play` 等）。両テーブルは `20260502000005` で定義されているが、本番のテーブルは SQL Editor で手動作成されており、マイグレーションファイルの CREATE TABLE とは別物になっていた。本プロジェクトは `schema_migrations` が空の手動適用運用で、`supabase db reset` による作り直しが通らないため、「マイグレーションファイルを正としてテーブルを作り直す」選択肢が取れない。

### 決定

本番の実スキーマを正とする。

- `20260502000005` の `CREATE TABLE` 2本を本番の実スキーマ（`information_schema` で確認した列名・型）に書き換える
- TypeScript 型（`PlayByPlay` / `Substitution`）は変更せず、`src/lib/supabase/queries/scorebook-live.ts` に `PlayByPlayRow` / `SubstitutionRow` と双方向の変換関数（`rowToSubstitution` / `substitutionToRow` 等）を置き、DB 列名 ↔ 型のマッピングを**クエリ層の1箇所に閉じ込める**
- 列を追加・変更する場合は「本番 / `20260502000005` / `scorebook-live.ts`」の3か所を揃える旨をマイグレーションのコメントに明記する
- 旧定義（`inning_half` / `play_result` 等）で作成済みの開発環境には列名の移行パスを用意せず、作り直す

### 結果

- **メリット**: 本番で動いている実データ・実スキーマを壊さずに 42703 を解消できる。列名の差異を知る必要があるのはクエリ層だけで、ゲームエンジン・画面は従来の型のまま使える。マイグレーションファイルが本番の現況を反映するようになり、新規環境の構築結果が本番と一致する。
- **デメリット**: 型名と列名が一致しないため、SQL を直接書くときに混乱しやすい（コメントとマッピング関数で補う）。マッピングの更新漏れは実行時エラー（42703）でしか検出できない。既存の開発環境は作り直しが必要。
- **代替案**: 本番のテーブルを ALTER RENAME して型に合わせる（稼働中の本番データと既存ポリシー・インデックスに触れるため影響範囲が大きい）。TypeScript 型を DB 列名に合わせて改名する（ゲームエンジン・集計・画面まで広範囲に波及し、レビュー範囲が肥大する）。

### 関連

- ADR-0020（RLS マイグレーション記述規約）

---

## ADR-0045: 後続マイグレーションに置換された定義は、旧ファイルから削除して「最新定義の所在」を示す注記に置き換える

- **ステータス**: Accepted
- **日付**: 2026-09-06

### コンテキスト

`games_insert` / `games_update` は `20260330000003` → `20260330100001` → `20260402000001` → `20260403000001` → `20260502000005` と5回再定義されており、`20260403000001` で追加した `is_admin` 枝を `20260502000005` の再作成（WITH CHECK 追加）が落としていた。本番は SQL Editor での手動適用のため、あるファイルを単独で再適用したときに古い定義が復活し、修正が無音で巻き戻る危険がある（今回も「リポジトリの最新ファイルは is_admin なし、本番は is_admin あり」という乖離が生じていた）。`20260502000005` の公開 SELECT ポリシーも `20260502000006` に置換済みで同じ問題を抱えていた。

### 決定

後続マイグレーションで置換されたポリシー定義は、旧ファイルから **削除して注記に置き換える**（コメントアウトして残さない）。

```sql
-- ※ games_insert / games_update の最新定義は 20260906000002_fix_pbp_write_policies_admin.sql
--    （is_active + (director / coach OR is_admin)、USING / WITH CHECK 明示、TO authenticated）。
--    本ファイルの旧定義は削除済み（単独で再適用しても最新定義は巻き戻らない）。
```

- 注記には「最新定義のファイル名」と「その定義の要点」を書き、追跡に git 履歴を必要としない
- 置換したファイル側（今回は `20260906000002`）にも、どのファイルのどの定義を置換したかを冒頭コメントに書く
- ファイル冒頭に「本ファイルに残っている定義はすべて最新」である旨を明示し、部分適用の判断材料にする

### 結果

- **メリット**: どのファイルを再適用しても最新の是正（`is_admin` 追加・`is_active` 条件・WITH CHECK・`game_id ↔ team_id` 検証）が巻き戻らない。「このファイルの定義は生きているのか」を読み手が git 履歴なしで判断できる。手動適用運用（`schema_migrations` が空）と相性がよい。
- **デメリット**: マイグレーションファイルが「適用当時の SQL の記録」ではなくなり、履歴の再現性が下がる（当時の定義は git 履歴でのみ辿れる）。新規環境では注記だけのファイルが増え、どこで定義されるかを追う手間が残る。
- **代替案**: 旧定義をコメントアウトして残す（誤って復活させやすく、注記より読みづらい）。旧ファイルを一切触らず「最後に適用したファイルが勝つ」運用にする（今回の巻き戻りが再発する）。スカッシュした最新スキーマファイルを作る（本番と差分検証する手段がなく、手動適用運用では危険）。

### 関連

- ADR-0020（RLS マイグレーション記述規約: 冪等スタイル・UPDATE は USING + WITH CHECK 両方明示・fix は別ファイル＋本体にも反映）
- ADR-0044（本番の実スキーマを正とする）

---

## ADR-0046: 子テーブルの書き込みポリシーは親行（`games`）の `team_id` 一致を `EXISTS` で要求する

- **ステータス**: Accepted
- **日付**: 2026-09-06

### コンテキスト

`game_play_by_play` / `game_substitutions` の書き込みポリシーは「行の `team_id` が自分の所属チーム」だけを条件にしていた。しかし読み取り側は親行基準で、公開試合（`is_public = true`）のプレー記録は `pbp_select_public` により anon にも見える。外部キー制約は RLS を通らないため、他チームの director / coach が **自分の `team_id` を入れたまま他チームの試合 `game_id` を指す行を INSERT** でき、公開ページに偽のプレーを表示させられる状態だった（`20260502000005` からの既存の穴）。あわせて、UI の `canManageScorebook()` が `is_admin` を常に許可するのに対しポリシーは `director` / `coach` のみで、`permission_group = 'parent'` + `is_admin` のユーザーのプレー登録が 42501／403 で失敗していた。

### 決定

`20260906000002` で、子テーブルの INSERT / UPDATE / DELETE ポリシーに以下を要求する。

1. 主体条件を UI の権限判定と一致させる: `is_active = TRUE AND (permission_group IN ('director','coach') OR is_admin = TRUE)`
2. `EXISTS (SELECT 1 FROM games g WHERE g.id = <child>.game_id AND g.team_id = <child>.team_id)` で親行との `team_id` 一致を要求する
3. UPDATE は USING と同一条件の WITH CHECK を明示し、`team_id` の付け替え（越境 UPDATE）を防ぐ
4. 全ポリシーに `TO authenticated` を付け、anon にポリシー評価をさせない
5. `games_insert` / `games_update` も同じ主体条件で作り直し、リポジトリと本番を一致させる（`games_delete` は本番と一致しているため変更しない）

### 結果

- **メリット**: 「子行の `team_id` 基準の書き込み」と「親行 `games` 基準の公開 SELECT」の非対称による越境注入を塞げる。UI・API・RLS の権限条件が一致し、「ボタンは押せるのに保存できない」不整合が解消される。サブクエリは呼び出し元権限で評価されるが、自チームの試合は `games_select_team` で見えるため正規ルートは通る。
- **デメリット**: 書き込みのたびに `games` への EXISTS が評価されるコストが乗る（`games.id` は主キーのため実測影響は小さい）。同じ条件式が INSERT / UPDATE / DELETE × 2テーブルで重複し、変更時に揃える手間がある。`game_play_by_play` / `game_substitutions` の UPDATE ポリシーはアプリから使用しない（追記と Undo の DELETE のみ）が、本番に存在するため同条件で作り直しており、将来は DROP して改竄面を狭める候補として残っている。
- **代替案**: 子テーブルから `team_id` を削り親行の `team_id` だけを見る（既存データ・全ポリシー・クエリの書き換えが必要で影響が大きい）。トリガーで整合性を検証する（RLS と検証ロジックが二分され、ポリシーだけを読んでも安全性が判断できない）。アプリ側のみで検証する（service_role や直接アクセスを防げない）。

### 関連

- ADR-0017（Storage ポリシーはテーブル RLS と権限整合）
- ADR-0020（RLS マイグレーション記述規約）

---

## ADR-0047: イベント種別ごとの役割チェックは `event-types.ts` の述語3本に集約し、表示・入力・保存で共有する

- **ステータス**: Accepted
- **日付**: 2026-09-21

### コンテキスト

出欠回答の「担当可能な役割」チェックは、`can_help_setup`（`20260901000008`）→ `can_score` / `can_first_aid` / `can_pitch_count`（`20260912000002`）と追加されてきたが、どの役割をどのイベント種別で出すかの判定は `event.event_type === "practice_game" || event.event_type === "game"` という直書きの比較が出欠回答画面・イベント詳細・参加者一覧に散在していた。今回、練習試合では審判をチーム内の保護者が務めるため `can_plate_umpire` / `can_base_umpire`（球審・塁審）を追加し、さらに「練習試合だけに出す役割」「公式戦だけに出す役割」という**種別ごとに異なる集合**が必要になった。直書きのままでは、入力画面には出さないのに集計画面には出る、といった食い違いが生まれやすい。

### 決定

`src/lib/utils/event-types.ts` に述語を3本置き、役割に関する分岐はすべてこれを参照する。

| 述語 | 対象種別 | 意味 |
|------|---------|------|
| `isRoleEvent(eventType)` | `practice_game` / `game` | 準備手伝い・役割チェックを扱う種別か（共通役割: 🙋準備、荷物の運搬可能 / 📋スコアラー） |
| `usesUmpireRoles(eventType)` | `practice_game` | 審判（⚖️球審 / 🏁塁審）をチーム内で分担する種別か |
| `usesSupportRoles(eventType)` | `game` | 🏥救護係 / 🔢投球数カウントを使う種別か |

参照箇所は、出欠回答画面のチェックボックス生成と保存ペイロード（`src/app/(main)/calendar/[eventId]/attendance/page.tsx`）、イベント詳細の集計表示（同 `page.tsx`）、参加者一覧のバッジ表示（同 `members/page.tsx`）の3画面。保存時は「参加」かつ「その種別で表示している役割」以外のフラグを必ず `false` にする（`canSetRoles && showUmpireRoles` / `canSetRoles && showSupportRoles`）。

### 結果

- **メリット**: 種別と役割の対応を1ファイルで読み切れる。役割の追加やイベント種別の追加時に更新箇所が述語の定義に閉じる。入力・表示・保存が同じ述語を通るため「入力できないのに集計に出る／集計に出ないのに保存される」といった不整合が構造的に起きない。
- **デメリット**: 述語が役割のグルーピング（審判系 / サポート系）を暗黙に表現しており、役割が増えて組み合わせが複雑になると述語が増え続ける。将来的には「種別 → 役割定義の配列」を返すテーブル方式へ寄せる必要がある。
- **代替案**: イベント種別ごとの役割定義を1つのマップ（`Record<EventType, RoleDef[]>`）で持つ（表現力は高いがラベル・色・state の対応付けまで抱え込むことになり、今回の2役割追加には過剰）。DB に役割マスタを持つ（チームごとの役割カスタマイズが要件化するまで不要）。

### 関連

- ADR-0038（投稿の権限述語を `roles.ts` に集約する。同じ「述語の一元化」パターン）
- ADR-0048（種別変更で取り残されたフラグの扱い）

---

## ADR-0048: イベント種別の変更で取り残された役割フラグは backfill せず、表示ゲートと再保存で自己修復させる

- **ステータス**: Accepted
- **日付**: 2026-09-21

### コンテキスト

役割フラグはイベントごとではなく回答行（`event_attendances`）に立つため、回答後にイベント種別が変更されると、その種別では使わない役割のフラグが `true` のまま残る。例: 公式戦として作られた予定に「🏥救護係」で回答したあと、種別を練習試合に変更すると `can_first_aid = true` が残る。今回の変更前は、イベント詳細も参加者一覧も種別に関係なく救護・投球数のバッジを出していたため、練習試合の画面に公式戦用の役割が表示されていた。

### 決定

1. **表示は常に種別でゲートする**: イベント詳細の集計・参加者一覧のバッジはいずれも `usesUmpireRoles` / `usesSupportRoles` を通してから描画し、その種別で使わない役割は値が `true` でも表示しない。
2. **保存は種別で必ず `false` に落とす**: 出欠回答の保存は「参加」かつ「その種別で表示している役割」以外を `false` で上書きするため、再回答した時点で行のフラグが実態に揃う（自己修復）。
3. **既存データの backfill はしない**: `20260921000001` は列追加のみで、既存行の `can_first_aid` 等を書き換える UPDATE を含めない。

### 結果

- **メリット**: 破壊的な UPDATE を本番で実行せずに済む（誤った条件で正しいデータまで落とす事故を避けられる）。種別変更が何度起きても表示は常に正しい。回答者の意思表示（「救護係ならできる」）を DB 上から消さずに残せる。
- **デメリット**: DB を直接見ると、その種別では使わない役割が `true` のままの行が残る（SQL で集計する場合はイベント種別との join が必要）。再回答するまで行の値は古いままで、「表示上は隠れているが値は残っている」二重状態になる。
- **代替案**: イベント種別の更新時にトリガー／アプリ側で該当フラグをクリアする（種別変更のたびに回答者の入力を消すことになり、種別を戻した場合に復元できない）。マイグレーションで一括 backfill する（イベント種別との join を伴う破壊的 UPDATE になり、リスクに見合う効果がない）。

### 関連

- ADR-0047（種別 → 役割の対応を述語に集約）
- ADR-0041（レガシーデータは「取得境界での正規化」を基本とし、データ移行は慎重に行う）

---

## ADR-0049: 出欠の「参加」判定は `attendance-status.ts` のヘルパーに集約し、`present` / `attend` / `attending` を同一視する

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

`event_attendances.status` の「参加」は、現行アプリ（出欠回答画面の `STATUS_MAP_TO_DB`）が `present` で書き込むが、本番 DB には旧データの表記ゆれとして `attending`（および `attend`）が混在している（2026-09-23 に本番を read-only で確認: `present` 42 / `attending` 11 / `absent` 17 / `pending` 1）。一方、読み取り側の判定は画面・関数ごとに次のように食い違っていた。

- `getEventAttendanceSummary`（イベント詳細の集計）と `getEventAttendanceCounts`（カレンダーの部員・保護者の人数）: `present` / `attend` のみ参加扱い。`attending` 行は集計で「未定」、カレンダーの人数からは除外
- 参加者一覧（`members/page.tsx`）と出欠回答画面の既存回答の復元（`attendance/page.tsx`）: `STATUS_MAP_FROM_DB` が `present` のみを参加に写像し、`attending` 行は「未定」として表示・復元

今回、カレンダーの表示フィルタ（「自分のみ」「子供のみ」）と父の参加人数を追加するにあたり、どちらも「参加」判定に依存するため、判定を1か所に揃えないと「うち父 N人」が参加人数を超える、フィルタで表示される予定とカレンダー上の人数が合わない、といった不整合が起きる。

### 決定

1. `src/lib/utils/attendance-status.ts` に `ATTENDING_DB_STATUSES`（`["present", "attend", "attending"]`）と `isAttendingStatus(status)` を置き、「参加」の判定はすべてこれを通す。クエリでは `.in("status", [...ATTENDING_DB_STATUSES])`、行ごとの判定では `isAttendingStatus` を使う。
2. 適用範囲は、イベント詳細の集計（`getEventAttendanceSummary`）・カレンダーの人数（`getEventAttendanceCounts`）・表示フィルタ（`getMyAttendingEventIds` / `getChildrenAttendingEventIds`）・参加者一覧・出欠回答画面の既存回答の復元の5か所。画面側の `STATUS_MAP_FROM_DB` は「参加以外」の写像（`absent` / `pending` / `late`）だけを持ち、参加判定は `toUiStatus` 内でヘルパーに委ねる。
3. **書き込み値は `present` のまま変えない**。既存の `attending` / `attend` 行の backfill（UPDATE）も行わない（読み取り境界での正規化で吸収する）。

### 結果

- **メリット**: 同じイベントで画面ごとに参加 / 未定が食い違う状態が解消される。`attending` で回答した人も集計・人数・フィルタ・一覧・回答画面の復元で一貫して「参加」になる。新しい表記ゆれが見つかった場合も配列に1値足すだけで全画面に効く。本番 DB への破壊的な UPDATE が不要。
- **デメリット**: DB 上には表記ゆれが残るため、SQL で直接集計する場合は3値を意識する必要がある。従来「未定」に数えられていた `attending` 行が「参加」に移るため、既存イベントの集計値とカレンダーの人数が変わる（正しい値に近づく方向の変化）。
- **代替案**: マイグレーションで `attending` / `attend` を `present` に一括 UPDATE し、`status` に CHECK 制約を付ける（根本解決だが本番への破壊的変更と適用調整が必要。今回の機能追加の範囲を超えるため見送り。将来行う場合も本ヘルパーはそのまま残せる）。書き込み値を `attending` に切り替える（旧データ `present` が今度は少数派の表記ゆれになるだけで問題は解消しない）。

### 関連

- ADR-0041（`games.inning_scores` の形式ゆれを取得境界での正規化とデータ移行で解消。本 ADR は同じ「取得境界での正規化」を採り、データ移行は見送った）
- ADR-0050（父の人数は本ヘルパーで「参加」と判定した保護者区分の回答だけを数える。2026-09-24 に ADR-0061 で監督・コーチ区分も含む定義に置き換え）
- ADR-0051（カレンダー表示フィルタ）

---

## ADR-0050: 父の参加人数（`fatherCount`）は保護者区分の「参加」回答に限定し、`user_children.relationship = '父'` で判定する

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

イベント詳細の出欠状況で、保護者の参加人数のうち父親が何人かを表示したいという要望があった（当番・力仕事の割り振りの目安）。`users` テーブルには性別の列がなく、父母の区別を持つのは保護者-選手の紐づけ `user_children.relationship` だけである（本番値は `父` 51 / `母` 30 のみ、2026-09-23 確認）。`user_children` の SELECT RLS（`user_children_select_team_member`）は同チームのメンバーに全行を開放しているため、他の保護者の続柄もクライアントから参照できる。

一方、`getEventAttendanceSummary` は `player_id` なしの回答行を `team_members.permission_group` で「監督・コーチ」（director / coach）と「保護者」（それ以外）に振り分けている。監督・コーチの中にも選手の父親がいるため、`player_id` なしの参加者全員を対象に数えると「保護者 参加 3（うち父 4人）」のように内訳が全体を超えうる。

### 決定

1. `fatherCount` は**保護者区分として集計された「参加」回答**（ADR-0049 のヘルパーで判定）の `user_id` だけを対象にし、`user_children` を `team_id` と `relationship = '父'` で照合する。同じ父が複数の子を持つ場合は `user_id` で重複排除する。これにより常に `fatherCount <= parents.attending` が成り立つ。
   > **2026-09-24 の注記**: 決定1 は ADR-0061 で置き換えた。父の人数は `player_id` なしで「参加」と回答した人全員を対象にし、監督・コーチ区分の父も数える（ロール・在籍状態では除外しない）。そのため `fatherCount <= parents.attending` は成り立たない。`user_children` との照合と `user_id` での重複排除は変わらない。
2. `user_children` の照会エラーは他のクエリと同様に throw し、握りつぶさない（イベント詳細側は既存どおり集計全体を非表示にして詳細表示は継続する）。
3. 表示はイベント詳細の出欠状況に置いた「👨 父の人数」トグル（既定 OFF、`aria-pressed` 付き）で切り替え、ON のとき保護者行に「（うち父 N人）」を添える（0人でも表示する）。
4. 参加者一覧（`members/page.tsx`）では、各保護者の行に続柄バッジ（`getParentRelationships`。複数の子で続柄が異なる場合は最初に見つかった値）を出し、保護者セクションの見出しに「うち父 N人」を出す。このページの保護者セクションは従来から `player_id` なしの回答をすべて含む（監督・コーチも含む）ため、「うち父」はそのセクション内の参加者で数える。
   > **2026-09-24 の注記**: 「うち父」の数え方は ADR-0061 で置き換えた。セクション内で続柄バッジの値（`getParentRelationships`）から数える独自の計算をやめ、カレンダー・イベント詳細と同じ共通関数 `countFathersByEvent` の値を出す。続柄バッジと見出しの表示位置はこのまま。

### 結果

- **メリット**: スキーマ変更なしで実現できる。イベント詳細では内訳が全体を超えない。続柄は保護者-選手の紐づけ管理（F-AUTH-005）で既に入力・変更できるため、運用上の追加作業がない。
- **デメリット**: 父親でも `user_children` に続柄が入っていない保護者、選手と紐づいていない保護者は数えられない。監督・コーチを務める父親はイベント詳細の `fatherCount` に含まれないため、参加者一覧の「うち父」とは監督・コーチの父の分だけ差が出うる（各ページ内の参加数とは整合している）。1人の保護者が子によって異なる続柄を持つ場合、`fatherCount`（いずれかの子で「父」なら数える）と続柄バッジ（最初の値）で扱いが揃わない（本番データには該当なし）。
  > **2026-09-24 の注記**: 監督・コーチを務める父の分だけイベント詳細と参加者一覧の「うち父」に差が出る点は、ADR-0061 で解消した（3画面とも監督・コーチの父を含む同じ値）。続柄が未入力・未紐づけの父を数えられない点と、続柄が子によって異なる場合の扱いのずれは残っている。
- **代替案**: `users` に性別の列を追加する（保護者の個人情報を増やすことになり、入力導線の追加も必要。要件に対して過剰）。監督・コーチ区分の父も含める（内訳が保護者の参加人数を超え、表示の意味が崩れる）。参加者一覧の保護者セクションを監督・コーチと分ける（既存画面の構成変更になり今回の要件の範囲外）。
  > **2026-09-24 の注記**: ADR-0061 で「監督・コーチ区分の父も含める」を採用した。内訳が保護者の参加人数を超える問題は、イベント詳細の「うち父」を保護者行から外し、3区分の下の独立した行（「うち父 N人（監督・コーチを含む）」）にすることで避けている。

### 関連

- ADR-0049（「参加」判定の集約）
- ADR-0033（`user_children` の続柄変更は PATCH 専用の API で行う）

---

## ADR-0051: カレンダー表示フィルタは出欠回答の「親イベントの ID」で照合し、繰り返しイベントは全 occurrence をまとめて絞り込む

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

カレンダーに「すべて / 自分のみ / 子供のみ」の表示フィルタを追加した。「自分のみ」は自分が参加と回答した予定、「子供のみ」は自分の子供が参加の予定を残す。

繰り返しイベントは DB 上は1行で、表示時に `expandRecurringEvents`（`src/lib/utils/recurrence.ts`）が occurrence を生成する。occurrence の `id` は `${元イベントの id}_${JST の日付}`、`parent_event_id` は元イベントの `id` になる。カレンダーのリンクは `/calendar/${parent_event_id ?? id}` を指し、出欠回答画面はその ID で `event_attendances` に保存するため、**繰り返しイベントの出欠は occurrence ごとではなく元イベント1件に対して1回**しか記録されない。

また、`event_attendances` には保護者自身の回答（`user_id` = 保護者、`player_id` なし）と、保護者が子供の代理で回答した行（`player_id` あり、`user_id` なし・`responded_by` = 保護者）が混在する。

### 決定

1. フィルタ用の ID 集合は `src/lib/supabase/queries/events.ts` の2関数で取得する（ページから supabase を直接呼ばない）。
   - `getMyAttendingEventIds(teamId, userId)`: `team_id` 一致・`user_id = 自分`・`player_id IS NULL`・「参加」（ADR-0049）の `event_id`。代理回答した子供の行は含めない。
   - `getChildrenAttendingEventIds(teamId, playerIds)`: `team_id` 一致・`player_id IN (自分の子供)`・「参加」の `event_id`。子供は `getMyChildren` で解決し、紐づけがなければ空集合。
2. 表示側は occurrence の `parent_event_id ?? id` をキーに照合する（出欠が保存される ID と同じ）。
3. 月表示（日付セルの予定・`+N` の件数）とリスト表示（「過去の予定」切替と併用）の両方に同じ絞り込み結果を使う。該当0件なら空状態メッセージを出し、子供が紐づいていないユーザーが「子供のみ」を選んだ場合は専用の文言にする。

### 結果

- **メリット**: 出欠の保存単位とフィルタの照合単位が一致するため、回答した予定が確実に表示される。既存のリンク・人数表示（`attendanceCounts[baseId]`）と同じキーなので実装が単純。
- **デメリット**: 繰り返しイベントに1回「参加」と回答すると、全 occurrence が「参加する予定」として表示される（「今週だけ欠席」を表現できないのはフィルタではなく出欠のデータモデルの制約）。フィルタの選択は URL に保持しないため、画面遷移で「すべて」に戻る。
- **代替案**: occurrence 単位の出欠（`event_attendances` に occurrence の日付列を追加する、または繰り返しを実体行に展開する）へ移行する（出欠画面・集計・通知の全面的な変更が必要で今回の範囲外）。フィルタ選択を URL クエリに保持する（要件になく、`?year=&month=` の同期ロジックとの干渉を避けて見送り）。

### 関連

- ADR-0036（表示月を URL クエリに保持する）
- ADR-0049（「参加」判定の集約）

---

## ADR-0052: ユーザー入力の外部 URL は `https://` のみ許可し、DB の CHECK と UI の判定を同じ基準（小文字の接頭辞）に揃える

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

ショップの商品追加リクエスト（F-SHOP-007）では、メンバーが任意の商品ページ URL を入力し、サイト管理者が商品管理ページで開く。入力値をそのまま `<a href>` にすると、`javascript:` スキーム等を埋め込まれた場合に管理者のブラウザでスクリプトが実行されうる。クライアント側の入力チェックだけでは PostgREST を直接叩く経路を防げない。

最初の実装では UI 側の判定を `new URL(value).protocol === "https:"` としたが、`new URL` はスキームを小文字に正規化するため `HTTPS://example.com` も通過する。一方 DB の CHECK（`product_url LIKE 'https://%'`）は大文字小文字を区別するため、UI では正しいと判定された入力が INSERT 時に 23514（check_violation）で失敗し、「入力内容に誤りがあります」という原因の分からないエラーになっていた（レビュー #1 の Warning）。

### 決定

1. DB: `product_requests.product_url` に `CONSTRAINT product_requests_url_https CHECK (product_url LIKE 'https://%')` を付け、https 以外の値を保存時点で拒否する（長さ 2000 文字の CHECK も併設）。
2. UI: `src/lib/utils/url.ts` の `isHttpsUrl(value)` は、まず `value.startsWith("https://")`（DB と同じく小文字のみ）を判定し、そのうえで `new URL` で URL として解釈できることを確認する。送信前の入力チェック（ショップページ）とリンク化の判定（商品管理ページのリクエスト一覧）の両方でこの関数を使う。
3. 表示: `isHttpsUrl` が真のときだけ `<a target="_blank" rel="noopener noreferrer">` にし、それ以外は文字列として表示する（DB の CHECK があるため通常は発生しないが、二重の防御として残す）。

### 結果

- **メリット**: 入力チェック・保存・表示の3か所が同じ基準になり、「UI では通るのに保存で失敗する」ずれがなくなる。危険なスキームは DB でも表示でも二重に遮断される。
- **デメリット**: `HTTPS://` や `Https://` のように大文字を含むスキームで貼り付けた URL は、URL としては有効でも受け付けない（エラー文言「https:// で始まるURLを入力してください」で修正を促す）。`http://` のみの商品ページは登録できない。
- **代替案**: DB の CHECK を大文字小文字を区別しない `ILIKE 'https://%'` にする（表示側のリンク化判定との一致を別途保証する必要があり、基準が2種類になる）。入力値のスキーム部分を小文字に正規化してから保存する（利便性は上がるが、入力値を書き換える処理が増える。必要になれば `isHttpsUrl` の手前に追加できる）。

### 関連

- ADR-0040（`teams.team_color` の DB CHECK + クライアント検証の二層検証。同じ「DB と UI で同じ基準」パターン）

---

## ADR-0053: 父の人数の判定は `events.ts` の共通関数に集約してイベント詳細とカレンダーで同じ値にし、表示の切替はカレンダーに置く

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

ADR-0050 でイベント詳細の出欠状況に「👨 父の人数」トグル（既定 OFF）を置き、ON のとき保護者行に「（うち父 N人）」を出すようにした。その後、父の人数は予定を一覧で見ながら確認したいという要望があり、切替をカレンダー（月表示・リスト表示）に移し、イベント詳細では常に表示することになった。

カレンダーの参加人数は `getEventAttendanceCounts` が複数イベント分を一括で数えているが、その「保護者N」は `player_id` なしの回答行をすべて数える定義で、監督・コーチも含む。一方イベント詳細の `fatherCount`（`getEventAttendanceSummary`）は、監督・コーチを除いた保護者区分の参加者だけを対象にしている（ADR-0050）。カレンダー側で父の人数を独自に数えると、同じイベントで詳細画面とカレンダーの値が食い違うおそれがあった。また、カレンダーは多数のイベントを一度に扱うため、イベントごとに `user_children` を照会すると N+1 になる。

### 決定

1. 父の判定を `src/lib/supabase/queries/events.ts` のモジュール内の関数に切り出し、`getEventAttendanceSummary` と `getEventAttendanceCounts` の両方から使う。
   - `classifyAttendanceRow(row, coachUserIds)`: 出欠行を選手（`player_id` あり）/ 監督・コーチ（回答者が在籍中の director・coach）/ 保護者（それ以外）に振り分ける。イベント詳細の3区分の集計もこの関数で行う。
   - `getAttendingParentUserId(row, coachUserIds)`: 保護者区分かつ「参加」（`isAttendingStatus`、ADR-0049）の行なら `user_id` を返す。
   - `countFathersByEvent(teamId, イベント ID → user_id 集合)`: `user_children` を `team_id` と `relationship = '父'` で全イベント分まとめて 1 回だけ照会し、イベントごとに `user_id` で重複排除して数える。
   > **2026-09-24 の注記**: 決定1 の父の判定は ADR-0061 で置き換えた。`getAttendingParentUserId` は削除し、`countFathersByEvent` は `(teamId, 出欠行)` を受け取って export する共通関数になった（対象の抽出も関数内で行い、`coachUserIds` に依存しない）。参加者一覧もこの関数を使う。`classifyAttendanceRow` はイベント詳細の3区分の集計にだけ使う。
2. `getEventAttendanceCounts` は `(teamId, eventIds)` を受け取り、戻り値 `EventAttendanceCounts` に `fathers` を加える。監督・コーチの判定用に在籍中の director・coach を `team_members` から取得する（`event_attendances` と並列）。カレンダー1回の読み込みでのクエリは 3 回（並列 2 + `user_children` 1。保護者区分の参加者がいなければ 2 回）で、イベント数に比例して増えない。
   > **2026-09-24 の注記**: 父の判定に監督・コーチの区分を使わなくなったため、`team_members` の照会は ADR-0061 で削除した。クエリは `event_attendances` 1 回 + `user_children` 1 回（「参加」した保護者がいなければ 1 回）の 2 回。シグネチャと戻り値は変わらない。
3. カレンダーの `fathers` は**イベント詳細の `fatherCount` と同じ定義**（監督・コーチを含めない）を優先し、既存の「保護者N」（監督・コーチを含む）の定義は変えない。両者の対象範囲が異なることは `EventAttendanceCounts` の型コメントに明記する。`fathers` は保護者区分の行の部分集合から数えるため、常に `fathers <= parents` が成り立つ。
   > **2026-09-24 の注記**: 決定3 は ADR-0061 で置き換えた。`fathers` はイベント詳細の `fatherCount`・参加者一覧の「うち父」と同じ定義のまま、監督・コーチの父も含めるようになったため、「保護者N」と対象範囲が揃った（型コメントも更新）。`fathers` は「保護者N」と同じ `player_id` なしの行から数えるため、`fathers <= parents` は引き続き成り立つ。
4. 表示（ADR-0050 の決定3を置き換える）:
   - イベント詳細: トグルと state を削除し、保護者行の「（うち父 N人）」を常に表示する（0人も表示）。
     > **2026-09-24 の注記**: 表示位置は ADR-0061 で置き換えた。保護者行の「（うち父 N人）」をやめ、3区分の下に独立した1行「うち父 N人（監督・コーチを含む）」を出す（0人も表示）。
   - カレンダー: 表示フィルタのピルと同じ行の右端（`ml-auto`）に「👨 父の人数」の切替を置く。高さはピルと同じ 36px で `aria-pressed` を付け、状態はフィルタと同じくページ内の state に持つ（既定 OFF、URL には保持しない）。ON のとき、リスト表示の「部員N 保護者N」の横と、月表示の各予定の「部員N」「保護者N」の下に「父N」を出す。0人のときは部員・保護者と同じく表示しない。行は `flex-wrap` にし、幅が足りない場合は切替だけが次の行に右寄せで折り返す（幅 320px では1行に収まることを実測で確認）。
5. あわせて表示フィルタのラベルを「自分のみ」「子供のみ」から「自分」「子供」に短くする（絞り込みの意味は ADR-0051 のまま）。

### 結果

- **メリット**: 同じイベントの父の人数がイベント詳細とカレンダーで必ず一致する（区分・参加判定・続柄の照合が同じ関数を通る）。判定の変更は1か所で済む。`user_children` の照会はイベント数によらず1回。
- **デメリット**: カレンダーの読み込みで `team_members` と `user_children` の照会が増え、いずれかが失敗するとカレンダー全体がエラー表示になる（従来の `event_attendances` の照会と同じ扱い）。カレンダーでは監督・コーチを務める父が「保護者N」には数えられ「父N」には数えられないため、2つの数字の対象範囲の違いが画面からは分からない。父の人数も既存の人数と同じく全期間の出欠を1回で取得する方式に乗るため、件数上限（CHANGELOG 2026-09-23 第2弾の既知の課題）の影響を受ける。
  > **2026-09-24 の注記**: `team_members` の照会の追加と、「保護者N」と「父N」の対象範囲の違いは ADR-0061 で解消した（照会は `user_children` だけ、「父N」も監督・コーチを含む）。`user_children` の照会の失敗でカレンダー全体がエラー表示になる点と、件数上限の影響は残っている。
- **代替案**: カレンダーの父を `player_id` なしの行すべてから数える（「保護者N」とは揃うが、詳細画面の値と食い違う）。カレンダーの「保護者N」も監督・コーチを除く定義に変える（既存表示の意味が変わり、今回の要件の範囲外）。切替が ON になったときだけ父の人数を取得する（照会は減るが、読み込み中の表示と再取得の状態管理が増える）。イベントごとに `getEventAttendanceSummary` を呼ぶ（N+1）。
  > **2026-09-24 の注記**: ADR-0061 で、カレンダーに限らず3画面とも `player_id` なしの「参加」の行すべて（監督・コーチを含む）から父を数えるようにした。イベント詳細も同じ定義にしたため、詳細画面の値との食い違いは起きない。

### 関連

- ADR-0050（`fatherCount` を保護者区分に限定。本 ADR で表示の切替〔決定3〕を置き換え）
- ADR-0049（「参加」判定の集約）
- ADR-0051（カレンダー表示フィルタ）

---

## ADR-0054: 請求明細の置き換え（delete → insert）は DELETE ポリシーの追加と削除件数の検証で重複を防ぎ、DELETE だけに在籍条件を付ける

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

請求編集（`src/lib/supabase/queries/accounting.ts` の `updateInvoice`）は、請求本体を update したあと、既存の明細を `invoice_items` から delete して新しい明細を insert し直す。`invoice_items` には SELECT / INSERT ポリシーしかなく DELETE ポリシーが無かったため、delete は RLS によって 0 行で終わり（エラーにはならない）、insert だけが成功して編集のたびに明細が重複していた（本番は 2026-09-23 時点で2請求×各1行、重複なし）。

`invoice_items_insert` の主体条件は `permission_group IN ('director', 'treasurer') OR is_admin = true`（`team_id` 一致）で、在籍（`is_active`）の条件がない。`invoices_*` のポリシーも同様である。一方、最近のマイグレーション（`20260907000002` の `games_delete`、`20260923000001` / `20260923000002` など）は在籍中のメンバーに限定し、`TO authenticated` を付けている。

### 決定

1. `20260923000003_invoice_items_delete_policy.sql` で `invoice_items_delete` を追加する。ロール条件は `invoice_items_insert` と同じにし、最近のマイグレーションの流儀に合わせて `AND is_active = true` と `TO authenticated` を付ける。既存の `invoices_*` / `invoice_items_*` ポリシーは変更しない（在籍条件の追加は別途の課題とする）。
2. `updateInvoice` は delete の前に既存の明細件数を select し、delete に `.select("id")` を付けて削除行を受け取る。削除件数が既存件数に満たなければ insert せずに例外にする（「既存の明細を削除できませんでした（権限がない可能性があります）」）。DELETE ... RETURNING で削除行を返せるのは、削除できるロールが `invoice_items_select_admin_treasurer`（SELECT）の対象にも含まれるため。
3. 本体の update → 明細の delete → insert の順序は変えない。トランザクション化（RPC 化）は今回の範囲外とする。

### 結果

- **メリット**: DELETE ポリシーが無い・適用前の環境や、権限のないユーザーでも、明細が黙って重複することがなくなり、失敗として表面化する（ADR-0038 と同じ fail-loud の方針）。ポリシーのロール条件は INSERT と揃っているため、明細を作れる人は（在籍中であれば）置き換えもできる。
- **デメリット**: DELETE だけ在籍条件があるため、退団済み（`is_active = false`）の監督・会計は、請求本体は更新できる（`invoices_update` に在籍条件がない）のに明細は削除できず、本体の変更だけが残った状態でエラーになる。4つの処理が別リクエストのため、途中で失敗すると本体と明細が食い違いうる。請求編集ページの catch はエラー内容を捨てて「請求の更新に失敗しました」を出すため、削除件数の検証で失敗した理由は画面に出ない。
- **代替案**: `invoices_*` / `invoice_items_*` の全ポリシーに在籍条件を付ける（本来は揃えるべきだが、影響範囲が会計全体に広がるため別途対応）。DELETE ポリシーだけを INSERT と完全に同じ条件（在籍条件なし）にする（既存の穴を新しいポリシーにも持ち込む）。明細を差分で update / insert / delete する（UPDATE ポリシーの追加とコードの複雑化が必要）。本体と明細の更新を1つの DB 関数（RPC）でトランザクションにする（最も確実だが、今回の要件を超える改修になる）。先に明細を削除してから本体を更新する（本体の update が失敗すると明細が消えたままになる。本番の `invoices_update` の定義も未確認）。

### 関連

- ADR-0038（削除は `.select("id")` で行数を検証し、0行なら fail-loud にする）
- `supabase/migrations/20260907000002_fix_games_delete_policy.sql`（在籍条件と `TO authenticated` を付けた DELETE ポリシーの前例）

---

## ADR-0055: 請求まわり（`invoices` / `invoice_items` / `payments`）の会計担当向けポリシーは、ロール条件を変えずに在籍条件だけを足す

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

ADR-0054 で `invoice_items_delete` だけに在籍条件（`is_active = true`）を付け、`invoices_*` / `invoice_items_*` / `payments_*` の残りのポリシーへの追加は別途の課題とした。これらのポリシー（`20260403000001` で定義。本番の定義も同じで、すべて `roles = {public}`）は `team_members` のサブクエリに在籍条件がなく、`is_active = false` の行（退団済み・承認待ち）しか持たないユーザーでも、その行が director / treasurer / is_admin なら請求・明細・入金を閲覧・作成・更新できた。また DELETE だけ在籍条件があるため、退団済みの監督・会計が請求を編集すると本体の変更だけが残ってエラーになっていた。

一方、どのロールが請求を操作できるべきかは、要件定義書の §2.2（マトリクス「会費設定・請求作成」= サイト管理者 / 会長 / 副会長 / 会計）と §5.1（「会計・会長・監督のみ書き込み可」）で食い違っており、画面（編集・キャンセルボタンは president / vice_president / treasurer、作成・会費設定・入金記録ページは director / treasurer）と RLS（director / treasurer / is_admin）もそれぞれ異なる。この結論はまだ出ていない。

### 決定

1. `20260923000004_accounting_rls_active_member.sql` で、会計担当向けの8本（`invoices_select_admin_treasurer` / `invoices_insert` / `invoices_update` / `invoice_items_select_admin_treasurer` / `invoice_items_insert` / `payments_select_admin_treasurer` / `payments_insert` / `payments_update`）の `team_members` サブクエリに `AND is_active = true` を足す。
2. **ロール条件（`permission_group IN ('director', 'treasurer') OR is_admin = true`、`team_id` 一致）は変えない**。権限の食い違いはユーザーの判断を待ち、今回は「在籍していない人が操作できる」穴だけを塞ぐ。
3. `20260923000003` に合わせて `TO authenticated` を付ける。anon は `auth.uid()` が NULL でどのポリシーにも一致しないため、実質的な挙動は変わらない。
4. UPDATE の2本は現状どおり WITH CHECK を付けない（USING が更新後の行のチェックにも使われる現状の挙動を維持し、今回の変更を在籍条件だけに限定する）。
5. 保護者本人向けの `*_select_own` の3本、`invoice_items_delete`、`fee_settings` / `ledger_entries` のポリシーは変更しない。
6. 本番へ適用する前に、在籍条件の追加で権限を失う人（退団済みの director / treasurer / is_admin）が 0 人であることを確認する（2026-09-23 に確認済み）。

### 結果

- **メリット**: 請求・明細・入金について、読み書きできるのが在籍中の会計担当だけになる。本体・明細・入金で在籍条件が揃い、ADR-0054 のデメリット（退団済みの監督・会計が編集すると本体の変更だけが残る）がなくなる。ロール条件に手を入れないため、権限の結論が出る前でも安全に適用でき、既存の在籍中のユーザーの挙動は変わらない。
- **デメリット**: ロールの食い違い（会長・副会長にはボタンが出るのに RLS で失敗する、監督は RLS 上は操作できるのにボタンが出ない）は残る。`fee_settings` / `ledger_entries` は在籍条件がないまま（リポジトリの定義上）で、会計のテーブル間で条件が揃っていない。
- **代替案**: ロール条件も要件定義書に合わせて同時に直す（どちらの記述に揃えるか結論が出ておらず、判断を先取りすることになる）。`fee_settings` / `ledger_entries` も含めて会計全体に在籍条件を付ける（今回の指示の範囲外で、本番の現状の定義も確認していない）。UPDATE に WITH CHECK を明示する（挙動は同じだが、変更の範囲を在籍条件に限定するため見送り）。

### 関連

- ADR-0054（`invoice_items_delete` だけに在籍条件を付けた判断。本 ADR で残りのポリシーにも揃えた）
- ADR-0056（請求更新の RPC 化。SECURITY INVOKER のため本 ADR のポリシーがそのまま効く）
- `supabase/migrations/20260923000003_invoice_items_delete_policy.sql`（在籍条件と `TO authenticated` の書式の前例）

---

## ADR-0056: 請求の更新は DB 関数 `update_invoice_with_items`（SECURITY INVOKER）で1トランザクションにし、業務エラーは P0001 と日本語メッセージで返して画面にそのまま表示する

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

請求編集（`src/lib/supabase/queries/accounting.ts` の `updateInvoice`）は、「`invoices` の update → `invoice_items` の既存件数の取得 → delete → insert」を別々のリクエストで実行していた（ADR-0054 の決定3で順序を維持し、トランザクション化は範囲外とした）。supabase-js（PostgREST）はリクエストをまたぐトランザクションを持たないため、途中で失敗すると、本体だけ更新されて明細は古いまま、明細を削除した後に insert が失敗して明細が消える、といった中途半端な状態が残る。

また、請求編集ページはエラーの内容を捨てて固定文言をページ全体に出していたため、削除件数の検証（ADR-0054 の決定2）のように理由を伝えたいエラーも画面に出なかった。`getErrorMessage`（`src/lib/supabase/error-handler.ts`）は `Error` インスタンスならそのメッセージを、supabase-js の素のエラーオブジェクトならエラーコードで分類した汎用メッセージを返す。

### 決定

1. 本体の更新と明細の置き換えを PL/pgSQL 関数 `public.update_invoice_with_items(p_invoice_id uuid, p_title text, p_total_amount integer, p_due_date date, p_notes text, p_items jsonb) RETURNS public.invoices` にまとめ（`20260923000005_update_invoice_with_items.sql`）、`updateInvoice` は `supabase.rpc` を1回呼ぶだけにする。関数全体が1トランザクションで、途中の例外で全部ロールバックされる。
2. **`SECURITY INVOKER`** とし、呼び出したユーザーの RLS（`invoices_update` / `invoice_items_delete` / `invoice_items_insert` など。ADR-0055）をそのまま効かせる。関数内で権限を判定し直さない。`SET search_path = pg_catalog, public` で search_path を固定し（`player_has_records` と同じ流儀）、EXECUTE は `authenticated` のみ（`anon` と PUBLIC から明示的に剥がす）。
3. 処理の順序:
   1. 対象の請求を `SELECT … FOR UPDATE` で行ロックし、`status` と `team_id` を取得する。RLS 下の `FOR UPDATE` は SELECT と UPDATE の両方の USING を満たす行だけを返すため、保護者本人（`invoices_select_own` のみ）・退団者・他チームのユーザーは「見つからない」になる。
   2. 支払済み（`status = 'paid'`）は拒否する（入金処理と競合して支払済みになった請求を書き換えない。ロックしてから確認する）。キャンセル済みは今回の要件外のため止めない。
   3. 本体を update し、0 行なら例外にする。`updated_at` はトリガに任せる。
   4. `p_items` が NULL（JSON の null を含む）なら明細は触らない。配列でなければ例外。配列なら既存件数を数えてから全削除し、`GET DIAGNOSTICS … ROW_COUNT` の削除件数が既存件数と一致しなければ例外にする（ADR-0054 の決定2の検証を関数側に移したもの。RLS で消せない行があっても DELETE はエラーにならないため）。その後 `jsonb_to_recordset` で明細を insert する（`team_id` は対象請求のもの）。
4. **業務エラーの伝え方**: 関数が意図的に投げるエラーは `ERRCODE = 'P0001'`（raise_exception）とし、MESSAGE は画面にそのまま出せる日本語にする（「請求が見つかりません（権限がない可能性があります）」「支払済みの請求は編集できません」など）。アプリ側（`updateInvoice`）は `error.code === "P0001"` のときだけ `new Error(error.message)` にして投げ、画面は `getErrorMessage` でそのメッセージを表示する。P0001 以外（RLS の 42501、NOT NULL 違反の 23502 など）は従来どおり supabase-js のエラーをそのまま投げ、`handleSupabaseError` のコード分類で汎用メッセージにする（DB 内部のメッセージを画面に出さない）。
5. 請求編集ページは送信エラーを読み込みエラーと別の state（`submitError`）に持ち、フォームを残したまま「請求を更新」ボタンの直上に表示する（`role="alert"`）。
6. 本 ADR は ADR-0054 の決定2（TS 側での削除件数の検証）と決定3（別リクエストのまま順序を維持する）を置き換える。決定1（`invoice_items_delete` ポリシー）はそのまま有効で、関数の DELETE もこのポリシーで判定される。

### 結果

- **メリット**: 更新が「全部成功」か「何も変わらない」のどちらかになり、本体と明細の食い違いが起きない。リクエストが4回から1回に減る。権限は RLS に一本化されたまま（SECURITY INVOKER）なので、ポリシーを変えれば関数の挙動も追従する。失敗の理由（権限がない・支払済みなど）が画面に出て、入力内容も消えない。
- **デメリット**: 請求更新の処理が SQL（マイグレーション）に移るため、変更には DB への適用が必要になり、関数が無い環境では請求の更新がすべて失敗する（PGRST202）。この Supabase クライアントは Database 型を持たないため、RPC の引数・戻り値に型の検査が効かない（戻り値は `Invoice` へのキャスト）。P0001 の MESSAGE を画面にそのまま出す約束のため、関数側の文言は利用者向けの日本語で保つ必要がある（P0001 は PL/pgSQL の `RAISE EXCEPTION` の既定のコードでもあり、今後この関数の中で英語の例外を投げるとそのまま画面に出る）。「見つからない」には権限がない場合も含まれ、原因を区別しない（他チームの請求の有無を漏らさないため）。
- **代替案**: API Route で service_role を使って順に実行する（トランザクションにならず、RLS を迂回して権限判定を自前で持つことになる）。`SECURITY DEFINER` にして関数内で権限を判定する（RLS と二重管理になり、ずれの原因になる）。明細を差分で update / insert / delete する（UPDATE ポリシーの追加が必要で、途中失敗の問題は残る）。業務エラーを独自のエラーコード（`P0002` 以降や `SQLSTATE` のクラス）で分類してアプリ側で文言を持つ（文言が DB とアプリの2か所に分かれる）。

### 関連

- ADR-0054（削除件数の検証と `invoice_items_delete`。本 ADR で決定2・3を置き換え）
- ADR-0055（請求まわりの在籍条件。本関数は SECURITY INVOKER のためこのポリシーで判定される）
- ADR-0038（fail-loud の方針）

---

## ADR-0057: 会費設定・請求・入金記録・収支台帳の権限は「サイト管理者・監督・会長・副会長・会計」の5ロールに統一し、画面の判定は `ACCOUNTING_MANAGER_GROUPS` に集約、RLS はポリシー名を変えずに条件だけ揃える

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

会計を操作できるロールが、次の4者で食い違っていた（ADR-0055 ではロール条件に手を入れず、ユーザーの判断待ちとしていた）。

- 要件定義書 2.2 の権限マトリクス「会費設定・請求作成」: サイト管理者 / 会長 / 副会長 / 会計（「入金記録・消込」はサイト管理者 / 会長 / 会計）
- 要件定義書 5.1: 「会計データ（invoices, payments, ledger_entries）は会計・会長・監督ロールのみ書き込み可」
- 画面: 請求詳細の編集・キャンセルボタンと請求編集ページ、`usePermission.canManageFees` は president / vice_president / treasurer。請求作成・会費設定・入金記録の各ページは director / treasurer。`canRecordPayments` は president / treasurer
- RLS（`fee_settings` / `invoices` / `invoice_items` / `payments` / `ledger_entries` の管理用ポリシー）: director / treasurer / is_admin

このため、会長・副会長は編集・キャンセルボタンが出るのに保存が RLS で失敗し、監督は RLS 上は操作できるのに請求詳細にボタンが出なかった。また、`fee_settings` / `ledger_entries` の管理用ポリシーには在籍条件がなく `roles = {public}` のままで、ほかの会計テーブル（`20260923000004` で在籍条件と `TO authenticated` を付けた）と揃っていなかった。

### 決定

1. ユーザーの決定により、会費設定・請求の作成・編集・キャンセルと入金記録を、サイト管理者（is_admin）・監督（director）・会長（president）・副会長（vice_president）・会計（treasurer）の5ロールに統一する。
2. **収支台帳（`ledger_entries`）も同じ5ロールに揃える**（ユーザー確認済み）。入金記録の画面は入金を `payments` に記録すると同時に `ledger_entries` へ収入として自動計上し、請求のステータスも更新するため、入金記録のできるロールが台帳や請求に書き込めないと処理が途中で失敗する。収支台帳の閲覧（2.2「収支台帳の閲覧」）も元から同じ5ロールである。
3. 画面の判定: `src/lib/utils/roles.ts` に `ACCOUNTING_MANAGER_GROUPS: PermissionGroup[] = ["director", "president", "vice_president", "treasurer"]` を定義し（is_admin は `hasPermission` 側で常に許可）、`usePermission` の `canManageFees` と `canRecordPayments` はこの定数で判定する。会計画面で個別に書いていた `hasPermission([...])` は、すべて `canManageFees()`（請求詳細・請求編集・請求作成・会費設定）/ `canRecordPayments()`（入金記録）に置き換える。定数のコメントに「RLS（`20260923000006`）と一致させること」を明記する。
4. RLS: `20260923000006_accounting_manager_roles.sql` で、管理用ポリシー14本（`fee_settings_insert` / `fee_settings_update` / `invoices_select_admin_treasurer` / `invoices_insert` / `invoices_update` / `invoice_items_select_admin_treasurer` / `invoice_items_insert` / `invoice_items_delete` / `payments_select_admin_treasurer` / `payments_insert` / `payments_update` / `ledger_entries_select_admin_treasurer` / `ledger_entries_insert` / `ledger_entries_update`）の条件を「在籍中（`is_active = true`）かつ `permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true`（`team_id` 一致）」・`TO authenticated` に揃える。
5. **`fee_settings` / `ledger_entries` の5本には、在籍条件と `TO authenticated` を新たに付ける**（ほかの会計テーブルに揃える。anon は `auth.uid()` が NULL で元々どれにも一致しないため、`TO authenticated` による実質的な変化はない）。`fee_settings.is_active`（会費設定の有効・無効）と名前が重なるが、サブクエリ内の `is_active` は FROM 句の `team_members` の列に解決される。
6. **ポリシー名は変えない**。`*_select_admin_treasurer` は名前と中身（5ロール）がずれるが、`20260330100001`（冪等ファイル）などの過去のマイグレーションが同じ名前で DROP / CREATE している。改名すると、それらを再実行したときに旧名・旧条件のポリシーが新名のポリシーと並存し、permissive の OR 合成で権限が広がってしまう。
7. UPDATE の4本は従来どおり WITH CHECK を付けない。DELETE ポリシーは新設しない。`fee_settings_select_team`（チームメンバー全員向けの SELECT）と保護者本人向けの `*_select_own` の3本は変更しない。
8. 要件定義書の 2.2（行名を「会費設定・請求の作成・編集・キャンセル」に改め、「入金記録・消込」とともに5ロールを ○）と 5.1（会計データの書き込みと管理用の閲覧は在籍中の5ロールのみ）を改め、2.2 と 5.1 を一致させる。3.9 の見出し「F-ACC-001: 会費設定・請求作成」は機能名のため変えない。
9. `update_invoice_with_items`（ADR-0056）は SECURITY INVOKER で RLS がそのまま効くため変更しない。本 ADR は ADR-0055 の決定2（ロール条件は変えない）を置き換える。

### 結果

- **メリット**: 要件定義書・画面・RLS の会計のロールが一致し、「ボタンは出るのに保存で失敗する」「RLS では許可されているのにボタンが出ない」がなくなる。画面側のロールは1つの定数に集約され、RLS との対応がコメントで追える。会計の5テーブルすべての管理用ポリシーで、在籍条件と `TO authenticated` が揃う。
- **デメリット**: 会計のロールを変えるときは、定数・RLS（新しいマイグレーション）・要件定義書の3か所を同時に直す必要がある（DB とアプリで定義を共有する仕組みはない）。`canViewLedger` は定数を使わず同じ4ロールを直書きしたまま（結果は同じだが修正箇所が1つ増える）。ポリシー名 `*_select_admin_treasurer` が中身と合わない。`fee_settings_select_team` には在籍条件がなく、退団済み・承認待ちのメンバーも会費設定を閲覧できる。`CLAUDE.md` のセキュリティ要件（「会計・会長・監督ロールのみ書き込み可」）は、ユーザーの未コミットの変更があるため今回は直していない。
  > **2026-09-23 第5弾の注記**: 上記のうち、`canViewLedger` の直書き・`fee_settings_select_team` の在籍条件・`CLAUDE.md` のセキュリティ要件の記述は解消済み（ADR-0058、CHANGELOG 第5弾）。ポリシー名 `*_select_admin_treasurer` と中身のずれ、会計のロールを定数・RLS・要件定義書の3か所で直す必要がある点は残っている。
- **代替案**: 要件定義書 2.2 のマトリクスどおり監督を外す（監督は RLS 上これまで操作できており、運用中の権限を取り上げることになる。ユーザーの決定と異なる）。収支台帳だけ従来の director / treasurer のままにする（会長・副会長が入金を記録すると、台帳への計上で失敗して入金だけが残る）。ポリシーを新しい名前（例: `*_select_accounting_manager`）で作り直す（名前は正確になるが、過去の冪等ファイルの再実行で旧ポリシーが並存する）。ロール判定を DB 関数（例: `is_accounting_manager(team_id)`）に閉じ込めてポリシーから呼ぶ（条件の重複は減るが、今回の変更の範囲を超える）。

### 関連

- ADR-0055（請求まわりの在籍条件。本 ADR で決定2〔ロール条件は変えない〕を置き換え）
- ADR-0056（請求更新の RPC。SECURITY INVOKER のため本 ADR のポリシーで判定される）
- ADR-0054（`invoice_items_delete`。本 ADR でロールを5ロールに変更）
- `src/lib/utils/roles.ts` の `canManageMembersRole`（UI・API・RLS のロール条件を1か所にまとめる同じパターン）

---

## ADR-0058: `canViewLedger` と PC サイドバーの表示条件もメニューと同じ `usePermission` の関数・定数で判定し、会費設定のチーム全員向け SELECT に在籍条件を付ける

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

ADR-0057 で会計のロールを5ロールに統一し、`canManageFees` / `canRecordPayments` は `ACCOUNTING_MANAGER_GROUPS` で判定するようにしたが、次の点が残っていた（ADR-0057 のデメリット、CHANGELOG 第4弾の既知の課題）。

- `usePermission.canViewLedger` は定数を使わず、同じ4ロールを直書きしていた（結果は同じだが、ロールを変えるときに修正箇所が1つ増える）。
- PC サイドバー（`src/app/(main)/layout.tsx` の `SIDEBAR_ITEMS`）は、項目ごとの表示条件を `requiredPermissions`（権限グループの一覧）でしか表せず、「会計」と「チーム設定」は条件なしで全員に表示されていた。モバイルのメニュー（`src/app/(main)/menu/page.tsx` の `MENU_ITEMS`）は、それぞれ `canViewLedger() || canManageFees()`、`canManageSettings() || canManageMembersPage()` で出し分けている。遷移先のページには権限のガードがあるため閲覧はできないが、PC では押すとトップへ戻されるリンクが全員に見えていた。「チーム設定」の条件（サイト管理者、またはメンバー管理のできるロール）は権限グループの一覧だけでは表せない。
- `fee_settings_select_team`（会費設定のチーム全員向け SELECT）は在籍条件がなく `roles = {public}` のままで、退団済み・承認待ちの行しか持たないユーザーも会費設定を閲覧できた。

### 決定

1. `canViewLedger` を `hasPermission(ACCOUNTING_MANAGER_GROUPS)` にする。`usePermission` の会計の判定はすべて定数を使う。
2. サイドバーの項目に `visible?: (permission: ReturnType<typeof usePermission>) => boolean` を追加し、権限グループの一覧で表せない条件はメニューと同じ `usePermission` の関数で判定する。`MainLayout` で `usePermission` を呼び、`requiredPermissions`（`hasPermission` で判定）と `visible` の両方を評価する。両方を指定した項目は両方を満たすときだけ表示する。
   - 会計: `requiredPermissions: ACCOUNTING_MANAGER_GROUPS`
   - チーム設定: `visible: (p) => p.canManageSettings() || p.canManageMembersPage()`
   - `requiredPermissions` の判定は、従来の `includes` による直接の判定から `hasPermission` に変える（メニューと同じ関数にするため。`team_members.permission_group` は NOT NULL のため結果は同じ）。
3. サイドバーとメニューの項目の過不足（サイドバーのみ: ホーム / カレンダー / 連絡、メニューのみ: チーム間メッセージ / 練習試合）は今回変えない。表示条件だけを揃える。
4. `20260923000007_fee_settings_select_active_member.sql` で `fee_settings_select_team` を作り直し、在籍条件（`team_members.is_active = true`）と `TO authenticated` を付ける。ロール条件は付けない（在籍中のチームメンバー全員向けのまま）。`fee_settings` 自身の `is_active` 列（会費設定の有効・無効）と取り違えないよう、サブクエリの列は `team_members.` で修飾する。

### 結果

- **メリット**: 会計の権限の画面側の定義が `ACCOUNTING_MANAGER_GROUPS` の1か所になり、ロールを変えるときの修正箇所は定数・RLS・要件定義書の3か所に減る。PC とモバイルで、同じユーザーに見えるナビゲーションの項目が一致する（片方にしかない項目を除く）。会計の5テーブルのポリシーは、保護者本人向けの `*_select_own` を除いてすべて在籍条件付き・`TO authenticated` になる。
- **デメリット**: サイドバーの「会計」は `requiredPermissions`（`ACCOUNTING_MANAGER_GROUPS`）で判定し、メニューの「会計」と `/accounting` のガードは `canManageAccounting` 相当（`canViewLedger() || canManageFees()`）で判定しているため、今は同じ集合でも、将来 `canViewLedger` だけを変えるとずれる（reviewer の Info）。`MainLayout` が `usePermission` を呼ぶようになり、ナビゲーションの表示が `usePermission` の関数の変更の影響を受ける（メニューと同じ挙動になることが目的なので意図どおり）。サイドバーとメニューの項目の過不足は残る。
- **代替案**: サイドバーの「会計」も `visible: (p) => p.canViewLedger() || p.canManageFees()` にする（メニューと完全に同じ式になるが、ユーザーの指定により定数の `requiredPermissions` を使った）。サイドバーとメニューの項目定義を1つの配列に統合する（表示条件のずれは原理的になくなるが、項目の過不足やレイアウトの違いの整理が必要で今回の範囲を超える）。`fee_settings_select_team` にも会計の5ロールの条件を付ける（会費設定を読む画面は現状5ロール向けだけだが、チーム全員向けという既存ポリシーの意味を変えることになり、今回の変更〔在籍条件の追加〕の範囲を超える）。

### 関連

- ADR-0057（会計の5ロール統一。本 ADR でデメリットのうち `canViewLedger` の直書き・`fee_settings_select_team` の在籍条件を解消）
- ADR-0055（請求まわりの在籍条件）
- `src/lib/utils/roles.ts` の `ACCOUNTING_MANAGER_GROUPS`

---

## ADR-0059: ランキングの集計は `ranking-stats.ts` の純粋関数に切り出し、ランキングの値と選手ごとの内訳の合計を同じ経路で出す（期間の境界は `getPeriodRange`〔JST〕、足切りの `MIN_AT_BATS` は1か所）

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

F-RANK-001 に「試合種別の絞り込み」と「選手ごとの成績の内訳」を追加するにあたり、次の状態だった。

- 内訳の要件は「合計がランキングに表示している値と一致すること」。変更前の集計はランキング画面（`src/app/(main)/ranking/page.tsx`）の `useMemo` の中に直接書かれていて、内訳を別に計算すると、足切りや OPS の扱いがずれて合計とランキングが食い違うおそれがあった。
- 期間の絞り込みが効いていなかった。`getTeamAllPlayerStats` が `games` を結合しておらず、画面側の `(s as unknown as { games?: ... }).games?.game_date` が常に `undefined` になり、全件を通していた（「今月」「今シーズン」でも通算と同じ値）。
- 画面の `getSeasonRange` / `getMonthRange` は端末のローカル時刻が基準だった。一方、対戦成績画面が使う `src/lib/utils/game-records.ts` の `getPeriodRange(period, now)` は、同じ境界（月初〜月末、4/1〜翌3/31）を JST 基準で持ち、コメントには「ランキング画面と同じ定義」とあった。
- 打率・OPS の足切り（打数10）は、ランキング画面と週次ランキング通知（`src/app/api/cron/weekly-ranking/route.ts`）の2か所に別々に定義されていた。
- 内訳を画面に出すには、選択中の選手が指標・期間・試合種別の切替でランキングから外れたときの扱いを決める必要があった。

### 決定

1. 絞り込み・集計・ランキング・内訳の生成を `src/lib/utils/ranking-stats.ts` の純粋関数にする（`filterGameStats` / `calcMetricValue` / `buildGameRanking` / `buildPlayerBreakdown` / `buildFitnessRanking` と判定関数）。ランキングと内訳は同じ `filterGameStats` の結果を入力にし、どちらも `aggregatePlayerStats`（`src/lib/utils/baseball.ts`。選手ページと共通）→ `calcMetricValue` で値を出す。`aggregatePlayerStats` は変更前と同じ計算関数を同じ引数の順で呼ぶため（死球・犠飛は 0）、ランキングの値・足切り・並び順は変わらない。体力測定の指標の処理も同じファイルへ中身を変えずに移す。
2. 期間の境界は `game-records.ts` の `getPeriodRange(period, now)` を再利用し、画面の `getSeasonRange` / `getMonthRange` は削除する。基準日時 `now` は引数で受ける（テストで固定できるようにするため）。
3. 試合種別は「すべて / 大会 / 練習試合」とし、大会には `tournament` と `league`、練習試合には `practice` を含める。ラベルは `src/lib/constants/game-labels.ts` の `GAME_TYPE_LABEL` を使う。
4. `getTeamAllPlayerStats` の select に `games!game_id(game_date, game_type, opponent_name, tournament_name)` を加える（クエリの回数は増やさない）。`game_id` は NOT NULL の外部キーだが、埋め込みは RLS で試合が見えない場合に `null` になるため、型は `null` を許し、そうした行は試合日・種別で判定できず内訳にも出せないので集計から除く。
5. `MIN_AT_BATS` は `ranking-stats.ts` の1か所だけに定義し、週次ランキング通知もそこから import する（通知側の集計ロジックは変えない）。
6. 内訳の画面は次のようにする。
   - 選択中の選手が切替後のランキングにいない場合と、体力測定の指標に切り替えた場合は、レンダー中に選択の state を解除する（条件を戻しても再選択しない）。内訳の表示は、既存の `effectiveMetric` と同じ方針でレンダー時に導出する（`selectedEntry`）。レンダー中に解除するのは、`useEffect` のように一度コミットしてから消すのではなく、余分なコミットを挟まずに state を消すため。
   - 自動スクロールはタップで選択したときだけ行う（`flushSync` で DOM に反映してから `scrollIntoView`。視差効果を減らす設定ならアニメーションなし）。指標・絞り込みの切替ではスクロールしない。モバイルの固定ヘッダー（約108px）に隠れないよう `scroll-mt-32` を付ける。
     > **2026-09-24 第3弾の注記**: 自動スクロールはユーザーの指示で削除した（`flushSync`・`scrollIntoView`・`scroll-mt-32 lg:scroll-mt-4` のラッパーを含む。CHANGELOG 2026-09-24 第3弾）。選択しても画面は動かず、内訳カードは画面の一番下に表示されるだけになる。この決定のほかの項目（選択の解除、行とボタンによる選択、試合日のリンク）はそのまま有効。
   - ランキング表の行は、行全体の `onClick`（ポインタ操作用）と、選手名の `button`（`aria-pressed`。キーボード・支援技術用）を併用する。上位3名はカード全体をボタンにする。
   - 内訳の各行は、試合日を `next/link` にして試合詳細（`/games/[gameId]`）へ移動できるようにする。

### 結果

- **メリット**: ランキングの値と内訳の合計が同じ経路から出るため、構造的に一致する。期間の絞り込みが実際に効くようになり、境界の定義は対戦成績画面と同じ1つ（JST 基準）になった。足切りの定義も1か所になった。集計が React に依存しない純粋関数になり、単体テストを書きやすい（ただしテスト基盤は未導入。ADR-0060）。
- **デメリット**: 期間の基準が端末のローカル時刻から JST に変わった（日本の端末では結果は同じ）。`ranking-stats.ts` が対戦成績用の `game-records.ts` に依存する。週次ランキング通知の集計（`buildTopEntries`）は別の実装のままで、共有するのは足切りの定数だけ（本塁打などで値が 0 の選手を除く条件も通知側にしかない）。`getTeamAllPlayerStats` はページングしていないため、PostgREST の上限（Supabase の既定は 1,000 行）を超えると一部の成績が集計にも内訳にも出ない（変更前から同じ）。同じ日の試合の並びは開始時刻ではなく `game_id` の順。`aggregatePlayerStats` は投手・守備の指標も計算するため、ランキングにとっては余分な計算が含まれる。
- **代替案**: 内訳の計算を画面の `useMemo` に追加する（ランキングと内訳が別の経路になり、合計が食い違いうる）。`getSeasonRange` / `getMonthRange` を `now` 引数付きで移す（同じ境界の実装が2つ残り、端末のローカル時刻基準のまま）。選択の解除を `useEffect` で行う（一度コミットしてから消すことになる）。内訳を別ページやモーダルに出す（画面の一番下に出す指示のため採らない）。

### 関連

- ADR-0060（Vitest の導入の見送り）
- `src/lib/utils/game-records.ts` の `getPeriodRange`、`src/lib/utils/baseball.ts` の `aggregatePlayerStats`
- `src/components/features/ranking/ranking-breakdown-card.tsx`

---

## ADR-0060: 単体テスト基盤（Vitest）の導入は npm 10.9.8 の内部エラーにより見送り、package.json・lockfile は変更しない

- **ステータス**: Accepted
- **日付**: 2026-09-23

### コンテキスト

`docs/requirements.md` 10.3 のテスト方針は「ユニットテスト: Vitest」だが、リポジトリにはテストランナーが入っていない（テストファイル 0 件、`package.json` に `test` スクリプトなし）。ランキングの集計を純粋関数にした（ADR-0059）のにあわせて、Vitest を devDependency で導入し、単体テストを追加しようとした。

- vitest 5.x は Node ^22.12 / `@types/node` ^22 以上を要求し、プロジェクト（Node 20 以上、`@types/node` ^20）と合わないため、4.1 系を選んだ。
- `npm install -D vitest@^4.1.11` と `npm install -D vitest@^4.1.11 vite@^7` のどちらも、`npm error Cannot read properties of null (reading 'edgesOut')`（`@npmcli/arborist` の依存解決処理 `#loadPeerSet`）で失敗した。npm のログでは、`@vitest/mocker` の peer 依存（`vite` ^6 || ^7 || ^8）が vite 8 に解決され、その optional な peer 依存 `@vitejs/devtools` → `@vitejs/devtools-vitest` → `vitest@*`（5.0.1）→ `@vitest/browser-playwright` 5.0.1 → `vitest` 4.1.11 と循環したところで npm が内部エラーになっている。環境は Node v22.23.1 / npm v10.9.8（nvm）/ WSL2。依存解決の段階で止まるため、`package.json`・`package-lock.json`・`node_modules` は変わらなかった。

### 決定

ユーザーの判断により、今回は Vitest の導入と単体テストの追加を見送る。`package.json`・`package-lock.json` は変更しない（`test` スクリプトも追加しない）。集計ロジックは純粋関数（`src/lib/utils/ranking-stats.ts`）にしておき、テスト基盤が入ればそのままテストを書けるようにする。今回の変更の確認は、リポジトリの外（作業用ディレクトリ）で Node 標準の `node:test` から実物のモジュールを実行して行った（CHANGELOG 2026-09-23 第8弾の「検証」）。

### 結果

- **メリット**: 依存関係と lockfile を、不具合のある状態の npm で書き換えずに済む。ランキングの変更は予定どおり進められた。
- **デメリット**: リポジトリに自動テストがないままで、ランキングの集計の回帰を機械的に検出できない。テスト方針（Vitest）と実態が食い違ったまま。
- **代替案**（いずれも未試行）: npm 11 系に上げてから導入する（環境全体に関わる）。`--legacy-peer-deps` で導入する（peer 依存が自動で入らなくなり、lockfile の中身がふだんと変わる）。vitest 3 系を使う。追加の依存がない `node:test` をリポジトリのテストに使う（`@/` エイリアスの解決にローダーが必要で、テスト方針の Vitest とは別物になる）。

### 関連

- ADR-0059（ランキングの集計の純粋関数化）
- `docs/requirements.md` 10.3（テスト方針）

---

## ADR-0061: 父の人数は「参加」と回答した保護者全員（監督・コーチを含む）を `user_children` で照合して数え、カレンダー・イベント詳細・参加者一覧を共通関数 `countFathersByEvent` に一本化する

- **ステータス**: Accepted
- **日付**: 2026-09-24

### コンテキスト

本番の予定「通常練習」（2026-09-26 08:00 JST）で、参加者一覧（`src/app/(main)/calendar/[eventId]/members/page.tsx`）では保護者の「うち父 2人」なのに、カレンダーは「父1」、イベント詳細も「（うち父 1人）」だった。2人とも `player_id` なしの行で「参加」（`present`）と回答しており、`user_children.relationship` は `父` だが、うち1人は `team_members.permission_group = 'director'`（監督）だった。

- カレンダー（`getEventAttendanceCounts` の `fathers`）とイベント詳細（`getEventAttendanceSummary` の `fatherCount`）は、ADR-0050 / ADR-0053 の定義どおり、`classifyAttendanceRow` で監督・コーチ区分（在籍中の director・coach）に振り分けた人を父の集計から外していた（`getAttendingParentUserId`）。
- 参加者一覧は、`player_id` なしの行をすべて保護者として、続柄バッジ用の `getParentRelationships`（複数の続柄があれば最初の値）から独自に数えていた（監督・コーチを除外しない）。

この差は ADR-0050 のデメリットに記載済みだったが、同じ予定で画面によって父の人数が違うことが実際の運用で問題になった。ユーザーの判断で、監督・コーチを務める父も父として数えることになった。

### 決定

1. **定義**（ユーザー指定）: 父の人数 = その予定に「参加」と回答した保護者（`event_attendances` の `player_id` が null・`user_id` が非 null・`isAttendingStatus(status)` が true の行。ADR-0049）のうち、そのチームの `user_children.relationship = '父'` の行を持つ人を、`user_id` で重複なしに数えた人数。ロール（`permission_group`）でも在籍状態（`team_members.is_active`）でも除外しない。
2. **共通関数**: `src/lib/supabase/queries/events.ts` に `countFathersByEvent(teamId, rows: readonly FatherCountAttendanceRow[]): Promise<Map<string, number>>` を export する（`FatherCountAttendanceRow` は `event_id` / `player_id` / `user_id` / `status`）。
   - 非公開の純粋関数 `collectAttendingParentUserIdsByEvent(rows)` が、対象の行の `user_id` をイベント別に重複なしで集める。
   - `user_children`（`team_id` 一致・`relationship = '父'`）は全イベント分の `user_id` をまとめて 1 回だけ照会する（対象者がいなければ照会しない）。照会エラーは throw する（ADR-0050 の決定2のまま）。
   - 戻り値のキーは「参加」した保護者が1人以上いるイベントだけで、呼び出し側はキーがなければ 0 とする。
   - 旧 `getAttendingParentUserId` は削除し、父の判定は `coachUserIds` に依存しない。`classifyAttendanceRow` はイベント詳細の選手・監督・コーチ・保護者の3区分の集計にだけ使う。
3. **3画面の呼び出し**: 3画面ともこの関数だけから値を得る。
   - カレンダー（月表示・リスト表示）: `getEventAttendanceCounts(teamId, eventIds)` が取得した出欠行を渡す。監督・コーチの判定用だった `team_members` の照会は不要になったので削除し、クエリは `event_attendances` と `user_children` の 2 回にする。シグネチャと戻り値（`players` / `parents` / `fathers`）は変えない。
   - イベント詳細: `getEventAttendanceSummary(eventId, teamId)` の select に `event_id` を加えて出欠行をそのまま渡し、`get(eventId) ?? 0` を `fatherCount` にする。
   - 参加者一覧: `getAttendances(eventId)` の結果を `countFathersByEvent(eventData.team_id, rows)` に渡し（続柄バッジ用の `getParentRelationships` と並列）、`get(eventData.id) ?? 0` を「うち父 N人」に出す。続柄バッジから数える独自の計算は廃止する。続柄バッジはそのまま残す。
4. **イベント詳細の表示位置**（ユーザー決定）: 監督・コーチ区分の父も数えるため、保護者行の参加数より多くなりうる。そこで保護者行の「参加 N」に添えていた「（うち父 N人）」をやめ、選手・監督・コーチ・保護者の3行の下（回答率の区切り線より上）に、独立した1行「うち父 N人（監督・コーチを含む）」を出す。右寄せ（数値群と同じ側）、`text-xs`・`font-medium`・`text-blue-600`、0人でも表示する。カレンダー（「👨 父の人数」の切替と「父N」のバッジ）と参加者一覧（保護者セクションの見出しの「うち父 N人」）の表示位置は変えない。
5. **置き換える範囲**: ADR-0050 の決定1（保護者区分に限定、常に `fatherCount <= parents.attending`）と決定4の「うち父」の数え方（セクション内で数える）、ADR-0053 の決定1（`getAttendingParentUserId` と旧シグネチャの `countFathersByEvent`）・決定2（`team_members` の照会、クエリ 3 回）・決定3（監督・コーチを含めない定義）・決定4のうちイベント詳細の表示位置を、本 ADR で置き換える。各 ADR の該当箇所に 2026-09-24 の注記を付けた。ADR-0050 の決定2・続柄バッジ、ADR-0053 の決定4のカレンダー側・決定5はそのまま有効。

### 結果

- **メリット**: 3画面が同じ関数・同じ定義から値を出すため、同じ予定の父の人数が必ず一致する。本番データ（2026-09〜10 の 29 イベント）で、3画面の関数の値と SQL での独立集計が全イベントで一致した（CHANGELOG 2026-09-24 の「検証」）。カレンダーの「父N」と「保護者N」の対象範囲が揃う（どちらも監督・コーチを含む）。カレンダーの照会が 1 回減る。ロールが変わっても父の人数は変わらない。
- **デメリット**: イベント詳細の「うち父」は保護者行の参加数を超えうるため、区分の行から切り離して「（監督・コーチを含む）」と明記する必要がある（`fatherCount <= coaches.attending + parents.attending` は成り立つ）。退団済み（`is_active = false`）の人も、回答が残っていれば数える（ユーザー指定。カレンダーの「保護者N」や参加者一覧と同じ扱い）。次の2点は ADR-0050 から変わらない。
  - 続柄が `user_children` に入っていない父と、選手と紐づいていない父は数えられない。
  - 1人が子によって異なる続柄を持つ場合、父の人数（いずれかの子で「父」なら数える）と続柄バッジ（最初の値）で扱いが揃わない（本番データには該当なし）。
- **代替案**: 参加者一覧も監督・コーチを除く定義に揃える（旧定義。ユーザーの指定と異なり、監督・コーチを務める父が数えられない）。定義だけ変えてイベント詳細の「（うち父 N人）」を保護者行に残す（「保護者 参加 3（うち父 4人）」のように内訳が全体を超え、表示の意味が崩れる）。監督・コーチ行と保護者行にそれぞれ「うち父」を出す（区分ごとの内訳は正確になるが、合計を知るには足し算が必要で、カレンダー・参加者一覧の1つの数字と対応しない）。

### 関連

- ADR-0050（父の人数の最初の定義。本 ADR で決定1と、決定4の「うち父」の数え方を置き換え）
- ADR-0053（父の判定の共通関数とカレンダーの切替。本 ADR で決定1〜3と、決定4のイベント詳細の表示位置を置き換え）
- ADR-0049（「参加」判定の集約）

---

## ADR-0062: 試合種別で絞ると打率・OPS の足切りで全員が外れうるが、足切り（打数10）は変えずに空表示の文言で理由を示し、内訳の種別列は絞り込みと同じ `games.game_type` から出す

- **ステータス**: Accepted
- **日付**: 2026-09-24

### コンテキスト

ランキング（F-RANK-001）で、「すべて」ではランキングが出るのに、試合種別を「大会」「練習試合」にするとどちらも「データがありません」になり、成績が取れていないように見えるという報告があった。

- 調べたところ、データの取得に問題はなかった。`getTeamAllPlayerStats` の `games!game_id` の結合（取得列・ネスト構造）と `game_type` の値（`tournament` / `practice`）は正しかった。本番のチームで `filterGameStats` の結果は、大会 3試合28行 ＋ 練習試合 2試合18行 ＝ すべて 5試合46行で一致した。選手ごとの内訳の試合数も、全選手で「大会＋練習試合＝すべて」だった（`ranking-stats.ts` の実物の関数を本番データで実行して確認）。
- 0人になっていたのは、打率・OPS の足切り（`MIN_AT_BATS` = 打数10。ADR-0059 の決定5）のためだった。種別で絞ると試合数が減り、全員が打数10未満（最大で大会 9・練習試合 8）になっていた。打点・盗塁・本塁打は足切りがないので、大会・練習試合とも 10人が表示されていた。
- 空表示の文言は、成績が1件もないときと足切りで全員が外れたときで同じ「データがありません」だった。画面の注記は「※ 打席数10以上の選手が対象」で、実際の判定（打数）と表記が違っていた（2026-09-23 第8弾の既知の課題）。
- 内訳の「種別」列は、大会名（`tournament_name`）があれば大会名だけを出していた。そのため大会名のある試合では、絞り込みの判定に使っている `game_type` が画面から見えなかった。

### 決定

1. **足切りは変えない**（ユーザー決定）。`MIN_AT_BATS` は打数10のまま、期間・試合種別によらず共通にする。`buildGameRanking` は変更しない。
2. **空表示の文言を出し分ける**。ランキング画面で `isEmptyByAtBatsCutoff`（`hasAtBatsCutoff && rankings.length === 0 && filteredStats.length > 0`）をレンダー時に求める。state や effect は使わない。
   - true（打率・OPS で、絞り込み後の成績行はあるのに足切りで0人）なら「打数{MIN_AT_BATS}以上の選手がいません」と出す。
   - false（成績行が0件、またはほかの指標）なら、従来どおり「データがありません」と出す。
   - 文言は、特定の子供の成績を評価しない中立な事実の表現にする（CLAUDE.md「キッズ機能の安全性」）。
3. **画面の注記を実際の判定に合わせる**。「※ 打数{MIN_AT_BATS}以上の選手が対象」にする。要件定義書 F-RANK-001 の「最低打席数」の記述は変えない。
4. **内訳の種別列は、絞り込み（`matchesGameCategory`）と同じ `games.game_type` から出す**。1行目は常に `getGameTypeLabel(game_type)`（大会 / 練習試合 / リーグ戦）とする。大会名があれば、2行目に小さいグレーの文字（`text-[10px]`・`leading-tight`・`text-gray-500`）で添える。どちらの行も幅の上限 10rem で折り返し、長い大会名で数値の列が押し出されないようにする。

### 結果

- **メリット**:
  - 足切りで空になっていることが画面から分かり、データの欠落と区別できる。
  - ランキングの値・足切り・内訳の集計は変わらないので、ランキングの値と内訳の合計が一致する性質（ADR-0059）はそのまま保たれる。
  - 種別列で絞り込みの条件との対応を確かめられ、大会名の情報も残る。
- **デメリット**:
  - 試合数が少ないうちは、種別で絞ると打率・OPS のランキングが空になりやすいまま。
  - 「大会」の絞り込みにはリーグ戦も含むため、条件が「大会」でも種別列に「リーグ戦」と出る行がある（ADR-0059 の決定3の定義どおり）。
  - 大会名のある行は2行になり、表の縦幅が増える。
  - 足切りの表記が、要件定義書（「最低打席数」）と実装・画面（打数）で異なる。
- **代替案**:
  - 種別で絞ったときだけ足切りを下げる、または試合数に比例させる。条件によって基準が変わり、「すべて」との比較の意味がずれる。ユーザー決定とも異なる。
  - 足切りを満たさない選手も参考として表示する。足切りの意味が薄れ、打数の少ない子の率が上位に出うる。
  - 足切り条件を画面で設定できるようにする。要件定義書 F-RANK-001 の「足切り条件を設定可能」にあたるが、設定の保存先と権限の設計が必要で、今回の範囲を超える。
  - 種別列は大会名を優先したまま、絞り込みの説明を別に出す。表示と判定の値が一致しないままになる。

### 関連

- ADR-0059（ランキングの集計の純粋関数化。足切りの `MIN_AT_BATS` と試合種別の定義）
- ADR-0060（単体テスト基盤の見送り。本件もテストは追加していない）

---

## ADR-0063: 選手の顔写真のタップは全画面表示にし、既存の `ImageLightbox` を再利用する（背面スクロールの停止・フォーカス管理は共通部品側に入れる）

- **ステータス**: Accepted
- **日付**: 2026-09-26

### コンテキスト

`PlayerPhotoUpload`（成長ダッシュボード F-STAT-005・マイ選手カード F-KIDS-001・マイページの子供編集で使用）では、顔写真（アバター）をタップするとファイル選択が開き、写真を大きく見る手段がなかった。写真を見ようとして誤って変更操作に入ることもあった。アバターにはホバー時のカメラアイコンを重ねていた。

- 連絡詳細・イベント詳細・スコアブックでは、共通の `ImageLightbox`（ADR-0042）を使っている。アルバムは独自実装。
- `ImageLightbox` には、背面のスクロールを止める処理と、閉じたあとのフォーカス復帰がなかった。背景は `bg-black/80` で背面が透ける。
- `PlayerAvatar` は `card_photo_url` を署名URLへ解決し、`next/image` の縮小版（サムネイル）で表示している。
- マイページの子供編集は、編集開始時点の子供のコピーを表示しているため、アップロードしても写真が古いままだった。

### 決定

1. **タップは全画面表示にする**。写真があるときだけアバターを `button`（`aria-label="{選手名}の写真を拡大表示"`、`aria-haspopup="dialog"`）にし、未設定・署名URLの解決中・解決失敗のときは `div` にして何もしない。アップロード中は押せなくする。ホバーのカメラアイコンは削除する。
2. **写真の変更は「写真を変更／写真を設定」ボタンからのみ**。ファイル選択 → クロップ → アップロードの流れは変えない。唯一の入口になるため、タップ領域を 44px 以上にする。`disabled` prop が止めるのは変更だけで、拡大表示には影響しない。
3. **表示は既存の `ImageLightbox` を再利用する**。画像は `useSignedImageUrl` で解決した元の写真を `unoptimized` で表示し、サムネイルは使わない。解決した署名URLは `PlayerAvatar` にも渡し（`/object/sign/` の URL は `parseStorageUrl` の対象外なのでそのまま表示される）、同じ写真を二重に署名しない。
4. **モーダルとして必要な処理は共通部品側に入れる**。すべての呼び出し元に効く。
   - 表示中は `body` の `overflow` を `hidden` にする。スクロールバーの幅だけ右余白を足し、閉じたら元に戻す。
   - Tab / Shift+Tab をダイアログ内のボタンで巡回させる。
   - 閉じると、開く前にフォーカスしていた要素へ `preventScroll` 付きでフォーカスを戻す。
5. **見た目を変える指定は任意 prop にする**。`alt`（省略時は従来の「添付画像 n/総数」）と `backdropClassName`（省略時は従来の `bg-black/80`）を追加する。顔写真では `alt="{選手名}の写真"`、`backdropClassName="bg-black"`（背面が透けない黒）を指定する。既存3画面の見た目は変えない。
6. **マイページでは、アップロード後に編集中の子供の `card_photo_url` を新しい URL に差し替える**。ほかの2画面は選手を読み直しているため、3画面で同じ動作になる。

### 結果

- **メリット**:
  - 写真を見る操作と変える操作が分かれ、誤操作がなくなる。
  - ライトボックスの実装が1つにまとまり、ズーム・キーボード操作も顔写真で使える。
  - 背面スクロールの停止とフォーカス管理が、既存の3画面にも同時に効く。
- **デメリット**:
  - 既存の3画面（連絡詳細・イベント詳細・スコアブック）でも、表示中に背面をスクロールできなくなり、閉じたときにフォーカスがトリガーへ戻る。改善だが、動作が変わる。
  - `PlayerAvatar` へ署名済み URL を渡す方法は、`parseStorageUrl` が `/object/sign/` を対象外とする前提に依存する（コメントで明記）。
- **代替案**:
  - 顔写真専用のモーダルを新しく作る。ライトボックスの実装が増え、ズームなどの操作が画面によって異なる。
  - スクロール停止などを顔写真の呼び出し側だけで行う。モーダルの基本動作が画面ごとにばらつく。
  - 共通部品の背景を `bg-black` に変える。既存3画面の見た目が変わる。

### 関連

- ADR-0042（`ImageLightbox` のズームの自前実装）

---

## ADR-0064: 招待ページは本人の所属状況（在籍中・承認待ち・別チーム在籍・未参加）で振り分け、承認不要のチームでも参加完了画面を挟んで次回からのログイン方法を案内する

- **ステータス**: Accepted
- **日付**: 2026-09-26

### コンテキスト

招待リンクは LINE グループ等に残り続けるため、参加済みの保護者が、新しい端末やブラウザでログインの入口として開くことがある。一方、招待ページ（`src/app/(auth)/invite/[code]/page.tsx`）には次の問題があった。

- ログイン済みの在籍メンバーには「既にこのチームに参加しています」のエラーを出すだけで、先へ進めなかった。
- 所属の確認が `is_active = true` の行だけだったため、参加申請中（承認待ち）の人にも参加フォームが出ていた。もう一度送ると `team_members` の UNIQUE(team_id, user_id) に反して 500 になる。
- 未ログインの既存メンバー向けの入口がなかった。
- 承認不要のチームでは参加後すぐ `/home` へ移動し、次回からどこを開けばよいかを案内する画面がなかった。

`team_members.is_active = false` は「承認待ち」と「退団済み」の両方で使われ、`left_at`（退団日時）で区別する（`20260830000002`。承認・拒否 API と承認待ち一覧も同じ条件）。

### 決定

1. **所属状況の判定を純粋関数 `getInviteMembershipStatus`（`src/lib/utils/invite-membership.ts`）に切り出す**。本人の `team_members` 全行（`team_id, is_active, left_at`。RLS の `team_members_select_own` で状態によらず読める）から、招待先チームについて次のように判定する。判定結果の型 `InviteMembershipStatus` は `src/types/index.ts` に置く。
   - `member`: 招待先に在籍中（`is_active = true`）
   - `pending`: 招待先に参加申請中（`is_active = false` かつ `left_at IS NULL`）。別チームに在籍していても、招待先の承認待ちを優先する
   - `other_team`: 招待先以外のチームに在籍中
   - `none`: 未参加。招待先を退団済み（`left_at` あり）の場合も含み、承認待ちとして扱わない
2. **振り分け**
   - `member`: `router.replace("/home")`。戻るボタンで招待ページへ戻らないよう `replace` を使い、遷移が終わるまではローディング表示にする。
   - `pending`: 既存の承認待ち画面を出す。
   - `other_team`: 既存の「別のチームに所属中」画面を出す。
   - `none`: 参加フォームを出す。
   - 所属の取得に失敗したときは、参加フォームを出さず（二重申請を防ぐ）、再試行つきのエラーを出す。
3. **未ログインの画面と、無効・期限切れの招待リンクの画面では、最上部に「すでにメンバーの方はこちらからログイン」を出す**（`MemberLoginNotice`）。`/login` は `redirect` を付けずに開き、ログイン後は `/api/auth/*` の判定どおり、チームに所属していれば `/home` へ進む（招待ページには戻さない）。招待リンクの期限は既定で7日のため、期限切れの画面にも出さないと「招待リンクからもログインできる」という案内が成り立たない。
4. **招待ページ内でログインしたときは、所属状況の判定を通して `/home` へ進める**。メール/パスワードは、成功後に招待ページを読み直す。LINE は `/login?redirect=/invite/[code]` を経由し、LIFF がログイン済みなら招待ページへ戻って判定される。LINE の認証画面を経由すると `redirect` は失われるが、在籍メンバーならサーバーの判定で `/home` に着く。
5. **承認不要のチームでも、参加後は参加完了画面を挟む**。「ホームへ進む」で `/home` へ移動する。承認が必要なチームでは承認待ち画面を使う。どちらにも「次回からのログイン方法」（`NextLoginGuide`）を出す。案内する内容は次のとおり。
   - アプリの URL（`window.location.origin`）
   - ホーム画面への追加またはブックマークの推奨
   - 招待リンクからもログインできること
   - アプリの URL を `NEXT_PUBLIC_APP_URL` ではなく現在のオリジンにするのは、ログイン状態（Cookie・localStorage）がオリジンごとに保存されるため。承認待ちでは、承認前にアプリの URL を開いてもチームの機能は使えないため「承認後は」と案内し、招待リンクからは承認待ち画面を確認できることを添える。

### 結果

- **メリット**:
  - 招待リンクしか知らない保護者も、そのリンクからログインしてホームへ進める。
  - 承認待ちの人が参加フォームを再送して 500 になる経路がなくなる。
  - 判定条件が承認・拒否 API と承認待ち一覧（`left_at IS NULL`）と一致する。
- **デメリット**:
  - 承認不要のチームでは、参加からホームまでのタップが1回増える（要件定義書 F-AUTH-004 の手順6を更新）。
  - 在籍メンバーは招待ページの読み込み後に `/home` へ移るため、遷移が1回多い。
- **代替案**:
  - 参加後は従来どおりすぐ `/home` へ移り、案内をホームに一度だけ出す。ホーム側に表示済みの管理が必要になり、変更範囲が広がる。
  - 未ログインの案内のボタンを `/login?redirect=/home` にする。`redirect` なしでもサーバーの判定で `/home` に着くため、付けなかった。

### 既知の課題（本 ADR のスコープ外）

- 新規ユーザー（`team_members` が0行）が招待ページから LINE でログインすると、招待ページに戻らず `/onboarding`（チーム作成）へ移動する。`login/page.tsx` の `resolveLoginDestination` がサーバーの `/onboarding` を `redirect` より優先することと、LINE の認証画面を経由すると `redirect` が失われることが原因。
- 承認待ちの人が LINE の認証画面を経由してログインした場合も、`/home` から `/onboarding` へ移動する。
- 退団済みの人が同じチームの招待リンクから参加し直すと、`/api/teams/join` の INSERT が UNIQUE(team_id, user_id) に反して 500 になる。`left_at` のトリガは「退団済み → 承認待ち」へ戻すことを禁止しているため、再参加は設計が必要。

> **2026-09-26 の注記**: 上の1件目・2件目は、招待ページから LINE でログインした場合について ADR-0065 で解消した（戻り先を Cookie で引き継ぎ、`/onboarding` より招待ページを優先する）。`redirect` なしで `/login` を開いた承認待ちの人は、引き続き `/home` から `/onboarding` へ移動する。3件目（退団済みの再参加）は未解消。

> **2026-09-26 の注記（2）**: `redirect` なしで `/login` を開いた承認待ちの人が `/home` から `/onboarding` へ移動する件は、ADR-0066 で解消した（ログイン API が承認待ちの人に承認待ち画面 `/pending` を返し、`(main)` レイアウトのガードと `/onboarding` も承認待ちの人を `/pending` へ送る）。

> **2026-09-26 の注記（3）**: 3件目（退団済みの人が同じチームの招待リンクから参加し直すと 500）は、ADR-0067 で解消した（`/api/teams/join` が退団済みの行を DB 関数 `rejoin_team_member` で再利用し、`left_at` 正規化トリガに service_role の枝を追加した。`20260926000001`）。

### 関連

- ADR-0032（承認待ち・拒否の範囲と `left_at` による区別）

---

## ADR-0065: ログイン後の戻り先は、LINE の認証画面へ移る直前に短命の Cookie に保存して引き継ぐ（OAuth の `state` は使わない）。サーバーの `/onboarding` より戻り先を優先するのは招待ページだけにする

- **ステータス**: Accepted
- **日付**: 2026-09-26

### コンテキスト

ADR-0064 の既知の課題のとおり、新規ユーザー（`team_members` が0行）が招待ページから LINE でログインすると、招待ページに戻らず `/onboarding`（チーム作成）へ移動していた。招待ページは LINE ログインで `/login?redirect=/invite/{code}` を開くが、戻り先は次の箇所で失われていた。

- ログイン画面（`src/app/(auth)/login/page.tsx`）と `loginWithLine`（`src/lib/line/liff.ts`）は、`liff.login({ redirectUri: origin + "/login" })` を呼んでおり、`?redirect=` を含めていなかった。
- LIFF エンドポイントの URL がルートに設定されている場合、Middleware は LIFF のコールバックのパラメータ（`code` / `state` / `liffClientId` / `liffRedirectUri`）だけを `/login` へ転送し、`?redirect=` は含まれない。
- ログイン画面の `resolveLoginDestination` は、サーバーが `/onboarding` を返すと `?redirect=` より優先していた。

`/api/auth/line` と `/api/auth/email` は、`team_members` の行が1つでもあれば `/home`、無ければ `/onboarding` を返す。承認待ちの人は `/home` を受け取り、`(main)` のレイアウトで `/onboarding` へ移される。ログイン画面の `?redirect=` の検証は `/` と `//` の判定だけで、新規登録画面（`src/app/(auth)/register/page.tsx`）は検証していなかった。

### 決定

1. **戻り先の検証と遷移先の決定を純粋関数にして `src/lib/utils/safe-redirect.ts` に置く**。URL クエリ由来・Cookie 由来のどちらの戻り先も、必ず `getSafeRedirectPath` を通す。
   - `getSafeRedirectPath` が受け付けるのはサイト内の相対パスだけ。条件は、`/` で始まり `//` で始まらないこと、バックスラッシュを含まないこと（`/\evil.com` はブラウザで `//evil.com` と解釈される）、制御文字を含まないこと（URL パーサはタブ・改行を取り除くため `/\t/evil.com` が `//evil.com` になる）、2048 文字以下であること。最後に URL として解決し、オリジンが変わらないことを確かめる。
   - 新規登録画面の `?redirect=` にも同じ検証を使う。
2. **LINE の認証画面へ移る直前に、`?redirect=` を Cookie `login_return_path` に保存する**（`src/lib/utils/login-return-path.ts`）。
   - 属性は `Max-Age=600`（10 分）、`Path=/`、`SameSite=Lax`。HTTPS では `Secure` を付ける（ローカルの http では付けると保存されないため付けない）。
   - `?redirect=` が無いか不正なときは、前回の値が残らないよう Cookie を消す。
   - ログイン画面に戻ったら、`?redirect=` を優先し、無ければ Cookie の値を使う。
   - ログインの成功・失敗、LIFF の初期化失敗のいずれでも、終わったら Cookie を消す。
   - `loginWithLine` は、LINE の認証画面へ移動中であることを `LoginResult.isRedirectingToLine` で返す。ログイン画面はこのとき失敗として扱わず、エラー表示も Cookie の削除もしない。
3. **サーバーの遷移先ごとに、戻り先を優先するかの規則を `SERVER_DESTINATION_RULES` に置く**。
   - `/onboarding`: 戻り先が招待ページ（`/invite/{code}`）のときだけ戻り先へ進む。それ以外の戻り先はチームへの所属が前提の画面なので、従来どおり `/onboarding` へ進む。
   - 規則のない遷移先（`/home`）: 戻り先があれば戻り先へ進む（従来どおり）。
   - サーバーの遷移先が増えたら（例: 承認待ち画面）、この表に規則を足す。

> **2026-09-26 の注記**: ADR-0066 で承認待ち画面 `/pending` の規則を追加した（戻り先が招待ページなら招待ページ、それ以外は `/pending`）。

### 結果

- **メリット**:
  - 新規ユーザーは、LINE の認証画面を経由しても招待ページへ戻り、参加フォームに進める。
  - 承認待ちの人も、招待ページから LINE でログインすると承認待ち画面に戻る（以前は `/home` から `/onboarding` へ移動していた）。
  - 招待ページ以外の画面から LINE の認証画面を経由した場合も、ログイン前にいた画面へ戻る。
  - 戻り先の検証が1か所にまとまり、ログイン画面と新規登録画面で同じ条件になる。
- **デメリット**:
  - ログインを始めたブラウザと、LINE の認証画面から戻るブラウザが異なる場合（例: 外部ブラウザで始めて LINE アプリ内のブラウザで戻る）、Cookie は引き継がれず、従来どおりサーバーの遷移先へ進む。
  - Cookie を使った後に消すため、ログイン画面を読み直すと戻り先は失われる（10 分以内に別のログインを始めた場合に古い値を使わないための動作）。
  - 戻り先を優先する規則をサーバーの遷移先ごとに持つため、ログイン API の遷移先を増やすときはこの表の更新が必要。
- **代替案**:
  - **`liff.login` の `redirectUri` に `?redirect=` を含める**。LINE の認証画面から戻るときのクエリの扱いは LIFF SDK の内部処理（`liff.state` 等）と Middleware の転送に左右され、戻り先が確実に残る保証がない。`redirectUri` は LIFF アプリのエンドポイント URL の配下である必要もあるため、URL を変えずに済む方法を採った。
  - **OAuth の `state` パラメータに戻り先を入れる**。`liff.login` の引数は `redirectUri` だけで、`state` は LIFF SDK が自前で生成・検証している（CSRF 対策）。アプリから値を載せる手段がなく、中身を書き換えると LIFF の検証を壊すおそれがあるため採らなかった。
  - **`sessionStorage` に保存する**。タブごとに分かれるため、LINE の認証画面から別のタブで戻ると値が無い。有効期限も付けられず、ログインを中断すると値が残り続ける。Cookie は同じブラウザのタブ間で共有され、`Max-Age` で自動的に消える。
  - **サーバーの `/onboarding` を常に戻り先より後にする**。チームに所属していないユーザーが、所属が前提の画面（`/events` 等）へ戻されてしまうため、招待ページに限った。

### 関連

- ADR-0064（招待ページの所属状況による振り分け。本 ADR はその既知の課題のうち、新規ユーザーと承認待ちの LINE ログイン後の遷移先を解消する）
- ADR-0027（LINE 認証のセッション確立方式）

---

## ADR-0066: 承認待ちの人のログイン後の行き先として承認待ち画面 `/pending` を新設し、振り分けはログイン API・`(main)` レイアウトのガード・`/onboarding` で行う（Middleware では所属を判定しない）

- **ステータス**: Accepted
- **日付**: 2026-09-26

### コンテキスト

ADR-0064 の注記（2026-09-26）のとおり、参加申請の承認待ち（`team_members.is_active = false` かつ `left_at IS NULL`）の人が `redirect` なしで `/login` を開くと、ログイン後に `/home` を経由して `/onboarding`（チーム作成）へ移動していた。招待ページの「すでにメンバーの方はこちらからログイン」も `redirect` なしで `/login` を開くため、承認待ちの保護者がこの案内からログインするとチーム作成の画面に着く。原因は次の3か所だった。

- ログイン API（`/api/auth/line`・`/api/auth/email`）は、`team_members` の行が1つでもあれば（承認待ち・退団済みでも）`/home` を返していた。
- `(main)` レイアウトのガード（`useTeamMembershipGuard`）は、`useCurrentTeam` が在籍中のチームしか返さないため、承認待ちの人も「チームなし」として `/onboarding` へ移していた。
- `/onboarding` は在籍中の行だけを確認し、承認待ちの人にもチーム作成フォームを出していた。チーム作成 API（`/api/teams/create`）は所属を確認しないため、承認待ちの人がそのままチームを作成できた。

承認待ちの表示は招待ページ（`/invite/[code]`）の中にしかなく、招待コードの無い経路からは出せなかった。

RLS（本番で確認）: `team_members` の SELECT は `team_members_select_own`（`user_id = auth.uid()`）と `team_members_select_same_team`（`get_my_team_ids()`、在籍中のみ）の2本で、本人の行は在籍状態にかかわらず読める。`teams` の SELECT は `teams_select_by_invite_code` と `teams_select_member`（在籍条件なし）で、承認待ちの人も申請先チームの `name` を読める。

### 決定

1. **承認待ち画面を `/pending`（`src/app/(auth)/pending/page.tsx`）として新設する**。在籍中のチームがなく、承認待ちの行がある人のログイン後の行き先にする。
   - 表示内容は、申請中のチーム名、承認を待つ旨、次回からのログイン方法の案内、「承認状況を確認する」ボタン、「ログアウト」ボタン。
   - 表示の部品は招待ページの承認待ち画面と共通にする（`PendingApprovalNotice`、`src/components/features/auth/pending-approval-notice.tsx`）。
   - 表示のたびに本人の `team_members` 全行を取得し直し、承認待ちでなければ移動する（在籍中 → `/home`、それ以外 → `/onboarding`）。承認・拒否・退団のあとに開いても、古い状態の画面が出ない。
2. **遷移先の判定を純粋関数 `resolveMembershipDestination`（`src/lib/utils/invite-membership.ts`）に集める**。判定の順は「在籍中のチームが1つでもあれば `/home`」→「承認待ちの行があれば `/pending`」→「それ以外（退団済みの行だけの人を含む）は `/onboarding`」。ログイン API（`getLoginDestination`、`src/lib/supabase/login-destination.ts`）、`(main)` レイアウトのガード、`/onboarding`、`/pending` の4か所で同じ関数を使う。承認待ちの条件は ADR-0064 の招待ページの判定（`isPendingMembership`）と共通にする。
3. **ログイン画面の遷移先の規則（`SERVER_DESTINATION_RULES`、ADR-0065）に `/pending` を足す**。戻り先が招待ページなら招待ページへ戻す（そのチームの承認待ちなら招待ページでも承認待ちの表示が出て、別チームへの招待なら参加フォームが出る）。それ以外の戻り先はチーム所属が前提の画面で、開いても `/pending` へ送り直されるだけなので、`/pending` へ直接進める。
4. **Middleware では所属を判定しない**。`/pending` は `/onboarding` と同じく Middleware の認証不要パスに加え、セッションの確認（復元の最大3回の再試行を含む）はページで行う。理由は次のとおり。
   - Middleware はすべてのページ遷移で動くため、所属の判定を入れると遷移のたびに `team_members` への問い合わせが増える。
   - Middleware が見ているのは認証 Cookie の有無だけで、セッションの検証やトークンの更新はしていない。クライアントのセッション（Supabase JS）と Cookie がずれることがあり（リロード直後・バックグラウンドからの復帰直後など）、Middleware で判定すると、Cookie だけ切れた人をページ側の復元の前に `/login` へ送ってしまう。
   - 在籍中のチームの判定は、すでに `(main)` レイアウトのガード（クライアント）が `useCurrentTeam` で行っている。承認待ちの判定を同じ場所に置けば、判定の経路が1つで済む。
5. **所属の取得に失敗したときは、画面ごとに次のように分ける**。どの経路でも、在籍メンバーをチーム作成へ送らないこと、所属が分からないままチーム作成フォームを出さないことを優先する。
   - ログイン API: `/home` を返す。`(main)` レイアウトのガードがクライアント側で所属を取得し直して振り分けるため、在籍メンバーはそのままホームを使え、承認待ちの人は `/pending` へ送られる。`/onboarding` を返すと、取得に一時的に失敗しただけの在籍メンバーをチーム作成へ送ってしまう。
   - `(main)` レイアウトのガード（在籍中のチームが無いと分かった後の再取得）: `/onboarding` へ移す。`/onboarding` でも同じ判定をして振り分け直す。`/home` へ送り返すとガードに戻ってきて繰り返すため。在籍中の行があるのに `useCurrentTeam` が空を返した場合（直後に承認された等）も、同じ理由で `/onboarding` へ移し、そこから `/home` へ送り直す。
   - `/onboarding`: チーム作成フォームを出さず、再試行つきのエラーを出す。チーム作成 API が所属を確認しないため、フォームを出すと在籍中・承認待ちの人がチームを作成できてしまう。確認が済むまではローディングを表示する。
   - `/pending`: 再試行つきのエラーを出す。チーム名の取得だけに失敗したときは、チーム名の行を出さずに承認待ちの表示を続ける。

### 結果

- **メリット**:
  - 承認待ちの人は、ログインの入口（`redirect` なしの `/login`、招待ページの案内、アプリの URL・ブックマーク）によらず承認待ち画面に着き、チーム作成の画面に迷い込まない。
  - 承認されたかどうかを、招待リンクを開き直さずに `/pending` の「承認状況を確認する」で確かめられる。
  - 退団済みの行だけの人は、`/home` を経由せず直接 `/onboarding` に進む。
  - 遷移先の判定が1つの純粋関数にまとまり、ログイン API とクライアントの判定が食い違わない。
- **デメリット**:
  - ログイン API が返す遷移先が3通りになり、`SERVER_DESTINATION_RULES` の規則も1つ増えた（ADR-0065 のデメリットのとおり、遷移先を増やすたびに規則の更新が必要）。
  - 承認待ちの人がアプリの URL から `/home` 等を開くと、`(main)` レイアウトの読み込みと所属の再取得を経てから `/pending` へ移るため、遷移が1回多い。
  - 承認されても `/pending` は自動では更新されない（ボタンで確認するか、開き直す）。
- **代替案**:
  - **Middleware で所属を判定して振り分ける**。上の決定4の理由（遷移のたびの問い合わせ、Cookie とクライアントのセッションのずれ、判定経路の重複）で採らなかった。
  - **`(main)` レイアウトの中（`/home` 等）に承認待ちの表示を出す**。レイアウトはナビゲーション・未読数などチームへの在籍を前提にした処理を持ち、承認待ちの人向けに個別に止める必要がある。在籍中のチームを前提にしない `(auth)` 側の独立した画面にした。
  - **承認待ちの人を招待ページへ送る**。ログイン API からは招待コードが分からず（招待コードは再生成で変わる）、送り先を決められない。
  - **承認待ちの人に対してログイン API が `/home` を返し続け、クライアントだけで振り分ける**。ログイン直後に `(main)` レイアウトを一度読み込むことになり、遷移が増える。サーバーで判定できる情報はサーバーで判定し、クライアントの判定は取得失敗時と直接アクセス時の補いとした。

### 関連

- ADR-0064（招待ページの所属状況による振り分け。本 ADR は注記〔2026-09-26〕の既知の課題を解消する）
- ADR-0065（ログイン後の戻り先と `SERVER_DESTINATION_RULES`。本 ADR で `/pending` の規則を追加した）
- ADR-0032（承認待ち・拒否の範囲と `left_at` による区別）

---

## ADR-0067: 退団済みメンバーの再参加は `team_members` の既存行を再利用し、解除前の退団日時を `previous_left_at` に残す。`left_at` 正規化トリガは service_role に限り非在籍行どうしの遷移を許す

- **ステータス**: Accepted
- **日付**: 2026-09-26

### コンテキスト

ADR-0064 の既知の課題のとおり、退団済みの人が同じチームの招待リンクから参加し直すと 500 になっていた。原因は次の2つだった。

- `team_members` には UNIQUE(team_id, user_id) があり（本番で確認）、退会（`/api/teams/leave`・メンバー管理の退団）は行を消さず `is_active = false`・`left_at` 設定の論理削除にしている。`/api/teams/join` は常に INSERT していたため、一意制約違反（23505）で失敗していた。
- ADR-0032 の `left_at` 正規化トリガ（`team_members_normalize_left_at`）は、偽装防止のため「退団済み → 承認待ち」（`is_active = false` のまま `left_at` を NULL に戻す）を禁止している。そのため承認制チーム（`require_approval`）では、既存行を承認待ちに戻す手段がなかった。

承認 API・拒否 API は `team_members.created_at` を「申請日時」とみなし、それ以降に作成された未承認の選手だけを有効化・削除する（ADR-0032）。再参加でも、この前提を崩さない必要がある。

本番（2026-09-26 確認）では退団済みメンバー・承認待ちメンバーはどちらも0件で、トリガ関数はリポジトリの旧定義（`20260830000002`）と同じ。`user_children.created_at` は NOT NULL で存在する。

### 決定

1. **新しい行は作らず、退団済みの行を再利用する**。条件付き UPDATE を DB 関数 `rejoin_team_member(p_team_id, p_user_id, p_is_active)`（SECURITY INVOKER、実行は `service_role` のみ）にまとめ、`/api/teams/join` から呼ぶ。
   - 対象は退団済み（`is_active = false` かつ `left_at IS NOT NULL`）の行だけ。同時実行や状態の変化（別リクエストが先に再参加した等）では0行になり、API は 409 を返す。
   - `is_active` は `require_approval` で決める（承認不要なら在籍中、承認が必要なら承認待ち）。
   - 招待先チームへの参加を申請中（承認待ち）の人は 409 にする（二重申請を受け付けない）。
2. **以前の在籍時の権限と役職由来の情報はリセットし、新規参加と同じ状態にする**。`permission_group = 'parent'`、`is_admin = false`、`display_title` / `experience` / `motivation` を NULL にする。以前の監督・サイト管理者が退団後に招待リンクから戻っただけで、承認なしに元の権限を取り戻さないようにするため。権限が必要なら、再参加後にメンバー管理画面で付け直す。
3. **`joined_at` と `created_at` を DB の `now()` に更新する**。
   - 承認・拒否 API は `created_at` を申請日時として使う。初回入会時のままだと、退団中に非在籍になった子（選手）まで承認で再有効化されたり、拒否で物理削除の候補になったりする。
   - アプリサーバーの時刻を使うと DB の時刻とのずれで、直後に INSERT される選手・紐づけの `created_at` を上回ることがあり、この申請で作った選手が「申請日時以降」の条件から外れうる。そのため DB 側の `now()` で設定する。
   - `created_at` は「行の作成日時」の意味から「現在の申請（参加）日時」の意味に変わる。初回の入会日時は保持しない（退団の記録は下の `previous_left_at` と `left_at` で残す）。
4. **解除前の退団日時を `previous_left_at` 列に残し、再参加の申請の拒否では退団済みの状態に戻す**。
   - 拒否 API は、`previous_left_at` がある承認待ちの行（= 再参加の申請）を物理削除せず、`left_at` をその値に書き戻して `previous_left_at` を NULL にする。新規の申請（`previous_left_at` が NULL）は従来どおり物理削除する。
   - claim の条件に `previous_left_at` の値を含め、取得後に状態が変わった行は対象にしない。
   - 拒否で整理する `user_children` は、`created_at` が申請日時以降の行に限定する。再参加では退団前からの紐づけ（在籍中のきょうだい等）が残っており、`/api/teams/join` の upsert は既存の紐づけの `created_at` を変えないため、申請前からの紐づけには触れない（reviewer #1 の W1: 拒否で申請前からの紐づけと退団の記録が消えていた）。
   - `previous_left_at` は承認待ちの行でのみ意味を持つ。承認後・再退団後の値は参照せず、次の再参加で上書きする。
5. **再参加の途中で失敗したときは、行を削除せず再参加前の値に書き戻す**。再参加前に取得した値（`TeamMemberRejoinSnapshot`）を書き戻し、`previous_left_at` を NULL にする。対象は `created_at` が今回の再参加で設定した値のままの行に限り、別リクエストで再参加し直された行は上書きしない。
6. **トリガの緩和は「`current_user = 'service_role'` による、非在籍の行どうしの遷移」に限る**。この枝では `left_at` を明示的に解除・設定でき、設定する値は未来時刻にしない。
   - 在籍中は常に NULL、在籍中 → 退団の遷移で自動設定する動作は変えない。
   - `authenticated`（管理職のクライアント直接更新）には従来どおり ADR-0032 の (c)「退団済み → 承認待ちへは戻せない」(d)「承認待ちの行に `left_at` を付けない」が掛かる。「在籍者を承認待ちに偽装して拒否 API の物理削除を向ける」経路は開かない。
   - service_role はもともと RLS を通らず行の削除もできる信頼済みのサーバー経路のため、権限の拡大にはならない。PostgREST は JWT の role で SET ROLE するため、SECURITY INVOKER のトリガ関数・`rejoin_team_member` の中の `current_user` は `service_role` になる。
7. **`/api/teams/join` が返す `playerIds` は、この申請で紐づけた選手だけにする**。再参加では退団前の紐づけが `user_children` に残るため、全件を返すと参加フォームの「新規選手 ↔ 写真」の対応がずれる。

### 結果

- **メリット**:
  - 退団済みの人が同じチームの招待リンクから参加し直せる（承認不要のチームは即時、承認制のチームは承認待ちとして承認待ち一覧・`/pending` に載る）。
  - 行を作り直さないため、UNIQUE(team_id, user_id) と退会の論理削除の設計、本人の行を1行と想定している所属の判定（招待ページ・ログイン API・`get_my_team_ids()` など）をそのまま保てる。
  - 再参加の申請を拒否しても、退団の記録（`left_at`）と申請前からの紐づけが残る。
  - トリガの (c)(d) の偽装防止は、クライアント直接更新に対して従来どおり効く。
- **デメリット**:
  - `created_at` が初回の入会日時を表さなくなる（初回の入会日時は失われる）。
  - `previous_left_at` は承認待ちの行でしか意味を持たない列で、承認後・再退団後も古い値が残る。読むときは「承認待ちの行か」を併せて見る必要がある。
  - トリガに `current_user` による分岐が入り、書き込み経路（service_role か authenticated か）で動作が変わる。
  - 退団前からの `user_children` の紐づけは再参加後も残るため、再参加が承認される（承認不要のチームでは参加した時点）と、以前紐づけていた選手の情報を再び閲覧できる。退団・退会時の紐づけの自動失効は従来からの残課題（ADR-0030）。
  - 退団前に紐づけていた選手のうち退団済み（`players.is_active = false`）の選手は、承認しても有効化されない（承認 API は申請日時以降に作成された選手だけを有効化する）。
- **代替案**:
  - **退団済みの行を削除してから INSERT し直す**。退団の記録が消え、拒否で退団済みに戻すこともできない。
  - **UNIQUE(team_id, user_id) を外すか、在籍中・承認待ちの行だけの部分 UNIQUE にして新しい行を INSERT する**。同じ人の行が複数になり、本人の行を1行と想定しているクエリ（招待ページ・ログイン API の所属判定、`get_my_team_ids()` など）の見直しが必要になる。
  - **`previous_left_at` を持たず、再参加の申請の拒否でも行を物理削除する**。退団の記録が消え、申請前からの紐づけの扱いも決められない（reviewer #1 の W1）。
  - **再参加の申請であることを別の列（フラグ）や別テーブル（申請履歴）で持つ**。拒否で書き戻す退団日時も別に必要になり、列・テーブルが増える。`previous_left_at` 1列で「再参加の申請か」の判定と書き戻す値の両方をまかなえる。
  - **`created_at` を変えず、再参加日時を別の列に持って承認・拒否 API の基準をその列に変える**。承認・拒否 API と新規参加の経路の両方を変える必要があり、変更範囲が広がる。
  - **トリガを外すか、`authenticated` にも退団済み → 承認待ちを許す**。ADR-0032 の偽装防止（在籍者を承認待ちに見せかけて拒否 API の物理削除を向ける）が崩れる。
  - **トリガを一時的に無効化する（`ALTER TABLE ... DISABLE TRIGGER`）**。テーブルの所有者権限が必要で、無効化中はほかの更新にも不変条件が掛からない。

### 関連

- ADR-0064（招待ページの所属状況による振り分け。本 ADR は既知の課題「退団済みの人の再参加は 500」を解消する）
- ADR-0032（`left_at` による承認待ちと退団済みの区別、正規化トリガ、承認・拒否の範囲。本 ADR でトリガに service_role の枝を追加した）
- ADR-0066（承認待ち画面 `/pending`。承認待ちとして再参加した人のログイン後の行き先）
- ADR-0030（退団・退会時の `user_children` の自動失効は残課題）

> **2026-09-28 の注記（チーム管理者の個別付与は再参加で引き継がない）**: 決定2 の「以前の在籍時の権限をリセットする」を、ADR-0069 で追加した `team_members.is_admin_manual`（チーム管理者の個別付与フラグ）にも適用した（ユーザー決定: 以前の管理者権限は引き継がない。`supabase/migrations/20260928000002_rejoin_reset_admin_manual.sql`）。
>
> - **問題**: `20260928000001` は退団済みの行の `is_admin_manual` を保持し「再入団時に復帰」する方針で、`is_admin` は BEFORE トリガ `sync_is_admin_team_members` が `is_active AND (役員 OR is_admin_manual)` に自動計算する。`rejoin_team_member` は `is_admin = false` を書いていたが、退団済みの行は既に `is_admin = false` のため、トリガの互換の読み替え（`is_admin_manual` を触らずに `is_admin` が変わった場合だけ `is_admin_manual` に反映）が働かず、`is_admin_manual = true` が残った。その結果、以前個別付与を受けていた人は、承認不要のチームでは再参加した時点で、承認制のチームでは承認された時点で、チーム管理者に戻っていた（ローカル PG16 で再現）。
> - **決定**: 再参加の経路では `20260928000001` の「`is_admin_manual` は保持し、再入団時に復帰」を採らない。`rejoin_team_member` を CREATE OR REPLACE し、SET に `is_admin_manual = false` を追加した（それ以外は `20260926000001` と同じ。`is_admin = false` も残し、最終値はトリガが再計算する）。再参加は招待リンクからの本人の操作であり、現在のチーム管理者の判断を経ずに管理者権限（メンバー管理・チーム設定・会計など）が戻ると権限昇格になるため。ロール（`parent` に戻す）と同じく新規参加と同じ状態から始め、必要なら現在のチーム管理者がメンバー管理画面の「管理者設定」で付け直す。
> - **決定5（途中失敗時の巻き戻し）の変更**: `/api/teams/join` の `restoreRetiredMembership` は `is_admin` を書かず、再参加前に取得した `is_admin_manual` を明示的に書き戻す。`is_admin` を直接書くとトリガの互換の読み替えで `is_admin_manual` が上書きされるため。`TeamMemberRejoinSnapshot`（`src/types/index.ts`）は `is_admin` を外して `is_admin_manual` を持つ。
> - **既存データ**: 退団済みの行の `is_admin_manual` を false にする UPDATE は入れていない。退団済みの行は `is_active = false` のため `is_admin` は常に false で、アプリ上で在籍に戻る経路は `rejoin_team_member` だけであり、同関数が `is_admin_manual` を false にするため。クライアントの直接 UPDATE で退団済みの行を在籍に戻せるのは `team_members_update_site_admin` を持つチーム管理者だけで、その人は個別付与自体を行えるため権限昇格にはならない（`team_members_update_admin_vp` の枝は WITH CHECK の `is_admin = false` により、トリガで `is_admin` が true に再計算される更新を拒否する）。本番の退団済みメンバーは0件（2026-09-28 確認）。
> - **代替案**: 再参加でも個別付与を復帰させる（`20260928000001` の当初の方針）。退団前にチーム管理者だった人が、招待リンクから戻るだけで承認なしに管理者権限を取り戻すため採らなかった。

---

## ADR-0068: メンバー管理の「メンバー一覧」は読みの列を追加せず表示名だけで並べ、並べ替えは画面側で行う。ローマ字の名前はかな・漢字の後、先頭の記号は無視する

- **ステータス**: Accepted
- **日付**: 2026-09-28

### コンテキスト

メンバー管理画面（`src/app/(main)/settings/members/page.tsx`）の「メンバー一覧」は、`getTeamMembers` の取得順（`team_members.created_at` の昇順 = 参加順）のまま表示しており、人数が増えると目的のメンバーを探しにくかった。

- 名前順に並べたいが、`users` には読み（ふりがな）の列がなく、表示名（`users.display_name`）しかない。表示名は本人が自由に付けるため、漢字・かな・ローマ字・記号（例: 「⭐︎NOZO⭐︎」）が混在する。
- `getTeamMembers`（`src/lib/supabase/queries/members.ts`）は会計画面（請求作成・入金状況）でも使っている。

### 決定

1. **読みの列は追加せず、表示名の文字列だけで並べる**（ユーザーの判断）。DB 変更と、全員に読みを入力してもらう運用を避ける。
2. **並べ替えは画面側で行う**。`members` は取得順（`created_at` 順）のまま保持し、`useMemo` で並べ替えた `sortedMembers` で一覧を描画する。`getTeamMembers` の `order` は変えず、会計画面の並びに影響させない。承認待ち一覧・保護者の表示・保護者を選ぶ候補の並びも変えない。
3. **比較関数 `compareMemberDisplayName`（`src/lib/utils/member-sort.ts`）の並び順**:
   - 先頭の文字（先頭の記号を除いた後）がひらがな・カタカナ・漢字の名前を先に置き、`Intl.Collator("ja")` で比較する。
   - それ以外（ローマ字・数字など）の名前はその後に置き、大文字小文字を区別しないアルファベット順（`Intl.Collator("en", { sensitivity: "accent", numeric: true })`）で比較する。日本語の照合順ではローマ字がかなより前に来るが、日本語名を探す場面が中心のため後ろに回した。
   - 表示名が空・空白だけ・null の人（画面では「不明」）は最後に置く。
   - 先頭の記号・句読点・空白・異体字セレクタ・制御文字は、グループの判定と比較の両方で無視する（「⭐︎NOZO⭐︎」は N の位置）。飾りの記号で一覧の先頭や末尾に寄らないようにするため。記号だけの名前は、記号を除くと空になるため元の文字列で比較する。
   - 比較結果が同じなら 0 を返し、安定ソートで元の順序（参加順）を保つ。
   - `Intl.Collator` はモジュールで1回だけ生成する。

### 結果

- **メリット**:
  - DB 変更なしで、かな書きの名前は五十音順、ローマ字の名前はアルファベット順に並ぶ。
  - 取得処理を変えないため、会計画面など他の画面の並びに影響しない。
- **デメリット（既知の制約）**:
  - 漢字の名前は読みの順（五十音順）にならず、ICU の日本語照合順（おおむね先頭の字の音読みに近い順）になる。かな書きの名前と漢字の名前も読みの順には混ざらない。
  - 並べ替えはブラウザの ICU の実装に依存するため、ブラウザによって漢字の順がわずかに異なる可能性がある。
- **代替案**:
  - **`users` に読みの列を追加して読み順に並べる**。DB 変更・入力画面の追加と、既存メンバー全員の読みの入力が必要になるため見送った。
  - **`getTeamMembers` の `order` を `display_name` にする**。会計画面の並びも変わるうえ、並びが DB の照合順序（collation）に依存し、ローマ字の位置や先頭の記号の扱いを制御できない。
  - **ローマ字の名前も `Intl.Collator("ja")` でまとめて比較する**。ローマ字の名前が一覧の先頭に来る。

### 関連

- ADR-0031（`team_members` の同チーム閲覧 RLS。メンバー一覧の取得）

---

## ADR-0069: `team_members.is_admin` を「チーム管理者」と位置づけ、役員（監督・会長・副会長）には DB トリガで自動付与し、役員以外は個別付与フラグ `is_admin_manual` で付与する。最後のチーム管理者を外す更新は DB トリガで拒否し、その文言を画面に出す

- **ステータス**: Accepted
- **日付**: 2026-09-28

### コンテキスト

- `team_members.is_admin` は画面上「⚙サイト管理者」と表示していたが、実際の権限の範囲はチーム単位（そのチームの全機能にアクセスできる管理者フラグ）だった。全チームを横断する「サイト管理者」は別に新設する予定があり、名称が衝突する。
- 役員（監督・会長・副会長）はチーム運営の責任者だが、`is_admin` はチーム作成者にしか自動で付かず、役員になった人に毎回手作業で付与する必要があった。
- 既存の RLS・API・UI はすべて `is_admin` を参照しているため、判定の条件を変えずに付与の仕組みだけを変えたい。
- 最後の1人の `is_admin` を外す操作は、クライアントの事前チェック（`countAdmins`）と退会 API の事前チェックでしか防いでおらず、役割変更（役員を役員以外にする）には事前チェックがなかった。

### 決定

1. **名称を「チーム管理者」に統一する**。画面の表示（メンバー管理・メンバー一覧・スタッフ詳細のバッジ「⚙チーム管理者」、マイページ、PC ヘッダーの「・チーム管理者」、バッジ管理、退会 API のエラー文言、承認・拒否時の案内、オンボーディングの説明文）と、`is_admin` を指すコード中のコメントを「チーム管理者（is_admin）」にする。バグ報告・ショップの画面文言の「サイト管理者」は、将来新設する全チーム横断のサイト管理者を指す可能性があるため据え置く。
2. **役員は自動付与、役員以外は個別付与にする**（`supabase/migrations/20260928000001_team_admin_auto_grant.sql`）。
   - 個別付与フラグ `team_members.is_admin_manual`（BOOLEAN NOT NULL DEFAULT false）を追加する。
   - 役員の判定は DB 関数 `public.is_officer_role(text)`（`director` / `president` / `vice_president`）と、アプリの `OFFICER_ROLES` / `isOfficerRole`（`src/lib/utils/roles.ts`）で一致させる。
   - メンバー管理画面では、役員の行に「管理者（役員のため自動）」と表示して解除操作を出さない。役員以外の行は「管理者設定 / 管理者解除」で `is_admin_manual` を切り替える（`updateMemberAdminManual`。チーム管理者だけが操作できる）。
3. **`is_admin` は実効フラグとして残し、BEFORE INSERT / UPDATE トリガ `sync_is_admin_team_members`（関数 `team_members_sync_is_admin`）で `is_admin = is_active AND (役員 OR is_admin_manual)` に常に正規化する**。アプリから `is_admin` を直接更新しない。
   - 既存の RLS・API・UI は `is_admin` を参照したままでよく、ポリシーの改修は不要。
   - `is_active` を条件に含めるのは、`20260403000001` 由来のポリシーの多くが実行者の在籍条件を持たないため。承認待ちの役員申請者や退団者に `is_admin` が立つと、それらのポリシー経由でチーム設定等を操作できてしまう。
   - 互換の読み替え: `is_admin = true` で INSERT された役員以外（`/api/teams/create` のチーム作成者）は `is_admin_manual = true` として扱う。UPDATE で `is_admin_manual` を触らずに `is_admin` だけ変えた場合は、その値を `is_admin_manual` に読み替える。これにより作成者が役員以外の役割を選んでもチーム管理者0人のチームは作られない。
   - 権限昇格の防止: 非 is_admin の管理職用ポリシー（`team_members_update_admin_vp`）は WITH CHECK で対象行の `is_admin = false` を要求する。`is_admin_manual` を true にするとトリガで `is_admin` が true に再計算されるため拒否され、個別付与は従来どおりチーム管理者（`team_members_update_site_admin`）だけが行える。
   - 既存データの移行: `is_admin = true` の役員以外は `is_admin_manual = true`、役員は `is_admin_manual = false`（自動付与で `is_admin = true`。移行前 false の役員も管理者になる）、承認待ち・退団済みの行は `is_admin = false`（`is_admin_manual` は保持）。
4. **在籍中のチーム管理者が0人になる UPDATE は AFTER UPDATE トリガ `guard_last_admin_team_members`（関数 `team_members_guard_last_admin`、SECURITY DEFINER）で拒否する**。役割変更・個別解除・退会のどの経路でも効く。エラーは `ERRCODE = 'P0001'`、文言は「チーム管理者は最低1名必要です。先に別のメンバーをチーム管理者に設定してください」。DELETE は対象外（クライアントからの DELETE は service_role API に限定済みで、チーム削除・ユーザー削除の CASCADE を妨げないため）。
   - 件数を実行者の RLS に左右されずに数えるため SECURITY DEFINER にする（自分を退会させた直後は実行者から自チームの行が見えなくなる）。
5. **P0001 の文言を画面に出す**。supabase-js は `throwOnError` なしだとエラーを `Error` のインスタンスではないオブジェクトで返すため、画面の `err instanceof Error ? err.message : …` では固定文言になっていた。`updateMemberRole`・`updateMemberAdminManual`・`deactivateMember`（`src/lib/supabase/queries/members.ts`）は、`error.code === "P0001"` のときだけ `new Error(error.message)` にする（ADR-0056 と同じ方式）。個別解除・退会は従来どおり `countAdmins` の事前チェックで先に分かりやすく通知し、DB トリガは最後の防御にする。

### 結果

- **メリット**:
  - 役員に就けば自動でチーム管理者になり、役員以外にも個別に付与できる。
  - `is_admin` の意味（在籍中のチーム管理者）が DB で常に保たれ、既存の RLS・API・UI を変えずに済む。
  - チーム管理者0人の状態を、役割変更を含むすべての UPDATE 経路で DB が防ぐ。拒否の理由が画面に出る。
- **デメリット（既知の課題）**:
  - `guard_last_admin` は AFTER トリガで件数を数えるだけのため、2人のチーム管理者が同時に互いを外す（または同時に退会する）と、両方の UPDATE が相手の更新前の状態を見て通り、0人になりうる（行ロック・アドバイザリロックは入れていない）。
  - 役員を役員以外の役割に変えると、`is_admin_manual` が false ならチーム管理者の自動付与が黙って外れる（画面で確認や通知は出さない）。
  - 個別付与を受けた人が役員になると `is_admin_manual = true` が残る。役員の間は画面に解除操作が出ないため、後で役員以外に戻してもチーム管理者のままになる。
  - ショップ商品の管理用 RLS（`shop_products` の UPDATE〔`20260502000004`〕、`shop_product_links` の DELETE〔`20260403000002`〕など）は、チームを問わず「いずれかのチームで `is_admin`」を条件にしているため、自動付与により商品を編集できる人が全チームの役員に広がった。全チーム横断のサイト管理者の新設で見直す。
  - バグ報告・ショップの画面文言は「サイト管理者」のまま（判定は `team_members.is_admin`）。
- **代替案**:
  - **`is_admin` 列をやめ、RLS・API・UI の判定をすべて「役員 OR 個別付与」に書き換える**。ポリシーと画面の改修範囲が大きく、書き換え漏れがそのまま権限の不整合になる。
  - **アプリ側（メンバー管理画面・API）で役割変更のたびに `is_admin` を更新する**。書き込み経路ごとに実装が必要で、直接 UPDATE やマイグレーションで不整合が生じうる。
  - **最後のチーム管理者の保護をアプリの事前チェックだけで行う**。役割変更の経路が漏れており、クライアントを経由しない更新も防げない。

### 関連

- ADR-0056（業務エラーを P0001 と日本語メッセージで返して画面に表示する方式）
- ADR-0031（`team_members` の同チーム閲覧 RLS と `countAdmins`）
- ADR-0032（`team_members.left_at` と承認待ち・退団済みの区別）
- ADR-0067（退団済みメンバーの再参加）

> **2026-09-28 の注記（ショップの商品管理権限は ADR-0070 で解消）**: デメリットに挙げた「ショップ商品の管理用 RLS が『いずれかのチームで `is_admin`』を条件にしているため、商品を編集できる人が全チームの役員に広がった」は、ADR-0070 で全チーム横断のサイト管理者（`platform_admins`・`is_site_admin()`）を新設し、ショップ4テーブルの書き込みと `team-assets` の `shop/` 枝をサイト管理者だけにしたことで解消した（`supabase/migrations/20260928000003_site_admin_and_shop.sql`）。バグ報告・商品リクエストの画面文言「サイト管理者」は、ADR-0070 の後も実際にはチーム管理者（`team_members.is_admin`）を指したまま（ADR-0070 の既知の課題）。商品リクエストは ADR-0071（2026-09-28）で宛先をサイト管理者にしたため、その文言は実態と一致した（バグ報告は引き続きチーム管理者宛て）。

---

## ADR-0070: 全チーム横断の「サイト管理者」を `platform_admins` テーブルと DB 関数 `is_site_admin()` で新設し、ショップの商品管理（全チーム共通のデータの書き込み）をサイト管理者だけにする。画面は `useSiteAdmin` で RPC を呼んで同じ関数で判定する

- **ステータス**: Accepted
- **日付**: 2026-09-28

### コンテキスト

- ショップ（`shop_categories` / `shop_products` / `shop_product_images` / `shop_product_links` と `team-assets` の `shop/` パス）は全チーム共通の機能だが、書き込みの RLS は「いずれかのチームで `team_members.is_admin`」を条件にしていた。ADR-0069 で役員（監督・会長・副会長）にチーム管理者を自動付与したため、全チームの役員が全チーム共通の商品を編集できる状態になった。
- 画面側も、「買い物」画面の「商品管理」リンクは `currentMembership?.is_admin`、商品管理画面 `/admin/shop` のガードは `usePermission.canManageShop`（`is_admin` のみ）で判定しており、チーム管理者と全チーム横断の管理者の区別がなかった。
- `shop_products` の SELECT は認証済み全員に非公開の商品も見せていた（一覧の非公開の除外は画面側の `is_active = true` の絞り込みだけ）。

### 決定

1. **サイト管理者をチームに属さないテーブル `platform_admins`（`user_id` PK）で管理する**（`supabase/migrations/20260928000003_site_admin_and_shop.sql`）。登録・削除は SQL Editor からのみ行い、アプリからは書き込めない（書き込みポリシーを作らず、anon / authenticated の書き込み権限も REVOKE）。RLS は本人の行の SELECT のみ。
2. **判定は DB 関数 `public.is_site_admin()`（SECURITY DEFINER・STABLE・`SET search_path = pg_catalog, public`）に一本化する**。EXECUTE は authenticated / service_role のみ（PUBLIC と anon から剥がす）。RLS とアプリの両方がこの関数を使い、UI と DB の条件を一致させる。
3. **ショップ4テーブルの INSERT / UPDATE / DELETE を `is_site_admin()` だけで作り直す**。既存の書き込みポリシーは名前に依存せず `pg_policies` から全削除する（過去のマイグレーションでポリシー名が揃っていないため）。UPDATE は WITH CHECK も同条件。`team-assets` の4ポリシーの `shop/` 枝も `is_site_admin()` に置き換える（`{teamId}/...` 枝は変更しない）。
4. **`shop_products` の SELECT を「`is_active = true` OR `is_site_admin()`」に絞る**。管理画面用の全商品取得（`getAllShopProducts`）はサイト管理者だけが使う。
5. **画面の判定は新しいフック `useSiteAdmin`（`src/hooks/useSiteAdmin.ts`）で行う**。`supabase.rpc("is_site_admin")` をマウント時に1回呼び、判定中は `isLoading = true`、エラー・例外は false（fail-closed）。ログイン・ログアウトは全画面遷移（ページの再読み込み）のため、ユーザーの切り替えを購読して再判定する仕組みは入れない。
   - 「買い物」画面の「商品管理」リンクは `isSiteAdmin` のときだけ表示する。
   - `/admin/shop` は、判定中はリダイレクトもデータ取得もせずローディング表示、判定後にサイト管理者でなければ `/shop` へリダイレクトしてデータを取得しない。サイト管理者の判定にチームへの所属（`currentMembership`・`teamLoading`）は使わない。データ取得は、商品リクエスト（チーム単位）のために所属チームの確定を待ってから行う。
   - `usePermission` から `canManageShop` を削除し、`usePermission` はチーム内の権限判定専用とする。
6. **チームおすすめ（`team_pinned_products`。ピン留め・コメント）はチーム単位の機能のため変更しない**。
7. **名称**: 「サイト管理者」は `platform_admins` の意味に限って使う。`team_members.is_admin` は「チーム管理者」（ADR-0069）。要件定義書の「システム管理者」（F-SHOP-001 / F-SHOP-005 / 5.1）を「サイト管理者」にし、2.1 にサイト管理者を追加、2.2 の「商品管理（登録・編集・削除）」をサイト管理者のみにした。

### 結果

- **メリット**:
  - 全チーム共通の商品を編集できる人が、登録されたサイト管理者だけになる。チームの役員の自動付与（ADR-0069）の影響を受けない。
  - UI と RLS が同じ関数で判定するため、「リンクは見えるのに保存が失敗する」不整合が起きにくい。
  - 非公開の商品が一般ユーザーに API 経由でも見えなくなる。
- **デメリット（既知の課題）**:
  - 商品管理画面の商品リクエストは現在のチーム（`currentTeam`）の分しか取得せず、承認・却下の RLS（`product_requests_update_admin`）もそのチームのチーム管理者限定のため、サイト管理者は他チームのリクエストを見られず、チーム管理者でなければ承認・却下もできない。（**2026-09-28 に ADR-0071 で解消**: 全チーム分を `get_product_requests_for_site_admin()` で取得し、承認・却下の RLS をサイト管理者だけにした。`20260928000004`）
  - 商品リクエストの説明文「サイト管理者に伝えられます」は、上の課題が解消するまで実態と合わない（実際に届くのは各チームのチーム管理者）。（**2026-09-28 に ADR-0071 で解消**: 宛先がサイト管理者になり、文言を変えずに実態と一致した）
  - ピン留めした商品を非公開にすると、一般ユーザーのおすすめ欄に空のカードが出て、詳細ページはエラーになる（決定4 の SELECT 制限による後退。本番ではすでに起こりうる）。（**2026-09-28 第7弾で解消**: RLS は変えず、おすすめ欄・ホームのお知らせでは公開中の商品のピン留めだけを表示し〔サイト管理者も同じ〕、非公開商品の詳細は「商品が見つかりません」を表示するようにした。ピン留めデータは保持）
  - `useSiteAdmin` はセッションの復元に失敗すると false になり、サイト管理者本人でも `/admin/shop` から `/shop` に戻される（fail-closed を優先）。
  - バグ報告の説明文「サイト管理者に報告できます」は、実際にはチーム管理者（`team_members.is_admin`）に届く。
- **代替案**:
  - **`users` に `is_site_admin` 列を追加する**。`users` の UPDATE ポリシーの調整を誤ると本人が自分を昇格できるため、書き込みを持たない別テーブルにした。
  - **画面の判定を `platform_admins` の SELECT（本人の行）で行う**。RLS と別の条件式を画面側に持つことになり、判定がずれうるため、RLS と同じ関数を RPC で呼ぶ形にした。
  - **ショップの書き込みを service_role の API に移す**。既存の画面はクライアントから直接書き込んでおり改修範囲が大きい。RLS の条件の差し替えで足りる。

### 関連

- ADR-0069（`team_members.is_admin` をチーム管理者と位置づけ、役員に自動付与）
- ADR-0052（商品追加リクエスト `product_requests` の URL の制限）
- ADR-0039（商品画像の形式と `team-assets` の public バケット）

> **2026-09-28 の注記（商品リクエストは ADR-0071 でサイト管理者宛てに変更）**: デメリットの1・2点目（商品リクエストが `currentTeam` の分しか取得されず承認・却下もチーム管理者限定だったこと、説明文「サイト管理者に伝えられます」が実態と合わなかったこと）は ADR-0071 で解消した。決定5 の「データ取得は、商品リクエスト（チーム単位）のために所属チームの確定を待ってから行う」は ADR-0071 で不要になり、`/admin/shop` は `useCurrentTeam` を使わなくなった。

---

## ADR-0071: 商品リクエストは全チーム分をサイト管理者に直接届け、承認・却下もサイト管理者だけにする。一覧は `users` / `teams` の RLS を広げず SECURITY DEFINER の関数 `get_product_requests_for_site_admin()` で必要な列だけを返し、UPDATE できる列は `status` に限る

- **ステータス**: Accepted
- **日付**: 2026-09-28

### コンテキスト

- 商品追加リクエスト（F-SHOP-007、`product_requests`）は「チーム単位でチーム管理者（`team_members.is_admin`）が承認・却下する」設計だった（`20260923000002`）。SELECT は在籍チームメンバー全員、UPDATE はそのチームのチーム管理者。
- ADR-0070 でショップの商品管理を全チーム横断のサイト管理者（`platform_admins`・`is_site_admin()`）に移したため、商品管理画面 `/admin/shop` のリクエストタブは `currentTeam` の分しか取得せず、サイト管理者は他チームのリクエストを見られず、チーム管理者でなければ承認・却下もできなかった（ADR-0070 の既知の課題）。「買い物」画面の説明文「サイト管理者に伝えられます」も実態と合っていなかった。
- `users` の SELECT ポリシーは「本人」と「同じチームのメンバー」だけのため、サイト管理者は他チームのリクエスト者の `display_name` を埋め込み（`users!product_requests_requested_by_fkey`）で読めない。`teams` も招待コード用のポリシーでたまたま読めるだけだった。
- ユーザーの仕様: 商品リクエストは全チーム分がサイト管理者に直接届く。承認・却下はサイト管理者だけで、チーム管理者は関与も閲覧もしない。本人向けの一覧画面は作らない。サイト管理者の判定はチームへの所属に依存させない。

### 決定

1. **`product_requests` の SELECT / UPDATE（と ALL）のポリシーを名前に依存せず全削除し、次で再作成する**（`supabase/migrations/20260928000004_product_requests_site_admin.sql`）。INSERT（本人名義かつ在籍チーム）は変えない。DELETE と本人による UPDATE（取り下げ等）は仕様にないため作らない。
   - SELECT（`product_requests_select_own_or_site_admin`）: `requested_by = auth.uid() OR is_site_admin()`。本人は自分の分を DB 上で読めるが、本人向けの一覧画面は設けない。
   - UPDATE（`product_requests_update_site_admin`）: USING / WITH CHECK とも `is_site_admin()`。
2. **UPDATE できる列を `status` だけにする**（列単位の権限。ユーザーが採用した追加）。anon / authenticated からテーブル単位の UPDATE を剥がし、authenticated に `UPDATE (status)` だけを付与する。RLS は行単位の制御しかできず、UPDATE ポリシーだけではサイト管理者がリクエストの内容（誰がどのチームから何を頼んだか）まで書き換えられるため。将来 UPDATE で書く列を足すときは、マイグレーションで `GRANT UPDATE (列)` を追加する。
3. **サイト管理者用の一覧は DB 関数 `public.get_product_requests_for_site_admin()` で返す**（ユーザーが採用した追加）。SECURITY DEFINER・STABLE・`SET search_path = pg_catalog, public`。引数なしで、`id` / `team_id` / `team_name` / `requested_by` / `requester_name` / `product_name` / `product_url` / `status` / `created_at` を新しい順に返す（`teams` / `users` は LEFT JOIN）。
   - `users` / `teams` の RLS をサイト管理者向けに広げると、一覧に不要な `users` の email / phone なども全チーム分読めてしまうため、RLS は広げずに必要な列だけを返す。返す列を増やすときも個人情報は含めない。
   - サイト管理者以外が呼ぶと 0 行ではなく例外（42501）にする（権限のなさと「リクエストがない」を区別する）。
   - EXECUTE は authenticated のみ。PUBLIC・anon・service_role から剥がす（Supabase の既定権限で自動付与されるため明示的に剥がす。サーバー API からは使わない）。
4. **アプリ側**:
   - `getProductRequests(teamId)` を `getProductRequestsForSiteAdmin()`（`supabase.rpc("get_product_requests_for_site_admin")`）に置き換える。戻り値は `unknown` として受け、型ガードで検証し、形の合わない行があればエラーにする（黙って落とすと届いたリクエストが見えなくなるため）。
   - `/admin/shop` は `useCurrentTeam` への依存を外し、所属チームの確定を待たずに取得する。各リクエストにチーム名を表示する。承認・却下ボタンは画面自体のガード（`useSiteAdmin`、ADR-0070）で足りるため、追加の表示条件は付けない。
   - 型 `ProductRequest` を関数の戻り値に合わせる（`team_name` / `requester_name` を持ち、`users` の埋め込みは持たない）。
   - `createProductRequest` は登録結果を使わないため、読み戻し（RETURNING の `.select()`）を外して `Promise<void>` を返す。
5. **通知は作らない**。作成時・承認/却下時の通知の仕組みは元からなく、今回も追加しない。

### 結果

- **メリット**:
  - 全チームのリクエストがサイト管理者に届き、サイト管理者の判定はチームへの所属に依存しない。
  - チーム管理者・同じチームの他のメンバーには、他人のリクエストが見えなくなる。
  - サイト管理者でも、リクエストの内容は書き換えられず、承認・却下（`status`）だけを変えられる。
  - `users` / `teams` の RLS を広げずに、一覧に必要なチーム名・表示名だけをサイト管理者に渡せる。
- **デメリット（既知の課題）**:
  - INSERT で `status` / `created_at` を指定できる。INSERT ポリシーは本人名義と在籍チームだけを見るため、PostgREST を直接呼べば承認済みのリクエストや作成日時を偽ったリクエストを作れる（列単位の INSERT 権限やトリガでの固定はしていない）。
  - `get_product_requests_for_site_admin()` の結果には PostgREST の件数上限（`max_rows`）がかかり、ページングがない。上限を超えると古いリクエストが一覧に出ない。
  - 関数の返す列はテーブル・RLS とは別に定義しているため、`product_requests` に列を足しても一覧には自動で出ない（関数の置き換えが必要）。
- **代替案**:
  - **`users` / `teams` の SELECT ポリシーに `is_site_admin()` を足し、従来どおり埋め込みで取得する**。email / phone など一覧に不要な個人情報まで全チーム分サイト管理者に見えるため採らない。
  - **一覧を service_role の API Route で返す**。サーバー側でサイト管理者の判定を別に書く必要があり、RLS・画面と同じ `is_site_admin()` の判定から外れる。関数なら同じ判定を DB の中で使える。
  - **チーム管理者にも閲覧を残す**。ユーザーの仕様（チーム管理者は関与も閲覧もしない）と合わない。

### 関連

- ADR-0070（全チーム横断のサイト管理者 `platform_admins`・`is_site_admin()` の新設）
- ADR-0052（`product_requests.product_url` の https 制限）
- ADR-0069（`team_members.is_admin` をチーム管理者と位置づけ）

---

## ADR-0072: 予定の地図リンクは https の Google マップだけを受け付け、アプリ側は正規化後の URL で DB の CHECK より厳しく判定する。出欠締切（`rsvp_deadline`）は機能ごと廃止し、終了時間「未定」は `end_at = NULL` で表す

- **ステータス**: Accepted
- **日付**: 2026-09-28

### コンテキスト

- 予定の「場所」「集合場所」はテキストだけで、詳細画面は場所名で Google マップを検索するリンクしか出せなかった。同名の施設がある・正確な位置を示したい、という要望があった。ユーザーの仕様: 「場所」「集合場所」それぞれに任意の地図リンクを付ける。受け付けるのは https の Google マップのリンク（maps.app.goo.gl / goo.gl/maps / google.com/maps / google.co.jp/maps / maps.google.com。ユーザーの回答で maps.google.co.jp も追加）。表示は、地図リンクがあればそれを開き、なければ名前で自動検索する。
- 出欠締切（`events.rsvp_deadline`）は、締切を過ぎると出欠回答画面が「締め切りました」になり回答できず、運用の妨げになっていた。ユーザーの仕様: 機能ごと廃止し、既に締切がある予定も締め切らない。列は削除せず、既存の値は NULL にする。
- 終了時間が決まっていない予定（試合など）を登録できなかった。`events.end_at` は作成時から NULL 可で、CHECK・トリガ・関数もなかったが、アプリ（型・作成/編集フォーム）が必ず終了時刻を組み立てていた。ユーザーの仕様: 終了時間に「未定」を追加し、「09:00〜未定」と表示する。ユーザーの回答で、未定でないときは「終了が開始より前ならエラー」の前後関係チェックも追加する（それまでチェックはなかった）。
- リポジトリのマイグレーションで `rsvp_deadline` を参照していたのは列の追加（`20260331000004`）だけで、`event_attendances` の RLS にも締切の条件はなかった。締切で回答を拒否していたのはアプリの出欠回答画面だけだった（本番の定義は親が確認）。

### 決定

1. **地図リンクの列と DB の CHECK**（`supabase/migrations/20260928000005_events_map_urls_and_deadline.sql`）: `events.location_map_url` / `meeting_place_map_url`（text、NULL 可）を追加し、それぞれに CHECK 制約（`events_location_map_url_format` / `events_meeting_place_map_url_format`）を付ける。
   - 2000文字以下（`product_requests.product_url` と同じ上限）、空白・制御文字を含まない、正規表現 `^https://(maps\.app\.goo\.gl/|goo\.gl/maps([/?#]|$)|(www\.)?google\.(com|co\.jp)/maps([/?#]|$)|maps\.google\.(com|co\.jp)([/?#]|$))`（`~*`、ホスト名の大文字小文字は区別しない）に一致すること。
   - ホストの直後を `/` `?` `#` か末尾に限り、`maps.google.com.example.com`・`google.com/mapsx`・ポート付き・ユーザー情報付きを通さない。空文字も通さない（未入力は NULL で保存する）。
   - DB の CHECK は二重の防御で、主な検証はアプリ側で行う（保存時にエラーを表示する）。
2. **アプリ側の判定は DB の CHECK より厳しくする**（`src/lib/utils/map-link.ts` の `isValidMapUrl`）。同じ正規表現（i フラグ）に加えて、`new URL()` でブラウザと同じ正規化をしたあとの hostname / pathname で再判定する。
   - maps.app.goo.gl: ホストだけで可。
   - goo.gl・(www.)google.com・(www.)google.co.jp: pathname が `/maps` か `/maps/` で始まる場合だけ可。
   - maps.google.com・maps.google.co.jp: pathname が `/`（パスなし・`/?q=…`）か、`/maps` または `/maps/` で始まる場合だけ可（`/url` などのリダイレクト経路を通さない）。
   - https 以外・ユーザー情報付き・ポート付き・パースできないものは不可。
   - 理由: 正規表現は見た目で判定するため、`https://goo.gl/maps/../abcd`・`https://goo.gl/maps/%2e%2e/abcd`（開くと汎用の短縮 URL `https://goo.gl/abcd`）や `https://google.com/maps/../url?q=…`（Google のリダイレクトページ）が通ってしまう（レビュー1回目の Warning）。
   - DB の CHECK は変えない（ユーザー承認済みのまま）。アプリの判定は保存時の検証と表示時の `buildMapHref` の両方で使うため、DB に入っている既存の値が判定に通らなければ、表示時は名前での検索に切り替わる。
3. **地図リンクの入力と表示**: 前後の空白は取り除き、空欄は NULL で保存する。地図リンクだけを入れて場所名（集合場所名）が空ならエラーにする（名前がないと表示する場所がないため）。練習なしでは集合場所を入力しないため、集合場所の地図リンクも NULL にする。表示は予定の詳細（場所・集合場所の横の地図アイコン、44px）と、ホーム「直近の予定」・カレンダーのリスト表示（「場所」「集合場所」のボタン、高さ44px）。外部リンクは `target="_blank" rel="noopener noreferrer"`。一覧の行は予定詳細へのリンクのため、タイトルのリンクを行全体に広げ（`after:absolute after:inset-0`）、地図ボタンをその上に重ねる（`<a>` の入れ子を避ける）。複製時もコピーし、繰り返し予定は親の予定の列として場所・集合場所と同じに扱う。
   > **2026-09-28 第11弾の注記**: ホーム（第10弾）とカレンダーのリスト（第11弾）の「場所」「集合場所」のボタンはやめ、場所名・集合場所名の文字を地図リンクにした（共通コンポーネント `MapNameLink`。高さ44px の行に置き、`relative z-10` で詳細リンクの上に重ねる。`<a>` を入れ子にしない点は同じ）。`event-map-links.tsx` は削除した。予定の詳細の地図アイコンは変えていない。
   > **2026-09-28 第12弾の注記**: 名称の行は高さ44px をやめて文字の高さ（16px）にし、当たり判定はリンクの ::after で上下 2px 広げる（文字の上下の空きの範囲。場所名と集合場所名が続くときは境目の側を広げず、呼び出し側が `extendTop` / `extendBottom` で指定する）。
4. **出欠締切は機能ごと廃止する**: 作成・編集フォームの入力、詳細画面の締切表示、出欠回答画面の「締め切りました」と回答不可の制御（`isRsvpClosed`）を削除し、型（`Event`）と `createEvent` / `updateEvent` からも外す（アプリは読み書きしない）。列は削除せず、マイグレーションで既存の値を NULL にし、COMMENT で「廃止（未使用）」と明記する。DB 側に外すべき制御はなかった。
   - `rsvp_deadline IS NULL` の CHECK は入れない。マイグレーションの適用からアプリの push までの間は旧アプリが締切を書き込めるため、CHECK があるとその間の予定の作成・編集が失敗する。その間に入った値は、push 後に NULL にする UPDATE を再実行して消す（冪等）。
5. **終了時間「未定」は `end_at = NULL` で表す**（DB の変更は不要。COMMENT だけ追加）。型は `end_at: string | null`。
   - 作成・編集フォームの終了時間の下に「未定」のチェックボックス（44px）を置き、選ぶと終了時間の入力を無効にする。終日・練習なしは従来どおり `end_at` に開始と同じ 00:00 を入れる（未定の対象外）。
   - 編集画面は `end_at` が NULL の予定を「未定」の状態で開き、複製でも未定をコピーする。
   - 時間帯の表示は `src/lib/utils/event-time.ts` の `formatEventTimeRange` に一本化する（「09:00〜12:00」／「09:00〜未定」。終了が別の日の既存データは「22:00〜10/4 01:00」）。予定の詳細・ホーム・カレンダーのリスト・作成/編集時の通知文で使う。繰り返しの展開（`recurrence.ts`）は元から NULL に対応している。
   - 前後関係のチェック: 未定でなく終日でもないとき、終了が開始より前なら保存時にエラーにする。**同時刻は許可する**（終日・練習なしは開始と同じ値を終了に入れて保存しており、これまで前後のチェックがなく同時刻のデータがあり得るため。未定を外したときの終了時刻の初期値も開始時刻になる）。
6. **画像添付（練習なしを除く全種別）**: 作成モーダルに添付欄を追加し、選んだ画像は手元に保持して（プレビューの objectURL は取り消し時とモーダルを閉じた時に解放）、予定の作成に成功してから既存の `uploadEventAttachment`（stripExif を含む）で1枚ずつアップロードする。繰り返し予定は作成した行（親の予定）に添付する。失敗しても予定の作成は取り消さず、「画像N枚中M枚のアップロードに失敗しました」と表示してから閉じる。送信中は閉じる・キャンセルを押せなくする（作成途中に閉じてカレンダーが更新されないのを防ぐ）。編集モーダルの添付欄も練習なしでは出さない。種別で制限している箇所は元からなかった。枚数・サイズの上限は編集側と同じく設けない。
7. **種別の配色の統一**: ホーム「直近の予定」のアイコン色と、ホーム・予定の詳細の種別バッジを、カレンダーと同じ `EVENT_TYPE_COLORS` にそろえる（共通コンポーネント `EventTypeBadge`）。

### 結果

- **メリット**:
  - 正確な位置の地図を開ける。地図リンクがない予定は従来どおり名前で検索できる。
  - アプリ側の判定が正規化後の URL を見るため、`..` を使って Google マップ以外に飛ばすリンクや、Google のリダイレクト経路を保存・表示しない。
  - 締切を過ぎて回答できない、という運用上の問題がなくなる。
  - 終了時間が決まっていない予定を登録でき、どの画面でも「09:00〜未定」と同じ表示になる。
  - 作成時から画像を添付でき、アップロードに失敗しても予定は残る。
- **デメリット（既知の課題）**:
  - 画像バケット `event-attachments` は public のため、URL を知っていればチーム外からも画像を見られる。全種別で添付できるようになり、子供が写る画像が増えうる（CLAUDE.md の「子供の写真はチームメンバーのみ閲覧可」との関係。ユーザーの回答で別作業）。
  - HEIC / HEIF は `stripExif` で変換できず、EXIF（位置情報など）が残る。
  - 練習なしの予定に既にある画像は、編集モーダルに添付欄が出ないため消せない（詳細画面には表示される）。
  - 編集モーダルの既存画像の削除ボタンは 24px のまま。
  - 編集で場所を空にしても `location` が消えない（空欄を `undefined` で送るため更新されない。以前から）。
  - `..%2f` のように `%2f` を含むパスは、ブラウザの正規化ではパスの区切りとして扱われないため判定を通る（遷移先のサーバーの解釈次第。レビューの Info）。
  - DB の CHECK はアプリより緩いため、PostgREST を直接呼べば、アプリでは拒否する `..` 入りのリンクを保存できる（表示時は名前での検索に切り替わる）。
- **代替案**:
  - **DB の CHECK だけで判定する**。正規表現では正規化後のパスを判定できないため、`..` を使ったリンクを防げない。
  - **任意の https URL を受け付け、表示時にだけ確認する**。ユーザーの仕様（Google マップのリンクだけ）と合わず、保存時にエラーを出せない。
  - **`rsvp_deadline` 列を削除する**。ユーザーの仕様（列は残す）と合わず、旧アプリとの切り替えの間に予定の保存が失敗する。
  - **終了時間の未定を別の列（フラグ）で持つ**。`end_at` は元から NULL 可で、NULL を「未定」と定義すれば DB の変更が要らない。

### 関連

- ADR-0037（イベント複製。出欠締切を引き継がない理由は、締切の廃止で不要になった）
- ADR-0052（`product_requests.product_url` の https 制限。長さの上限と CHECK の前例）
- ADR-0047（イベント種別の述語を `event-types.ts` に集約）

---

## ADR-0073: 身体測定・体力測定の書き込み（記録・修正・削除）は RLS の6ポリシーを同じ条件にそろえ、在籍条件と「選手の所属チーム = 記録の team_id」を必須にする。最新結果の差分は種目ごとに「値がある記録」どうしで取り、良し悪しの向き・表示の設定は `FITNESS_FIELDS` に持たせる

- **ステータス**: Accepted
- **日付**: 2026-09-29

### コンテキスト

- ユーザーの依頼: 身体測定・体力測定の結果を修正・削除できるようにする（権限は新規記録できる人と同じ範囲）。体力測定の最新結果・グラフ・履歴を7種目すべて表示し、最新結果は前回との差を良し悪しの色で示す。
- 本番（2026-09-28 確認）の `player_measurements` / `player_fitness_records` には DELETE のポリシーがなく、UPDATE は WITH CHECK がなかった。条件は INSERT と同じで、リポジトリの `20260403000001` の定義と一致していた。
- ローカルの PostgreSQL で既存の条件を再現すると、次の3つの抜け穴があった。
  1. 実行者の在籍条件（`team_members.is_active = true`）がなく、退団済み・承認待ちのメンバーも書き込める。保護者の条件は `user_children` だけを見るため、退団した保護者も書き込める。
  2. 保護者の条件が `player_id` しか見ないため、保護者が自分の子の身体測定の `team_id` を任意のチームへ付け替えられる（他チームの監督に子の身長・体重が見える）。
  3. 監督・コーチの条件が `team_id` しか見ないため、`team_id` は自チームのまま `player_id` を他チームの選手に書き換えられる（他チームの保護者の画面に記録が混入する）。
- 要件定義書 2.2 は「身体測定記録の入力」を監督・コーチ・チーム管理者だけとしていたが、実装（RLS と画面）は保護者に自分の子の身体測定を記録させていた。ユーザーの回答で、現行どおり保護者も自分の子の身体測定を記録・修正・削除できるようにし、要件定義書を実装に合わせた。
- 体力測定の個人画面は、共通の `FITNESS_FIELDS` を使わず独自に4種目だけ表示しており、差分は「最後の行とその前の行」を比べていた（最新の行に値がない種目のカードが出ない、50m走だけ符号を反転していた）。シャトルランは共通定義が「回・step 1」、個人画面が「step 0.01」で食い違っていた。

### 決定

1. **RLS（`supabase/migrations/20260928000006_player_measurements_update_delete_policies.sql`、案B。ユーザーが採用）**: 両テーブルの INSERT / UPDATE / DELETE / ALL のポリシーを `pg_policies` から名前に頼らず削除し、INSERT / UPDATE / DELETE の6本を作り直す。SELECT は変えない。
   - 6本すべてに次の2つを必須にする。UPDATE は USING と WITH CHECK の両方にかける。
     - `EXISTS (SELECT 1 FROM players p WHERE p.id = <表>.player_id AND p.team_id = <表>.team_id)`（選手の所属チームと記録のチームの一致）
     - 実行者が在籍中（`is_active = true`）であること
   - 身体測定: 在籍中の director / coach / チーム管理者（`is_admin`）、または在籍中の保護者の自分の子。保護者の条件は `user_children` と `team_members` を JOIN し、紐づけのチーム = 記録の `team_id`、かつそのチームに在籍中であることを確かめる（`uc.player_id` を記録の `player_id` と相関させる）。
   - 体力測定: 在籍中の director / coach / チーム管理者だけ（保護者は不可）。
   - 列の参照先を明確にするため、外側の列はテーブル名で、サブクエリの列は別名（`tm.` / `uc.` / `p.`）で修飾する。
   - ポリシー内の `players` は実行者の権限で読む（本番の `players_select_team_member` は「本人が `team_members` に行を持つチーム」）。在籍メンバーは自チームの選手を必ず見られ、参照は `players` → `team_members` → SECURITY DEFINER の `get_my_team_ids()` で止まるため再帰しない。
2. **画面の権限**: 体力測定は `canInputMeasurements()`（director / coach / is_admin）かつ「この選手が現在のチームの選手」（`getPlayerTeamId`）のときだけ、「+ 記録」・行のタップによる編集・保存・削除を許す。身体測定は、それに「現在のチームで紐づいた自分の子の保護者」を加える。`useCurrentTeam` は在籍中のメンバーシップだけを返す。権限のない人の行は、ボタン・cursor・ホバーの色を付けない。
3. **修正・削除のクエリ**（`src/lib/supabase/queries/players.ts`）: `update…` / `delete…` は `.select()` で返った行が0件ならエラーにする（RLS で対象外の行はエラーにならず0行で終わるため）。空にした項目は null を送る。体力測定の 23505（同じ選手・同じ日）は「同じ日の記録があります」にする。画面にそのまま出すのはこの2つのメッセージだけで（`src/lib/utils/measurement-errors.ts`）、それ以外は汎用メッセージにする。
4. **最新結果の差分の定義**（`src/lib/utils/fitness-records.ts` の `getFitnessLatestValues`。純粋関数）:
   - 並び順は、測定日 → 登録日時（`created_at`）→ `id` の昇順（`compareRecordsChronologically`。取得クエリの order も同じ）。同じ測定日が複数あっても順序が一意に決まる。
   - 種目ごとに、その種目の値がある記録だけを並べ、最後を「最新」、その前を「ひとつ前」とする。値が抜けている記録は飛ばす。比べる記録がなければ差分は出さない。
   - 差分は「最新 − ひとつ前」の実際の増減を符号付きで出す（50m走でも符号は反転しない）。桁は、種目の `decimals` と、2つの値の小数部の桁数の大きい方（最大2桁）で丸める。浮動小数点の誤差（25.3 − 21.1 = 4.199…）を消し、定義より細かい値（150.5cm）の情報も落とさない。
   - 丸めた差が 0 なら「±0」（-0 も 0 にそろえる）で灰色。それ以外は `betterDirection` で良し悪しを決め、良くなったら緑、下がったら赤（ユーザーの指示）。
5. **`FITNESS_FIELDS` に種目ごとの設定を持たせる**（`src/lib/utils/fitness-fields.ts`）: `shortLabel`（履歴の列見出し）、`decimals`、`integer`（整数のみ）、`betterDirection`（`"higher"` / `"lower"`。50m走だけ lower）、`chartColor`、`yAxisLabel`。画面で種目名を直接判定しない。体力測定の個人画面・一括入力画面・一括入力 API・記録一覧は、すべてこの定義を使う。入力値の判定 `isValidFitnessValue`（0 より大きい、`integer` の種目は整数）を画面と API で共用する。
6. **シャトルランは「回」の整数**（step 1、表示も整数）。上体起こしも DB が INTEGER のため `integer: true` にした。本番のシャトルランに小数の値は0件（親が確認）。

### 結果

- **メリット**:
  - 3つの抜け穴を INSERT / UPDATE / DELETE のすべてで塞いだ。退団者・承認待ち・他チームのメンバー・会長など権限のない人は、書き込めないか、対象の行が見えない。
  - UI と RLS が同じ範囲になり、「ボタンは出るのに保存できない」（体力測定の保護者の「+ 記録」）がなくなった。
  - 差分の定義が純粋関数にまとまり、値の抜け・同じ日付・丸めの扱いが画面から独立して確認できる。
  - 種目を追加するときは、`FITNESS_FIELDS` と DB の列を足せば、最新結果・グラフ・履歴・入力に反映される。
- **デメリット（既知の課題）**:
  - 今月のふりかえり（`monthly_reviews`）は生成時の値を保存するため、生成済みの月は修正・削除の前の値が残る。また、対象の月に限らず全期間の最新2件の測定を使っている（ユーザーの指示で今回は対応しない）。
  - 両方のチームに在籍し、両方に子がいる保護者は、`player_id` と `team_id` を同時に書き換えて、子 A の記録を子 B（別チーム）の記録に変えられる（子 B の記録を新規に記録できる権限の範囲内のため許容）。
  - 一括入力 API は service_role で UPSERT するため RLS を通らない。在籍・権限・選手の所属チームの確認は API 側で行っている（今回の RLS と同じ条件）。
- **代替案**:
  - **UPDATE / DELETE を INSERT と完全に同じ条件（案A）にし、在籍条件やチームの一致は足さない**。既存の抜け穴が修正・削除にも広がるため、ユーザーの確認のうえ採らなかった。
  - **差分を「最後の行とその前の行」で取る（従来）**。最新の行に値がない種目の値や差分が出ず、途中の抜けで比べる相手を誤る。
  - **良し悪しの向きを画面で種目名から判定する（従来の 50m 走の特別扱い）**。種目が増えるたびに画面を直す必要があり、ランキングなど他の画面と食い違いやすい。

### 関連

- ADR-0023 / ADR-0024（`user_children` の自己紐づけ枝の削除と、紐づけ API の認可。保護者の条件の前提）
- ADR-0031（`get_my_team_ids()` による RLS の自己参照の回避）
- ADR-0046（子テーブルの書き込みで親行の `team_id` との一致を `EXISTS` で要求する前例）
- ADR-0054（RLS で拒否された UPDATE / DELETE は0行で終わるため、クライアントで行数を検証する）

---

## ADR-0074: マイ選手カードは縦長（2:3）のカード専用写真 `players.card_image_url` をアイコン画像と分けて持つ。カード画像は `html-to-image` で端末内に PNG 化し、共有は Web Share API のファイル共有（非対応ならダウンロード）で行い、LIFF の shareTargetPicker や URL の共有は使わない

- **ステータス**: Accepted
- **日付**: 2026-09-29

### コンテキスト

- ユーザーの依頼: マイ選手カード（`/kids/card/[playerId]`）を縦長の写真のトレーディングカード型にし、身体測定・体力測定の結果をカード内に表示する。要件定義書 F-KIDS-001 の「カード画像をダウンロード・LINE共有可能」は、ボタンだけあって処理が空（TODO）だった。
- 既存の `players.card_photo_url` は丸いアイコン画像として、メンバー一覧・ランキング・成長ダッシュボード等で使っており、正方形寄りの顔写真が前提。縦長のカード写真と共用すると、どちらかの見た目が崩れる。
- 既存の `resizeImage` / `stripExif` は HEIC/HEIF を描き直さずに素通しするため、EXIF（位置情報）が残る。
- `avatars` バケットは private で、表示は署名URL。署名URLの画像を DOM の画像化にかけると、クロスオリジンの取得や期限切れで写真が欠けるおそれがある。
- 子供の写真を含む画像を LINE に送るのに、公開 URL を作る方式（URL 共有・LIFF の shareTargetPicker で画像 URL を送る）は、URL を知る第三者に写真が見える。

### 決定

1. **カード専用写真を別の列・別のファイルに持つ**: `players.card_image_url`（TEXT、NULL 可、`20260928000007`）。保存先は `avatars/{teamId}/{playerId}-card.jpg`（upsert）。値は `card_photo_url` と同じく public URL 形式 + `?t=` キャッシュバストを「バケット+パスの識別子」として保存し、表示時に署名URLへ解決する。`card_photo_url` とその画面は変えない。RLS は変更しない（既存の `players` UPDATE と `avatars` INSERT / UPDATE のポリシーで、保護者の書き込みまで許可されることを本番で確認済み）。
2. **写真は必ず canvas で描き直す**（`uploadPlayerCardImage`）: HEIC/HEIF も含めて `<img>` でデコードし、中央を 2:3 で切り抜いて長辺 1200px までに縮小（小さい画像は拡大しない）、JPEG（品質 0.85）で書き出す。デコードできない画像は日本語のエラーにして保存しない。拡張子と Content-Type は常に jpg / image/jpeg。切り抜きの計算は純粋関数 `computeCardImageCrop` に分ける。切り抜きの位置を選ぶ画面は出さない（HEIC はクロッパーで表示できないため、中央固定にして案内文を出す）。
3. **表示と画像化**: 写真は署名URLから fetch して data URL にし（15 秒で打ち切り）、素の `<img>` で表示する。`html-to-image` は data URL の画像を取り直さないため、画像化のときにクロスオリジンの取得が起きない。画像化の前に `<img>` の decode 完了を待ち、Safari の初回の取りこぼし対策として1回目の結果を捨てて2回目を使う。ref を付けるカード要素には外側のマージンを持たせず（中央寄せはラッパー）、`style.margin = 0` も指定する（`html-to-image` が計算済みのマージンを複製に写し、広い画面で右にずれて切れたため。レビュー #1 の Critical）。
4. **共有は Web Share API のファイル共有**: `navigator.canShare({ files })` が true なら `navigator.share({ files })` で OS の共有シートを開き、LINE を選んで送る。対応していなければダウンロードに切り替えて「画像を保存しました。LINE で送ってください」と案内する。AbortError はキャンセルとして扱う。画像化に時間がかかりタップの有効時間が切れた（NotAllowedError）ときは、作った画像を保持して次のタップですぐ共有し、それでも開けなければダウンロードする。
5. **ダウンロード・共有・写真の変更は、その子の保護者と管理者（`is_admin` / 副会長）だけ**（画面の既存の `canEdit` と同じ判定）。子供の写真を端末の外へ出す操作のため、カードを閲覧できるほかのメンバーにはボタンを出さない（オーナー判断）。
6. **測定結果**: 身長・体重と体力測定7種目（`FITNESS_FIELDS` の定義順）を3列の表で出す。各項目は、測定日 → 登録日時 → id の順で最新の「値がある記録」の値（`pickLatestValue`。値がなければ「-」）。差分は出さない（カードは現在の値の記録として見せ、ポジティブ表現ルールに触れる比較を持ち込まない）。
7. **ランク別の見た目 `RANK_CONFIG` を `card-rank-config.ts` に切り出し**、図鑑の `PlayerCard` と共用する（`PlayerCard` の見た目は変えない）。
8. メンバー申請の拒否で選手を物理削除するときは、アイコン画像に加えてカード写真（`{playerId}-card.jpg`）も削除する。

> **2026-09-29 第3弾の注記（カード写真の切り抜き画面）**: 決定2 の「中央を 2:3 で切り抜く（切り抜きの位置を選ぶ画面は出さない）」をやめ、アイコン画像（`PlayerPhotoUpload`）と同じ切り抜き画面 `ImageCropper`（`src/components/ui/image-cropper.tsx`）を `aspectRatio = 2/3` で使うようにした（ユーザーの依頼）。流れもアイコン画像に合わせ、ファイル選択 → 切り抜き画面 → 確定でアップロード、キャンセルでは Storage も DB も変わらない。HEIC/HEIF は切り抜き画面で表示できないため切り抜きを省いてそのまま渡す（カードの枠は `object-cover` で中央を表示）。`ImageCropper` の出力は元画像の実寸・JPEG（PNG 入力なら PNG）のため、`uploadPlayerCardImage` では従来どおり必ずデコードして長辺 1200px までに縮小し（`computeCardImageSize`、縦横比はそのまま・拡大しない）、JPEG に描き直す。`src/lib/utils/card-image-crop.ts` は `card-image-resize.ts` に置き換えた。`ImageCropper` 本体とアイコン側の呼び出し（`PlayerPhotoUpload`・設定画面・招待ページ）は変更していない。

> **2026-09-29 第4弾の注記（1画面に収まる大きさ・画像化の倍率）**: カードの上端から下端までがスマホの1画面にスクロールなしで収まるよう、カードの幅を表示領域の高さから CSS で逆算するようにした（ユーザーの依頼）。幅 = min(100%, 384px, max(184px, (--card-max-h − 写真以外の高さ) / 1.5 + 横の枠と余白))。`--card-max-h` はページがレイアウトのヘッダー・下部タブ・見出しの高さから指定し（lg 未満と lg 以上で別の値）、写真以外の高さ（167px）を一定にするため、名前は1行で省略、ポジション・学年も1行、バッジは写真の左下のアイコン（3個まで＋「+N」。名前は読み上げ用）、測定結果の表は見出しをなくして行を詰めた。JS で高さを測って幅を決める方式は、幅が変わると折り返しが変わって高さも変わる循環が起きるため採らなかった。表示幅が小さくなっても画像の解像度が落ちないよう、決定3 の `pixelRatio` を固定の 2 から「出力幅が 768px 以上になる倍率（下限 2・上限 6）」に変えた。

### 結果

- **メリット**:
  - カード写真とアイコン画像が独立し、どちらの見た目も崩れない。
  - カード写真は形式を問わず EXIF のない JPEG になり、位置情報が残らない。
  - 子供の写真を公開 URL にせずに、LINE へカード画像を送れる。
  - 画像化の結果が画面の見た目と一致し、写真と測定結果を含む。
- **デメリット（既知の課題）**:
  - Safari 以外のブラウザ（Android の Chrome 等）では HEIC をデコードできず、カード写真に使えない（エラーで案内する）。
  - LINE アプリ内ブラウザ等では `<a download>` が効かず保存できない場合がある。ボタンの下に「LINE などのアプリ内ではなく Safari や Chrome でこのページを開いてお試しください」と常時案内する。
  - 身体測定を閲覧できない人（その子の保護者・監督・コーチ・チーム管理者以外）がカードを開くと、身長・体重は「-」になる（RLS のとおり）。
  - 投打・打撃指標・レーダーチャートはカードに出していない。
  - 画像化を2回行うため、端末によっては作成に1秒前後かかる。
- **代替案**:
  - **`card_photo_url` を縦長写真と共用する**。一覧・ランキングの丸いアイコンの切り抜きが変わるため採らなかった。
  - **LIFF の shareTargetPicker で画像を送る**。画像メッセージには公開の画像 URL が必要で、子供の写真を公開することになるため採らなかった。
  - **サーバー側で画像を生成する**（`next/og` 等）。署名URLの写真と測定値をサーバーに渡す経路・権限確認が増え、画面の見た目との差も出るため採らなかった。
  - **`html2canvas`**。CSS を自前で解釈するため Tailwind 4 の `oklch()` などの色を扱えない。`html-to-image` はブラウザ自身が SVG（foreignObject）として描画するため、見た目が画面と一致する。

### 関連

- ADR-0021 / ADR-0022 / ADR-0023（`avatars` バケットの private 化・署名URL・書き込みポリシー）
- ADR-0032（申請の拒否で選手を物理削除するときの顔写真の削除）
- ADR-0063（顔写真のタップで全画面表示。マイ選手カード画面では `PlayerPhotoUpload` を使わなくなった）
- ADR-0073（測定記録の並び順 `compareRecordsChronologically`）

---

## ADR-0075: 選手の課題（`player_tasks` / `player_task_comments`）は在籍中の監督・コーチだけが登録・コメント・クリアでき、チーム管理者（`is_admin`）であることは条件にしない。閲覧は監督・コーチとその選手の保護者だけ。削除・編集はできず、日時は DB の `now()` に固定する

- **ステータス**: Accepted
- **日付**: 2026-10-04

### コンテキスト

- ユーザーの依頼: 監督・コーチが選手ごとに課題を登録し、途中経過のコメントを追加し、達成したらクリアにできるようにする。クリア済みの課題とコメントも参照できる（要件定義書 F-STAT-006）。
- 課題は指導上のメモであり、その選手と家族以外（他の選手の保護者・会長・会計など）に見せるものではない。
- 本アプリでは通常、チーム管理者（`is_admin`）は `usePermission.hasPermission` で全機能を許可され、RLS にも `is_admin` の枝を入れている（ARCHITECTURE 7.2）。しかしチーム管理者は役員に自動付与される（ADR-0069 等）ため、`is_admin` を含めると監督・コーチでない会長・副会長にも指導上の課題の登録や他家の子の課題の閲覧ができてしまう。
- 既存の `team_challenges`（チーム全体の目標）・`player_goals`（キッズ向けの個人目標。保護者や選手本人が作る）とは目的と権限が異なる。
- アプリには `users` 行を削除する経路がない（退会は `team_members.is_active = false` の論理削除、承認拒否は `team_members` 行の削除だけ）。

### 決定

1. **新しいテーブル `player_tasks`・`player_task_comments` を作る**（`20261004000001`）。名前は既存の challenges / goals と衝突しない「tasks」。
2. **権限は `permission_group` だけで判定し、`is_admin` を条件にしない**。登録・コメント追加（未クリアの課題のみ）・クリア（登録者本人でなくてもよい）は在籍中の director / coach。閲覧は在籍中の director / coach と、`user_children` でその選手に紐づき（紐づけのチーム = 課題の `team_id`）同じチームに在籍中の保護者。画面側は `usePermission.canManagePlayerTasks`（`hasPermission` を使わず `roles.ts` の `canManagePlayerTasksRole`）、RLS も is_admin の枝を持たない。閲覧権限がない人には課題ボタン・セクションを表示しない。
3. **削除・編集はできない**。DELETE ポリシーを作らず、`player_tasks` の UPDATE はクリア専用（RLS の USING は未クリア、WITH CHECK は `cleared_by = auth.uid()`）。BEFORE UPDATE トリガでクリア以外の列の変更とクリア済みの課題の更新（クリアの取り消し・クリア者の付け替え）を拒否する。トリガは service_role にもかかる。
4. **日時は DB の `now()` に固定する**。`cleared_at` は BEFORE UPDATE トリガで、`created_at` は両テーブルの BEFORE INSERT トリガで上書きする（クライアントが日時を偽装して「いつ」の表示を変えられないようにする。レビュー #1 の Warning）。
5. **`created_by` / `cleared_by` は `NOT NULL REFERENCES users(id)`（ON DELETE 指定なし）**。既存の操作者カラム（`events.created_by` 等）と同じ。CASCADE を付けるとユーザーの削除で課題の記録が消えるため付けない。表示では、登録者等を取得できなければ「退会したメンバー」、在籍中でない人は役割を出さず名前だけにする。
6. 本文は1〜1000文字（DB の CHECK は `char_length(btrim(content))`、画面は `PLAYER_TASK_MAX_LENGTH` を入力上限とカウンタに共用）。登録数の上限は設けない。
7. 成長ダッシュボードの課題の取得は他のデータと別に行い、失敗しても課題セクションのエラー表示に留める（マイグレーション未適用の環境でもダッシュボードが壊れないように）。

### 結果

- **メリット**:
  - 指導上の課題がその選手の家族と監督・コーチ以外に見えない。
  - 「誰が・いつ」の記録が後から書き換えられない。
  - 画面と RLS の条件が一致し、ボタンが出るのに保存で失敗する状態が起きない。
- **デメリット（既知の課題）**:
  - 監督・コーチでないチーム管理者は、課題を見ることも直すこともできない（誤った課題を消すには DB を直接操作する必要がある）。
  - 課題の削除・本文の修正ができないため、入力の誤りはコメントで補足するしかない。
  - 役割ラベルは記録時点ではなく現在の役割を表示する。
- **代替案**:
  - **`hasPermission(["director", "coach"])` を使う（is_admin も許可）**。会長・副会長などが他家の子の課題を閲覧・登録できるため採らなかった。
  - **`player_goals` を拡張する**。作成者・目的・権限が異なり、キッズ画面の既存の表示にも影響するため採らなかった。
  - **`created_by` を `ON DELETE SET NULL` にする**。`users` 行の削除経路がない現状では不要で、既存テーブルとも揃わないため採らなかった。

### 関連

- ADR-0069（チーム管理者の自動付与。`is_admin` を条件に含めない理由）
- ADR-0073（測定記録の書き込みポリシーでの在籍条件・チームの一致）

> **2026-10-04 の注記**: 決定2・3 の一部を ADR-0076 で変更した。役割条件に、そのチームに在籍中のサイト管理者（`platform_admins`、`public.is_site_admin()`）を加えた（チーム管理者 `team_members.is_admin` は引き続き条件にしない）。課題の本文の編集（未クリアのみ）と削除（クリア済みも可）を登録者本人に許可した（`player_tasks.updated_at`、`20261004000002`）。コメントの編集・削除、クリアの取り消しは引き続き不可。

---

## ADR-0076: 選手の課題の本文の編集・削除は登録者本人だけに許可し、操作ごとの制限は UPDATE ポリシーではなくトリガで行う。課題の権限にサイト管理者（`public.is_site_admin()`）を加えるが、チーム管理者（`team_members.is_admin`）は引き続き加えない

- **ステータス**: Accepted
- **日付**: 2026-10-04

### コンテキスト

- ユーザーの依頼: 課題を登録した本人が、本文の誤りを直したり課題を消したりできるようにする。あわせて、サイト管理者にも課題の権限を与える（ADR-0075 では削除・編集不可、監督・コーチのみだった）。
- 「サイト管理者」は全チーム横断の `platform_admins`（`public.is_site_admin()`。SECURITY DEFINER、20260928000003、ADR-0070）を指すことをユーザーに確認した。チーム管理者（`team_members.is_admin`）は役員に自動付与される（ADR-0069）ため、加えると会長・副会長に指導上の課題の権限が広がる（ADR-0075 の判断のまま）。
- PostgreSQL の permissive な UPDATE ポリシーは OR で効く。クリア用（役割があれば誰でも）と編集用（登録者本人）の2つを置くと、片方の USING / WITH CHECK を満たせばもう片方の操作内容まで通ってしまう（例: 登録者でない監督がクリア用ポリシーで本文を書き換える、登録者が編集用ポリシーで他人をクリア者にする）。

### 決定

1. **役割条件**を「選手のチームに在籍中（`is_active = true`）かつ（`permission_group IN ('director', 'coach')` または `public.is_site_admin()`）」にし、両テーブルの SELECT・INSERT と、クリア用 UPDATE に使う（`20261004000002`）。画面は `useSiteAdmin` の結果を `usePermission` の第3引数 `isSiteAdminFlag` に渡し、`roles.ts` の `canManagePlayerTasksRole(permissionGroup, isSiteAdmin)` で判定する（`permissionGroup` が null = 非在籍なら不可）。`isAdminFlag`（チーム管理者）は使わない。
2. **編集用 UPDATE ポリシー**（USING: `created_by = auth.uid()`・未クリア・役割条件、WITH CHECK: `created_by = auth.uid()` かつ `cleared_at` / `cleared_by` が NULL）と **DELETE ポリシー**（`created_by = auth.uid()` かつ役割条件。クリア済みも可。コメントは ON DELETE CASCADE）を追加する。
3. **操作ごとの制限はトリガ `player_tasks_guard_update` で行う**。`content`・`cleared_*`・`updated_at` 以外の列の変更、クリア済みの課題の更新、本文とクリアの同時変更を拒否（check_violation）し、本文の変更は `OLD.created_by = auth.uid()` のときだけ許可する（それ以外は insufficient_privilege。`auth.uid()` が NULL の service_role も不可）。
4. **`player_tasks.updated_at`**（NULL 可）を追加し、本文を変えたときだけトリガで `now()` にする。本文を変えない更新では元の値に戻し、登録時は NULL に固定する（登録時のトリガは `player_task_comments` と共用していた関数から `player_tasks_set_insert_times` に分けた）。画面は `updated_at` があれば登録日時の横に「（編集済み）」を出す。
5. コメントの編集・削除、クリアの取り消しは引き続き作らない。

### 結果

- **メリット**:
  - 入力の誤りを登録者本人が直せる。他人の課題は書き換えられない（DB で強制）。
  - サイト管理者が自チームで課題を扱える一方、役員へ自動付与されるチーム管理者には権限が広がらない。
  - 編集日時も DB の時刻で、表示を偽装できない。
- **デメリット（既知の課題）**:
  - 登録者が監督・コーチでなくなったり退団したりすると、その課題は誰も編集・削除できない（他の監督・コーチはクリアとコメントのみ）。
  - サイト管理者でも、そのチームに在籍していなければ何もできない。
  - 編集の履歴（前の本文）は残らない。
- **代替案**:
  - **UPDATE ポリシーを1つにまとめ、USING / WITH CHECK で操作を見分ける**。WITH CHECK からは OLD の値を参照できず、本文の変更かどうかを判定できないため採らなかった。
  - **編集・削除をチーム管理者にも許可する**。ADR-0075 と同じ理由で採らなかった。

### 関連

- ADR-0075（選手の課題の元の設計）
- ADR-0070（サイト管理者 `platform_admins` / `public.is_site_admin()` / `useSiteAdmin`）

---

## ADR-0077: 体力測定の最新結果は文部科学省 新体力テスト（6〜11歳）の項目別得点表で 10 点満点に換算してレーダーチャートで表示し、そのために選手の性別（`players.sex`、任意）を持つ。未ログイン（anon）の `players` の SELECT は公開試合に必要な列だけに絞る

- **ステータス**: Accepted
- **日付**: 2026-10-04

### コンテキスト

- ユーザーの依頼: 成長ダッシュボード（F-STAT-005）の「身体測定」「体力測定」ボタンを、最新の結果を表示するカードにする。体力測定は単位の違う種目を比べられるよう、新体力テストの得点表で 10 点満点に換算してレーダーチャートにする。
- 得点表は男女で異なるが、`players` に性別がなかった。
- 既存の RLS `players_select_public`（20260502000006）はロール指定がなく、公開試合に出た選手の行を anon にも許可している。テーブル単位の SELECT 権限のままでは、anon キーで REST を直接呼ぶと生年月日・写真・性別まで読める（レビュー #1 の Warning）。

### 決定

1. **`players.sex`**（TEXT、NULL 可、CHECK `'male'` / `'female'`）を追加する（`20261004000003`）。任意入力で、既存の選手は NULL のまま。入力はフリガナと同じ経路（メンバー管理の選手追加・編集 `/api/teams/players`、マイページの「お子さまの情報」`/api/users/children`）。許可値は `player-options.ts` の `SEX_VALUES` / `parseOptionalSex` に集約する。チーム公開ページ・招待フロー（参加前の選手一覧 API）には含めない。
2. **得点換算は `src/lib/utils/fitness-score.ts`** に得点表を定数で持つ。対象は握力・上体起こし・長座体前屈・20mシャトルラン・50m走・立ち幅とびの6種目（遠投はソフトボール投げとは別の記録なので記録のみ、反復横とびは記録項目がない）。握力・長座体前屈・立ち幅とびは小数を切り捨て、50m走は小数第2位を切り上げて小数第1位で判定する（浮動小数の誤差を避けるため 0.001 単位に丸めてから判定）。
3. 得点表は公式 PDF（p.11）と1行ずつ照合した。指示書の値のうち **女子シャトルランの 6点（27→26）・5点（21→19）・4点（15→14）は公式と異なったため公式の値を採用**した。
4. **表示**: 「最新」は測定日の最も新しい1件。性別が登録済みで得点を出せる種目が3つ以上ならレーダーチャート（0〜10）と種目ごとの記録・得点、性別が未登録なら記録だけを並べて性別の登録を案内する。出典を小さく表示する。低い得点を強調する文言・色は使わない。表示範囲は各測定テーブルの既存の RLS のまま。
5. **anon の `players` の SELECT を列単位にする**（`20261004000003`）: `REVOKE SELECT ON players FROM anon; GRANT SELECT (id, name, number, position) ON players TO anon;`。未ログインで `players` を読む経路をコードで全探索し、公開試合 API（`/api/public/games/[gameId]`、anon キー）の埋め込みだけと確認した。行の範囲（RLS）は変えない。authenticated・service_role の権限は変えない。

### 結果

- **メリット**:
  - 単位の違う種目のバランスを、全国共通の基準で一目で見られる。
  - 性別は任意で、未登録でも記録の表示は従来どおり。
  - anon キーで子供の生年月日・写真・性別を読まれない。新しい列も anon には自動で公開されない。
- **デメリット（既知の課題）**:
  - 得点表は 6〜11歳用で、学年・年齢による補正はしない（総合評価〔A〜E〕は出さない）。
  - 公開試合 API で `players` の列を増やすときは、GRANT の追加を忘れると permission denied になる。
  - `players_select_public` はロール指定がないため、ログイン済みの他チームのユーザーは公開試合に出た選手の全列を読める（authenticated の権限は今回変えていない）。
- **代替案**:
  - **得点表を DB に持つ**。公式の表は改訂がまれで、純粋関数で境界値を検証しやすいため定数にした。
  - **性別を選手のプロフィール（キッズ機能）側に持つ**。得点換算はダッシュボード全体で使い、入力経路をフリガナと揃えるため `players` の列にした。
  - **`players_select_public` を `TO anon` に限定する・削除する**。authenticated の利用箇所の調査が必要で、今回の範囲を超えるため採らなかった（列単位の GRANT で anon からの漏えいを先に止めた）。

### 関連

- ADR-0073（身体測定・体力測定の種目定義と最新結果）

---

## ADR-0078: 実況中継の進行中の打席のカウントは `games.live_balls` / `live_strikes` に投球ごとに保存し、現在位置が一致するときだけ使う。走者の暴投による進塁は盗塁と同じ「走者のプレー」（`wild_pitch_advance`、走者1人1行・打席継続中）として記録する

- **ステータス**: Accepted
- **日付**: 2026-10-04

### コンテキスト

- ユーザーの依頼: ホーム画面の実況中継（ライブスコアボード）で、打者の打順と、進行中の打席のボール・ストライクが表示されない。走者が暴投で進塁した場合の入力がない。
- ライブ入力（F-SCR-004）は投球を打席結果の確定時にまとめて `game_play_by_play` に保存するため、進行中の打席のカウントは DB のどこにも無く、プレー記録からの復元（`rebuildStateFromPlays`）では B / S が常に 0 だった。
- 本番の `game_play_by_play.result` は TEXT で CHECK・enum がない（リポジトリの `20260502000005` も同じ）。新しい結果コードの追加に DB 変更は要らない。
- 盗塁は、走者を `batter_id` に入れた打席継続中のプレーとして記録しており（成績で走者に盗塁を付けるため）、2026-09-12 の実戦では盗塁の保存直後の play_number 重複・走者の消失が起きていた。

### 決定

1. **カウントは `games.live_balls` / `live_strikes`**（SMALLINT NOT NULL DEFAULT 0、CHECK 0〜3 / 0〜2、`20261004000004`）に保存する。三振・四球の確認待ち中は画面と同じ 2ストライク・3ボールを保存するため、上限は表示上の最大値とする。
2. **保存のタイミング**: カウントが変わるたび（投球・カウント修正・確認待ち・「カウントを戻す」）に保存し、失敗しても入力は止めない。打席確定・攻守交代・取消・相手得点の増減では既存の得点欄の同期（`persistLineScore`）に含める（打席確定ではこれまで得点が変わったときしか同期していなかったが、毎回同期するようにした）。
3. **順序の保証**: 投球ごとの保存は待たずに送るため、`games` への書き込みをすべて1本のチェーンで直列化する。送信前の投球は値を書き換えて最新の値だけを送り、得点欄の同期を積んだら未送信の投球は送らない。
4. **古い値を出さない**: 表示と再開時は、保存時の `live_inning` / `live_half` がプレー記録から復元した現在位置と一致する場合のみ保存値を使う（`restoreLiveCount`）。
5. **暴投による進塁**: 盗塁と同じく、進塁した走者1人につき1行（`wild_pitch_advance`、`batter_id` は走者、打点 0、`pitch_count` 0）を記録し、打席継続中のプレー（`isAtBatContinuing`）として扱う。複数走者は先の塁から順に、直前の走者を適用した後の状態から1行ずつ作る（`recordWildPitchAdvances`。play_number・走者状況・得点が行ごとに連続し、指定していない走者は動かない）。重なり・追い越しは入力時（`isValidWildPitchAdvance`）とエンジンの両方で拒否する。取消では、打点ではなく走者の生還（プレー後の走者状況にいない）から得点を戻す。
6. **入力の UI**: 「盗塁」ボタンを「走塁」に改め、モーダルで「盗塁・盗塁死」「暴投で進塁」を切り替える。既存の盗塁入力（走者ごとに盗塁・盗塁死・動かないを混在して選べる）は変えない。
7. **成績・表示**: 打席・打数・盗塁・打点に数えない。スコアシート（早稲田式）には盗塁・盗塁死と同じく表示しない。実況中継・公開ライブ速報は「{走者名} 暴投で進塁」（生還時「暴投で生還」）。

### 結果

- **メリット**:
  - 実況中継でカウントが見え、ライブ入力を開き直しても進行中の打席のカウントが戻る。
  - 暴投進塁が盗塁と同じ経路（記録・復元・取消）に乗り、盗塁の成績に混ざらない。
- **デメリット（既知の課題）**:
  - 投球ごとに `games` への UPDATE が発生する（連打は合体して送る）。
  - 投球ごとの保存に失敗すると、次の保存までは直前の値が表示される。
  - 再開時の打席の投球数はファウルを含まない最小値になる。
  - スコアシートでは暴投進塁（と盗塁）を確認できない。
- **代替案**:
  - **投球ごとにプレー記録（`game_play_by_play`）へ投球行を書く**。成績集計・復元・取消の全経路に影響するため採らなかった。
  - **カウントの保存を待ってから次の投球を受け付ける**。入力の遅れが試合中の記録に支障をきたすため、待たずに送り順序だけを保証した。
  - **暴投進塁を盗塁モーダルの選択肢（走者ごとの「暴投」）に混ぜる**。2つ先・本塁への進塁を選べず、盗塁入力の変更にもなるため、モード切り替えにした。
  - **暴投進塁を1行（全走者分）で記録する**。盗塁と記録単位が揃わず、走者ごとの表示・取消ができないため採らなかった。

### 関連

- ADR-0043（相手の攻撃は得点のみを `games` 行に保存）、ADR-0044（`game_play_by_play` の列名は本番が正）

---

## ADR-0079: 公開ページの選手名は公開試合 API がサーバー側（service role）で取得して `teams.show_player_names` に従って返し、未ログインで `players` / `teams` を読めるポリシーは使わない。公開設定3列の既定値は false。交代で入った選手は打順表の退いた選手の直後に同じ打順で入れる

- **ステータス**: Accepted
- **日付**: 2026-10-04

### コンテキスト

- ユーザーの依頼: 代打・代走・守備交代で入った選手が打順表の最後に追加され、代打を出すとその後の打順がずれる。本盗を取り消しても得点が戻らない。公開ページの選手名表示（本番に `players_select_public` が無く選手名が出ない可能性、公開ライブ速報が `show_player_names` を見ていない）。
- ライブ入力（F-SCR-004）は「出場中の選手の並びの何番目か」（`currentBatterIndex`）で現在の打者を引くため、並びの末尾に追加すると代打がその打席に入らず、以降の打順もずれていた。
- 2026-10-04 に本番を確認した結果: `teams` に `public_page_enabled` / `show_player_names` / `show_player_stats` が無く（リポジトリの `20260502000005` が未適用）、公開試合 API の `teams` の取得がエラーになっていた。`players_select_public` / `teams_select_public` も無く、公開試合 API は選手情報が空のまま返していた。結果ページは自分の API を HTTP で呼んでおり 404 だった。
- `players_select_public` を本番に追加すると、選手名を表示しない設定でも Supabase の REST を anon キーで直接呼べば名前が読める。`teams_select_public` は公開ページを有効にしたチームの全列（招待コードを含む）を anon に見せる。

### 決定

1. **公開ページの選手名はサーバー側で取得する**: 公開試合の取得処理（`src/lib/supabase/public-game.ts` の `getPublicGameData`。`/api/public/games/[gameId]` と結果ページで共用）が、チーム設定と選手を service role で取得する。選手はその試合の出場登録（`game_lineups`）の選手だけ、列は id・名前・背番号だけ。`show_player_names` がオフなら名前を null にして返す。試合・出場登録・成績・プレー記録は従来どおり anon キー（公開用の RLS）で取得する。
2. **公開試合の表示条件**: 試合が公開（`is_public`）かつ進行中・終了で、チームの公開ページ（`public_page_enabled`）が有効なときだけ返し、それ以外は 404。
3. **未ログイン向けのポリシーは使わない**: `players_select_public` / `teams_select_public` を `20261004000005` で削除する（本番には無かった）。公開チーム API もチーム設定を service role で取得する。anon の `players` の列 GRANT（`20261004000003`）は変更しない（ポリシーが無いので0行）。
4. **公開設定3列の既定値は false**（ユーザー決定）: 本番には `NOT NULL DEFAULT false` で追加し（既存チームも false）、列があった環境も既定値だけ false にそろえる（既存行は変えない）。公開範囲を狭める側に倒す。
5. **表示**: 名前があれば名前、なければ「#背番号」、背番号も無ければ「選手」（`formatPublicPlayerName`）。結果ページとライブ速報ページで同じルール。
6. **共有と通知**: ライブ入力の共有画面は、チームの公開ページがオフなら URL を出さずに設定画面への案内を出す。試合結果の通知は公開ページがオンのときだけ結果ページの URL を付ける。
7. **結果ページは取得処理を直接呼ぶ**: Server Component から自分の API を HTTP で呼ぶと、本番では呼び先の URL に届かず 404 になっていたため。
8. **交代の打順**: `recordSubstitution` は入った選手を打順表の退いた選手の直後に、退いた選手と同じ打順で入れる（退いた選手は出場していない状態で残す）。同じ打順の選手が打順表で連続するので、再開時・取消時の打者はその連続した範囲にいる出場中の選手から求める（`findActiveIndexOfSlot`）。position_swap は対象外。
9. **取消の得点**: `undoLastPlay` は、本盗・暴投の行は走者が生還したかで1点戻し、相手打席の行では自チームの得点を変えない（`rbis` は相手の得点のため）。

### 結果

- **メリット**:
  - 選手名を表示しない設定のチームの選手名が、API のレスポンスにも Supabase の REST にも出ない。
  - 交代の記録（`game_substitutions`）から打順を復元するため、進行中の試合も再開時に正しい打順になる。
- **デメリット（既知の課題）**:
  - 既定値 false により、既存の公開試合（本番で2件）は各チームが設定画面で公開ページをオンにするまで 404 になる。選手名もオンにするまで「#背番号」になる。
  - service role キーを使うサーバー側の処理が増える。
  - 公開チームページは自分の API を HTTP で呼ぶ方式のままで、本番で 404 の可能性がある。結果ページは `show_player_stats` を見ていない。
- **代替案**:
  - **`players_select_public` を本番に追加する**。設定がオフでも名前が読めるため採らなかった。
  - **既定値を true のままにする**（リポジトリの元の定義）。公開範囲が広がるため、ユーザーの決定で false にした。
  - **交代で入った選手を退いた選手の位置で置き換える**（退いた選手を打順表から消す）。成績集計・スコアシートが退いた選手の情報を使うため、残したまま直後に入れた。

### 関連

- ADR-0077（anon の `players` の列単位の権限）、ADR-0078（暴投による進塁の取消）、ADR-0044（`game_play_by_play` の列名は本番が正）
