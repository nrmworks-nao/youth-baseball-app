---
name: Error Message Fix & ESLint Cleanup Review Patterns
description: cafbf16（エラーメッセージ固定化）・6adbb79（ESLint59件解消）でのWarning/既存問題記録
type: project
---

## 2026-05-02: cafbf16/6adbb79 レビューで発見したパターン

### Critical（既存・今回差分外）: /api/teams/players が未認証でアクセス可能

- `src/app/api/teams/players/route.ts` が `service_role`（RLS バイパス）で選手名・背番号・学年・ポジション・保護者display_nameを返す
- `middleware.ts` の 19-28行目で `/api` パス全てが認証チェックをスキップ
- API Route 内にも `auth.getUser()` 等の認証チェックが存在しない
- teamId さえ知っていれば未認証ユーザーが選手一覧（子供情報）を取得可能
- 招待フロー（invite/[code]/page.tsx）では `if (user)` ブロック内のみで呼ばれるため UI 上は未認証時に呼ばれないが、直接 curl でアクセスすれば取得できる
- コミット導入: cafbf16 以前からの既存問題（`d062a2d`〜）
- **Why:** middleware で /api を一律スキップする設計になっており、API Route 側に認証ガードを置く想定だが route.ts で未実装
- **How to apply:** `/api/teams/players` などの子供データを返す service_role API には、
  必ず `supabase.auth.getUser()` → `user` 存在チェックを API Route 先頭に追加すること。
  middleware の `/api` スキップに依存しない多層防御が必要。

### Critical（既存・今回差分外）: team-assets バケットが public=true で子供写真が外部公開

- `supabase/migrations/20260331000008_team_branding.sql` で `public=true` で作成
- `src/lib/supabase/storage.ts` の `uploadPlayerPhoto` が `team-assets` バケットを使い `getPublicUrl` を返す
- `players.card_photo_url` に公開 URL が保存され、認証なしで誰でも子供の顔写真にアクセス可能
- `PlayerAvatar.tsx`・`PlayerCard.tsx`・`kids/members/page.tsx` などで表示
- 今回の差分（img → Image 変換）はこの問題を悪化させていない（既存問題）
- `best_plays.photo_url` も同様の懸念（外部 URL を許容する構造）
- コミット導入: `fa1d7ed` および `d062a2d`（既存）
- **Why:** team-assets バケットはチームロゴ・バナー用として公開設計されたが、
  選手カード写真も同バケットに保存されてしまっている
- **How to apply:** `avatars` バケット（private）を新設して card_photo_url をそちらに移行するか、
  team-assets 内に `logos/` と `players/` パスを分けてポリシーで制限する対応が必要。
  次にこのバケット・Storage 設計に触れたレビューサイクルで必ず指摘すること。

### 今回の差分（cafbf16 / 6adbb79）で発見した新たな問題
なし。

### 今回の差分の良い点
- cafbf16: `err.message` → 固定メッセージ置き換えにより、エラーメッセージ経由の情報漏洩を解消
- 6adbb79:
  - `Award` 型の unused import 削除 → 型安全性の改善
  - `oneMonthAgo` / `recentAwards` 変数削除 → 未使用変数によるロジック誤解リスク解消
  - `img` → `next/image` 変換は表示制御には影響なし（セキュリティ上中立）

### 判定の根拠
- 今回の差分自体には新たな Blocker/Critical/Warning なし → APPROVE
- ただし既存問題（team-assets 公開・API認証なし）は別 PR での対応が必要
