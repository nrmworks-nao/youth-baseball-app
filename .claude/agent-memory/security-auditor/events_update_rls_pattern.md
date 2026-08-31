---
name: events_update RLS WITH CHECK 欠落パターン（解決済み）
description: events_update RLS は USING のみで WITH CHECK なし。20260501000001で修正済み
type: project
---

2回目レビューで解決済み（2026-05-01）。

`20260501000001_fix_events_rls.sql` で USING と WITH CHECK が同一条件で明示された。
`team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid() AND is_active = true AND (permission_group IN ('director', 'captain', 'vice_president', 'coach') OR is_admin = true))` が USING / WITH CHECK 両方に設定された。

**Why:** PostgreSQL では WITH CHECK を省略すると USING が暗黙適用されるが、明示することで将来の保守での見落としを防止。

**How to apply:** events / game_lineups / event_attendances など UPDATE ポリシーのレビュー時は WITH CHECK 欠落を必ず確認する（今後も新テーブル追加時に再発しうる）。

## 2026-08-12 追記: 本当に危険な USING-only の類型（e794895 レビューで精緻化）

WITH CHECK 省略 = 即脆弱ではない（USING が新行にも暗黙適用されるため）。
実際に危険なのは **USING に「変更対象カラムを制約しない枝」がある場合**。
実例: 旧 `players_update_admin_manager_parent` の `OR id IN (SELECT player_id FROM user_children WHERE user_id = auth.uid())` 枝は
id しか見ないため、新行の team_id が何であっても暗黙 WITH CHECK を通過し、
保護者が自分の子の team_id を任意チームへ付け替え可能だった
（20260812000001 で保護者枝に team_id 制約を追加して解消）。
レビュー時は「USING の各 OR 枝が、UPDATE で書き換えうる全カラム（特に team_id）を制約しているか」を枝ごとに確認する。

## 2026-08-30 追記: 列を制約しない WITH CHECK の実例 — team_members の is_admin 昇格

`20260830000002_team_members_left_at.sql` の `team_members_update_admin_vp` は
USING / WITH CHECK とも `team_id IN (SELECT ... FROM team_members WHERE user_id = auth.uid()
AND is_active AND (permission_group IN ('director','president','vice_president') OR is_admin))`。
**team_id しか制約していない**ため、非 is_admin の director / president / vice_president が
PostgREST に直接 `PATCH /rest/v1/team_members?id=eq.<自分の行> {"is_admin": true}` を投げて
サイト管理者へ自己昇格できる。is_admin は要件定義書 2.2 で「チーム設定・LINE連携」「商品管理」を
含む全機能アクセス権であり、どの permission_group よりも強い。
UI 側は `currentMemberIsAdmin` でボタンを出し分けており（settings/members/page.tsx 458行）、
要件定義書 2.1 も「サイト管理者は他のユーザーを…設定/解除できる」= is_admin 限定と読める。
つまり **UI/仕様は is_admin 限定・RLS は管理職ティア全員** という permissive 方向のズレ
（[[permission_mismatch_pattern]] の危険な向き）。本番既存ポリシーでは director / vice_president が
既に同じことをできていたので新規混入ではないが、president がこの PR で追加された。

**RLS だけでは表現しにくい点（重要）:** WITH CHECK から OLD 行は参照できないため
「is_admin を変更したか」は書けない。実現方法は2つ:
1. 列権限で塞ぐ: `REVOKE UPDATE (is_admin) ON public.team_members FROM authenticated;`
   + is_admin の付与/解除は service_role API（呼び出し元の is_admin を検証）に移す。
   このリポジトリの approve/reject API 化と同じ方向で、いちばん確実。
2. ポリシー分割: 非 is_admin 管理職向けポリシーの USING と WITH CHECK の**両方**に
   `is_admin = false` を課す（旧行が admin なら触れない・新行を admin にできない）。

**How to apply:** UPDATE ポリシーを新規作成/書き換えする PR では、
「そのテーブルにセキュリティ判定に使う列（is_admin / permission_group / team_id / is_active）が
あるか」を先に列挙し、各列を誰が書けてよいかを USING と WITH CHECK の両方で説明できるか確認する。

### 同根の第2の実例: 破壊的 API を gate する状態列そのものが書き換え可能

同じ `team_members_update_admin_vp` により、管理職ティア（director/president/vice_president）は
`is_active` と `left_at` も自由に書ける。`20260830000002` の
`team_members_normalize_left_at` トリガは
「true→false で left_at 設定 / false→true で NULL 化」しか正規化しないため、
`is_active` を据え置いたまま `left_at` だけ NULL に戻す UPDATE は素通りする。
結果、在籍中メンバーの行を2回の PATCH（① is_active=false ② left_at=null）で
**「承認待ち」状態に偽装**でき、`POST /api/teams/members/reject` の
「is_active=false AND left_at IS NULL」ガードを通過させられる。
拒否 API は user_children 全削除・記録のない players の物理削除・avatars 削除まで行うため、
`players_delete_admin`（director/is_admin のみ）で守られていた子供データ削除を
president / vice_president が実行できてしまう。

**教訓:** 「API 側の認可はアプリ層で担保、対象行の状態は DB の列で判定」という設計では、
**その状態列を誰が書けるか**まで含めて認可設計になる。破壊的操作の前提条件に使う列は
（a）service_role でしか書けないようにする（列 GRANT を剥がす）か、
（b）遷移をトリガで単調（例: left_at は再入団以外で NULL に戻せない）に固定する。

## 2026-08-30 追記: 5回目レビューで is_admin 昇格・状態列偽装ともに解決

`20260830000002` が「ポリシー分割」案（上記の実現方法2）を採用して解決した。確認内容:
- `team_members_update_site_admin` / `delete_site_admin`（実行者 is_admin かつ在籍・対象は同チーム全行）と
  `team_members_update_admin_vp` / `delete_admin_vp`（実行者 director/president/vice_president かつ在籍・
  **対象行 `is_admin = false` を USING と WITH CHECK の両方に**）の2本立て。
  → 非 is_admin 管理職の自己昇格（新行 is_admin=true が WITH CHECK 違反）とサイト管理者行への干渉が両方塞がった。
- 状態列偽装（is_active=false のまま left_at を NULL に戻して「承認待ち」に見せる）は
  `team_members_normalize_left_at` に `ELSIF OLD.left_at IS NOT NULL THEN NEW.left_at := OLD.left_at` を
  追加して封鎖。4遷移すべてを机上検証済み:
  (true→false, left_at:NULL 同時指定) は COALESCE で now() になり NULL にならない、
  (false→false, left_at:NULL) は OLD 値に戻る、(→true) は NULL 化、(他列のみの UPDATE) はトリガ非発火。
  `is_active` は NOT NULL DEFAULT true なので NULL 経由の抜け道も無い。
- INSERT ポリシー撤去により「自己 DELETE → 任意チームへ director/is_admin で再 INSERT」も消滅
  （team_members の INSERT はすべて service_role API 経由）。

## 2026-08-31 追記: 同型の未解決実例 — posts_update / posts_delete の author 枝

`20260403000001` の posts_update は USING のみ（WITH CHECK 省略＝USING 暗黙適用）で
`author_id = auth.uid() OR team_id IN (director/is_admin のチーム)`。
**author 枝が team_id を制約しない**ため、投稿者は PostgREST 直 PATCH で自分の投稿の
team_id を任意チーム UUID に付け替え可能（NEW 行でも author_id = auth.uid() が真のまま通過）
→ 他チームのフィードへの越境投稿（posts_select はチームメンバー全員に見せる）。
また director 枝は NEW.team_id しか見ないため、director は自チーム内で author_id を
他人に書き換え（なりすまし）可能。3d67be3（投稿編集・削除 UI）のレビューで確認したが
ポリシー自体は本 PR の変更外の既存問題のため Suggestion 扱い。
**修正案:** posts_update を USING/WITH CHECK 明示にし、author 枝にも
`team_id IN (SELECT team_id FROM team_members WHERE user_id = auth.uid() AND is_active)`
を AND で課す（20260812000001 の players 保護者枝と同じ手法）。対応マイグレーション未作成。

**残る穴（Suggestion）:** 承認待ち行（is_active=false / left_at NULL）に対して
管理職が `left_at` を**設定する**方向はトリガの分岐が無く素通りする。設定すると承認 API（left_at IS NULL 必須）も
拒否 API（400 退団済み）も効かず、UNIQUE(team_id,user_id) で再申請もできない塩漬け状態になる。
影響は「拒否できる立場の人間が拒否の代わりに握り潰せる」だけなので Suggestion 止まりだが、
恒久策は ELSE 分岐で `NEW.left_at := NULL`（承認待ち行は常に NULL）を足すこと。
