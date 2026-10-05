---
name: live-engine-known-bugs
description: ライブ入力（交代の打順・取消の得点）と公開ページまわりで見つけた既存バグの対応状況と、2026-10-04 時点で残っている本番の課題
metadata:
  type: project
---

2026-10-04（実況中継の打順・カウント表示、暴投進塁の実装時）に見つけた既存バグは、同日の別タスクで修正した
（コミットはレビュー APPROVE 後。修正依頼が来たら、まず git log とコードで反映済みか確かめること）。

- 交代で入った選手が打順表の末尾に入る → recordSubstitution が退いた選手の直後に挿入するよう修正。
  再開時の打者は findActiveIndexOfSlot（同じ打順の連続範囲から出場中の選手を探す）で、代走直後の再読み込みも正しくなる。
- 本盗の取消で得点が戻らない → undoLastPlay で stolen_base も isRunnerScoredOnPlay で戻す。
  同時に、相手打席（得点を紐づけた行）の取消で自チームの得点が相手の得点分減るバグも直した（is_opponent_play は 0）。
- 公開ページの選手名 → 公開 API がサーバー側（service role）で選手名を取り、show_player_names=false なら name を null。

**2026-10-04 に本番で確認した公開ページまわりの事実（コーディネーターに報告済み）**
- 本番 teams に公開設定3列が無かった（20261004000005 で既定値 false で追加する方針。ユーザー決定）。
- 本番の公開試合の結果ページ（/public/games/[id]）は、API は 200 なのにページが 404。
  Server Component が自分の API を `NEXT_PUBLIC_SITE_URL ?? VERCEL_URL` で fetch しており届かないため。
  試合の結果ページは getPublicGameData の直接呼び出しに変えた。公開チームページ（/public/teams/[id]）は同じ fetch 方式のまま。
- 本番では anon キーで teams の全行が読める（invite_code を含む）。リポジトリの teams_select_by_invite_code
  （USING invite_code IS NOT NULL、20260330100001）が原因とみられる。未対応。

**Why:** 本番のスキーマ・ポリシーはリポジトリのマイグレーションとずれていることが多く、コードだけ見ると誤認する。
**How to apply:** 公開ページ・anon 権限に触れるタスクでは、anon キーで本番 REST を読み取りだけ叩いて実態を確かめる
（`.env.local` の NEXT_PUBLIC_SUPABASE_URL / ANON_KEY。本番 URL は https://youth-baseball-app.vercel.app、gh api の homepage で判明）。
関連: [[local-verification-harness]]

**2026-10-05 追記（招待コード検索・公開ページ4件の修正、ローカルコミット f53576f〜640ecfd、未 push）**
- teams_select_by_invite_code を削除する 20261005000001 と、anon の lineups/stats/pbp_select_public を削除する
  20261005000002 を追加（本番適用は親担当）。本番では anon で player_game_stats 18行・pbp 23行が読めていた（REST の count で確認）。
- このポリシーに隠れて依存していたのはチーム間連携（チーム検索・プロフィール・お気に入り・メッセージ/練習試合の相手チーム名）。
  /api/teams/basic-info（service role、公開プロフィール・やり取りのある相手・所属チームのみ）に移した。
- /pending のチーム名は teams_select_member（承認待ちも含む想定）頼み。本番の qual に is_active 条件があると名前が出ない。
- 公開ページの「右寄り」は本番 1280px で再現せず（左右 416px で中央）。実際はヘッダー文字と本文カードの 16px ずれ。
