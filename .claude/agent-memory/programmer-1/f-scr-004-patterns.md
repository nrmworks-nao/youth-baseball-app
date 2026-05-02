---
name: F-SCR-004 ライブスコアブック実装パターン
description: ライブスコアブック入力画面の実装で得た型・設計・ESLintパターン
type: project
---

## 2026-05-02: F-SCR-004 で得た学び

### GameMenuModal の props 設計

GameMenuModal に `gameId` を渡す必要はなかった。navigate はすべてコールバック（`onViewScoresheet`, `onSuspend` 等）で処理するため、モーダルコンポーネント自体は gameId を知らなくてよい。ESLint で `@typescript-eslint/no-unused-vars` の warning が出るので不要な props は削除する。

**Why:** コールバックパターンでコンポーネントの関心分離を保つ

### Substitution 型の `id?` / `created_at?` の扱い

`recordSubstitution` の引数は `Substitution` 型（`id?: string; created_at?: string` 付き）を要求する。`saveSubstitution` の戻り値に id/created_at が付くが、`handleSubstitution` 内では `Omit<Substitution, "id" | "created_at">` を受け取り、`recordSubstitution` に渡す際に `{ ...sub, id: undefined, created_at: undefined }` を spread する方法でキャスト不要に対応できる。

### GameLineup.players の Player 型への変換

`getGameLineups` の戻り値 `GameLineup.players` は `{ id: string; name: string; number: number; position: string } | null` であり `Player` 型と完全一致しない（`Player` には `team_id`, `is_active`, `card_rank` 等が必要）。そのため `l.players as unknown as Player` でキャストする（anyは禁止、unknown経由を使う）。

### モーダルのボトムシートパターン

`fixed inset-0 z-50 flex items-end bg-black/50` で全画面オーバーレイ、内部を `w-full rounded-t-2xl bg-white p-4 pb-8` でボトムシート形式に。Safari の safe area は pb-8 で確保。

### automate strike/walk

投球カウントの自動三振・自動四球は `recordPitch` でカウント更新後に閾値チェックして `handlePlayResult` を呼ぶパターン。ただし state の二重更新を避けるため、自動判定する前に `setGameState({ ...newState, balls: 3 })` 等で表示用の上限を設定してから呼び出す。

### handleGameEnd を useCallback に

`handleGameEnd` は `confirmPlay` から参照されるため、依存配列を正確に設定した `useCallback` でメモ化し、不要な再生成を防ぐ。

## 2026-05-02: F-SCR-004 レビュー指摘修正（バックエンド）

### share_token による OR クエリ

Supabase で `is_public = true OR share_token = ${token}` を実現するには `.or('is_public.eq.true,share_token.eq.${token}')` を使う。filter に文字列補間でUUID を直接埋め込んでも安全（UUIDはRegex検証済み）。

### scorebook-live の ORDER 注意点

`game_play_by_play` の `inning_half` は TEXT 型（'top'/'bottom'）。TEXT のアルファベット順ソートでは 'bottom' < 'top' となり意図と逆になる。`inning` → `play_number` の2段ソートで十分。`inning_half` でのソートは削除する。

### public API の UUID バリデーション

動的ルート `[gameId]`、`[teamId]` 等では必ず `UUID_REGEX` でバリデーションしてから DB クエリを実行する。これにより SQL インジェクション的なパス操作や不正なクエリを防ぐ。

### middleware PUBLIC_PATHS の末尾スラッシュ

`/public` を PATH に含めると `/publicXXX` のようなパスも誤ってマッチする。公開ページのプレフィックスは必ず `/public/`（末尾スラッシュあり）で指定する。

### games_update WITH CHECK

Supabase の UPDATE ポリシーで USING のみ設定すると、team_id を別チームに変更するような横断攻撃が可能になる。必ず `WITH CHECK` も同じ条件で設定すること（USING で読み取り権限、WITH CHECK で書き込み後の状態を検証）。
