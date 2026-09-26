# Youth Baseball Team Hub — 機能実装マッピング

> 最終更新: 2026-09-26 第1弾（`main` 直接コミット。reviewer による純粋 APPROVE〔反復2回: #1 APPROVE_WITH_WARNINGS → #2 APPROVE〕。選手の顔写真をタップで全画面表示〔F-STAT-005・F-KIDS-001・マイページの子供編集。写真の変更はボタンからのみ〕。共通の `ImageLightbox` に背面スクロールの停止・フォーカスの復帰と Tab の巡回・`alt` / `backdropClassName` prop を追加。DB 変更・機能IDの追加なし）。前回更新 2026-09-24 第3弾（`main` 直接コミット。reviewer による純粋 APPROVE〔反復1回: #1 APPROVE〕。ランキングで選手を選んだときの内訳カードへの自動スクロールを、ユーザーの指示で削除〔F-RANK-001〕。選択のハイライトと画面の一番下への内訳カードの表示はそのまま。DB 変更・機能IDの追加なし）
> ⚠️ 2026-09-10〜2026-09-13 の変更（イベント添付画像・Web Push 通知・出欠の役割チェック〔スコアラー／救護係／投球数カウント〕・イベント作成と連絡投稿の権限拡大・大会名／試合別背番号・相手打席の記録・ポジション交換）は doc-updater を通していないため、本表・CHANGELOG に未反映の項目が残っている（マイグレーション一覧は `docs/ARCHITECTURE.md` 5章にバックフィル済み）
> 仕様書バージョン: v3.0

---

## 判定基準

| ステータス | 条件 |
|----------|------|
| ✅ 実装済 | ページ + Supabaseクエリ + API（必要な場合）が揃っている |
| 🔧 部分実装 | ページはあるがデータ連携が不完全、または一部サブ機能が未実装 |
| 📝 UIのみ | ページは存在するがバックエンドロジックが未接続 |
| ❌ 未実装 | 該当するページ・ロジックがない |
| ➖ スコープ外 | 将来対応と位置づけ、進捗率の母数から除外 |

---

## 進捗サマリー

| カテゴリ | 実装済 | 部分実装 | UIのみ | 未実装 | スコープ外※ | 対象合計 | 進捗率 |
|---------|-------|---------|-------|-------|-----------|---------|-------|
| 認証・チーム管理 | 12 | 0 | 0 | 0 | 0 | 12 | 100% |
| カレンダー | 4 | 0 | 0 | 0 | 0 | 4 | 100% |
| 連絡 | 3 | 0 | 0 | 0 | 0 | 3 | 100% |
| スコアブック | 5 | 0 | 0 | 0 | 0 | 5 | 100% |
| 成績・成長 | 4 | 0 | 0 | 0 | 1 | 4 | 100% |
| ランキング | 2 | 0 | 0 | 0 | 0 | 2 | 100% |
| キッズ機能 | 9 | 0 | 0 | 0 | 0 | 9 | 100% |
| アルバム | 3 | 0 | 0 | 0 | 0 | 3 | 100% |
| 会計 | 4 | 0 | 0 | 0 | 0 | 4 | 100% |
| チーム間連携 | 5 | 0 | 0 | 0 | 0 | 5 | 100% |
| 通知 | 3 | 0 | 0 | 0 | 0 | 3 | 100% |
| ショップ | 6 | 0 | 0 | 0 | 1 | 6 | 100% |
| **合計** | **60** | **0** | **0** | **0** | **2** | **60** | **100%** |

※ スコープ外（進捗率の母数から除外）:
- **F-STAT-003（打撃成績）** — 中核要件「スコアブック解析データからのAI自動集計」が将来対応のため機能単位で除外。試合ごとの手動入力・集計は実装済み（`src/lib/utils/baseball.ts` に計算ロジックを共通化済み）
- **F-SHOP-006（将来的なEC機能への拡張準備）** — 仕様書でも将来対応と明記

---

## 詳細

### 3.1 認証・チーム管理

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-AUTH-001 | ログイン（2方式） | ✅ 実装済 | `src/app/(auth)/login/page.tsx`、`src/app/api/auth/line/route.ts`、`src/app/api/auth/email/route.ts` | LINE LIFF + メール/パスワード両対応。LINE 認証のセッション確立は `line_id` 逆引き + magiclink 検証方式（メール送信なし、ADR-0027）。lineUserId 直送は不受理 |
| F-AUTH-001b | 新規登録（メール/パスワード） | ✅ 実装済 | `src/app/(auth)/register/page.tsx` | Supabase Auth連携済み |
| F-AUTH-001c | LINE連携（後からの紐づけ） | ✅ 実装済 | `src/app/(main)/mypage/page.tsx` | マイページから LIFF ログイン → プロフィール取得 → `users.line_id` 等の更新まで完結 |
| F-AUTH-002 | チーム新規作成（オンボーディング） | ✅ 実装済 | `src/app/(auth)/onboarding/page.tsx`、`src/app/api/teams/create/route.ts` | 1ユーザー1チーム制限あり |
| F-AUTH-003 | 招待リンクによるメンバー招待 | ✅ 実装済 | `src/app/(auth)/invite/[code]/page.tsx`、`src/app/(main)/settings/page.tsx`、`src/app/(main)/settings/members/page.tsx`、`src/app/api/teams/members/approve/route.ts`、`src/app/api/teams/members/reject/route.ts` | QRコード生成対応、招待コード再生成対応。承認制チームの承認待ち一覧は `team_members.is_active = false AND left_at IS NULL` で判定（`left_at` 追加により退団済みメンバーとの混同を解消）。承認・拒否は service_role API 経由。承認時は申請で新規作成された選手も有効化、拒否は申請者本人の紐づけと新規作成選手のみを対象に限定削除（既存選手・他の保護者に紐づく選手・記録のある選手は温存、ADR-0032）。参加申請時の選手写真の入力は `accept="image/*"`（カメラ起動対応）+ ハンドラ内の MIME allowlist 検証（ADR-0039） |
| F-AUTH-004 | 保護者の参加フロー | ✅ 実装済 | `src/app/(auth)/onboarding/page.tsx`、`src/app/api/teams/join/route.ts` | 子供情報登録・既存選手との紐づけ対応 |
| F-AUTH-005 | 保護者と選手の紐づけ（多対多） | ✅ 実装済 | `src/app/api/users/children/route.ts`、`src/app/api/teams/players/guardians/route.ts`、`src/lib/supabase/queries/players.ts`、`src/components/features/members/guardian-links.tsx` | 基本紐づけ（保護者本人がマイページから追加、同じ子供を共有する保護者間での自動共有・upsert で重複防止）に加え、director / is_admin がメンバー管理画面から双方向（選手側 `PlayerGuardianLinks` ／保護者側 `MemberChildLinks`）に追加・続柄変更・解除できる。API は POST=新規追加専用（insert のみ、在籍中の選手限定、一意制約違反は409）／PATCH=続柄更新専用（insert しない、行が無ければ404）／DELETE=解除（退団済み選手も対象）と動詞で分離し、続柄変更による紐づけの意図しない復活を防止（ADR-0033）。退団済み選手に残る紐づけも選手一覧の読み取り専用サブセクションで可視化・解除可能 |
| F-AUTH-006 | ロール管理 | ✅ 実装済 | `src/app/(main)/settings/members/page.tsx`、`src/lib/utils/roles.ts`、`src/lib/supabase/api-auth.ts` | 8役割 + is_admin対応。役割変更・承認・拒否・退会は director / president / vice_president / is_admin が実行可（仕様書 2.2 権限マトリクス準拠、`canManageMembersRole` で UI・API・RLS を単一ソース化。旧 RLS は president を欠いており実行時に0件更新の無音失敗になっていた）。is_admin の付与・解除はサイト管理者限定（非 is_admin の管理職は自己昇格不可）。サイト管理者0人化はDB（RLS）とクライアント双方でガード。`team_members` の同チーム閲覧 RLS が自己参照で無限再帰（42P17）となり本番未適用のまま放置され、メンバー一覧・承認待ち一覧が「自分自身」しか表示されない不具合があった（`get_my_team_ids()` による非再帰版に修正、ADR-0031） |
| F-AUTH-007 | チーム所属制限 | ✅ 実装済 | `src/app/api/teams/leave/route.ts`、`src/app/(main)/mypage/page.tsx` | 退会機能、最後のサイト管理者退会不可。退会APIはAuthorizationヘッダから解決した本人のみを対象にする（旧実装は body の userId を無認証で信用しており、なりすまし退会が可能だった）。退会時に `team_members.left_at` を設定し、承認待ち（`left_at IS NULL`）と区別 |
| F-AUTH-008 | ログイン設定（メール/パスワードの後設定） | ✅ 実装済 | `src/app/(main)/mypage/page.tsx`、`src/app/api/auth/update-credentials/route.ts`、`src/lib/utils/auth.ts` | LINEログインユーザー（ダミーメール + 決定的パスワード）が実メール・パスワードを後から設定し、LINE が使えない環境（PC 等）からもログイン可能に。確認メールなしの即時変更・現在パスワード検証・レート制限（15分5回）・判定フラグの `app_metadata` 保存（ADR-0026〜0029） |
| F-AUTH-009 | 管理者による選手登録・管理 | ✅ 実装済 | `src/app/(main)/settings/members/page.tsx`、`src/app/api/teams/players/route.ts`、`src/app/api/teams/players/guardians/route.ts`、`src/lib/supabase/api-auth.ts`、`src/lib/utils/player-options.ts`、`src/components/features/members/guardian-links.tsx`、`src/lib/supabase/api-client.ts` | director / is_admin が設定→メンバー管理の「選手一覧」から選手（子供）を直接登録・編集・退団（`is_active = false` のソフト削除、成績・記録データは保持）。保護者未紐づけの選手を許容（ADR-0030）。権限は `usePermission.canManagePlayers`（`src/lib/utils/roles.ts` の `canManagePlayersRole`）とAPI側 `requireTeamAdmin` の二層。保護者-選手紐づけの管理を双方向UI（選手編集フォームの `PlayerGuardianLinks`／メンバー編集フォームの `MemberChildLinks`）に拡張し、続柄変更（PATCH）・退団済み選手に残る紐づけの可視化と失効操作を追加。`players.is_active = false` が「退団済み」と「承認制チームの承認待ち」の二義を持つ問題は `getPlayerLinkState`（active/pending/retired の三値）で解消し、承認待ちの選手は紐づけ操作を不可にした（ADR-0034）。共通APIクライアント `callApi()`（`src/lib/supabase/api-client.ts`）に Bearer 付き fetch を集約。**退団時の個人情報匿名化・退団/退会時の `user_children` 自動失効は未実装の残課題**（ADR-0030） |
| F-AUTH-010 | チームカラー設定（テーマ連動） | ✅ 実装済 | `src/app/(main)/settings/page.tsx`、`src/components/team-theme.tsx`、`src/lib/utils/team-color.ts`、`src/lib/supabase/queries/teams.ts`、`src/app/globals.css`、`supabase/migrations/20260901000004_teams_team_color.sql` | `teams.team_color`（6桁 HEX、DB の CHECK 制約 + `isValidTeamColor` の二層検証）をチームごとに設定し、アプリ全体のアクセント色に反映（ADR-0040）。設定画面にプリセット10色 + カスタムカラーピッカー・プレビュー・低コントラスト警告。`TeamTheme` が `<html>` の CSS 変数（`--team-color` 系 + `--primary` / `--ring`）を更新し、ボタン・フォーム部品のフォーカスリング・ローディング・サイドバー/モバイルヘッダーのグラデーション・ボトムナビのアクティブ色・カレンダーの日付セルが連動（保存直後はリロードなしで反映）。暗い色では文字色を WCAG 相対輝度から自動で切り替え。エラー赤・成功緑・警告黄・削除赤・イベント種別色・LINE 緑は意味色として非連動。**UI ガードは director / is_admin**（`teams` の UPDATE RLS の実効権限は vice_president も含むが UI では絞る） |

※ F-AUTH-008 / F-AUTH-009 / F-AUTH-010 は仕様書 v3.0 に定義のない追加実装機能（プロジェクト内で採番した機能ID）。

### 3.2 スケジュール・カレンダー

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-CAL-001 | イベント登録 | ✅ 実装済 | `src/app/(main)/calendar/page.tsx`、`src/app/(main)/calendar/[eventId]/page.tsx`、`src/components/features/calendar/create-event-modal.tsx`、`src/lib/supabase/queries/events.ts`、`src/lib/utils/recurrence.ts` | 集合情報（集合時刻/場所/持ち物/出欠締切）・繰り返しイベント（毎週/隔週/毎月・曜日指定・回数/終了日）対応。rruleライブラリ使用。カレンダー表示での展開・↺アイコン表示・詳細画面/ホーム画面への集合情報表示対応。イベント作成モーダルは `CreateEventModal`（カレンダーページとイベント詳細で共用）。イベント詳細の「複製」ボタン（イベント作成権限者のみ）から内容をプリセットした複製が可能（タイトル・種別・場所・時間・集合情報・持ち物・メモを引き継ぎ、日付は複製元の翌週同曜日を既定に、繰り返し設定と出欠締切は引き継がない。ADR-0037）。複製後は作成した予定の月のカレンダーへ遷移 |
| F-CAL-002 | カレンダー表示 | ✅ 実装済 | `src/app/(main)/calendar/page.tsx`、`src/app/(main)/calendar/[eventId]/page.tsx`、`src/lib/supabase/queries/events.ts`、`src/lib/utils/attendance-status.ts` | 月表示・週表示・リスト表示切り替え、イベント種別ごとの色分け、過去イベントのグレーアウト対応。表示中の年月を URL クエリ（`?year=&month=`）に保持し、月切替時に `router.replace` で同期（履歴は積まない）。イベント詳細の「カレンダーに戻る」・削除後の遷移・複製後の遷移はいずれもイベント日付の年月付き URL を指すため、詳細へ移動しても表示月が今月に戻らない（ADR-0036）。不正・範囲外のクエリ値は今月にフォールバック。**表示フィルタ（2026-09-23 追加、仕様書 v3.0 に記載のない追加項目）**: 月ナビゲーションの下に「すべて / 自分 / 子供」のピル（`aria-pressed` 付き。同日の第2弾で「自分のみ」「子供のみ」から表記を短縮）を置き、月表示（日付セルの予定・`+N` 件数）とリスト表示の両方に同じ絞り込みを適用する。「自分」= 自分自身の回答行（`user_id` = 自分 かつ `player_id` なし）が「参加」の予定、「子供」= 自分の子供（`getMyChildren`）の回答行が「参加」の予定（`getMyAttendingEventIds` / `getChildrenAttendingEventIds`、`src/lib/supabase/queries/events.ts`）。繰り返しイベントは出欠が元イベントの ID で保存されるため `parent_event_id ?? id` で照合し、1回「参加」と回答すると全 occurrence が表示される（ADR-0051）。該当0件のときは空状態メッセージを出し、子供が紐づいていないユーザーが「子供」を選んだ場合は専用の文言にする。フィルタの選択は URL に保持しない（画面遷移で「すべて」に戻る）。**父の人数の切替（2026-09-23 第2弾、イベント詳細から移動）**: フィルタのピルと同じ行の右端（`ml-auto`）に「👨 父の人数」の切替（`aria-pressed` 付き、ピルと同じ高さ 36px、ページ内 state で既定 OFF・URL には保持しない）を置き、ON のときリスト表示の「部員N 保護者N」の横と月表示の各予定の人数の下に「父N」を表示する（0人のときは部員・保護者と同じく非表示）。行は `flex-wrap` で、幅が足りない場合は切替だけが次の行に右寄せで折り返す（幅 320px では1行に収まる）。人数は `getEventAttendanceCounts(teamId, eventIds)` が `fathers` を含めて一括取得する（父の定義と数え方は F-CAL-004 のイベント詳細・参加者一覧と同じ共通関数 `countFathersByEvent`。「参加」と回答した保護者のうち続柄が「父」の人で、「保護者N」と同じく監督・コーチも含む。ADR-0053 / ADR-0061） |
| F-CAL-003 | 出欠管理（選手） | ✅ 実装済 | `src/app/(main)/calendar/[eventId]/attendance/page.tsx`、`src/app/(main)/calendar/[eventId]/members/page.tsx`、`src/lib/supabase/queries/events.ts`、`src/lib/utils/attendance-status.ts` | 保護者による子供の出欠登録。出欠一覧表示対応。同一選手の重複回答は `(event_id, player_id)` の部分 UNIQUE インデックスで防止（`supabase/migrations/20260912000002_attendance_enhancements.sql`）。イベント詳細の出欠集計（`EventAttendanceSummary`）は選手・監督コーチ（`permission_group` が director / coach）・保護者（それ以外のメンバー）の3区分で表示する。「参加」の判定は `src/lib/utils/attendance-status.ts` の `isAttendingStatus` / `ATTENDING_DB_STATUSES`（`present`〔現行の書き込み値〕/ `attend` / `attending`〔旧データ〕）に集約し、イベント詳細の集計・カレンダーの参加人数（`getEventAttendanceCounts`）・参加者一覧・出欠回答画面の既存回答の復元で共有する（2026-09-23。従来は `attending` 行が集計・一覧で「未定」扱い、カレンダーの人数からは除外されていた。ADR-0049） |
| F-CAL-004 | 出欠管理（保護者） | ✅ 実装済 | `src/app/(main)/calendar/[eventId]/attendance/page.tsx`、`src/app/(main)/calendar/[eventId]/members/page.tsx`、`src/app/(main)/calendar/[eventId]/page.tsx`、`src/lib/utils/event-types.ts`、`src/lib/supabase/queries/events.ts`、`supabase/migrations/20260921000001_practice_game_umpire_roles.sql` | 保護者自身の出欠登録、車出し可否・乗車人数対応。「参加」回答時に担当可能な役割をチェックできる（🙋準備、荷物の運搬可能 / 📋スコアラーは試合系イベント共通、⚖️球審・🏁塁審は**練習試合のみ**〔審判をチーム内で分担するため〕、🏥救護係・🔢投球数カウントは**公式戦のみ**）。表示・入力・保存の出し分けは `src/lib/utils/event-types.ts` の `isRoleEvent`（practice_game / game）・`usesUmpireRoles`（practice_game）・`usesSupportRoles`（game）の3述語に集約（ADR-0047）。保存時は「参加」かつその種別で表示している役割以外を必ず `false` で上書きするため、種別変更後に残った古いフラグは再回答で解消される（イベント詳細の集計・参加者一覧のバッジも種別でゲートするため表示もされない。backfill は行わない。ADR-0048）。カラムは `event_attendances.can_help_setup`（`20260901000008`）／`can_score`・`can_first_aid`・`can_pitch_count`（`20260912000002`）／`can_plate_umpire`・`can_base_umpire`（`20260921000001`）。**父の参加人数表示（2026-09-23 追加、仕様書 v3.0 に記載のない追加項目。2026-09-24 に定義と表示位置を変更）**: 父の人数 = その予定に「参加」と回答した保護者（`player_id` なし・`user_id` あり・`isAttendingStatus`）のうち、そのチームの `user_children.relationship = '父'` の行を持つ人を user_id で重複なしに数えた人数。**ロール（監督・コーチ）や在籍状態では除外しない**（`users` に性別の列はないため続柄で判定。ADR-0050 / ADR-0061）。カレンダー（F-CAL-002）・イベント詳細・参加者一覧の3画面は、すべて `events.ts` の共通関数 `countFathersByEvent(teamId, 出欠行)` から値を得るため、同じ予定の父の人数は3画面で一致する（ADR-0061。旧 `getAttendingParentUserId` と参加者一覧の独自計算は廃止）。イベント詳細の出欠状況では、選手・監督・コーチ・保護者の3行の下に独立した1行「うち父 N人（監督・コーチを含む）」を右寄せで**常に表示**する（0人も表示。値は `EventAttendanceSummary.fatherCount`。監督・コーチ区分の父も数えるため保護者行の参加数より多くなりうるので、保護者行には付けない。2026-09-23 第2弾で見出し横の「👨 父の人数」トグルを廃止し、切替はカレンダーへ移動。ADR-0053）。参加者一覧（`members/page.tsx`）は保護者セクションの見出しに「うち父 N人」、各保護者の行に続柄バッジ（父 / 母 など。未設定なら非表示。続柄は `getParentRelationships` で取得）を表示する |

### 3.3 連絡・コミュニケーション

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-COM-001 | 連絡投稿 | ✅ 実装済 | `src/app/(main)/posts/page.tsx`、`src/app/(main)/posts/create/page.tsx`、`src/app/(main)/posts/[postId]/page.tsx`、`src/app/(main)/posts/[postId]/edit/page.tsx`、`src/lib/supabase/queries/posts.ts`、`src/lib/utils/roles.ts`、`supabase/migrations/20260831000002_post_images_storage_policies.sql` | テキスト+画像、重要度フラグ、カテゴリタグ、LINE通知送信対応。投稿の編集・削除に対応（投稿詳細のボタン／一覧の「…」メニュー、削除は確認ダイアログ付き。コメント・リアクション・既読は `ON DELETE CASCADE`、添付画像は行削除成功後にベストエフォートで Storage から削除、0行削除は fail-loud。ADR-0038）。画像添付は `post-images` バケット（`posts/{teamId}/...`）に Storage ポリシーが1本も存在せず常に RLS エラーで失敗していた不具合を `20260831000002` で解消（ADR-0035）。アップロード前に `stripExif` で EXIF/GPS を除去（`post-images` は public バケットのため）。権限は `canPostRole`（作成）/ `canManagePostRole`（編集・削除）に集約し RLS の `posts_insert` / `posts_update` / `posts_delete` と一致させた。**作成権限は仕様書 2.2 の権限マトリクスより狭い**（RLS は director / vice_president / coach / publicity / is_admin。仕様書は president・captain・treasurer も可としており、RLS と仕様のどちらに合わせるかは未決。CHANGELOG 2026-08-31 の「既知の課題」参照）。添付画像は共通の `ImageLightbox`（`src/components/ui/image-lightbox.tsx`）で拡大表示し、ピンチ/ホイール/ダブルタップのズーム・パンに対応（ADR-0042） |
| F-COM-002 | リアクション・コメント | ✅ 実装済 | `src/app/(main)/posts/[postId]/page.tsx`、`src/lib/supabase/queries/posts.ts` | いいね・コメント・未読バッジ表示対応 |
| F-COM-003 | 既読管理 | ✅ 実装済 | `src/app/(main)/posts/[postId]/page.tsx`、`src/lib/supabase/queries/posts.ts` | 既読/未読管理、管理者向け既読者一覧表示対応 |

### 3.4 スコアブック・試合記録

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-SCR-001 | スコアブック画像登録 | ✅ 実装済 | `src/app/(main)/games/[gameId]/scorebook/page.tsx`、`src/lib/supabase/queries/games.ts`、`src/components/ui/image-lightbox.tsx`、`supabase/migrations/20260901000002_fix_scorebooks_insert_admin.sql` | 1試合20枚上限、JPEG/PNG/HEIC対応、Supabase Storage `scorebooks`バケット使用。入力は `accept="image/*"`（カメラ起動対応）+ 既存の MIME allowlist 検証と `stripExif`（ADR-0039）。サムネイルのタップでライトボックス表示（ピンチ/ホイール/ダブルタップのズーム・パン対応。署名URLの解決状況で別画像を指さないよう画像IDベースで位置を管理、ADR-0042）。`scorebooks` の INSERT ポリシーが `director` / `coach` のみで `is_admin` を含まず、`permission_group = 'parent'` のサイト管理者がアップロード時に 400 になる不具合を `20260901000002` で修正（UI の `canManageScorebook` と権限を一致） |
| F-SCR-002 | スコアブックAI解析 | ✅ 実装済 | `src/app/(main)/games/[gameId]/scorebook/page.tsx`、`src/app/api/scorebook/analyze/route.ts`、`src/lib/gemini/client.ts`、`src/lib/gemini/scorebook-prompt.ts`、`src/lib/utils/player-matching.ts`、`src/types/scorebook-analysis.ts` | Google Gemini API（gemini-2.5-flash、REST直接呼び出し）によるAI解析。解析ボタン・プログレス表示・結果プレビュー・手動修正・確定フロー実装。選手名自動マッチング（完全一致→姓一致→部分一致）・打席集計対応。SSRF対策（ホスト名+バケット名+teamId検証）・レート制限（10回/時間）・director/coach限定権限 |
| F-SCR-003 | 試合結果登録 | ✅ 実装済 | `src/app/(main)/games/[gameId]/edit/page.tsx`、`src/app/(main)/games/create/page.tsx`、`src/app/(main)/games/[gameId]/page.tsx`、`src/app/(main)/games/page.tsx`、`src/hooks/useLineupEditor.ts`、`src/lib/constants/baseball.ts`、`src/lib/constants/game-labels.ts`、`src/lib/utils/datetime.ts`、`supabase/migrations/20260906000001_games_start_time.sql` | スタメン（守備位置セレクト・選手重複防止・守備位置重複警告）・控え選手の追加/削除・打順管理・イニングスコア入力（スコアボード風UI）対応。試合保存時にラインナップ一括登録（deleteGameLineups→upsertGameLineup）。試合新規作成時のスタメン登録対応。試合詳細画面のスタメン・控え表示改善。**試合開始時間**（`games.start_time`、TIME 型・NULL 許容、`20260906000001`）を試合作成・編集画面の `<input type="time">` で登録でき、試合詳細・ダッシュボードで日付に添えて表示する（表示・入力値の整形は `formatTimeHm`。編集画面で空にすると `null` 保存でクリア。仕様書 v3.0 の F-SCR-003 には記載のない追加項目）。試合種別・勝敗のラベルは `src/lib/constants/game-labels.ts` に集約し、試合一覧・試合詳細・ダッシュボード・公開ページ2本で共用（画面ごとのローカル定義による表現ゆれを解消。型定義外の値が混入していてもバッジが空にならないフォールバック付き）。**2026-09-07: 試合詳細画面に「この試合を削除」（2段階確認、編集権限のみ）を追加。`deleteGame()`（`src/lib/supabase/queries/games.ts`）と `games_delete` ポリシー修正（`supabase/migrations/20260907000002_fix_games_delete_policy.sql`）** |
| F-SCR-004 | リアルタイムスコアブック入力 | ✅ 実装済 | `src/app/(main)/games/[gameId]/live/page.tsx`、`src/app/(main)/games/[gameId]/scoresheet/page.tsx`、`src/lib/scorebook/game-engine.ts`、`src/lib/scorebook/stats-calculator.ts`、`src/lib/supabase/queries/scorebook-live.ts`、`src/types/scorebook.ts`、`src/components/scorebook/DiamondCell.tsx`、`src/components/scorebook/ScoresheetGrid.tsx`、`src/components/scorebook/PitcherStatsPanel.tsx`、`src/components/scorebook/InningScoreBoard.tsx`、`src/lib/utils/baseball.ts`、`supabase/migrations/20260502000005_scorebook_live_tables.sql`、`supabase/migrations/20260502000006_fix_public_rls_status_check.sql`、`supabase/migrations/20260906000002_fix_pbp_write_policies_admin.sql` | 投球カウント（B/S/F）・打席結果（安打/アウト/四死球/その他）・走者進塁モーダル・守備経過入力モーダル・盗塁・選手交代・Undo対応。ゲームエンジン（React非依存の純粋関数）で状態管理。試合中断・再開対応（プレーバイプレーDBから状態復元）。試合終了時の成績自動集計（打撃・投手・守備）。スコアシート表示画面（早稲田式ダイヤモンド表示）— `game_play_by_play` データがある試合は早稲田式グリッド（塁線色分け: 安打=赤/四死球=青/エラー=緑、打点・カウント表示）、データなしの場合は従来の打撃成績テーブルにフォールバック。印刷対応（横向きA4・`@media print`）。スマホ縦画面最適化。旧ライブスコア機能が書いたオブジェクト形式の `games.inning_scores` で「d.map is not a function」となりスコアシート画面全体が表示できなくなる不具合を、取得境界での正規化（`src/lib/utils/inning-scores.ts` の `normalizeInningScores`）と冪等なデータ移行（`supabase/migrations/20260901000003_normalize_inning_scores_data.sql`）で解消（ADR-0041）。プレー記録・打撃成績・投手成績のいずれも無い試合には空状態の案内を表示。**後攻（`is_home = true`）の試合でイニングの入力順が逆になる不具合を修正**: 自チームの攻撃かどうかを `isTeamBatting(half, isHome)`（先攻=表・後攻=裏）で判定し、相手の攻撃中は打席入力の代わりに相手得点の簡易入力（+／−）と「攻守交代」ボタンを表示する（最終回で試合が決まる場合は「試合終了（結果を確定）」＋確認ダイアログ）。イニング別得点表は累積スナップショットの差分から生成する `toInningScoreTable` に統一し、先攻・後攻に依存しない形にした。相手チームの半イニングはプレー記録（`game_play_by_play`）に残さず、`games.inning_scores` / `score_team` / `score_opponent` を都度更新して再開時の復元元にする（ADR-0043）。再開時は `rebuildStateFromPlays` がプレー記録＋得点表から状態を復元（3アウトで終わった半イニングは次へ進めて復元。**相手の攻撃終了直後に再開した場合は「攻守交代」の押し直しが必要**という既知の制約あり）。`isGameOver` は先攻の試合でも最終回表の終了時に後攻（相手）がリードしていれば終了と判定する。`undoLastPlay` は3アウト目の取り消しで攻守交代前の半イニングに戻る（半イニングをまたぐ取り消しで相手得点も消える場合は確認ダイアログ）。試合開始は `scheduled` → `in_progress` のステータス更新＋得点欄の初期化を伴うため、得点登録済みの `scheduled` 試合は確認パネル（`BlockedPanel`）で明示操作後にのみ開始し、終了済み・中止・スタメン未登録の試合では開始せず案内パネルを表示する。初期ロードに権限ゲート・1回実行ガード・再試行導線を追加。**プレー登録が「保存に失敗しました」になる不具合を修正**（`20260906000002`）: `game_play_by_play` / `game_substitutions` の書き込み RLS が `director` / `coach` のみで、UI の `canManageScorebook()` と `games` の書き込みポリシーが許可している `is_admin` を含まず、`permission_group = 'parent'` + `is_admin` のユーザーが 42501／403 で失敗していた（ADR-0046 も参照）。あわせて本番の `game_substitutions` の実カラム名（`half` / `sub_type` / `new_batting_order` / `new_position`）と `Substitution` 型の差異を `scorebook-live.ts` で双方向マッピング（型のまま INSERT すると 42703、ADR-0044）。保存失敗時はエラーコードのみを日本語説明に写像して表示する（`describeSaveError`、生のメッセージは出さない）。未使用の `updateGameStatus` は削除。**2026-09-07: 攻守交代直後の再開で「相手の攻撃中」に戻る既知の制約を解消（`games.live_inning` / `live_half` に現在位置を都度保存、`supabase/migrations/20260907000001_games_live_position.sql`。3アウトで終わったプレーは試合終了条件でなければ次の半イニングへ進めて復元）** |
| F-SCR-005 | 試合速報・結果共有 | ✅ 実装済 | `src/app/public/games/[gameId]/live/page.tsx`、`src/app/public/games/[gameId]/live/live-game-content.tsx`、`src/app/public/games/[gameId]/page.tsx`、`src/app/public/games/[gameId]/share-buttons.tsx`、`src/app/public/teams/[teamId]/page.tsx`、`src/app/api/public/games/[gameId]/route.ts`、`src/app/api/public/teams/[teamId]/route.ts` | 試合速報ページ（/public/games/[gameId]/live）— 30秒自動更新・OGP対応。試合結果公開ページ（/public/games/[gameId]）— LINE共有・OGP対応、早稲田式スコアシートを表示（`show_player_names` 設定に従い選手名/背番号を表示制御）。チーム公開ページ（/public/teams/[teamId]）— 戦績・試合一覧。show_player_names 設定による選手名表示/非表示制御。公開API（anon key + is_public=true）による認証不要アクセス。teams テーブルに public_page_enabled/show_player_names/show_player_stats カラム追加。公開ページ2本も API レスポンスの `inning_scores` を `normalizeInningScores` で正規化してから描画する（旧形式のオブジェクトが混在するため、ADR-0041）。試合種別のラベルは公開ページ2本も `src/lib/constants/game-labels.ts` の `getGameTypeLabel()` を使用（認証エリアと表記を統一） |

※ F-SCR-004 / F-SCR-005 は仕様書 v3.0 に定義のない追加実装機能（プロジェクト内で採番した機能ID）。

### 3.5 選手成績・成長記録

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-STAT-001 | 身体測定記録 | ✅ 実装済 | `src/app/(main)/players/[playerId]/measurements/page.tsx`、`src/lib/supabase/queries/players.ts` | 身長・体重記録、推移グラフ表示対応 |
| F-STAT-002 | 体力測定記録 | ✅ 実装済 | `src/app/(main)/players/[playerId]/fitness/page.tsx`、`src/lib/supabase/queries/players.ts` | ベースラン・遠投等の記録、推移グラフ表示対応 |
| F-STAT-003 | 打撃成績 | ➖ スコープ外 | `src/app/(main)/players/[playerId]/page.tsx`、`src/app/(main)/games/[gameId]/stats/page.tsx`、`src/lib/utils/baseball.ts` | 試合ごとの手動入力・集計は実装済み（計算ロジックは `baseball.ts` に共通化済み）。中核要件「スコアブック解析データからのAI自動集計」は将来対応のため、機能単位で進捗率の母数から除外 |
| F-STAT-004 | 守備・投手成績 | ✅ 実装済 | `src/app/(main)/players/[playerId]/page.tsx`、`src/lib/utils/baseball.ts` | 守備率・防御率（7回制）・WHIP を共通関数（`aggregatePlayerStats` 等）で集計・表示 |
| F-STAT-005 | 成長ダッシュボード | ✅ 実装済 | `src/app/(main)/players/[playerId]/page.tsx`、`src/components/features/PlayerPhotoUpload.tsx` | レーダーチャート・打撃/体力指標・閲覧権限制御対応。編集できる人には顔写真を `PlayerPhotoUpload` で表示し、写真のタップで全画面表示（元の写真を署名URLで表示、黒背景）。写真が未設定のときは操作できない。写真の変更は「写真を変更／写真を設定」ボタンからのみ（2026-09-26、ADR-0063） |

### 3.6 ランキング

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-RANK-001 | チーム内ランキング | ✅ 実装済 | `src/app/(main)/ranking/page.tsx`、`src/lib/utils/ranking-stats.ts`、`src/components/features/ranking/ranking-breakdown-card.tsx`、`src/lib/supabase/queries/players.ts`（`getTeamAllPlayerStats` / `getTeamFitnessRecords`）、`src/lib/utils/game-records.ts`（`getPeriodRange`）、`src/lib/utils/baseball.ts`（`aggregatePlayerStats`）、`src/types/index.ts`（`RankingGameStats` / `RankingBreakdown` ほか） | 打率・本塁打・打点・盗塁・OPS・遠投・50m走のランキング表示対応。期間（通算 / 今月 / 今シーズン）に加えて**試合種別の絞り込み**（すべて / 大会 = `tournament`・`league` / 練習試合 = `practice`。期間と AND。試合成績の指標のみで、体力測定の指標ではピルを出さない）。**選手ごとの成績の内訳**: 上位3名のカードまたは表の行をタップ（選手名のボタンは `aria-pressed`、再タップで解除）すると、画面の一番下に「〇〇さんの成績の内訳」カードを出す（自動スクロールはしない。2026-09-24 第3弾でユーザーの指示により削除）。現在の期間・試合種別で集計に使ったその選手の試合をすべて（値が0の試合も含む）試合日の新しい順に並べ、試合日・種別（絞り込みと同じ `games.game_type` から「大会 / 練習試合 / リーグ戦」を出し、大会名があれば2行目に小さく添える。「大会」の絞り込みにはリーグ戦も含むため、種別に「リーグ戦」と出る行がある。ADR-0062）・対戦相手・指標ごとの項目（打率: 打数・安打 / 本塁打 / 打点 / 盗塁 / OPS: 打数・安打・二塁打・三塁打・本塁打・四球）と合計行を表示。ランキングの値と内訳の合計は同じ集計（`aggregatePlayerStats` → `calcMetricValue`）から出るため一致する（打率・OPS は合計行に算出値も表示）。各行の試合日から `/games/[gameId]` へ移動できる。指標・期間・試合種別を切り替えて選手がランキングから外れた場合と、体力測定の指標に切り替えた場合は選択を解除する（ADR-0059）。スマホ幅では内訳の表をカード内で横スクロール。打率・OPS は打数10以上の選手だけが対象（画面の注記は「※ 打数10以上の選手が対象」）で、絞り込み後の成績はあるのに足切りで0人になった場合は「打数10以上の選手がいません」、成績が0件のときとほかの指標では「データがありません」と表示する（2026-09-24 第2弾。種別で絞ると足切りで空になりやすいため、理由を文言で示す。足切りは変えていない。ADR-0062）。期間の絞り込みは 2026-09-23 まで効いていなかった（`getTeamAllPlayerStats` が `games` を結合していなかった）不具合を修正し、境界は対戦成績画面と同じ `getPeriodRange`（JST 基準）に統一。仕様のうち、出塁率の指標・個別の大会ごとの切り替え（「大会別」）・足切り条件の設定（打率・OPS は打数10以上で固定）は未実装 |
| F-RANK-002 | ランキング表示設定 | ✅ 実装済 | `src/app/(main)/ranking/page.tsx`、`src/app/(main)/settings/page.tsx`、`src/lib/utils/ranking-metrics.ts`、`src/app/api/cron/weekly-ranking/route.ts` | 指標切り替え、監督による指標非表示設定（`teams.ranking_config`）、週次ランキング通知（毎週月曜、LINEグループ+アプリ内、個人ON/OFF対応）まで実装。全指標を非表示にした場合はランキングページを縮退表示（「ランキングは現在公開されていません」）。週次通知の打率・OPS の足切り（打数10以上）は、ランキング画面と同じ `MIN_AT_BATS`（`src/lib/utils/ranking-stats.ts`）を参照する（2026-09-23 に重複定義を解消。通知側の集計ロジックは変更なし） |

### 3.7 キッズ機能

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-KIDS-001 | マイ選手カード | ✅ 実装済 | `src/app/(main)/kids/card/[playerId]/page.tsx`、`src/components/features/kids/PlayerCard.tsx`、`src/components/features/PlayerPhotoUpload.tsx` | プロ野球カード風デザイン、レーダーチャート、バッジ表示、カードランク対応。カード下の顔写真（編集できる人のみ）はタップで全画面表示、写真の変更は「写真を変更／写真を設定」ボタンからのみ（2026-09-26、ADR-0063。マイページの子供編集も同じ `PlayerPhotoUpload` を使い、アップロード後に編集中の写真へ反映する） |
| F-KIDS-002 | 成長タイムライン | ✅ 実装済 | `src/app/(main)/kids/timeline/[playerId]/page.tsx`、`src/lib/supabase/queries/kids.ts` | マイルストーン表示、お祝いコメント投稿対応。自動検出は一部 |
| F-KIDS-003 | 今月のふりかえり | ✅ 実装済 | `src/app/(main)/kids/review/[playerId]/page.tsx`、`src/app/api/cron/monthly-review/route.ts` | 月次自動生成CRONで参加率・バッジ獲得数からポジティブメッセージを生成、表示ページあり |
| F-KIDS-004 | 今週のMVP・がんばったで賞 | ✅ 実装済 | `src/app/(main)/kids/awards/page.tsx`、`src/app/(main)/kids/awards/create/page.tsx`、`src/lib/supabase/queries/kids.ts` | 表彰作成・一覧・過去アーカイブ対応。表彰日（`awarded_at`）を JST の今日（`formatJstDateInput`）で記録（2026-09-23 第3弾。従来は UTC の日付） |
| F-KIDS-005 | バッジ・称号システム | ✅ 実装済 | `src/app/(main)/kids/badges/page.tsx`、`src/app/(main)/settings/badges/page.tsx`、`src/lib/supabase/queries/kids.ts`、`src/lib/supabase/badges.ts` | プリセットバッジ・カスタムバッジ作成・バッジ図鑑対応 |
| F-KIDS-006 | マイ目標チャレンジ | ✅ 実装済 | `src/app/(main)/kids/goals/[playerId]/page.tsx`、`src/lib/supabase/queries/kids.ts` | 目標設定・進捗追跡・応援コメント対応 |
| F-KIDS-007 | チームチャレンジ | ✅ 実装済 | `src/app/(main)/kids/team-challenge/page.tsx`、`src/lib/supabase/queries/kids.ts` | チームチャレンジ作成・進捗バー表示対応。作成時の開始日（`start_date`）を JST の今日（`formatJstDateInput`）で記録（2026-09-23 第3弾。従来は UTC の日付） |
| F-KIDS-008 | チームメンバー図鑑 | ✅ 実装済 | `src/app/(main)/kids/members/page.tsx` | 選手一覧・カード形式表示対応 |
| F-KIDS-009 | ベストプレー集 | ✅ 実装済 | `src/app/(main)/kids/best-plays/page.tsx`、`src/lib/supabase/queries/kids.ts` | 一覧・手動追加フォーム（director / coach / is_admin）に加え、試合成績からの自動ピックアップ（猛打賞・決勝打・無失点投球・複数盗塁）を成績保存時に実行。手動追加で試合を選ばなかったときの日付を JST の今日（`formatJstDateInput`）に修正（2026-09-23 第3弾。従来は UTC の日付） |

### 3.8 アルバム

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-ALB-001 | 写真アップロード | ✅ 実装済 | `src/app/(main)/albums/upload/page.tsx`、`src/lib/supabase/queries/albums.ts` | 一括アップロード、Supabase Storage `albums`バケット使用。自動リサイズ実装。EXIF メタデータ自動除去（Canvas 再描画方式）。アップロード権限チェック（`canManageAlbums`）。ObjectURL のメモリリーク対策（cleanup）実装。入力は `accept="image/*"`（カメラ起動対応）で、対応外の形式を除外した場合は選択欄の直下に理由を表示（`albums` は private バケットのため HEIC/HEIF の許可は維持、ADR-0039） |
| F-ALB-002 | アルバム表示 | ✅ 実装済 | `src/app/(main)/albums/page.tsx`、`src/app/(main)/albums/[albumId]/page.tsx` | グリッド表示・拡大表示（ライトボックス）・いいね機能対応。ARIA 属性（`role="button"`, `aria-label`）完備。`ALBUM_ENABLED` フィーチャーフラグ削除により正式有効化 |
| F-ALB-003 | 写真管理 | ✅ 実装済 | `src/app/(main)/albums/[albumId]/page.tsx`、`src/app/(main)/albums/page.tsx`、`src/app/(main)/albums/reports/page.tsx`、`src/lib/supabase/queries/albums.ts` | 管理者による写真削除、ストレージ使用量表示（80%/90%警告付き）、不適切写真の報告フロー（報告モーダル→管理者通知→削除/却下、`photo_reports` テーブル）まで実装 |

### 3.9 会計・集金管理

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-ACC-001 | 会費設定・請求作成 | ✅ 実装済 | `src/app/(main)/accounting/fees/page.tsx`、`src/app/(main)/accounting/invoices/create/page.tsx`、`src/app/(main)/accounting/invoices/page.tsx`、`src/app/(main)/accounting/invoices/[invoiceId]/page.tsx`、`src/app/(main)/accounting/invoices/[invoiceId]/edit/page.tsx`、`src/lib/supabase/queries/accounting.ts`、`src/lib/utils/datetime.ts`、`supabase/migrations/20260923000003_invoice_items_delete_policy.sql`、`supabase/migrations/20260923000004_accounting_rls_active_member.sql`、`supabase/migrations/20260923000005_update_invoice_with_items.sql`、`supabase/migrations/20260923000006_accounting_manager_roles.sql`、`supabase/migrations/20260923000007_fee_settings_select_active_member.sql`、`src/lib/utils/roles.ts`、`src/hooks/usePermission.ts`、`src/app/(main)/layout.tsx` | 会費設定・請求作成・明細管理対応。**日付の表示（2026-09-23）**: 請求一覧の期限、請求詳細の支払期限・発行日・支払日・入金履歴の入金日、請求作成時の通知本文の期限を `formatJstDateSlash`（`src/lib/utils/datetime.ts`）で YYYY/MM/DD に統一（TIMESTAMPTZ の `issued_at` / `paid_at` は JST に変換、DATE 型の `due_date` は暦日のまま。従来は ISO 文字列がそのまま出ていたり、`split("T")[0]` で UTC の日付になっていた）。**請求編集の明細重複を修正（2026-09-23）**: `updateInvoice` は既存明細を delete してから insert し直すが、`invoice_items` に DELETE ポリシーが無く delete が 0 行で終わり、編集のたびに明細が重複していた。`invoice_items_delete`（`20260923000003`、**本番適用済み**。ロールは第4弾で会計の5ロールに変更）を追加し、`updateInvoice` は削除件数が既存件数に満たなければ insert せずにエラーにする（ADR-0054）。**請求更新の1トランザクション化（2026-09-23 第3弾）**: `updateInvoice` は DB 関数 `update_invoice_with_items`（`20260923000005`、SECURITY INVOKER で RLS 適用、**本番適用済み**）を1回呼ぶだけにし、本体の更新と明細の置き換え（削除件数の検証を含む）を1トランザクションで行う。途中で失敗すると何も変更されない。支払済みの請求は関数側でも拒否する。関数の業務エラーは P0001 と日本語メッセージで返し、画面にそのまま表示する（ADR-0056）。**請求編集のエラー表示（2026-09-23 第3弾）**: 更新に失敗してもフォームを残し、「請求を更新」ボタンの直上にエラー内容（`getErrorMessage`）を表示する（従来はページ全体が固定文言のエラー表示に置き換わり、入力内容が消えていた）。**在籍条件（2026-09-23 第3弾）**: `invoices_*` / `invoice_items_*` の会計担当向けポリシーに在籍条件を追加し、退団済みの会計担当は請求・明細を操作できない（`20260923000004`、**本番適用済み**。ADR-0055）。**権限（2026-09-23 第4弾、ユーザーの決定）**: 会費設定・請求の作成・編集・キャンセルは、在籍中のサイト管理者・監督・会長・副会長・会計の5ロール。画面は `usePermission.canManageFees`（`src/lib/utils/roles.ts` の `ACCOUNTING_MANAGER_GROUPS` で判定）で、請求詳細の編集・キャンセルボタン・請求編集・請求作成・会費設定の各ページを判定する。RLS（`fee_settings` / `invoices` / `invoice_items` の管理用ポリシー）も同じ5ロール（`20260923000006`、**本番適用済み**。`fee_settings` の INSERT / UPDATE には在籍条件も新たに付いた）で、要件定義書 2.2・5.1 と一致する（ADR-0057）。第3弾まで残っていた、要件定義書・画面・RLS でロールが食い違う問題（会長・副会長はボタンが出るのに保存が失敗、監督は RLS 上は操作できるのにボタンが出ない）は解消した。**第5弾（2026-09-23）**: 会費設定のチーム全員向け SELECT（`fee_settings_select_team`）に在籍条件を追加し、退団済み・承認待ちのメンバーは会費設定を閲覧できない（`20260923000007`、**本番適用済み**。ロール条件なし）。PC サイドバーの「会計」リンクを会計の5ロールだけに表示（`requiredPermissions: ACCOUNTING_MANAGER_GROUPS`。従来は全員に表示され、メニューと食い違っていた。ADR-0058） |
| F-ACC-002 | 入金記録・消込 | ✅ 実装済 | `src/app/(main)/accounting/payments/page.tsx`、`src/lib/supabase/queries/accounting.ts`、`src/lib/utils/roles.ts`、`src/hooks/usePermission.ts`、`supabase/migrations/20260923000006_accounting_manager_roles.sql` | 入金記録・請求ステータス更新対応。入金履歴の入金日（`payments.paid_at`）を YYYY/MM/DD（JST、`formatJstDateSlash`）で表示（2026-09-23）。入金日の入力欄の初期値と送信後のリセットを JST の今日（`formatJstDateInput`）に修正（2026-09-23 第3弾。従来は UTC の日付で、JST の 0:00〜9:00 に前日になっていた）。`payments_*` の会計担当向けポリシーに在籍条件を追加（`20260923000004`、本番適用済み。ADR-0055）。**権限（2026-09-23 第4弾）**: 入金記録は在籍中のサイト管理者・監督・会長・副会長・会計の5ロール（画面は `usePermission.canRecordPayments`〔`ACCOUNTING_MANAGER_GROUPS`〕、RLS は `payments_*` と、入金時に自動計上する `ledger_entries`・消込で更新する `invoices` も同じ5ロール。`20260923000006`、本番適用済み。ADR-0057） |
| F-ACC-003 | 収支台帳 | ✅ 実装済 | `src/app/(main)/accounting/ledger/page.tsx`、`src/lib/supabase/queries/accounting.ts`、`src/hooks/usePermission.ts`、`src/lib/utils/roles.ts`、`supabase/migrations/20260923000006_accounting_manager_roles.sql` | 入出金記録・月別サマリー・残高計算対応。日付の入力欄の初期値と送信後のリセットを JST の今日（`formatJstDateInput`）に修正（2026-09-23 第3弾）。**権限（2026-09-23 第4弾）**: 閲覧・記録とも在籍中のサイト管理者・監督・会長・副会長・会計の5ロール。画面は `usePermission.canViewLedger`（第5弾で `ACCOUNTING_MANAGER_GROUPS` を使う判定に変更。従来は同じ4ロールを直書き。ADR-0058）、RLS（`ledger_entries_*`）は `20260923000006` で director / treasurer / is_admin から5ロールに広げ、在籍条件と `TO authenticated` を新たに付けた（本番適用済み。入金記録が台帳へ自動計上するため入金記録と同じロールに揃えた。ADR-0057） |
| F-ACC-004 | 支払い状況一覧・未納管理 | ✅ 実装済 | `src/app/(main)/accounting/status/page.tsx`、`src/app/(main)/mypage/payments/page.tsx`、`src/lib/supabase/queries/accounting.ts` | 月別マトリクス表示・未納者リスト・保護者自身の確認画面対応。マイ支払い（`mypage/payments`）の期限・支払日・入金日を YYYY/MM/DD（JST、`formatJstDateSlash`）で表示（2026-09-23） |

### 3.10 チーム間連携

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-INTER-001 | チーム公開プロフィール | ✅ 実装済 | `src/app/(main)/teams/[teamId]/profile/page.tsx`、`src/lib/supabase/queries/inter-team.ts` | チーム情報の公開/非公開切り替え、ロゴ表示対応 |
| F-INTER-002 | チーム検索 | ✅ 実装済 | `src/app/(main)/teams/search/page.tsx`、`src/lib/supabase/queries/inter-team.ts` | 地域・リーグ・キーワード検索、お気に入り機能対応 |
| F-INTER-003 | チーム間メッセージ | ✅ 実装済 | `src/app/(main)/teams/messages/page.tsx`、`src/lib/supabase/queries/inter-team.ts` | スレッド形式メッセージ・既読管理対応。メニュー画面・サイドバーへのナビゲーション追加済み（`INTER_TEAM_PERMISSION_GROUPS` 権限フィルタリング適用） |
| F-INTER-004 | 練習試合・合同練習の申し込み | ✅ 実装済 | `src/app/(main)/teams/matches/page.tsx`、`src/app/(main)/teams/matches/request/page.tsx`、`src/lib/supabase/queries/inter-team.ts`、`src/app/api/inter-team/calendar/route.ts` | 申し込み・承認・ステータス管理に加え、承認時に確定日程で両チームのカレンダーへイベントを自動登録 |
| F-INTER-005 | 対戦成績の共有 | ✅ 実装済 | `src/app/(main)/teams/records/page.tsx`、`src/lib/supabase/queries/inter-team.ts` | 対戦成績一覧・勝敗記録対応。メニュー画面・サイドバーへのナビゲーション追加済み（`INTER_TEAM_PERMISSION_GROUPS` 権限フィルタリング適用） |

### 3.11 通知・LINE連携

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-NOTIF-001 | LINEグループ通知連携 | ✅ 実装済 | `src/app/api/notifications/line/route.ts`、`src/app/api/webhooks/line/route.ts`、`src/app/(main)/settings/line/page.tsx` | 投稿・イベント・会計・ショップ・練習試合・バッジ通知対応、通知フラグ個別設定対応 |
| F-NOTIF-002 | 個別LINE通知 | ✅ 実装済 | `src/app/api/notifications/line/route.ts` | `target_user_ids`での個別送信に加え、`users.notification_settings`（schedule/post/accounting/ranking）による配信時フィルタを実装。対応キーのない通知タイプは全員に通知（安全側）。`photo_report` は管理者宛モデレーション通知のため意図的に個人設定非連動（ADR-0014） |
| F-NOTIF-003 | アプリ内通知 | ✅ 実装済 | `src/app/(main)/notifications/page.tsx`、`src/lib/supabase/queries/notifications.ts`、`src/components/features/calendar/create-event-modal.tsx` | 未読バッジ・通知一覧・既読管理・遷移リンク対応。新規予定の通知リンクは `/calendar`（常に今月表示）から `/calendar/{eventId}`（イベント詳細）に変更（予定変更通知は従来から詳細へリンク）。詳細の「カレンダーに戻る」がその予定の月を指すため、来月以降の予定でも通知からその日付の月に到達できる（ADR-0036） |

### 3.12 買い物（ショップ）・アフィリエイト

| 機能ID | 機能名 | ステータス | 実装パス | 備考 |
|--------|-------|----------|---------|------|
| F-SHOP-001 | 商品管理（システム管理者専用） | ✅ 実装済 | `src/app/(main)/admin/shop/page.tsx`、`src/lib/supabase/queries/shop.ts` | 商品登録・編集・削除・画像管理・購入リンク管理対応。商品画像の入力は `accept="image/*"`（カメラ起動対応）+ JPEG / PNG / WebP の allowlist 検証（`next/image` で表示するため HEIC は不可、ADR-0039）。保存先は `team-assets` の `shop/{productId}/...`（ポリシーは `20260901000001` で整備） |
| F-SHOP-002 | 商品一覧・詳細表示 | ✅ 実装済 | `src/app/(main)/shop/page.tsx`、`src/app/(main)/shop/[productId]/page.tsx`、`src/lib/supabase/queries/shop.ts` | カテゴリ別フィルタ・商品詳細・EC購入リンク対応 |
| F-SHOP-003 | チームおすすめ（ピン留め+コメント） | ✅ 実装済 | `src/app/(main)/shop/page.tsx`、`src/lib/supabase/queries/shop.ts` | ピン留め・おすすめコメント・解除対応 |
| F-SHOP-004 | おすすめ商品のお知らせ表示 | ✅ 実装済 | `src/app/(main)/home/page.tsx`、`src/app/(main)/shop/[productId]/page.tsx` | ダッシュボードにピン留め商品セクション表示（最新3件）。ピン留め時のLINE通知（shop type）対応 |
| F-SHOP-005 | チーム備品・定期購入おすすめ | ✅ 実装済 | `src/app/(main)/admin/shop/page.tsx`、`src/app/(main)/shop/page.tsx`、`src/app/(main)/shop/[productId]/page.tsx`、`src/lib/supabase/queries/shop.ts`、`supabase/migrations/20260502000003_shop_team_supply.sql` | `is_team_supply` カラム追加（`shop_products` テーブル）。管理画面でトグルUI、商品一覧・詳細にチーム備品バッジ表示 |
| F-SHOP-006 | 将来的なEC機能への拡張準備 | ➖ スコープ外 | — | 仕様書でも将来対応と明記。進捗率の母数から除外 |
| F-SHOP-007 | 商品追加リクエスト | ✅ 実装済 | `src/app/(main)/shop/page.tsx`、`src/app/(main)/admin/shop/page.tsx`、`src/lib/supabase/queries/product-requests.ts`、`src/lib/utils/url.ts`、`supabase/migrations/20260923000002_product_requests.sql` | メンバーが「この商品を追加してほしい」をサイト管理者へ伝える。ショップ見出し横の「＋ 商品リクエスト」ボタンでインラインフォームを開き、商品名（最大200文字）・商品URL（最大2000文字・`https://` のみ）を送信（送信中は二重送信防止、成功時はトースト「リクエストを送信しました」、失敗時はフォーム内に日本語エラー）。商品管理ページ（is_admin 限定の既存ガード下）に3つ目のタブ「リクエスト」を追加し、リクエスト者名・商品名・URL・日時・ステータス（未対応 / 承認 / 却下）を一覧表示、未対応の行に「承認」「却下」ボタン（未対応件数をタブにバッジ表示）。承認後の商品登録は管理者が「商品」タブから手動で行う（自動登録はしない）。URL は DB の CHECK（`LIKE 'https://%'`）と UI の `isHttpsUrl`（小文字の `https://` 接頭辞 + `new URL` 検証）を同じ基準にし、一覧でも https のみリンク化（`target="_blank" rel="noopener noreferrer"`。ADR-0052）。リクエスト一覧の取得失敗は商品・カテゴリタブを巻き込まず、リクエストタブ内のエラー表示と再読み込みボタンにとどめる。テーブル `product_requests`（RLS: SELECT / INSERT = 在籍チームメンバー〔INSERT は `requested_by = auth.uid()`〕、UPDATE = 在籍中の is_admin、DELETE なし）。**`20260923000002` は本番適用済み（2026-09-23）** |

※ F-SHOP-007 は仕様書 v3.0 に定義のない追加実装機能（プロジェクト内で採番した機能ID）。

---

## 仕様書外の追加実装

| 機能名 | 実装パス | 備考 |
|-------|---------|------|
| お気に入りチーム | `src/lib/supabase/queries/inter-team.ts`（`getFavoriteTeams`等） | チーム検索画面でのお気に入り登録・閲覧機能。仕様書 F-INTER-002 の拡張実装 |
| チームメンバースタッフ詳細 | `src/app/(main)/members/staff/[memberId]/page.tsx` | スタッフ個別詳細画面 |
| 月次ふりかえり自動生成 CRON | `src/app/api/cron/monthly-review/route.ts` | Vercel Cron で月初実行想定 |
| チームブランディング（ロゴ・バナー） | `src/app/(main)/settings/page.tsx`、`src/components/ui/image-cropper.tsx`、`supabase/migrations/20260831000003_team_assets_storage_policies.sql`、`supabase/migrations/20260901000001_fix_team_assets_select_and_shop_paths.sql` | 仕様書 v3.0 で `logo_url` / `banner_url` として追加されたが機能IDの割り当てはなし。設定画面からロゴ・バナーをクロッピングしてアップロード（canvas 再エンコードで EXIF 除去）。保存先の `team-assets` は public バケットのため **HEIC/HEIF は受け付けない**（ADR-0039）。Storage ポリシーは在籍中の director / is_admin に限定 |
| ホーム（ダッシュボード）の試合セクション | `src/app/(main)/home/page.tsx`、`src/lib/supabase/queries/games.ts`（`getInProgressGames` / `getRecentCompletedGames` / `GameSummary`） | 仕様書 v3.0 の画面一覧（ホーム: 直近の予定・未読連絡・未納会費アラート）にはない追加セクション。**試合中**カード（`status = 'in_progress'` の試合。点滅インジケータ・チーム名 vs 相手・スコア表示。スコアブック管理権限があれば「試合を続ける」→ `/games/{id}/live`、なければ「試合詳細を見る」→ `/games/{id}`。該当試合があるときだけグリッド全幅で表示）と、**最新の試合結果**カード（`status = 'completed'` を `game_date` 降順・同日は `created_at` 降順で3件。各行を `/games/{id}` への `Link` にし、hover・最小タップ高さ44px・シェブロンを付与）。取得列は `GAME_SUMMARY_COLUMNS` と `GameSummary` 型を対にして管理する |
| 試合の種別・勝敗ラベルの共通定数 | `src/lib/constants/game-labels.ts` | `GAME_TYPE_LABEL` / `GAME_TYPE_VARIANT` / `GAME_RESULT_CONFIG` と、未知の値をそのまま返すフォールバック付きの `getGameTypeLabel()` / `getGameTypeVariant()`。試合一覧・試合詳細・ホーム・公開ページ2本（`/public/games/[gameId]`・`/public/teams/[teamId]`）で共用し、画面ごとのローカル定義を廃止。勝敗は一覧向けの1文字表記 `label` と詳細向けの `longLabel` を併せ持つ |
| バグ報告 | `src/app/(main)/bugs/page.tsx`、`src/lib/supabase/queries/bug-reports.ts`、`src/app/(main)/menu/page.tsx`、`src/app/(main)/layout.tsx`、`supabase/migrations/20260923000001_bug_reports.sql` | 2026-09-23 追加。仕様書 v3.0 のどの機能カテゴリにも属さないため機能IDは割り当てない。メニュー（ショップの下）と PC サイドバーから全メンバーが開ける。不具合の内容（最大2000文字、文字数カウンタ付き）を「報告する」で送信し、自分の報告一覧（日時・内容・ステータス〔未対応=赤 / 修正済み=緑〕）を表示。サイト管理者（`team_members.is_admin`）には、チーム全体の報告一覧（報告者名付き）と未対応の報告の「修正済みにする」ボタンを追加表示する。報告はチーム単位（`team_id`）で管理。テーブル `bug_reports`（RLS: SELECT / INSERT = 在籍チームメンバー〔INSERT は `reported_by = auth.uid()`〕、UPDATE = 在籍中の is_admin かつ `fixed_by` は NULL か本人、DELETE なし）。SELECT は仕様どおり同チームの全報告を読めるため、一般メンバーの画面は自分の報告だけに絞って表示している。報告者名は `users!bug_reports_reported_by_fkey` で埋め込む（`fixed_by` も `users` を指すため FK 名を明示）。**`20260923000001` は本番適用済み（2026-09-23）** |
| 画像ライトボックス（共通コンポーネント） | `src/components/ui/image-lightbox.tsx` | 連絡の添付画像（F-COM-001）、イベントの添付画像（F-CAL）、スコアブック画像（F-SCR-001）、選手の顔写真（`PlayerPhotoUpload`、2026-09-26）で共用。ピンチ / ホイール / ダブルタップによる 1x〜5x のズーム、拡大時のドラッグパン、キーボード操作（`+` / `-` / `0` / `Esc` / 左右矢印）に対応。外部ライブラリを使わない自前実装（ADR-0042）。表示中は背面（body）のスクロールを止め、Tab をダイアログ内で巡回させ、閉じると開く前の要素へフォーカスを戻す。任意 prop の `alt`（省略時「添付画像 n/総数」）と `backdropClassName`（省略時 `bg-black/80`。顔写真は `bg-black`）を追加（ADR-0063）。アルバム（F-ALB-002）は独自のライトボックス実装のままで未統合 |
