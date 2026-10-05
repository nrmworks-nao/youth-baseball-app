---
name: invite-login-known-gaps
description: 招待リンク経由のログイン・参加で、2026-09-26 時点で未対応のまま残した既知の問題（新規ユーザーの LINE ログイン後の遷移先、退団者の再参加）
metadata:
  type: project
---

2026-09-26 の「招待リンクから既存メンバーがログインできるようにする」対応（招待ページの所属状況判定を
src/lib/utils/invite-membership.ts に切り出し）では、次の既存の問題はスコープ外として報告のみにした。

1. （2026-09-26 に対応。戻り先は safe-redirect.ts の resolveLoginDestination + login-return-path.ts の Cookie。
   サーバーの遷移先ごとの規則は SERVER_DESTINATION_RULES に追加する）
   新規ユーザー（team_members が 0 行）が招待ページから LINE ログインすると、招待ページに戻らず /onboarding（チーム作成）へ行く。
   - login/page.tsx の resolveLoginDestination が、サーバーの "/onboarding" を redirect パラメータより優先する。
   - LIFF 未ログイン時は liff.login の redirectUri が "/login" 固定で、redirect パラメータ自体が失われる。
2. （2026-09-26 に実装。migration 20260926000001 の rejoin_team_member + トリガの service_role 枝。本番適用が push の前提）
   退団済み（is_active = false かつ left_at あり）のユーザーが同じチームの招待リンクから再参加すると、
   /api/teams/join が team_members を INSERT するため UNIQUE(team_id, user_id) 違反で 500 になる。
   left_at のトリガは「退団済み → 承認待ち」へ戻すことを禁止しているため、再参加は設計から必要。

**Why:** 依頼の範囲（在籍メンバーを /home へ、承認待ちは承認待ち画面へ）を超え、ログイン画面全体や参加 API の設計変更が要るため。
**How to apply:** 招待・ログイン導線の改修を頼まれたら、この2点が未解決か最初にコードで確認し、関係するなら一緒に提案する。
