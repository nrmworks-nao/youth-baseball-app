---
name: review-conventions
description: レビュー範囲の取り方と、2026-09-23 の各レビュー（#1〜#5・ランキングの絞り込みと内訳）で下した重み付けの判断。再レビューで判定がブレないようにする
metadata:
  type: project
---

複数コミットの feature ブランチをレビューするときは、親エージェントの指示どおり `git diff main...HEAD` を範囲にする（エージェント定義の `HEAD~1` は最後のコミットしか見ない）。作業ツリーの未コミット差分（CLAUDE.md / .claude/ / .db-url）は対象外。

2026-09-23 の第2弾から、運用は main への直接コミットに変わった。その場合の範囲は、未 push のコミット `git diff origin/main..HEAD`。main への push はそのまま Vercel の本番デプロイになるので、コードが新しい RLS ポリシーに依存する場合は「push の前に本番へマイグレーションを適用する」ことを運用上の注意として必ず書く（例: updateInvoice の削除件数チェックは invoice_items_delete がないと全員で失敗する）。

**Why:** 2026-09-23 のレビュー #1 で 4 コミットをまとめてレビューする指示があった。`.db-url` は DB 接続文字列なので差分に含めてはいけない。

**How to apply:** Phase 0 の `git diff --name-only HEAD~1` を `main...HEAD` に読み替える。マイグレーション系のスクリプトも同様。

## レビュー #1 で決めた重み付け（再レビューで一貫させる）

- ユーザー仕様の snippet 由来でも、44px 未満のタップ領域（例: `py-1 text-[10px]` のトグル）は Warning にする。同じ PR 内のピル（ショップのカテゴリボタンと同じ `px-3 py-2.5 text-xs`）に合わせる修正案を出す。
- `bug_reports` / `product_requests` の SELECT RLS が「同チーム全員」なのはユーザー原文の仕様。UI は非管理者に自分の分しか見せないが、RLS を絞るかは仕様判断なので Suggestion 止まり（Warning にしない）。
- （2026-09-24 に解消）members ページの「うち父」と詳細の fatherCount の不一致は、下の「父の人数の統一」で3画面とも同じ関数になった。
- 本番 DB の前提（`user_children` SELECT は同チーム全員に開放、`event_attendances.status` は present/attending/attend/absent/pending が混在、現行 UI は present で書き込む）は親エージェントが read-only で確認済み。リポジトリのマイグレーションからも `user_children_select_team_member` が現行であることを裏取り済み。
- 新テーブルを `Promise.all` で既存ページ（例: admin/shop）に混ぜると、マイグレーション未適用の本番では既存ページごと落ちる。デプロイ順の注意として Suggestion に書く。

## コーディネーターが仕様判断で不採用にした Suggestion（再指摘しない）

2026-09-23 のレビュー #2（修正コミット 69a3d8c、純粋 APPROVE）で、次の 3 点は仕様判断として確定した。

- bug_reports / product_requests の SELECT RLS は同チームメンバー全員に開放したまま（ユーザー原文どおり）
- members ページの「うち父 N人」の文言（監督・コーチを含むセクション内の集計）はそのまま
- bugs ページで currentTeam が null のときに「チーム未選択」分岐へ届かない件は、既存ページと同じパターンなので対応しない

**Why:** コーディネーターから「再指摘は不要」と明示された。
**How to apply:** このブランチや同じ機能の後続 PR で同じ点を再び Warning や Suggestion にしない。

- 会計まわりの既存の問題（2026-09-23 第2弾で確認）:
  - invoices / invoice_items / payments の is_active 欠落と、編集ページがエラー内容を捨てていた件は、第3弾（未コミット差分のレビュー、20260923000004/5）で解消済み。
  - 請求の編集・キャンセルの権限の食い違いは、第4弾（2026-09-23、未コミット差分・純粋 APPROVE）でユーザーが「is_admin・監督・会長・副会長・会計の5ロール」に決め、解消した。会費設定・請求・入金記録・収支台帳（ledger_entries）がすべて5ロール。画面は roles.ts の ACCOUNTING_MANAGER_GROUPS → canManageFees / canRecordPayments、RLS は 20260923000006（14本、在籍条件・TO authenticated 付き）。以後、会計のロール条件がこの5ロールからずれていたら指摘する。
  - 第4弾でスコープ外と明示された点（canViewLedger の4ロール直書き、fee_settings_select_team の在籍条件なし、PC サイドバーの「会計」の常時表示、CLAUDE.md の古い記述）は、第5弾（2026-09-23、未コミット差分・20260923000007、指摘なしで APPROVE）で全部解消した。以後は layout.tsx の SIDEBAR_ITEMS と menu/page.tsx の MENU_ITEMS の表示条件が一致しているかを確認する（片方にしかない項目 = サイドバーのホーム/カレンダー/連絡、メニューのチーム間メッセージ/練習試合、はユーザー判断で現状維持）。
  - CLAUDE.md にはユーザーの未コミット変更（エージェント8体→2体など）が残っている。特定の hunk だけをコミットする指示のときは、その hunk を抜き出したパッチを `git apply --cached --check --recount` で確かめられる（`git add -p` は対話式なので使えない）。

## 第3弾（2026-09-23、未コミット差分・純粋 APPROVE）で決めた扱い

- 範囲の指示が「作業ツリーの未コミット差分」のときは `git diff -- src supabase` と未追跡のマイグレーションを見る（HEAD~1 でも origin/main..HEAD でもない）。
- UPDATE ポリシーに WITH CHECK がないのは、ユーザーが「現状維持」と指定した場合は Info 止まり。PG は WITH CHECK がなければ USING を更新後の行のチェックにも使うので、実害はない。
- 既存ポリシーを付け替えるときに `TO authenticated` を足すのは許容する（anon は auth.uid() が NULL で元々通らない。LINE ログインも Supabase Auth のセッションなので authenticated になる）。
- 「今日」の日付を UTC で作るパターン（`toISOString().split("T")[0]` / `.slice(0,10)`）の除外判断: weekly-ranking の cron（`0 9 * * 1` UTC は JST と同じ日付）、recurrence.ts の JST 壁時計 Date、milestones.ts の detectAllMilestones（呼び出し元なし）は、いずれも妥当と判断した。
- 本番未適用のマイグレーションを同じファイルのまま修正するのは許容した。ファイルが冪等（DROP POLICY IF EXISTS → CREATE）なので、どこかで旧版が適用済みでも再実行すれば新しい定義になる。

## ランキングの絞り込み・内訳（2026-09-23、未コミット差分・1回目 APPROVE_WITH_WARNINGS → 2回目 純粋 APPROVE）で決めた扱い

- 2回目で W1（scroll-mt-32 に変更）・W2（getTeamFitnessRecords を RankingFitnessRecord[] に統一。kids/fitness は measured_at と体力の項目しか使わないので影響なし）・I2（コメント）が解消した。残りの Info と Suggestion は任意なので、再レビューで Warning に格上げしない。

- テスト未追加は指摘しない: Vitest の導入が npm 10.9.8 の内部エラー（edgesOut）で失敗し、ユーザー指示どおり見送った。確認するのは package.json / package-lock.json が HEAD と同じことだけ。
- 集計の同一性は、scratchpad の jiti スクリプト（node_modules/jiti に `@` → src のエイリアスを渡す）で旧ロジックと新ユーティリティを乱数データで突き合わせて確かめた。TZ=Asia/Tokyo で旧と完全一致、差分は JST/UTC 境界だけ（JST 基準への変更はユーザー判断）。
- モバイルの sticky ヘッダーはバナー h-20 と「ユーザー名（役割）」の行（py-1 + text-sm で約 28px）で、合計約 108px。scrollIntoView の scroll-margin はこれ以上必要（scroll-mt-24 = 96px は不足として Warning にした）。
- 実装者が挙げた小さな追加（案内文・条件表示・10rem の折り返し・既存ボタンへの aria-pressed/type/グループのラベル）は機能の追加ではないので、仕様外として扱わない。
- 既存の文言「※ 打席数10以上」（実際は打数で判定）、体力指標でも期間ピルを表示する件、PostgREST の 1000 行上限でのページングなし（コード全体に .range() がない）は、変更前からのものなので Info にとどめる。

## 父の人数の統一・ランキングの空表示・内訳の自動スクロール削除（2026-09-24、未コミット差分・1回目で指摘なし APPROVE）

- 父の人数の定義はユーザー決定で確定: 「参加」と回答した player_id なし・user_id ありの行の user_id のうち、そのチームの user_children.relationship = '父' を持つ人（ロール・在籍で除外しない = 監督・コーチの父も数える）。3画面（カレンダー・イベント詳細・参加者一覧）とも events.ts の `countFathersByEvent(teamId, rows)` を通す。詳細では「うち父 N人（監督・コーチを含む）」を3区分の下の独立行に出す（保護者行の参加数を超えうるのは仕様）。これらを再指摘しない。
- ランキングの足切り（打数10）は据え置きがユーザー決定。率系で絞り込み後の成績があって0人のときだけ「打数10以上の選手がいません」。文言は中立でキッズ表現ルールに抵触しないと判断した。
- 内訳カードへの自動スクロール（flushSync + scrollIntoView・scroll-mt ラッパー）はユーザー指示で削除済み。上の「scroll-mt は 108px 以上」の基準は、再導入されない限り適用しない。
- 残した Info: カレンダーの event_attendances 一括取得は PostgREST の 1000 行上限でページングなし（ADR-0053 のデメリットに既知の課題として記載済み）。参加者一覧は user_children を2回引く（バッジ用と父の人数用）。どちらも Warning にしない。

## 選手写真の拡大表示・招待リンクからのログイン（2026-09-26、未コミット差分・1回目 APPROVE_WITH_WARNINGS → 2回目 純粋 APPROVE）

- W1: PlayerPhotoUpload の「写真を変更／設定」ボタンが `text-xs` のみ（高さ約16px）。アバタータップでの変更を廃止して唯一の入口になったので 44px 基準で Warning にした。2回目で inline-flex min-h-11 px-3 text-sm + フォーカス枠に修正され解消。
- 妥当と判断した実装者判断（再指摘しない）: 承認不要チームでも参加完了画面を1枚挟む（案内文を出すため。要件定義書 F-AUTH-004 手順6の記述更新はドキュメント側の作業）、期限切れ・無効の招待ページにもログイン案内を出す。
- 共通 ImageLightbox の背景は bg-black/80。2回目で任意の backdropClassName（省略時 bg-black/80）が追加され、PlayerPhotoUpload は bg-black を指定。既存3か所は従来どおり。
- src/components/features/auth/add-to-home-screen.tsx は既存（add4c72、ログイン画面用）で今回の差分ではない。
- team_members の状態判定は is_active と left_at の組で行う（承認待ち = is_active=false かつ left_at IS NULL）。approve/reject/leave・members.ts もこの定義で揃っている。

## 連絡詳細の既読一覧を read_at 降順に（2026-09-26、未コミット差分の posts.ts getReadStatuses のみ・1回目で指摘なし APPROVE）

- 本番の列定義は MCP が使えない環境でも間接的に裏取りできる: markAsRead が毎回 read_at 付きで upsert し、画面も rs.read_at を表示しているので、本番に read_at がなければ詳細ページ自体が既に落ちている。リポジトリ定義は TIMESTAMPTZ NOT NULL DEFAULT now()。
- 「同時刻は user_id で並べる」二次キーと nullsFirst: false（NOT NULL なので実質無効だが防御的）は妥当として再指摘しない。

## 招待ページからの LINE ログインの戻り先（2026-09-26、未コミット差分・1回目で指摘なし APPROVE）

- 戻り先は safe-redirect.ts の getSafeRedirectPath（/ 始まり・// 不可・\ 不可・制御文字不可・URL 解決でオリジン不変）で検証し、login-return-path.ts が Cookie login_return_path（Max-Age 600・Path=/・SameSite=Lax・https で Secure）で LINE 認証画面をまたいで引き継ぐ。優先順は ?redirect= → Cookie。サーバーが /onboarding のときだけ規則表（SERVER_DESTINATION_RULES）で招待ページを優先。後続の承認待ち振り分けはこの表に足す想定。
- "/.//evil.com" のようなパスは通るが、ブラウザでは同一オリジンの //evil.com パスに解決されるので問題なしと確認済み（jiti で実関数を実行）。
- Suggestion 止まりにした点（再レビューで Warning に格上げしない）: LINE 認証を放棄した後 10 分以内に素の /login（ログアウト直後など）からログインすると残留 Cookie の招待ページへ進む（同じブラウザで本人が開いた招待ページで、在籍者は招待ページが /home へ送るため実害は小さい）。ログアウト時の削除や Path=/login への限定は任意。

## 退団済みメンバーの再参加（2026-09-26、未コミット差分・20260926000001 + join/route.ts・1回目 APPROVE_WITH_WARNINGS）

- 確認済みで妥当: トリガの service_role 枝（current_user 判定。authenticated・postgres からは退団済み → 承認待ちに戻せないことを postgres:16 で確認）、rejoin_team_member の GRANT（anon/authenticated は permission denied）、条件付き UPDATE による同時実行の 409、created_at 巻き戻しの .eq("created_at") 限定、playerIds をこの申請分だけにした変更（招待ページの写真対応付けはむしろ正確になった）。
- W1: 拒否 API が申請者の user_children をチーム単位で全削除するため、再参加の申請を拒否すると「申請前からあった紐づけ」（退団前の子）まで消え、team_members 行（退団履歴）も物理削除される。修正案は unlink に `.gte("created_at", claimedMember.created_at)` を足す（upsert は既存行の created_at を変えない）。行の削除は仕様判断として記録すれば可。
- 以前の紐づけが承認後に効力を取り戻すのは、退団後も紐づけを残す既存方針（players.ts のコメント）と一致するので指摘しない。退団済みの子（players.is_active=false）を招待フォームで選べず新規登録になる件は仕様外として Info。
- 本番の MCP（execute_sql）はこのセッションのツールに無かった。本番の関数・トリガ定義は未確認として報告した。
- 2回目（指摘なしで純粋 APPROVE）: W1 は previous_left_at 列（rejoin で旧 left_at を保存、reject で書き戻し・新規は IS NULL 条件で削除）と user_children の .gte("created_at") 限定で解消。postgres:16 で冪等性（2回適用）・PostgREST 形式の文字列での eq 一致・承認→再退団→再参加で値が上書きされることを確認。
- Suggestion/Info 止まりにした点（再指摘で格上げしない）: approve で previous_left_at を消さない（承認待ちに戻る経路は rejoin だけで必ず上書きされるので誤った日付には戻らない。衛生面の任意修正）、管理職がクライアント UPDATE で previous_left_at を書ける（行の DELETE 権限が既にあるので権限拡大なし）、select * で同チームに見える（left_at と同程度の情報）、reject と再申請が数 ms で重なる競合、ハード削除済みメンバーの古い紐づけが新規申請の拒否で消えなくなった件。

## 承認待ちの人のログイン後の振り分け（2026-09-26、未コミット差分・1回目で指摘なし APPROVE）

- 遷移先は invite-membership.ts の resolveMembershipDestination（在籍中 → /home、承認待ちのみ → /pending、それ以外 → /onboarding）に一本化。サーバー（login-destination.ts の getLoginDestination、LINE・メール API 共通）は取得失敗時 /home（(main) ガードが振り分け直す）。(main) ガードは失敗時 /onboarding、/onboarding は失敗時に再試行画面（フォームを出さない）。/pending は失敗時に再試行画面。この組み合わせでループしないことを確認済み。
- safe-redirect.ts の規則表: /pending は招待ページの戻り先だけ優先、それ以外は /pending。jiti で実関数を確認済み。
- /pending を PUBLIC_PATHS に入れるのは /onboarding と同じ扱い（データは全部クライアントから RLS 越しに本人の行だけ取得）で妥当。
- Suggestion 止まり（再指摘で格上げしない）: PendingApprovalNotice の h1 の下に NextLoginGuide の h3（見出しレベル飛ばし）、共通 ErrorDisplay の「再試行」ボタンが h-10（40px、既存の共通部品）、getSession のエラーを未ログインと同じ3回で /login に送る（/onboarding と同じ既存方式）。
- 既存の RLS の広さ（teams_select_by_invite_code が invite_code のある全チームを誰にでも見せる、teams_select_member に在籍条件なし）は今回の差分が広げたものではないので Info。

## メンバー管理の一覧を表示名順に（2026-09-28、未コミット差分・member-sort.ts + members/page.tsx・1回目で指摘なし APPROVE）

- ユーザー決定: 読みの列は追加せず display_name だけで並べる（漢字が読み順にならないのは了承済み）。日本語（かな・漢字始まり）→ その他（ローマ字等、en Collator・大小無視）→ 空/null。先頭の記号・空白・結合文字は無視。同値は安定ソートで created_at 順。並べ替えは表示側（getTeamMembers は会計2画面と共用）。承認待ち・保護者表示・保護者候補の Select は並びを変えない（実装者判断・妥当）。
- jiti で29件の境界値を全三つ組で確認し推移性違反 0（Node ICU 78.2）。
- Info 止まり（再指摘で格上げしない）: 「ー」「〆」始まり（Script=Common）はその他グループ、記号だけの名前はその他グループの先頭、「々」始まりは日本語グループの先頭、数字始まりはその他グループ。いずれも仕様の範囲外の端のケース。

## チーム管理者の自動付与・個別付与（2026-09-28、未コミット差分・2コミット分・1回目 両方 APPROVE_WITH_WARNINGS）

- 前提: is_admin は BEFORE トリガ（sync_is_admin_team_members）で is_active AND (役員 OR is_admin_manual) に自動計算。AFTER トリガ（guard_last_admin_team_members、SECURITY DEFINER）が在籍中チーム管理者0人の UPDATE を P0001 で拒否。postgres:16 で、再参加リセット・巻き戻し・自己付与不可・自己降格/自己退会/複数行更新の拒否・冪等性（0001/0002 を2回適用）を確認済み。
- 役員（director/president/vice_president）は全員自動で is_admin になるため、team_members_update_admin_vp（非 is_admin の管理職枝）は在籍者について実質使われない。WITH CHECK は BEFORE トリガ後の行で評価されるので、この枝で is_admin_manual=true は書けない。
- W（コミット1）: is_admin を「サイト管理者」と呼ぶコメントが roles.ts（26/52/81行）・usePermission.ts・bugs/page.tsx:207・bug-reports.ts/product-requests.ts に残った。bugs/shop の画面文言は将来の全チーム横断サイト管理者を指す想定として親が意図的に残した（Info 止まり）。
- W（コミット2）: 再参加スナップショットに is_admin_manual を足す型を route.ts 内の交差型にした。types/index.ts の TeamMemberRejoinSnapshot（「再参加で書き換える列を含める」）に足すのが筋。is_admin は巻き戻しで使わなくなった。
- Suggestion/Info 止まり: 最後の1人チェックの同時実行競合（READ COMMITTED で2人が同時に互いを外すと0人になりうる。teams 行の FOR UPDATE で直列化可）、役員→非役員への役割変更で管理者が外れる旨の UI 注記なし、役員の is_admin_manual=true が役員中は解除不能（降格後に「管理者解除」で見える）、shop_* のグローバル RLS が「いずれかのチームの is_admin」で、自動付与により対象が全チームの役員に広がる（チーム作成で誰でも is_admin になれる既存の穴と同程度）。
- 2回目（両コミットとも指摘なしで純粋 APPROVE）: W1 はコメントを「チーム管理者（is_admin）」に統一して解消。W2 は TeamMemberRejoinSnapshot に is_admin_manual を足し is_admin を外して解消（route.ts の交差型と select の is_admin を削除。巻き戻しは is_admin_manual だけ明示的に書くので、トリガの互換の読み替えは働かない）。bugs:152・shop:193/199 の「サイト管理者」は意図的な据え置きで Info。親が本番に 0002 を適用済み、本番の team_members の UPDATE ポリシーは update_admin_vp / update_site_admin の2本でリポジトリと一致していると報告した。
- （1回目時点）本番の MCP（execute_sql）はこのセッションにも無かった。0002 は本番未適用で、0001 だけ適用済みの本番では退団済みの個別付与者が再参加で管理者に戻る穴が今開いている → push 前（できれば即時）に 0002 を適用するよう書いた。

## サイト管理者の判定とショップ管理の移行（2026-09-28、未コミット差分・useSiteAdmin + 20260928000003・1回目で指摘なし APPROVE）

- サイト管理者 = platform_admins（全チーム横断）、判定は public.is_site_admin()（anon は EXECUTE 不可）。team_members.is_admin（チーム管理者）とは別。useSiteAdmin はマウント時1回の rpc、失敗・例外は false（ユーザー指示どおり）。supabase-js はセッションがないと anon キーで送るので、セッション復元失敗時はサイト管理者でも false → /shop に戻される。fail-closed なので Suggestion 止まり。
- 範囲外として Warning にしないと判断した点（ユーザーの指示「チームおすすめは変更しない」と、product_requests の RLS 変更には新マイグレーションが要るため）: product_requests の UPDATE がチーム管理者限定（サイト管理者でも他チームの分は見えない・承認できない）、「サイト管理者に伝えられます」の文言、非公開にした商品のピン留めカードが非管理者に名前なし「¥〜」で出る（0003 の SELECT 絞り込みによる後退。直し方は仕様判断）。親にユーザー判断として上げるよう書いた。再レビューで Warning に格上げしない。

## 商品リクエストの宛先をサイト管理者に（2026-09-28、未コミット差分・20260928000004 + product-requests.ts・1回目で指摘なし APPROVE）

- ユーザー決定: SELECT は本人 or is_site_admin()、UPDATE は is_site_admin() のみ + 列単位 GRANT UPDATE (status)、一覧は SECURITY DEFINER の get_product_requests_for_site_admin()（チーム名・表示名だけ、非サイト管理者は 42501、EXECUTE は authenticated のみ）。本人向け一覧画面は作らない。チーム管理者は関与しない。
- postgres:16 で確認済み: 2回適用で冪等、本人は自分の行だけ・チーム管理者は他人の分0件、status 以外の UPDATE は permission denied、pending 条件の二重更新は 0 行、anon / service_role は関数を実行不可。
- Suggestion 止まり（再指摘で格上げしない）: INSERT は変更しない仕様のため、メンバーが status='approved' や created_at を指定して挿入できる（既存。影響は本人のリクエストだけ）。TRUNCATE / DELETE の既定権限は PostgREST から TRUNCATE できず DELETE ポリシーもないので対象外。RPC 結果も PostgREST の max-rows 上限を受ける（既存方針どおり Info）。

## 予定の作成・編集・表示の5点（2026-09-28、未コミット差分・20260928000005 + calendar/home・1回目 APPROVE_WITH_WARNINGS）

- 地図リンクの JS 正規表現（map-link.ts）と DB の CHECK は、postgres:16 で40件の境界値を突き合わせて一致を確認（JS が NBSP・FEFF・C1 を追加で弾く＝アプリ側が厳しい方向のみ。長さ2000/2001も一致、2回適用で冪等）。
- W: 「ホスト直後が / ? # か終端」だけではパスのドットセグメントを弾けない。`https://goo.gl/maps/../xxxx`（%2e%2e も）はブラウザで goo.gl/xxxx（汎用短縮URL）に、`google.com/maps/../url?q=` は google.com/url になる。書けるのは events の INSERT/UPDATE 権限者（parent 以外の役員・コーチ等）だけなので Warning。表示側も isValidMapUrl で再検証しているので、アプリ側の修正だけで既存データにも効く（DB の CHECK 追加は任意）。
- 妥当と判断した実装者判断（再指摘しない）: 同時刻の許可、場所名なし＋地図リンクはエラー、練習なしで集合場所の地図リンクを NULL、一覧は after:absolute の行リンク＋relative z-10 の地図ボタン（truncate の overflow は containing block が外側なので after を切らない）、送信中はモーダルを閉じられない、日跨ぎの旧データは「22:00〜10/4 01:00」。
- Suggestion/Info 止まり: 新規 PendingAttachmentPicker の hidden file input（既存の編集モーダルと同じパターンでキーボード到達不可）、見出し用 label が control と未関連、一覧の地図ボタンの名前が行ごとに同一・新規タブの告知なし、編集で場所を空にしても location が undefined で消えない既存挙動、HEIC は EXIF 除去されない既存挙動、練習なしの既存添付を編集モーダルから消せなくなった件。
- 2回目（指摘なしで純粋 APPROVE）: W1 は regex に加えて new URL 正規化後の hostname/pathname で再判定して解消（maps.app.goo.gl はホストのみ、goo.gl/google.* は /maps 配下のみ、maps.google.* は / か /maps 配下のみ）。jiti で 40件（正規リンク17・拒否すべき21・端2）を確認し不一致0。アプリは「DB と同じ regex AND 追加条件」なので DB より厳しい方向のみ。Info 止まり: `maps.google.com/maps/..%2furl` は WHATWG ではドットセグメントでないので通る（Google 側が %2f を復号しない限り無害）、DB に直接入った `..` 付き値は表示で名前検索にフォールバックし、編集保存時にエラーになる。

## ホーム「直近の予定」の地図ボタンを名称リンクに（2026-09-28、未コミット差分・home/page.tsx・1回目で指摘なし APPROVE）

- ユーザー決定: 場所名・集合場所名そのものを地図リンク（buildMapHref、青字下線、rel=noopener noreferrer）にし、行は min-h 44px。カレンダーのリスト・詳細は EventMapLinks のまま。行間が広がる件は実装者判断として妥当（旧: 文字2行＋44px ボタン行 ≒ 80px → 新 88px で差は小さい）。
- Suggestion 止まり（再指摘で格上げしない）: 地図リンクに hover しても行の hover:bg-gray-50 が付く、1〜2文字の名称だとタップ幅が狭い（高さは 44px）、aria-label が予定名始まりで見えている名称は途中（包含はしているので 2.5.3 は満たす）。

## カレンダーのリストも名称リンクに・MapNameLink 共通化（2026-09-28、未コミット差分・1回目で指摘なし APPROVE）

- MapNameLink（map-name-link.tsx）にホームのクラス・aria-label・title をそのまま移した。ホームの差分は場所行の <p> に text-gray-400 が付いただけ（中身はリンクのみで青字が上書きするので見た目は同じ）。EventMapLinks は削除、src/ に参照は残っていない（docs の ARCHITECTURE/FEATURE_MAPPING/CHANGELOG には残る → 承認後のドキュメント更新で直す前提で Info）。
- Suggestion 止まり（再指摘で格上げしない）: 過去の予定は Card の opacity-50 で青字もコントラスト約2.3:1（既存のグレーアウト仕様、下線で判別可、旧ボタンも同じく薄かった）、名称リンクに hover してもカードの hover:bg-gray-50 が付く（ホームと同じ）。

## 名称リンクの上下の余白を詰める（2026-09-28、未コミット差分・MapNameLink の extendTop/extendBottom・1回目で指摘なし APPROVE）

- ユーザー決定: 行の min-h 44px をやめ、行の高さ 16px（text-xs）＋ ::after の上下 2px で当たり判定を広げる（レイアウトは広げない）。場所名＋集合場所名リンクが続くときは境目で互いに広げない。:has() は使わない。前回までの「44px」方針はユーザーが明示的に置き換えたので、当たり判定の高さ（単独 20px、2行続き 18px ずつ）を Warning にしない。
- 確認済み: 表示条件と props 判定は meetingPlaceLinkName で一致（練習なし・集合時間なし・場所なし・集合場所なしの全組み合わせ）。::after は a の relative z-10 の重なりの中なので詳細リンク（位置指定なしの Link の after:inset-0）より上。
- Suggestion/Info 止まり（再指摘で格上げしない）: WCAG 2.5.8（24px）は単独20px・2行続き18pxで数値上は届かない（インライン例外に近い扱い、誤タップ時は詳細が開くだけで害は小さい）。docs（FEATURE_MAPPING F-CAL-002・CHANGELOG の「高さ44px」記述、props 一覧）は承認後のドキュメント更新で直す前提。

## ホーム「直近の予定」を「最新の連絡」と同じレイアウトに（2026-09-28、未コミット差分・home/page.tsx + MapNameLink の className・1回目で指摘なし APPROVE）

- ユーザー決定: バッジ単独行 → 題名（連絡と同じ p.mt-0.5.truncate.text-sm.font-medium）→ 日時 → 場所 → 集合。場所・集合の行は text-gray-500（MapNameLink に className、cn=twMerge で text-gray-400 を上書き、カレンダーは渡さないので不変）。名称リンク自体は青字下線のまま（MapNameLink の見た目は変えない指示）。押下時は連絡と同じ hover:bg-gray-50 のみ（has-[a:active] は地図リンク押下でも行が変わるので付けない）→ 妥当として再指摘しない。
- 確認済み: 題名の truncate を <p> に移しても Link の ::after は containing block が外側の relative div なので overflow で切られない。読み上げ順バッジ→題名は変更前と同じ DOM 順（連絡も同じ）。
- Info 止まり: 連絡は行全体が <a> なのでモバイルのタップハイライトが行全体に出るが、予定は題名リンク（インライン＋::after）なので出方が異なりうる（既存構造、今回の差分で変わっていない）。

## 名称リンク・題名リンクの min-h-0! / min-w-0!（2026-09-28、未コミット差分・map-name-link.tsx + calendar/page.tsx・1回目で指摘なし APPROVE）

- 原因は確定: globals.css の `button,a,[role=button],... { min-height:44px; min-width:44px }` は `@import "tailwindcss"` の後で @layer の外に書かれており、ビルド後の CSS でもトップレベル（layer なし）。layer なしは @layer utilities に勝つので、a / button に付けた min-h-0 / min-w-0 は効かない。打ち消すには `!` 後置（Tailwind 4.2 で `!important` 付きで出力、twMerge 3.5 でも保持を確認）が必要。
- 過去の「min-h 44px」「min-w-0」前提のレビュー（上の各節）は、この全体指定で実際には 44px が効いていた点を見逃していた。a / button の見た目の高さ・幅を測るときは globals.css を読み込んだ実物の CSS で確認する。
- 妥当と判断（再指摘しない）: global を @layer base に移す案はアプリ全体に波及するため今回の範囲外、2か所だけ打ち消すのが最小。min-w-0! で1〜2文字の名称のタップ幅が 44px → 文字幅に戻る点は、以前から Suggestion 扱いの「短い名称は幅が狭い」と同じ設計意図（Suggestion 止まり）。他画面で min-h-0 等が効いていない可能性は今回の差分と無関係（Info）。

## 身体測定・体力測定の修正・削除と最新結果（2026-09-29、未コミット差分・20260928000006 + measurements 部品・1回目 APPROVE_WITH_WARNINGS）

- postgres:16 で 20260928000006 を2回適用（冪等）し、23ケースで確認済み: 監督は自チームのみ・player_id 付け替えは 42501、保護者は自分の子の身体測定のみ更新・削除可（他の子は0行、team_id・player_id の付け替えは 42501）、退団保護者・承認待ちコーチ・他チーム監督は0行、体力測定は保護者不可・is_admin の保護者は可、ALL ポリシーも消える。UI の canEdit（useCurrentTeam は在籍中のみ + playerTeamId === currentTeam.id）と一致。
- W: 編集フォームへの scrollIntoView が scroll-mt-4 で、モバイルの sticky ヘッダー（約108px）の下にフォーム上部（見出し・測定日）が隠れる。上の「scroll-mt は 108px 以上」の基準を適用した。
- 履歴の編集可能な行は、日付セルの button が globals.css の min-height 44px を受けるので 44px ある（td の py-1.5 だけを見て 28px と誤認しない）。押せない行は 28px で問題なし。
- 差分の関数は jiti で確認（順不同入力・欠けた記録の読み飛ばし・±0回・50m走の向き・150.5 の小数桁）。赤＝悪化の色はユーザー指定なのでキッズ表現で指摘しない。
- Suggestion/Info 止まり: 保存成功後の再読み込み失敗で「保存に失敗」表示（身体測定の新規は再送で重複しうる）、sticky の日付セルが bg-white で行の hover 色が付かない、record.team_id が選手の現チームと違う古い行は編集フォームが開くが RLS で0行、体力測定の SELECT はチーム全員（既存仕様）、sprint NUMERIC(5,2) と MAX 1000 の端（999.995）。
- 2回目（指摘なしで純粋 APPROVE）: W は window.scrollTo({top:0}) で解消（(main)/layout はウィンドウスクロール、main は overflow-x-clip のみでスクロールコンテナにならない。フォームは内容の先頭）。保存・削除と再読み込みを別 try に分け、再読み込み失敗は role=status の reloadError（次の成功した再読み込みまで残る）。古い一覧から削除済みの行を開いても RECORD_NOT_CHANGED_MESSAGE で止まる。Info 止まり: 条件付きで挿入する role=status は読み上げられないことがある、保存中もヘッダーの「閉じる/+記録」は押せる（保存成功でフォームが閉じるだけで害なし）。

## マイ選手カードのトレーディングカード化（2026-09-29、未コミット差分・card_image_url + html-to-image・1回目 REQUEST_CHANGES）

- C: html-to-image（1.11.13）は複製の root に getComputedStyle をそのまま写すため、mx-auto の root は auto マージンが px（使用値）で入り、foreignObject（幅＝border-box 幅、x=0）内で右にずれて切れる。viewport が max-w-sm+32px（417px）を超える PC・タブレットで発生。直し方は options.style={margin:"0"} か、ref を margin のない内側要素に付ける。html-to-image を使う差分では root の margin/transform を必ず見る（ヘッドレス Chromium は libnspr4 がなく起動不可だったので、ソース（es/clone-node.js・es/util.js の nodeToDataURL）で確認した）。
- W: トーストが bottom-6 でモバイルの下部タブ（fixed bottom-0 h-16）に重なる。既存の shop/bugs は bottom-20 lg:bottom-6。
- W（子供データ保護）: ダウンロード・LINE共有が canEdit でなく閲覧者全員に出る（/kids/members から他の子のカードも開ける）。子供の写真を端末外に出す操作は本人の保護者・管理者に限るよう求めた。ユーザーが「全員可」と決めたら再指摘しない。
- 確認済み（再指摘しない）: EXIF は canvas 再エンコードで必ず落ちる（元ファイルは送らない）、HEIC は Safari 以外でデコード失敗→日本語エラー、decodeImageFile の objectURL は両経路で revoke、downloadBlob は 60 秒後 revoke、写真は data URL で取り込み url 一致の結果だけ使う、身体測定は RLS で他の保護者には「-」、reject route の -card.jpg は拡張子固定で整合。
- 2回目（指摘なしで純粋 APPROVE）: C は mx-auto/max-w-sm を外側ラッパーへ移し、ref 要素はマージンなし＋toBlob の style.margin="0"（apply-style.js で複製の root に適用されることを確認）で解消。W は bottom-20 lg:bottom-6、ダウンロード・共有は canEdit のみ表示＋ハンドラ冒頭でも確認（オーナー判断で本人の保護者・管理者に限定）で解消。fetchImageAsDataUrl に AbortController で 15 秒のタイムアウトを追加（本文の読み込みまで含む）、アプリ内ブラウザ向けの常設案内文を追加。Suggestion 止まり: 署名 URL の発行（createSignedUrl）はタイムアウトの外、box-shadow は画像の外にはみ出して写らない（修正前と同じ）。

## カード写真に ImageCropper（2:3）を使う（2026-09-29 第3弾、未コミット差分・card-image-resize.ts・1回目で指摘なし APPROVE）

- ユーザー決定: 中央の自動切り抜きを廃止し、アイコンと同じ ImageCropper を aspectRatio 2/3 で使う。HEIC/HEIF は PlayerPhotoUpload と同じく切り抜きを省いて直接アップロード（保存画像は 2:3 にならず、カード枠の object-cover で中央表示）→ 実装者判断として妥当、再指摘しない。
- 確認済み: react-image-crop 11.1.2 の makeAspectCrop は初期範囲を画像内に収める（縦長写真で 90% 幅×1.5 が 100% を超えても高さ側で詰める）。ImageCropper の objectURL は useMemo+useEffect で revoke。どの経路も createCardImageJpeg の canvas 再エンコードを通るので EXIF は落ちる。ImageCropper・PlayerPhotoUpload・settings・invite は無変更。
- Suggestion/Info 止まり: JPEG 0.9（切り抜き）→ 0.85（保存）の二重圧縮、ImageCropper は元画像の実寸で canvas を作るため巨大写真で iOS の canvas 上限に触れうる（アイコン側と共通の既存挙動）、docs の「縦長（2:3）写真」は HEIC 経路では厳密に 2:3 でない。

## マイ選手カードを1画面に収める（2026-09-29 第4弾、git diff HEAD・1回目 APPROVE_WITH_WARNINGS）

- 高さの見込みは layout と一致を確認: TeamBrandingHeader = h-20 + ユーザー名行 py-1+text-sm(20) = 108（lg:hidden）、下部タブ = h-16 + border-t = 65（safe-area の padding は h-16 の内側なので高さは不変）、ページ見出し py-3+24+border 1 = 49、p-4 の上 16 + すき間 8。写真以外 = 22（枠3×2+余白8×2）+ 名前行 6+36 + 表 6+3行(12+14+4)+gap = 164 前後、実測 164〜167 で 167 は安全側。
- W: カード幅を style={widthStyle}（インラインスタイル）で指定。値は静的なので Tailwind の任意値クラスで書ける（テンプレートリテラルの補間は Tailwind が走査しないので、クラスは文字列リテラルで書く必要がある点も添えた）。Phase 0 の grep は `style={{` しか拾わないので `style={変数}` を目視で探すこと。
- 確認済み（再指摘しない）: pixelRatio は floor(幅) で割って小数第2位切り上げ → html-to-image の幅 round(clientWidth)+枠 ≥ floor(w) なので出力 ≥768、最大でも約 1.3MP で iOS 上限に遠い。html-to-image は computed style を写すので @container の切替も画像に反映される。最小文字 10px。
- Suggestion 止まり: バッジはカテゴリ別絵文字なので同カテゴリは同じアイコン・名前は画面で見えない（/kids/badges で見られる）、「+N」の読み上げに文脈なし、dvh 非対応ブラウザ（iOS 15.4 未満）では var が無効になり幅が auto（全幅）になる、CARD_NON_PHOTO_HEIGHT_PX の export は外で未使用。
- 2回目（指摘なしで純粋 APPROVE）: W は文字列リテラルの任意値クラス CARD_WIDTH_CLASS で解消。dvh 対策は `[--card-max-h:100vh版] supports-[height:100dvh]:[dvh版]`（lg も同様）。ビルド CSS の順序は base → @supports → lg → lg+@supports で、lg で mobile の dvh 版が勝たないことを確認。私が前回挙げた「vh 版を先に書く」案は、カスタムプロパティが値を検証せず後勝ちになるため誤り → 今後は @supports で出し分けを勧める。Suggestion 止まり: li への aria-label（「ほか N 個」）は読み上げソフトによって無視され中身の「+N」を読むことがある（sr-only テキストの方が確実）。

## 選手ごとの課題 player_tasks（2026-10-04、未コミット差分・20261004000001・1回目 APPROVE_WITH_WARNINGS）

- postgres:16 で2回適用（冪等）し確認済み: 登録は在籍中の director/coach のみ（is_admin の会計・退団コーチ・他チームコーチ・保護者は 42501）、他チームの選手・他人を created_by・クリア済みでの INSERT は拒否、空白のみは 23514。閲覧は紐づく在籍保護者のみ（他の子の保護者・退団保護者は0件）。クリアは登録者以外のコーチも可、cleared_at はトリガで now() に上書き、再クリア・取り消しは0行、本文の書き換えはトリガで拒否、DELETE は0行。クリア済みへのコメントは 42501。
- W: INSERT で created_at をクライアントが指定できる（2000-01-01 で登録できた）。cleared_at は now() で上書きするのに created_at（課題・コメント）は信用している不整合。「誰が・いつ」が仕様の表示項目なので Warning（bug_reports の created_at 指定は自分の分だけなので Suggestion だった、との違い）。
- W: TaskCard の scroll-mt-24（96px）は sticky ヘッダー 108px に届かない（既存基準）。
- 仕様外の追加（「すべて見る」・3秒トースト・再読み込み失敗の案内）は UI のフィードバックで機能追加ではないと判断し指摘しない。
- Suggestion 止まり: team_id 先頭の複合インデックスなし（アクセスは player_id 単位で不要）、クリアとコメントの同時実行で clear 後にコメントが入る競合、clear 時の 23514 が文字数メッセージになる、#task- の不正な % で decodeURIComponent が投げページ全体エラー、360px 幅で「成長ダッシュボード」が2行に折り返す、tablist に aria-controls なし。Info: /api/users/children の existingPlayerId で在籍メンバーが誰でも任意の選手に自己リンクでき、保護者として課題を閲覧できる（既存の穴）。
- 2回目（指摘なしで純粋 APPROVE）: W1 は BEFORE INSERT トリガ player_tasks_set_created_at（両テーブル共通関数、DROP TRIGGER IF EXISTS→CREATE で冪等）で解消。postgres:16 で2回適用・トリガ3本、2000年/2099年指定がどちらも now() になる（postgres ロール＝service_role 相当でも上書き）、UPDATE での created_at 変更は従来どおり guard で拒否を確認。W2 は scroll-mt-32 lg:scroll-mt-4。Suggestion から getTaskIdFromHash の try 化と clear 時の 23514 文言も対応済み。残りの Suggestion（インデックス・競合・360px 折り返し・aria-controls）は任意で、格上げしない。

## 課題の編集・削除＋サイト管理者権限／ダッシュボードの測定結果と性別（2026-10-04 第2弾、未コミット差分・20261004000002/0003・1回目 APPROVE_WITH_WARNINGS）

- 役割条件は「在籍中 AND (director/coach OR public.is_site_admin())」。サイト管理者 = platform_admins（team_members.is_admin ではない）。postgres:16 で 0001→0002→0002 適用（冪等）し確認済み: 在籍サイト管理者（parent）は登録・閲覧・コメント・クリア可、非在籍/退団サイト管理者・会計 is_admin は不可。本文編集は登録者本人のみ（他人はトリガで 42501）、編集と同時クリアは 23514、クリア者の付け替えは 42501、updated_at の直接指定はトリガで元に戻る/INSERT で NULL、クリア済みは編集0行・削除は本人なら可でコメントも CASCADE で消える（RI は RLS を受けない）、降格した登録者・サイト管理者を外された登録者は0行、service_role（uid NULL）の本文編集は拒否。実装者が足した編集 WITH CHECK の cleared_at/cleared_by IS NULL は妥当（OR 合成でクリア者付け替えの抜け道を塞ぐ）。
- 新体力テスト得点表は PDF（20240301-kensport01-300000765_1.pdf、pypdf で p.13 の印字 p.11）を独立照合し 108 値一致。女子シャトルラン 6/5/4 点の下限は 26/19/14 が公式（指示書の 27/21/15 は誤り）。立ち幅とびは pdf テキスト上で表の外に散らばって出るので注意。
- W: players_select_public（20260502000006）で公開試合に出た選手の行は anon に全列見えるため、新設の sex も anon キー直叩きで読める。CLAUDE.md 禁止事項「子供の個人情報を外部公開可能な形で保存」に当たるので Warning。修正案は anon の players SELECT を列単位 GRANT（id, name, number, position）に置き換え（postgres:16 で anon の sex 参照が permission denied になることを確認）。anon の players 参照は /api/public/games の埋め込み（id,name,number,position）のみ。ユーザーが範囲外と判断したら再指摘しない。
- Suggestion 止まり: 編集開始時に textarea へフォーカスが移らない、編集中に他の操作の再読み込みでその課題がクリア済みになっても編集フォームが残る、出典の text-[10px] text-gray-400、身体測定 RLS で見えない人には「まだ記録がありません」（既存の測定画面と同じ）、0001 を 0002 の後に再実行すると guard が旧版に戻る。
- デプロイ順: members/mypage は sex を常に送るので 0003 未適用だと選手の保存が PGRST204 で全滅、課題は updated_at を select するので 0002 未適用だと課題一覧が 42703。push 前に両方本番適用。
- 2回目（指摘なしで純粋 APPROVE）: W は 0003 に `REVOKE SELECT ON players FROM anon; GRANT SELECT (id, name, number, position) ON players TO anon;` で解消。postgres:16 で、2回適用で同じ状態（テーブル単位の REVOKE は既存の列単位 SELECT も消す）、anon の埋め込み相当（id,name,number,position）は読めて birth_date/sex は permission denied、authenticated は不変を確認。anon が読むテーブルの SELECT ポリシーで players の他の列を参照するものはリポジトリ上なし（players を引く他のポリシーは INSERT/UPDATE/DELETE のみ）。Suggestion 4件（autoFocus＋編集ボタンへのフォーカス戻し、再読み込みでクリア/削除済みなら編集を閉じる、出典 gray-500、0001 ヘッダーの再実行注意）も対応済み。
- 本番の事実（コーディネーターが read-only で確認）: 本番の players SELECT ポリシーは players_select_team_member のみで、players_select_public は存在しない（ドリフト）。本番では anon は players を読めない＝公開試合ページの選手名の埋め込みは本番では null になっているはず（既存。Info）。anon には players の全権限がテーブル単位で付いている（INSERT/UPDATE/DELETE は RLS で止まる）。

## 成長ダッシュボードのヘッダーボタン色分け（2026-10-04、未コミット差分・指摘なし APPROVE）

- Button の outline variant に className で色を渡すと twMerge で bg/border/text/hover/gap が正しく置換される（h-9 は残るが min-h-[44px] が勝つ）。同種の色分けで再検証は不要。
- 未クリア件数の緑バッジ（白文字/green-600 = 3.3:1、10px）は変更前からのものなので Info 扱い。360px 幅では両ボタン表示時に見出し「成長ダッシュボード」が2行に折り返すが、横はみ出しはないので Suggestion 止まり。

## 実況中継の打順・カウント表示／暴投による進塁（2026-10-04 第3弾、未コミット差分・20261004000004・1回目 指摘なし APPROVE）

- 範囲は修正段階ごとのパッチ live-fix1〜3（scratchpad）。HEAD の src/supabase を git archive で展開して順に当て、作業ツリーと cmp 一致を確認する手順が有効だった。
- 確認済み（再指摘しない）: recordWildPitchAdvances は先の塁から1人1行・各行は直前の走者適用後の状態から作るので play_number・runners・score_team_after が連続（jiti で 2塁→本塁+1塁→3塁 を流し、rebuildStateFromPlays と一致、取消2回で元に戻る、打数・盗塁0）。守備時・不正な組み合わせは0行。games へのカウント保存は enqueueGameWrite の1本の直列チェーン＋未送信スロットの上書き・persistLineScore 時の superseded で最新値のみ。CHECK 0〜3/0〜2 は postgres:16 で冪等・4 で違反を確認、書き込み経路で 4/3 になる箇所はない（2026-09-10 以前の旧コードも 2/3 に丸めて記録していた）。
- 実装者の判断で妥当としたもの: スコアシートは盗塁自体を描かないので WP も出さない、走塁モーダルは「盗塁・盗塁死」「暴投で進塁」の2切替、公開ライブ速報で DB 列名（half/result/rbi）を toPlayRow でそろえる、復元時の pitchesThisAtBat = balls+strikes。
- 範囲外の既存（Info）: 盗塁・暴投の取消は balls_before に戻すがその後の投球は pitchesThisAtBat に残る、本盗の取消で得点が戻らない（isRunnerScoredOnPlay は stolen_base にも対応済みなので1行で直せる）、サヨナラは 3アウト時しか自動終了しない、公開ライブ速報は show_player_names を見ない（本番は anon が players を読めないので名前は「不明」）、公開ライブ速報の走者表示は最後のプレーの runners_before。

## 代打の打順・本盗取消・公開ページの選手名（2026-10-04 第4弾、未コミット差分・lu-fix1〜3・20261004000005・1回目 APPROVE_WITH_WARNINGS）

- 確認済み（再指摘しない）: recordSubstitution は入る選手を退く選手の直後に同じ batting_order で挿入 → 出場中の並びの位置が変わらないので currentBatterIndex を触らなくてよい。findActiveIndexOfSlot は同じ打順の連続範囲から出場中の選手を引く（取消・再開の両方で使用）。jiti で指示書7ケース＋代走で退いた最後の打者・代打打席の取消・ランダム3000試合（ライブと rebuild の打者一致、出場9人維持）を確認。初期状態は先発のみなので控えは打順表に入らない（existingIndex 経路は再出場だけ）。position_swap と「出場中の選手を投手に」はモーダルで position_swap に変換済み。
- 取消の得点: 相手打席は 0、stolen_base/wild_pitch_advance は isRunnerScoredOnPlay、他は rbis。重盗の2回取消・二盗・暴投生還・相手打席を jiti で確認。
- 20261004000005: postgres:16 で本番相当（列なし・teams_select_by_invite_code あり）に2回適用 OK・既存行 false、リポジトリ相当（既定 true 列あり）では既存行の値不変で既定だけ false、両ポリシー削除を確認。
- 公開 API: 選手は service role で lineup の player_id かつ team_id 一致・列は id,name,number、show_player_names=false で name=null。team はオブジェクトを組み直して返す（invite_code なし）。live-game-content は public-player（型のみ）しか import しないので service role はクライアントに入らない。
- W: 既定 false＋public_page_enabled 必須化で、ShareModal の「一般公開する」の共有URLと試合終了時の game_result 通知のリンクが、チームの公開ページがオフだと 404 になるのに案内がない。W: 結果ページで players.number に null を入れ `as GameLineup[]` で型をごまかしている（ScoresheetGrid は null 安全）。
- Info（範囲外）: /public/teams/[teamId] は同じ自己 HTTP fetch のままで本番 404 の可能性、show_player_stats は結果ページで見ていない（既定 false でも個人成績が出る）、games は select("*")（notes・created_by・share_token）、pbp.result_detail に相手投手名、ライブの benchPlayers は再開時に使用済み控えを除外しない。
- 2回目（指摘なしで純粋 APPROVE）: lu-fix1→2→3 を HEAD の git archive に当てて作業ツリーと一致を確認。W1 は ShareModal で teamPublicPageEnabled=false なら URL・コピー・LINE を出さず amber の案内、game_result 通知は public_page_enabled 時のみ URL（currentTeam は useCurrentTeam の teams(*) で列を含む・マウントごとに取得）。W2 は ScoresheetGrid の入力を ScoresheetLineupEntry（Pick＋number|null）にしてキャスト撤去、GameLineup はそのまま代入可能。公開系の行型を types/index.ts に集約・overrideTypes/maybeSingle<T> で二重キャスト解消（select("*") のままなので応答の中身は不変）、cache() で結果ページの二重取得解消。Suggestion 止まり: メニューの「公開中」はチームの公開ページを見ない（モーダルを開けば案内が出る）、server-only 未導入。

## 招待コード検索の API 化・チーム公開ページ・個人成績オフ・公開ページ幅（2026-10-05、origin/main..HEAD の4コミット・1回目で指摘なし APPROVE）

- 確認済み（再指摘しない）: 公開3表（game_lineups / player_game_stats / game_play_by_play）の *_select_public を DROP しても、ログイン後の画面は壊れない。ログイン側でこれらを読むのは全部自チームの試合（/games/[id] へのリンクは home・records・live-scoreboard-card・ranking-breakdown のみ、他チームの公開試合を開く導線なし）で、*_select_team（team_id は NOT NULL）が効く。cron・inter-team/calendar は service role（server.ts の createServerClient も service role）。
- /api/teams/basic-info の範囲（所属=退団含む・公開プロフィール・在籍チームとのメッセージ/練習試合の相手）は妥当。練習試合申込の INSERT は to_team_id を制限しないので、UUID を知っていれば申込を作って名前を引ける → Info 止まり（名前・地域・ロゴのみ、UUID は推測不能）。
- Suggestion 止まり（格上げしない）: MAX_TEAM_IDS=200 に対し searchTeams は公開プロフィール全件を一度に送る（201件で検索が 400）→ クライアントで分割、attachTeamNames の失敗で一覧ごとエラー、個人成績オフのライブ用 plays に未使用列（result_detail・balls 等）、20260330100001 だけ CREATE をコメント化（phase1 と 20260502000006 は再適用で復活するので一貫しない）。
- デプロイ順が通常と逆: 新コードはどのマイグレーションにも依存しない（全部 service role）が、旧コードは anon で teams・公開3表を読むので、マイグレーションを先に当てると旧コードの招待ページ・公開ページが壊れる → push（デプロイ完了）後に 0001/0002 を適用、と書いた。
- 公開ページの幅: body が flex flex-col でも子は stretch で全幅、幅広要素は全部 overflow-x-auto 内。「右寄り」の原因は静的には見つからず（Chromium は libnspr4 なしで起動不可のまま）。

## メール登録の Confirm email 対応・public.users の自動作成（2026-10-05、origin/main..HEAD の2コミット 1c9e661/d6b650f・1回目で指摘なし APPROVE）

- 本番の public.users は Management API（~/.supabase/access-token）で read-only 確認できた: phone 列あり、制約は PK・FK(auth.users CASCADE)・UNIQUE(line_id) のみ（CHECK なし）、トリガは set_updated_at_users のみ。auth.users のうち行なし9人（うち未確認8、LINE ダミー0）。
- 確認済み（再指摘しない）: ensureUserProfile は access_token 由来の user だけを使い、upsert(ignoreDuplicates) = ON CONFLICT (id) DO NOTHING なので既存行（LINE 含む）で失敗しない。line_id・is_admin 等は書かない。LINE 利用者の行が無いまま作られても、次の LINE ログインの createUser 422 → ダミーメール → determineRedirect の DO UPDATE で line_id が入り自己修復する。user_metadata の表示名の長さ・制御文字は users_update_own / profile API で本人が既に自由に書けるので権限拡大なし（Info）。jsonb は \u0000 を保持できないので NUL で insert が落ちる経路はない。auth-js 2.101 は AuthError.code を持つ。buildLoginPath は getSafeRedirectPath 済みの値を encode するだけで、/login 側の再検証で往復一致を jiti で確認。
- Suggestion 止まり: 成功案内も role="alert"（role="status" の方が穏当）、/api/auth/email 失敗時の案内にログインリンクなし、ログイン画面下の「/register」リンクが ?redirect= を引き継がない（既存）。運用 Info: 未確認8人を先に確認済みにしてから Confirm email をオフにする順序を推奨。

## games_select_public 削除・チーム検索 API・相手チーム名の失敗許容（2026-10-05、7fe1a7f..HEAD の4コミット b924b4b/e7e1401/d03f673/7ece133・1回目で指摘なし APPROVE）

- 本番の事実（Management API・read_only で確認）: games_select_public は roles {public}・USING (is_public = true)。games_select_team は roles {public}・is_active を見ない。team_profiles_select_public は `is_public AND auth.uid() IS NOT NULL`（チーム検索はログイン必須が既存仕様）。team_profiles.team_id は UNIQUE。public の既定権限は owner postgres/supabase_admin の両方で anon/authenticated に arwdDxtm（ビューも 'r' 扱いで付く）。公開プロフィールは本番3件。
- 確認済み（再指摘しない）: games を読むクライアント側は全部自チーム（games.ts は team_id 指定か /games/[id]、players/kids の games!game_id 埋め込みは自チームの成績から）。cron は createServerClient（service role）。realtime 購読なし。旧コードの公開系も既に service role なので 0003 の適用順は自由。
- team_search_directory（security_invoker＋REVOKE PUBLIC/anon/authenticated＋service_role に SELECT）は postgres:16 で2回適用→ anon/authenticated は permission denied、service_role は公開分のみ読めることを確認。列は検索カードの分だけ（contact_email・invite_code なし）。
- PostgREST の or() 引用値は `\` で次の1文字をエスケープ（pCharsOrSlashed）、単独フィルタ（like/eq）は値をそのまま渡す → postgrest-filter.ts の二段エスケープは正しい。
- デプロイ順: 新コードは 0004（ビュー）に依存。未適用で push するとチーム検索・メッセージ宛先検索に加え練習試合申込ページ全体がエラーになる → 0004 を先に本番適用。
- Suggestion 止まり: メッセージ宛先検索のデバウンスなし（以前より軽い）、練習試合申込の候補が50件ずつのネイティブ select＋「もっと見る」（検索欄なし）、候補0件の文言「該当する」、fetchTeamBasicInfo と AllowingFailure のチャンク分割の重複、ライブ速報で DB 例外も 404。
