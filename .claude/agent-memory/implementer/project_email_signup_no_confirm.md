---
name: email-signup-no-confirm
description: メール新規登録は「Confirm email」オフ運用（2026-10-05 決定）。public.users はトリガーでなくログイン API が作る
metadata:
  type: project
---

2026-10-05 決定: メール確認は行わない（ユーザーがダッシュボードで「Confirm email」をオフにする）。確認待ちで止まった利用者は確認済みにし、登録時のパスワードでログインしてもらう。

**Why:** 新本番（2026-08-10〜）で Confirm email がオンだったため signUp がセッションを返さず、public.users 行が作られず FK（team_members.user_id / teams.created_by）で参加・作成が失敗していた。

**How to apply:** public.users 行は DB トリガーなしで /api/auth/email（ensureUserProfile、ON CONFLICT DO NOTHING）と /api/auth/line（upsert で上書き）が作る。新しいログイン経路を足すときも行の作成を忘れない。GoTrue の 422 user_already_exists は Confirm email オフ時のみで、オン時は identities 空の偽ユーザーが返る（実サーバー未検証、auth-js のパース部分のみ確認）。
