# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased] - 2026-12-19 第56弾（収支台帳で登録済みの収支を削除できるようにし、修正・削除を会計と個別付与のチーム管理者に限る。Issue #147）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。**本番・開発の DB には適用していない**（適用はオーナーが手動で行う。**適用 → マージの順**）。ADR-0130。

### Added

- **収支台帳で、登録済みの収支を削除できるようにした**（F-ACC-003。`src/app/(main)/accounting/ledger/page.tsx`）
  - 削除ボタン（「この収支を削除」）は、一覧の行ではなく**修正フォームの中**に置いた（スマホでの誤タップ防止）
  - 押すと確認ダイアログ（既存の `AlertDialog`）を出す。登録済みの日付・説明・金額（収入 / 支出）と、元に戻せないこと、一緒に消えるもの（明細の件数・領収書画像）を表示する。キャンセルすれば消えない
  - 削除できるのは手入力の収支（`payment_id` が NULL）だけ。物理削除で、復元（ゴミ箱）はない。明細は外部キーの CASCADE で一緒に消える
  - 削除後は、レシート画像の後始末（`removeReceiptImage`。ベストエフォート）を試み、フォームを閉じて新規記入の状態に戻し、一覧を取り直す（月別のサマリーも取り直す）
  - 削除に失敗したらフォームと入力内容を残してエラーを表示する。削除中は修正フォームのボタンを無効にする（二重実行の防止）
- **`supabase/migrations/20261219000002_ledger_edit_delete_permissions.sql`**: 3 つのポリシーを「在籍中の会計、または個別付与のチーム管理者」・`TO authenticated` にそろえる
  - `ledger_entries_delete`（新規。加えて `payment_id IS NULL`）
  - `ledger_entries_update`（作り直し。従来は会計の5ロール）
  - `ledger_entry_items_delete`（作り直し。従来は会計の5ロール）
  - 「無いとき・定義が違うときだけ作り直す」形で、適用済みの環境では DDL を実行しない。関数（RPC）は作っていない。`update_ledger_entry_with_items` の定義は変更していない
- `src/lib/utils/roles.ts` に `canEditLedgerEntryRole`、`usePermission` に `canEditLedgerEntries`
- `src/lib/supabase/queries/accounting.ts` に `deleteLedgerEntry`（削除件数が 1 件でなければエラー。RLS で消せない行は DELETE が 0 行で終わりエラーにならないため）
- `src/lib/utils/ledger-items.ts` に `describeLedgerDeleteExtras`（確認ダイアログの「一緒に消えるもの」の文言）
- 単体テスト 14 件（`accounting-ledger-delete.test.ts` 5 件、`roles.test.ts` に 6 件、`ledger-items.test.ts` に 3 件）

### Changed

- **登録済みの収支の修正・削除ができる人を、会計（treasurer）と個別付与のチーム管理者だけにした**（オーナー決定 2026-12-19）。第55弾では会計の5ロールが修正できた。**監督・会長・副会長は修正・削除できなくなった**（閲覧と新規記入は従来どおりできる）
  - チーム管理者（`is_admin`）は役員（監督・会長・副会長）に自動で付く（`20260928000001`）ため、「会計 または `is_admin`」では監督・会長・副会長も通ってしまう。条件は「会計、または `is_admin` かつ役員以外（= 個別付与のチーム管理者）」にした（オーナー確認 2026-12-19）
  - 画面: 修正ボタンは会計・個別付与のチーム管理者にだけ出す（`canEditLedgerEntries`）。それ以外の人の一覧は第55弾より前と同じ見た目（「入金から自動計上」の表示は全員に出る）
  - DB: 上の 3 ポリシー。修正の関数は SECURITY INVOKER のため、監督などは関数経由でも「収支記録が見つかりません（権限がない可能性があります）」になる
- `docs/FEATURE_MAPPING.md`（F-ACC-003）、`docs/ARCHITECTURE.md`（`ledger_entries` / `ledger_entry_items` の RLS の記載、マイグレーション一覧）、要件定義書（2.2 の権限表に「収支台帳の登録済みの収支の修正・削除」の行と注記を追加、F-ACC-003 に削除と権限を追記）

### Notes

- **修正・削除ができる人がいないチームでは、適用後は誰も修正・削除できない。** 在籍中の会計も、個別付与のチーム管理者もいないチーム（役員だけで運営しているチームなど）が該当する。適用の前に確認する（確認用の SQL はマイグレーションの冒頭と PR 本文）。会計の役割を付けるか、役員以外のメンバーにチーム管理者を個別付与すれば修正・削除できるようになる
- **入金記録から自動計上された行（`payment_id` あり）は修正・削除とも不可。** 修正フォームを開けないため画面では削除ボタンに到達できず、DELETE ポリシーでも消えない
- **レシート画像は残ることがある。** Storage のポリシー（`20261121000001`。変更していない）で画像を削除できるのは、アップロードした本人が、台帳から参照されていない画像に対してだけ。画像を登録した人以外が収支を削除したときは、画像が private バケット `receipts` に参照なしで残る（画面からは見えない）。監督などが記入した収支を会計が削除する運用では、画像は残る。後始末に失敗しても、削除は成功として扱う
- **対象外**: 削除の取り消し（ゴミ箱・復元）、レシート画像だけの削除・差し替え。`ledger_entries` / `ledger_entry_items` の SELECT / INSERT ポリシー、Storage のポリシーは変更していない
- **既知の制限（今回は変更していない）**: `ledger_entries_update` は列を限定しておらず WITH CHECK もないため、修正・削除ができる人（会計・個別付与のチーム管理者）は、画面を通さずに API を直接呼べば、自動計上の行の `payment_id` を NULL に書き換えられる。書き換えた後は手入力の行と同じ扱いになり、削除もできる。`payment_id IS NULL` の条件は、画面と通常の削除経路での歯止めであり、権限のある本人による直接の書き換えまでは防がない（ADR-0130。監督・会長・副会長は今回の変更で書き換えもできなくなった）
- **マージ（デプロイ）の前に、オーナーが `20261219000002` を本番・開発の DB に適用する必要がある。** 未適用のままデプロイすると、削除が失敗する（「収支記録を削除できませんでした」と表示される）。また、画面は監督・会長・副会長に修正ボタンを出さなくなるが、DB 側は会計の5ロールが修正できる状態のまま残る
- 確認（ローカルの PostgreSQL 16 + Supabase の最小スタブ）
  - `run.sh`（マイグレーション 119 件 + seed）
  - 冪等性: 適用後に追加で 2 回流して DDL が 0 件（イベントトリガで記録。DROP も記録）、フィンガープリントが前後で同一。適用前相当（`ledger_entries_delete` なし、ほかの 2 つは会計の5ロール）に流すと 1 回目に DDL 5 件（CREATE POLICY 3、DROP POLICY 2）でフィンガープリントが新規 DB と同一になり、2 回目は 0 件
  - ロール別（RLS を効かせて、閲覧・新規記入〔明細つき〕・修正の関数・直接の UPDATE・明細の直接 DELETE・削除を実行）
    - 会計、個別付与のチーム管理者（保護者・コーチ）、会計かつ個別付与: すべてできる
    - 監督・会長・副会長（個別付与のフラグが残っている監督を含む）: 閲覧と新規記入はできる。修正の関数・直接の UPDATE・明細の直接 DELETE・削除はすべて通らない（0 行）
    - 部長・コーチ・広報・保護者、在籍中でない会計・個別付与のチーム管理者: 閲覧を含めすべてできない
    - 自動計上の行は、どのロールでも修正の関数・削除とも通らない（会計の条件なしの一括 DELETE でも残る）。別チームの行は削除できない。未ログイン・anon は 0 行
    - 会計が削除すると明細も CASCADE で消える
- `npm test`（56 ファイル・581 件）、`npx tsc --noEmit`、`npm run build` は成功
- **本番・開発の DB での確認、画面の通し操作（スマホ・LINE 実機）は未実施**

## [Unreleased] - 2026-12-19 第55弾（収支台帳で登録済みの収支を修正できるようにする。Issue #145）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。**本番・開発の DB には適用していない**（適用はオーナーが手動で行う。**適用 → マージの順**）。ADR-0129。

### Added

- **収支台帳で、登録済みの収支を修正できるようにした**（F-ACC-003。`src/app/(main)/accounting/ledger/page.tsx`）
  - 一覧の手入力の行（`payment_id` が NULL）に修正ボタン（鉛筆）を追加。明細・領収書の有無にかかわらず出す。行の開閉のボタンとは別のボタンとして横に並べた
  - 修正ボタンを押すと、記入フォームに既存の値（区分・カテゴリ・説明・金額・日付・明細）を入れて開く。見出しは「収支の修正」、ボタンは「更新」と「キャンセル」（キャンセルで新規記入に戻る）。修正中の行には「修正中」を表示する
  - 修正できるのは、区分（収入 ⇄ 支出）・カテゴリ・説明・金額・日付・明細（追加・変更・削除。明細なしへの変更も可）
  - 登録済みのカテゴリが選択肢にない行は、その値を選択肢に含める（開いただけではカテゴリを変えない。区分を変えて元に戻したときも登録済みのカテゴリに戻す）
  - バリデーションとエラー表示は新規記入と同じ（金額は 1 円以上の整数、説明 200 文字以内、明細の品名・金額・100 行まで。明細の合計と金額の不一致は注意のみで保存できる）。保存に失敗したらフォームと入力内容を残してエラーを表示する
  - 保存後は一覧を取り直す（月別のサマリーも取り直す。一覧・期別のサマリーは一覧から計算）
- **入金記録から自動計上された行（`payment_id` あり）は修正不可**。修正ボタンを出さず、「入金から自動計上」と表示する
- **`supabase/migrations/20261219000001_update_ledger_entry_with_items.sql`**
  - 関数 `update_ledger_entry_with_items(p_entry_id, p_entry_type, p_category, p_description, p_amount, p_entry_date, p_items jsonb)`（SECURITY INVOKER、authenticated のみ実行可）。対象行を `SELECT ... FOR UPDATE` でロックし、`payment_id` のある行は P0001 で拒否。台帳本体の更新と明細の置き換え（全削除して作り直し）を 1 トランザクションで行う。明細の削除件数が既存件数と違えば例外。`receipt_url` は引数に取らない。入力検証は登録関数と同じ（区分、金額 1 円以上、カテゴリ・説明・日付必須、明細 100 行まで、品名 1〜200 文字、明細の金額は 0 以外の整数）
  - `ledger_entry_items` の DELETE ポリシー `ledger_entry_items_delete`（閲覧・登録と同じ会計の5ロール + 在籍条件 + 親台帳との `team_id` 一致）
  - `ledger_entry_items` のテーブルコメントを実態に合わせて更新
  - すべての文を存在・定義の確認で囲んであり、適用済みの環境では DDL を実行しない
- `src/lib/supabase/queries/accounting.ts` に `updateLedgerEntryWithItems`（P0001 は日本語メッセージのまま画面に出す。`createLedgerEntryWithItems` と同じ扱い）
- `src/lib/utils/ledger-items.ts` に `isLedgerEntryEditable` / `toLedgerItemRows` / `withExistingCategory`
- 単体テスト 13 件（`ledger-items.test.ts` に 8 件、`accounting-ledger-update.test.ts` 5 件）

### Changed

- 記入フォームの区分ボタンに `type="button"` を付けた（動作は変わらない）
- `docs/FEATURE_MAPPING.md`（F-ACC-003）、`docs/ARCHITECTURE.md`（`ledger_entries` / `ledger_entry_items` の RLS の記載、マイグレーション一覧）、要件定義書（F-ACC-003 に「登録済みの収支の修正」を追記）

### Notes

- **対象外**: 収支の削除、レシート画像の差し替え・削除・追加（`receipt_url` は修正しても変わらない。修正中はレシートの読取り欄を出さない）。`ledger_entries_update` ポリシーは変更していない。`ledger_entries` の DELETE ポリシー、`ledger_entry_items` の UPDATE ポリシーは作っていない
- **権限は従来どおり会計の5ロール**（在籍中のサイト管理者・監督・会長・副会長・会計）。画面は `canViewLedger`（`ACCOUNTING_MANAGER_GROUPS`）、RLS は既存の `ledger_entries_update` と新設の `ledger_entry_items_delete` で、集合は同じ
- **マージ（デプロイ）の前に、オーナーが `20261219000001` を本番・開発の DB に適用する必要がある。** 未適用のままデプロイすると、修正の保存だけが失敗する（新規の記入・一覧表示には影響しない）
- 確認（ローカルの PostgreSQL 16 + Supabase の最小スタブ）
  - `run.sh`（マイグレーション 118 件 + seed）
  - 冪等性: 適用後に追加で 2 回流して DDL が 0 件（イベントトリガで記録）、フィンガープリントが前後で同一。未適用相当（ポリシー・関数を削除し、コメントを戻した状態）に流すと 1 回目に DDL 6 件（CREATE POLICY 1、CREATE FUNCTION 1、COMMENT 2、REVOKE 1、GRANT 1）、2 回目は 0 件
  - 関数の動作（RLS を効かせて呼び出し）: 監督で区分・カテゴリ・説明・金額・日付・明細を更新でき、`receipt_url` / `recorded_by` は変わらず `updated_at` が更新される。空配列・NULL で明細なしになる。自動計上の行は拒否。別チームの行は「見つからない」。入力検証 14 通りがすべて P0001 で止まり、行は変わらない。在籍中の監督・会長・副会長・会計・個別付与のサイト管理者は更新でき、キャプテン・コーチ・広報・保護者・在籍中でない会計/監督/サイト管理者は「見つからない」。未ログインは拒否、anon は実行権限なし。明細を削除できない状態（DELETE ポリシーなし）では例外になり、台帳本体の更新ごと取り消される。コーチ・保護者は明細を直接 DELETE できない（0 行）
- `npm test`（55 ファイル・567 件）、`npx tsc --noEmit`、`npm run build` は成功
- **本番・開発の DB での確認、画面の通し操作（スマホ・LINE 実機）は未実施**

## [Unreleased] - 2026-12-15 第54弾（本番のほうが古い・緩い側だったスキーマ差分 4 件を本番側で揃える。Issue #143）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。アプリのコード変更なし。**本番・開発の DB には適用していない**（適用はオーナーが手動で行う）。ADR-0128。

### Added

- **`supabase/migrations/20261215000001_align_production_with_migrations.sql`**: #141 で残していた差分 4 件を、マイグレーション側の定義を正として揃える。すべての文を存在・定義の確認で囲んであり、すでに揃っている環境（開発プロジェクト・新規環境、適用後の本番）では何も実行されない
  - `game_substitutions` のポリシー `subs_select_public` を削除
  - `pbp_select_team` / `subs_select_team` を在籍中（`is_active = true`）のメンバーのみに（定義は `20260502000005` と同じ）
  - `team_members_permission_group_check` を追加（定義は `20260401000001` と同じ）。8 種以外の役割の行があれば例外で止まる
  - バケット `albums` / `scorebooks` のファイルサイズ上限を 10MB に

### Changed

- `docs/OPERATIONS.md` 6.5: 残差分の表から上の 4 件を外し、本番・開発への適用手順と、適用前・適用後の確認用 SQL を書いた。対応不要の 2 件（`rls_auto_enable()`、`player_tasks_guard_update()` のコメント）は記録を残した

### Notes

- **本番は、オーナーが `20261215000001` を適用するまで 4 件の差分が残る。** 適用前に、該当データ（一般公開の試合、在籍中でないメンバー、8 種以外の役割、10MB 超のファイル）が 0 件のままであることを確認する（2026-12-13 の時点では各 0 件）
- 確認（ローカルの PostgreSQL 16 + Supabase の最小スタブ）: `run.sh`（マイグレーション 117 件 + seed）。新規 DB に追加で 2 回流して DDL が 0 件・バケットの行の更新なし・フィンガープリントが前後で同一。本番相当（116 件を適用後、差分 4 件を再現）に流すと 1 回目に DDL 6 件（DROP POLICY 3、CREATE POLICY 2、ALTER TABLE 1）とバケット 2 行の更新が実行され、フィンガープリントが新規 DB と同一（466 行）になり、2 回目は DDL が 0 件。8 種以外の役割の行があると例外で止まり、スキーマは変わらない
- **本番・開発の DB での確認、画面の通し操作は未実施**

## [Unreleased] - 2026-12-13 第53弾（本番とマイグレーションのスキーマ差分の解消。Issue #141）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。アプリのコード変更なし。**本番・開発の DB には適用していない**（適用はオーナーが手動で行う）。ADR-0127。

### Added

- **`supabase/migrations/20261213000001_sync_schema_with_production.sql`**: 本番にだけあったスキーマをマイグレーションに取り込む。本番に流しても DDL は 1 つも実行されない
  - `team_favorites` テーブル（インデックス 2、RLS、自分の行だけ読み書きできるポリシー 3）
  - `team_members.experience` / `motivation` / `profile_photo_url`
  - `team_profiles` の `public_page_enabled` / `public_page_slug` / `show_player_stats` / `show_player_names` と `public_page_slug` の一意制約（アプリは未使用）
  - `games.share_token` を uuid → text、一意制約 `games_share_token_key`
  - 関数 `generate_share_token()`（アプリは未使用）
  - `games.is_home` の既定値を true、`inning_scores` の既定値を `'[]'` に
  - `game_play_by_play` / `game_substitutions` のインデックスを本番の名前・列に（`idx_pbp_game` / `idx_pbp_game_inning` / `idx_subs_game`）
- **`supabase/migrations/20261213000002_shop_policies_match_production.sql`**: ショップ 4 テーブルのポリシーを本番（サイト管理者限定）の 16 個に揃える。開発プロジェクトに残っていた旧ポリシー（`*_admin` の書き込みポリシー、`shop_products_select_all`）を削除する。本番と新規環境では何も実行されない
- **`scripts/db-bootstrap/schema-fingerprint.sql`**: 2 つの環境のスキーマを照合するための読み取り専用のクエリ

### Changed

- `scripts/db-bootstrap/supabase-stubs.sql` / `run.sh`: Supabase と同じく pgcrypto を `extensions` スキーマに入れ、search_path に含める（`generate_share_token()` が `gen_random_bytes` を使うため）
- `docs/OPERATIONS.md` 6.5: 解消した差分を削除し、残っている差分と理由を表にした

### Notes

- **`games.share_token` の型は text に統一**（ADR-0127）。本番の games 15 件は share_token がすべて NULL、一般公開の試合も 0 件（2026-12-13 確認）。本番を uuid に変えるには本番で ALTER TABLE が必要になるため、マイグレーション側を本番に合わせた
- `games` の既定値とインデックスの違いは Issue #141 の一覧には無く、今回、既定値・インデックスの定義・ポリシーの式まで照合して見つかった
- **残っている差分**（本番のほうが古い・緩い側。揃えるには本番の変更が必要なため、今回は対応していない。`docs/OPERATIONS.md` 6.5）: `subs_select_public`、`pbp_select_team` / `subs_select_team` の在籍の確認、`team_members_permission_group_check`、`albums` / `scorebooks` バケットのサイズ上限、`rls_auto_enable()`、`player_tasks_guard_update()` のコメント
- 確認: `run.sh`（マイグレーション 116 件 + seed）。2 つを 2 回ずつ再実行して DDL が 0 件・フィンガープリントが同一。開発 DB 相当の状態に流して新規 DB と同一になること。「残っている差分」を除いて新規 DB と本番のハッシュが 12 種類すべて一致
- **開発 DB への適用後の Preview での確認（メンバー一覧・スタッフ詳細・チーム参加・お気に入り）は未実施**

## [Unreleased] - 2026-12-10 第52弾（ランディングページの画面イメージを 3 枚から 6 枚に追加。Issue #137）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Changed

- **ランディングページ（`/`）の画面イメージを 6 枚に**: `LANDING_SCREENSHOTS` に「ライブスコア入力」（`screenshot-score.png`）、「会計」（`screenshot-accounting.png`）、「キッズ機能」（`screenshot-kids.png`）を追加。並び順は、予定と出欠 → 連絡掲示板 → 試合記録 → ライブスコア入力 → 会計 → キッズ機能。いずれも実寸 720×1280 の PNG で、`width` / `height` は 360 / 640
- **画面イメージの並べ方（`landing-page.tsx`）**: PC 幅（sm 以上）は中央寄せの 1 行から 3 列の折り返し（6 枚で 3 列 × 2 段）に変更。1 行のままでは 6 枚が幅に収まらず、中央寄せのため左側の画像が切れてスクロールでも見られなくなるため。スマホ幅は従来どおり横スクロール

## [Unreleased] - 2026-12-10 第51弾（ランディングページの画面イメージを実際のスクリーンショットに差し替え。Issue #137）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Changed

- **ランディングページ（`/`）の画面イメージ**: 仮の画像（SVG）を、開発環境の「テスト少年野球クラブ」の画面のスクリーンショット 3 枚（カレンダー・連絡掲示板・試合記録。PNG、実寸 720×1280）に差し替えた。`src/lib/constants/landing.ts` の `LANDING_SCREENSHOTS` の `src` を `.svg` から `.png` に変更。`width` / `height` は 360 / 640 のまま（縦横比が同じ）

### Removed

- 仮の画像 `public/landing/screenshot-calendar.svg` / `screenshot-posts.svg` / `screenshot-games.svg`

## [Unreleased] - 2026-12-10 第50弾（未ログイン訪問者向けランディングページの新設。Issue #137）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。ADR-0126。**スクリーンショットは仮の画像**。**実機の LINE（LIFF）での確認は未実施**。

### Added

- **ランディングページ（`/`、F-AUTH-000）**: 未ログインでルートを開いた人に、アプリの説明ページを表示する。構成は、キャッチコピーと説明 → 主な機能（出欠管理・カレンダー、連絡掲示板、試合記録・スコアブック、会計、アルバム、LINE 共有）→ 画面スクリーンショット → 「利用料金は無料です」 → CTA「無料でチームを作成する」（`/register` へ。登録後は既存の流れで `/onboarding` のチーム作成へ）→ フッター（利用規約・プライバシーポリシーへのリンク、問い合わせ先 info@nrmworks.jp）
  - 文言・機能紹介・スクリーンショットは `src/lib/constants/landing.ts` にまとめた。**スクリーンショットの差し替えは、`public/landing/screenshot-*.svg` を上書きするか、画像を `public/landing/` に置いて `LANDING_SCREENSHOTS` の `src`・`width`・`height` を書き換える**。現在は仮の画像
  - title・meta description・OGP（og:title / og:description / og:image ほか）・Twitter カードを設定。OGP 画像は `public/og-image.png`（1200×630）。絶対 URL の基準は `getSiteUrl()`（`src/lib/utils/site-url.ts`）

### Changed

- **`/` の動作（`src/middleware.ts`、`src/app/page.tsx`）**: 以前は常に `/home` へリダイレクトしていた。認証 Cookie がある人は従来どおり `/home` へ、無い人にはランディングページを表示する。LIFF のコールバックパラメータ付きの `/` は従来どおり `/login` へ送る
  - Cookie が無くてもログイン画面で処理すべき人は、ページ内の `LandingSessionRedirect` が `/login` へ送る（従来の「`/` → `/home` → `/login`」と同じ行き先）: LINE アプリ内で LIFF アプリとして開いた人（URL の `?`・`#` 以降を引き継ぐ）、認証 Cookie だけが切れてブラウザにセッションが残っている人
  - `/terms`・`/privacy`・`/login`・`/register` など、ほかのパスの動作は変えていない
- `vitest.config.ts`: `.tsx` のコンポーネントをテストから読み込めるよう、JSX の変換を automatic にした

### Notes

- テスト: `src/middleware.test.ts`（6 件追加）、`src/components/features/landing/landing-page.test.ts`（8 件）、`src/lib/utils/site-url.test.ts`（5 件）、`src/lib/utils/liff-browser.test.ts`（3 件）
- 機能紹介の文言は、実装済みの機能の範囲で書いた（要件定義書 F-AUTH-000）。AI 機能には触れていない

## [Unreleased] - 2026-12-10 第49弾（テスト環境の分離: 環境対応表と運用ルール、新規環境のブートストラップ修正。Issue #135）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。アプリのコード変更なし。**本番・開発の DB には何も適用していない**（適用不要。ADR-0125）。

### Added

- **`docs/OPERATIONS.md` 6章「環境の分離（本番 / Preview / ローカル）」**: 環境対応表（Production = 本番プロジェクト `zmzllmpqurgzrqcqybqs`、Preview = 開発プロジェクト `jxxjtdbyuipqwexnzlmf`）、運用ルール（**本番にテストチーム・テストアカウントを作らない**。通し確認は Preview で行う。本番デプロイ後の確認は実在チームのデータを壊さない範囲に限る。Preview はメール＋パスワード方式で、LINE 連携は動作しない前提）、開発プロジェクトの作成・seed の手順、開発用アカウントの一覧（パスワードは記載しない）、既知の差分を記載
- **`supabase/migrations/20260401000000_permission_group_enum_new_roles.sql`**: enum `permission_group` に `director` / `president` / `captain` / `coach` を `ADD VALUE IF NOT EXISTS` で追加。本番では手動で追加されていてマイグレーションに残っておらず、空の DB では `20260401000001` が失敗していた。本番・開発は追加済みのため、適用しても何も変わらない
- **`scripts/db-bootstrap/create-dev-auth-users.mjs`**: 開発プロジェクトに seed 用のログインアカウント（5 件、固定 ID、メール＋パスワード）を作る。接続先が本番プロジェクトの場合は何もせずに終了する。パスワードと service role key は環境変数で渡す
- **`scripts/db-bootstrap/run.sh` / `supabase-stubs.sql`**: 空のローカル PostgreSQL に全マイグレーションと seed.sql を先頭から流して確認する（Supabase 固有のロール・スキーマは最小スタブで代用）

### Fixed

- **`supabase/seed.sql` が現行スキーマに合っておらず投入できなかった**: 全面的に更新した。`created_by` の指定（teams / games / fee_settings）、役割名を新体系へ（team_admin → director、manager → coach）、`parent_player_relation` → `user_children`（team_id 付き）、games / player_game_stats / badge_definitions / player_badges / shop_categories / shop_products の列を現行へ
  - seed 用の auth ユーザー（5 件）がいないと、何も書き込まずに例外で止まる（`public.users.id` が `auth.users.id` への外部キーのため。本番への誤実行の歯止めも兼ねる）
  - 一意制約のないテーブル（badge_definitions / player_badges / shop_product_links）は NOT EXISTS で重複を防ぎ、何度流しても同じ結果になるようにした（従来の `ON CONFLICT DO NOTHING` では 2 回目で行が増える）
  - 開発用管理者を `platform_admins`（サイト管理者）に登録する
  - 開発プロジェクトに投入済みのデータとの違い: 試合の `status` を `completed` にした（投入済みは既定値の `scheduled`）。連絡の本文の改行を実際の改行にした（投入済みは `\n` が文字のまま）。seed は既存の行を上書きしないため、開発プロジェクトの投入済みの行は変わらない
- **`20260330000001`: 空の DB に適用できなかった（前方参照）**: `users` / `teams` のポリシーのうち `team_members` を参照する 3 つ（`users_select_team_members` / `teams_select_member` / `teams_update_admin`）の定義位置を、`team_members` の作成後に移した。定義内容は同じ
- **`20260928000003`: サイト管理者の登録対象がいない環境で適用できなかった**: 対象（`display_name = '駿河 直也'`）が 0 件のときは NOTICE を出して登録をスキップし、続行する。2 件以上は従来どおり例外。1 件のときの動作は同じ

### Notes

- 適用済みマイグレーションの扱いの方針は ADR-0125（適用後のスキーマが変わらない変更に限って元のファイルを直す。本番で手動で行われた変更は、必要になる位置に新しいファイルとして足す。適用済みの DB には適用しない）
- 確認: `scripts/db-bootstrap/run.sh`（マイグレーション 114 件を空の DB に順に適用。seed.sql は auth ユーザーがいないと止まり、作成後は 2 回流しても件数が変わらない）。`20260928000003` の登録ブロックは対象 0 件・1 件・2 件を確認。修正前の `main` では、同じ手順で `20260330000001` → `20260401000001` → `20260928000003` の順に止まることを確認した
- 適用後のスキーマ（テーブルの列・ポリシー名・関数・トリガ・制約）を開発 DB・本番 DB と照合した（読み取りのみ）。開発 DB とは、ショップ 4 テーブルのポリシーを除いて一致
- **照合で見つかった差分（未対応。`docs/OPERATIONS.md` 6.5）**: (1) 開発 DB のショップ 4 テーブルに、サイト管理者限定にする前の旧ポリシーが残っている（構築時に `20260928000003` を DO ブロックを除いて適用したため）。(2) 本番にだけあり、マイグレーションに無いものがある（`team_favorites` テーブル、`team_members.experience` / `motivation` / `profile_photo_url`、`team_profiles` の 4 列、`games.share_token` の型、`game_substitutions` の `subs_select_public` ポリシー、関数 2 つ）。`experience` / `motivation` / `team_favorites` はアプリのコードが参照しているため、開発 DB（Preview）では該当機能の問い合わせが失敗する
- `create-dev-auth-users.mjs` は実行していない（開発プロジェクトのアカウントは作成済みで、service role key を扱わないため）。Supabase CLI の `supabase db reset` での作り直しも未確認

## [Unreleased] - 2026-12-10 第48弾（運用メモ5章の Supabase の前提を Free プランに訂正。Issue #133）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。ドキュメントのみ（コード変更なし・DB 変更なし）。

### Fixed

- **`docs/OPERATIONS.md` 5章の Supabase の前提が実態と違っていた**: PR #127 で「Supabase Pro / Vercel Pro」前提に書き直したが、2026-12-10 にオーナーがダッシュボードで確認したところ、本アプリのプロジェクトが属する Organization は Free プランだった（Pro の Organization は別のプロジェクト用）。Supabase 部分を Free プランの公開値（データベース 500 MB、Storage 1 GB、転送量 月 5 GB、月間アクティブユーザー 50,000、1週間アクセスがないと停止、自動バックアップなし）に訂正した。出典と確認日を記載。Vercel は Pro のまま変更なし
  - **Spend Cap は Free プランでは切り替えられない**（Pro 限定）こと、含まれる量を超えるとプロジェクトが応答しなくなる可能性がある（停止・読み取り専用化・402 応答などの制限）ことを明記
  - 5.2「最初に当たる上限」を Storage 1 GB（画像 1 枚 300〜500 KB の仮定で全チーム合計 2,000〜3,300 枚）に戻した
  - 5.3 に**オーナー決定（2026-12-10）**を記載: 当面は Free のまま運用し、参加チームが増えてきたら Pro 化を再検討する。目安は、Storage 800 MB 超、写真を日常的に使うチームが 2〜3 を超える、転送量 月 4 GB 超、データベース 400 MB 超のいずれか。それまでにショップのアフィリエイト収益化を整え、インフラ費を賄える形を目指す
  - 5.4 の閾値を Free の含まれる量に合わせた（Storage 800 MB 超で Pro 化を判断）
- 要件定義書 6章（スケーラビリティ・外部サービス表の Supabase の行）、ADR-0122、第45弾の Notes の「Supabase Pro」前提の記載を訂正

## [Unreleased] - 2026-12-10 第47弾（LINE ログインの初期パスワードの "default-secret" フォールバックを除去。Issue #130）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。ADR-0124。**画面の通し操作・実機の LINE ログインでの確認は未実施**。

### Security

- **LINE 認証 API（`/api/auth/line`）が、`LINE_CHANNEL_SECRET` が未設定のとき固定文字列 `"default-secret"` を鍵にして新規ユーザーの初期パスワードを作っていた**（F-AUTH-001、`src/app/api/auth/line/route.ts`）: 新規の LINE ログインユーザーは、LINE ユーザー ID から決まるダミーメールと、鍵と LINE ユーザー ID の HMAC を初期パスワードとして作成される。鍵が未設定だと、リポジトリに載っている固定文字列が鍵になり、LINE ユーザー ID を知る人がダミーメールと初期パスワードを再現して、メール + パスワードでログインできた
  - **未設定のときは代わりの値を使わず、新規ユーザーを作成せずに 500 で止める**（fail closed）。空文字・空白だけの値も未設定として扱う。応答は「サーバー設定エラー: LINE_CHANNEL_SECRET未設定」
  - 鍵が設定されている場合の動作は変わらない（初期パスワードの作り方も同じ）
  - 既存の LINE ユーザーのログインは鍵を使わない（auth 側の現在のメールで magiclink 検証方式のセッションを作る）ため、鍵の有無に関係なく従来どおり

### Notes

- テスト: `src/app/api/auth/line/route.test.ts`（6 件。未設定・空文字・空白のとき新規ユーザーを作成せず 500／未設定でも既存ユーザーはログインできる／設定済みなら新規ユーザーを作成しセッションを発行する／初期パスワードが設定した鍵の HMAC で、固定文字列の鍵のものではない／設定済みで既存ユーザーがログインできる）。未設定時の 2 件は修正前のコードで失敗することを確認した
- **オーナーの確認事項**: (1) 本番（Vercel）の環境変数に `LINE_CHANNEL_SECRET` が設定されていること。(2) **過去に未設定のままデプロイしていた期間があった場合、その間に LINE ログインで新規登録した人の初期パスワードは固定文字列の鍵で作られている**。この修正は今後の作成を止めるだけで、作成済みのアカウントのパスワードは変えない（ADR-0124）
- 初期パスワードはセッションの確立に使っておらず（magiclink 検証方式）、ほかに同じ値を計算している箇所もない。鍵に依存しないランダムな値にする変更は、本弾では行っていない（ADR-0124 の代替案）

## [Unreleased] - 2026-12-10 第46弾（LINE Webhook のグループ参加処理が未設定の全チームにグループ ID を書き込む不具合の修正。Issue #128）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。ADR-0123。**画面の通し操作・実機の LINE での確認は未実施**。

### Fixed

- **LINE Webhook（`/api/webhooks/line`）の join イベントが、`line_group_id` が未設定の全チームの `team_line_config` の行にグループ ID を書き込んでいた**（F-NOTIF-001）: Bot がどこかの LINE グループに参加すると、チームを特定せずに未設定の行すべてを更新していた。join イベントにはどのチームのグループかを特定できる情報がないため、**自動紐づけをやめ、join では何も保存しない**ようにした。グループ ID の設定は、チームを特定した明示的な手続き（現在は運営者による DB への直接設定のみ）に限る
  - 接続済みのチームの設定は変わらない。leave（Bot の退出）で該当の行の `line_group_id` を外す処理、follow（友だち追加）の処理、署名検証は従来どおり

### Changed

- 「LINE連携設定」画面の未接続時の案内を、「Botをグループに招待すると自動で接続されます」から「Botをグループに招待しただけでは接続されません。グループへの自動通知の接続は、運営者による設定が必要です」に変更
- `docs/DEPLOY_CHECKLIST.md`: コードが参照していない `LINE_CHANNEL_ACCESS_TOKEN` を「不要」に修正。`LINE_CHANNEL_SECRET` の用途（Webhook の署名検証と LINE ログインの新規ユーザー作成）を追記
- `docs/OPERATIONS.md` 2.3、`docs/ARCHITECTURE.md` の Webhook の流れ、要件定義書の LINE Bot セットアップ手順（現状との差分）を更新

### Notes

- テスト: `src/app/api/webhooks/line/route.test.ts`（9 件。未設定のチームが複数ある状態で join を受けてもどの行にも書き込まない、接続済みの行も書き換えない、leave は該当の行だけ外す、follow は `team_line_config` に触れない、署名なし・別シークレットの署名は 401、シークレット未設定は 500）。join の 2 件は修正前のコードで失敗することを確認した
- **オーナーの確認事項**: (1) 修正前に意図しないグループ ID が入った行がないか（`docs/OPERATIONS.md` 2.3 の SQL）。(2) 自チームでグループ通知を使っている場合、Bot がグループから外れると `line_group_id` が外れ、招待し直しても自動では戻らない（DB への再設定が必要）
- Webhook の署名検証が運営者のチャネル1つ分であること（各チームの公式アカウントの Webhook を受け取れない）は、本弾では直していない（ADR-0123）

## [Unreleased] - 2026-12-09 第45弾（全国公開の運用前提の明文化: 1チーム制限の案内、サポート表示、運用メモ。Issue #121）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。ADR-0122。**画面の通し操作は未実施**（デプロイ後にユーザーが確認する）。

### Changed

- **1ユーザー1チーム制限の案内を改善**（F-AUTH-007。制限は当面維持、オーナー決定 2026-12-09）: 招待ページの「別のチームに所属中」画面と、参加 API（`/api/teams/join`）の 409 のエラー文に、移籍の手順（先に退会してから申し込む）と、きょうだいが別々のチームの場合はアカウントを分ける旨を追加した。文面は `src/lib/constants/team-membership.ts` に集約。招待ページには退会の場所（マイページの「チームを退会する」）も出す

### Added

- **メニュー画面にお問い合わせの案内**: メール（info@nrmworks.jp）と「バグ報告」へのリンク、「趣味のプロジェクトとして個人で運営しているため、対応はできる範囲で順次行います」を表示（対応時間は約束しない）。窓口は利用規約・プライバシーポリシーの案内と同じ
- **「LINE連携設定」画面に案内**: 共有の基本は各画面の「LINEで共有」ボタンであること、LINE グループへの自動通知はチーム自身の LINE 公式アカウントを使い、通数・費用はそのプランの範囲であること
- **`docs/OPERATIONS.md`（運用メモ）**: 1チーム制限の方針、LINE 連携の実態（運営者側に LINE のメッセージ費用は発生しない。グループ通知の費用は各チームの負担。共有ボタンが基本導線）、バケットの公開範囲、サポートとデータ削除、Supabase・Vercel のプランの上限と規模の目安（プランの前提は第48弾で訂正）

### Notes

- public バケットの注意書き（論点3）は Issue #120（第43弾）で実装済みのため、本弾では変更なし
- テスト: `src/lib/constants/team-membership.test.ts`（3 件）
- **調査で分かったグループ通知の制約**（`docs/OPERATIONS.md` 2.3。本弾では直していない）: (1) チャネルアクセストークンを入力する画面がない、(2) Webhook は運営者のチャネル1つ分の署名しか検証しない、(3) Webhook の「グループ参加」処理が `line_group_id` 未設定の全チームの行にグループ ID を書き込む（チームを特定していない）
- 規模の目安は、1枚あたりの画像サイズと登録枚数を仮定した試算で、実測ではない。プランの前提は 2 回訂正している: 当初は Supabase・Vercel とも無料プラン前提 → PR #127 のレビューを受けて両方 Pro 前提に書き直し → 実際は Supabase が Free・Vercel が Pro だったため、第48弾（Issue #133）で `docs/OPERATIONS.md` 5章の Supabase 部分を Free 前提に訂正

## [Unreleased] - 2026-12-09 第44弾（利用規約・プライバシーポリシーの文面確定とドラフト解除。Issue #125）

> PR で提出。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。ADR-0121 に追記。**画面の通し操作は未実施**（デプロイ後にユーザーが確認する）。

### Changed

- **利用規約（`/terms`）・プライバシーポリシー（`/privacy`）の文面を確定し、ドラフト表示を解除**（オーナー決定 2026-12-09）: `LEGAL_IS_DRAFT = false` にし、両ページ上部の「この文面は公開準備中の案です」を出さなくした。版（`LEGAL_VERSION`）と改定日（`LEGAL_UPDATED_LABEL`）は確定日の 2026-12-09
- **問い合わせ窓口にメール（info@nrmworks.jp）を追加**: `LEGAL_CONTACT_TEXT` を、メールとアプリ内の「バグ報告」の両方を案内する文面にした（`LEGAL_CONTACT_EMAIL` を追加）。両ページの「お問い合わせ」に反映される
- **プライバシーポリシーの外部サービスから Google（Gemini API）を削除**: AI 機能は使っていないため、実態に合わせた。Supabase・Vercel・LINE・プッシュ通知の記載は従来どおり
- **プライバシーポリシーの EXIF の記載を「原則として取り除く」に修正**: 画像の形式によっては取り除けない場合がある旨を添えた（スコアブックの HEIC 画像など、除去できない経路があるため）
- 運営者表記、退団・解散時のデータ削除、免責・準拠法・禁止事項、LINE ログインの「みなし同意」は現行の文面のまま確定（変更なし）

### Notes

- テスト: `src/lib/constants/legal.test.ts`（3 件。ドラフト解除、問い合わせ窓口、版と改定日の一致）
- 版の文字列は叩き台の公開時と同じ `2026-12-09`（確定日が同日のため）。叩き台の表示中に登録した人の同意記録も同じ版になる
- **オーナーの確認事項**: スコアブック解析（`/api/scorebook/analyze`）は `GEMINI_API_KEY` が未設定ならエラーになる実装のまま残っている。本番（Vercel）の環境変数に `GEMINI_API_KEY` が設定されている場合は、ポリシーの記載と合わせるためオーナーが解除する

## [Unreleased] - 2026-12-09 第43弾（招待コードの暗号学的乱数化と有効期限、新規チームの承認制 ON、利用規約・プライバシーポリシー。Issue #118〜#120）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。ADR-0119〜0121。**画面の通し操作は未実施**（デプロイ後にユーザーが確認する）。

### Security

- **招待コードの生成を暗号学的に安全な乱数に一本化**（Issue #118、F-AUTH-003）: チーム作成 API と設定画面の再発行がそれぞれ `Math.random()` で生成していたのを、`src/lib/utils/invite-code.ts` の `createInviteCode`（Web Crypto の `getRandomValues` + 棄却サンプリング）に集約した。文字セット・桁数（10文字）は従来どおりで、既存チームのコードはそのまま使える
- **招待リンクに既定の有効期限（30日）**（Issue #118）: チーム作成時と再発行時に `invite_expires_at` を発行から30日後に設定する（`INVITE_EXPIRY_DAYS`）。以前は無期限（NULL）だった。期限切れのコードは既存の `findTeamByValidInviteCode` で弾かれる
  - 既存チームの無期限リンク（`invite_expires_at = NULL`）は移行しない（配布済みのリンクを突然無効にしないため）。設定画面に「このリンクには有効期限がありません。再生成すると30日間有効な新しいリンクに切り替わります」と案内を出す
- **新規に作成したチームは参加承認制 ON で始まる**（Issue #119）: チーム作成 API が `require_approval: true` を明示して保存する。DB の既定値（FALSE）は変えていないためマイグレーションはなく、既存チームの設定値にも影響しない。設定画面の ON/OFF 切り替えは従来どおり。チーム作成画面（`/onboarding`）に承認制で始まる旨の案内を追加

### Added

- **利用規約（`/terms`）とプライバシーポリシー（`/privacy`）の公開ページ**（Issue #120、要件定義書 §5.2）: 未ログインでも閲覧できる（Middleware の認証不要パスに追加）。**文面は叩き台**で、運営者の最終確認が済むまでページ上部に「公開準備中の案」である旨を出す（`src/lib/constants/legal.ts` の `LEGAL_IS_DRAFT`）
- **新規登録（`/register`）で規約・ポリシーへの同意チェックを必須化**: チェックなしでは「アカウントを作成」を押せず、送信もしない。招待リンクからの登録も同じ画面を通る。同意した日時と版は Supabase Auth の `user_metadata`（`terms_agreed_at`・`terms_version`）に記録する
- ログイン画面・招待ページのログイン画面の「ログインすることで利用規約・プライバシーポリシーに同意したものとみなします」を両ページへのリンクにした（招待ページは新規に追加）。登録画面の下部とメニュー画面の下部にも両ページへのリンクを追加
- 連絡の作成・編集画面に、添付画像の公開範囲の注意書きを追加（URL を知っていればチーム外からも見られる。チーム外に出したくない写真はアルバムへ）。プライバシーポリシーの「写真・画像の扱い」と同じ内容

### Notes

- テスト: `src/lib/utils/invite-code.test.ts`（7 件。桁数・文字セット・重複しないこと・文字の偏り・30日後の期限）、`src/app/api/teams/create/route.test.ts`（2 件追加。招待コードの形式と期限、`require_approval = true`）、`src/middleware.test.ts`（2 件。`/terms`・`/privacy` が未ログインで開ける）
- 既存ユーザーには同意を求め直していない（ログイン・利用に影響なし）。LINE ログインでの初回登録は「同意したものとみなす」表記のみで、チェックボックス・同意日時の記録はない（ADR-0121）
- **運営者（オーナー）の最終確認事項**: (1) 運営者の表記（`LEGAL_OPERATOR_NAME`）、(2) 問い合わせ窓口（`LEGAL_CONTACT_TEXT`。現在はアプリ内の「バグ報告」とチーム管理者経由）、(3) 退団・チーム解散時のデータ削除の運用（要件定義書は「成績は匿名化して保持、個人情報は削除」だが匿名化は未実装のため、文面は「希望があれば連絡を受けて削除」としている）、(4) 外部サービスの列挙（Supabase・Vercel・LINE・Google Gemini・プッシュ通知）と国外での処理の記載、(5) 免責・準拠法の文言、(6) 確認が済んだら `LEGAL_IS_DRAFT` を false にし `LEGAL_VERSION` を更新する

## [Unreleased] - 2026-12-09 第42弾（チーム作成 API に本人確認と1ユーザー1チーム制限を追加。Issue #117）

> reviewer のレビュー 1 回（APPROVE）。DB 変更なし。ADR-0118。**画面の通し操作は未実施**（デプロイ後にユーザーが確認する）。

### Security

- **チーム作成 API（`/api/teams/create`）が、リクエスト本文の `userId` をそのまま信用していた**（F-AUTH-002、`src/app/api/teams/create/route.ts`）: service_role（RLS を通らない）で、本文の `userId` をチームの作成者・管理者として登録していたため、他人のユーザー UUID を知っていれば無認証でその人名義のチームを作成でき、チームの大量作成の歯止めもなかった。Authorization ヘッダのアクセストークンを共通ヘルパー `resolveRequester`（`src/lib/supabase/api-auth.ts`、getUser で確かめる）で検証し、作成者はトークンのユーザーに一本化した
  - トークンなし・無効なトークン → 401（「認証が必要です」）
  - 本文に `userId` があり、トークンのユーザーと一致しない → 403（「権限がありません」）でチームを作成しない（後方互換のため、一致する `userId` は受け付ける。`/api/teams/join`・`/api/teams/leave` と同じ扱い）

### Changed

- **チーム作成 API でも1ユーザー1チーム制限を確かめる**（要件定義書 F-AUTH-002）: 本人の `team_members` 全行を在籍状態を問わず取得し、在籍中のチームがある・参加申請の承認待ちがある場合は 409 でチームを作成しない。判定は `/onboarding` の振り分けと同じ `resolveMembershipDestination`（`src/lib/utils/invite-membership.ts`）。退団済みの行だけの人は作成できる。所属の取得に失敗したら 500 で作成しない
- `/onboarding`（`src/app/(auth)/onboarding/page.tsx`）: チーム作成の送信の直前に `getSession()` でアクセストークンを取り、`Authorization: Bearer` で送る。本文の `userId` は送らない。トークンが取れないときは送信せずに「ログインが必要です。再度ログインしてください。」を出す
- エラーレスポンスを共通ヘルパー `jsonError`、service_role クライアントを `createAdminClient` に置き換えた（文言は従来どおり）

### Notes

- テスト: `src/app/api/teams/create/route.test.ts`（10 件。401〔トークンなし・無効〕、403〔userId 不一致でチームを作成しない〕、正常系〔作成者・管理者がトークンのユーザー〕、旧形式〔一致する userId〕、409〔在籍中・承認待ち〕、退団済みのみなら作成可、所属取得失敗で 500、チーム名が空で 400）。全体は 45 ファイル・500 件が成功。`npx tsc --noEmit`・ESLint も成功
- 既知の制限: 同じユーザーが作成リクエストを同時に 2 件送ると、両方が所属確認を通り 2 チームが作られうる（DB の一意制約は `team_members(team_id, user_id)` のみ）。送信ボタンは送信中は押せず、影響は本人の状態に限られる。`/api/teams/join` の1ユーザー1チーム判定にも同じ競合がある（ADR-0118）

## [Unreleased] - 2026-11-21 第41弾（会計期間・期ごとの収支・学年別の会費・期会費の請求）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261121000003` は push 前に本番 DB へ適用済み）。ADR-0117。**画面の通し操作は未実施**（デプロイ後にユーザーが確認する）。

### Added

- **会計期間（期）の設定**（F-ACC-003。`/accounting/periods`）。期の名前と始まりの月を登録する（例: 前期 = 4 月、後期 = 10 月）。1 行目の期の始まりが年度の始まりで、各期は次の期が始まる前の月末まで。入力中の設定での期間（例: 2026年度 後期 2026/10/1〜2027/3/31）を画面で確認できる
- **期ごとの収支**（F-ACC-003）。会計トップに「期の収支」カードを追加し、期を選んで収入・支出・収支を表示する（今日を含む期が初期値）。収支台帳に「期別」の表示を追加し、選んだ期の取引を表示する。会計期間が未設定のときは、会計トップに設定画面への案内を出す
- **期ごとの会費と学年別の金額**（F-ACC-001）。会費設定の頻度に「期ごと」を追加。「学年ごとに金額を変える」で 1〜6 年の金額を設定できる（空欄の学年・学年が未設定の選手は基本の金額）
- **期会費の請求**（F-ACC-001。`/accounting/invoices/create-period`）。期と会費を選ぶと、在籍中の選手ごとに学年別の金額を計算する
  - 請求先は選手ごとに保護者 1 人。保護者が複数登録されている選手は画面で選べる（初期値は、兄弟が同じ請求にまとまる保護者）
  - 同じ保護者あての選手（兄弟）は 1 通にまとめ、明細に選手ごとの会費（例: 会費（4年 選手名））を並べる。作成前に、請求先ごとの金額と合計を確認できる
  - 同じ期・同じ会費で請求済みの選手は「請求済み」と表示して選べない。保護者が登録されていない選手・会費が 0 円の選手も選べない
  - 作成すると、請求先に通知を送る（金額ごとにまとめて送信）
- 請求詳細に「対象の期」を表示する
- DB（`supabase/migrations/20261121000003_accounting_periods_grade_fees.sql`）: `accounting_periods`・`fee_setting_grade_amounts`、関数 `set_accounting_periods`・`save_fee_setting`・`create_period_invoices`（すべて SECURITY INVOKER、anon は実行不可）、`invoices.period_label / period_start / period_end`、`invoice_items.player_id`、`fee_settings.frequency` の CHECK 制約

### Changed

- **会費設定の保存を関数 `save_fee_setting` の 1 回にした**（会費設定と学年別の金額を 1 トランザクション）。保存に失敗してもフォームを残してエラー内容を表示する（従来はページ全体がエラー表示に置き換わっていた）。金額は 0 以上の整数だけを受け付ける
- **請求の編集で、明細の会費設定・選手を引き継ぐ**（`update_invoice_with_items` を作り直し。引数は同じ）。期会費の請求を編集しても、二重請求の判定が効き続ける
- 会計トップのメニューに「期会費の請求」「会計期間」を追加。請求作成の画面に期会費の請求への案内を追加

### Notes

- 従来の請求作成（全員 / 個別選択）と月会費一括請求は変更なし
- テスト: 単体テスト 44 件を追加（`accounting-period.test.ts` 28 件、`period-billing.test.ts` 16 件）。全体は 44 ファイル・490 件が成功。`npm run lint`・`npm run build` も成功
- 本番 DB: 適用後に、亀山クラブの実在の会計を管理できるメンバーで期の置き換え・会費設定の保存・期会費の請求の作成・二重請求と保護者でない請求先の拒否を確認し、保護者ではすべて拒否されることを確認した（確認後に強制ロールバック。本番のデータは変更していない）
- 会計期間・会費設定はチームごとに設定画面から登録する（このリリースではデータを登録していない）

## [Unreleased] - 2026-11-21 第40弾（選手の課題を在籍中のメンバー全員が閲覧できるようにした）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261121000002` は push 前に本番 DB へ適用済み）。ADR-0116。

### Changed

- **選手の課題（F-STAT-006）の閲覧を、そのチームに在籍中のメンバー全員に広げた**。従来は監督・コーチ・サイト管理者と、その選手の保護者だけだった
  - 成長ダッシュボードの「課題」ボタン・「取り組み中の課題」セクションと、課題画面（取り組み中／クリア済み・コメント）を、役割に関係なく表示する
  - 登録・コメントの追加・クリア（監督・コーチ・サイト管理者）、本文の編集・削除（登録者本人）は変更なし
  - チームに在籍していない人（退団済みを含む）・未ログインには引き続き見えない
- DB（`supabase/migrations/20261121000002_player_tasks_select_all_members.sql`）: `player_tasks_select` を在籍中のメンバー全員に変更。コメントの閲覧は親の課題の RLS に委ねているため同じ範囲になる
- `canViewPlayerTasksRole`（`src/lib/utils/roles.ts`、単体テスト `roles.test.ts`）を追加し、画面の閲覧判定を RLS と同じ条件にした

---

## [Unreleased] - 2026-11-21 第39弾（収支台帳のレシート読取り）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261121000001` は push 前に本番 DB へ適用済み）。ADR-0115。**スマホ実機での確認は未実施**（デプロイ後にユーザーが行う）。

### Added

- **収支台帳の記入で、レシートを撮影して読み取れるようにした**（F-ACC-003）
  - 記入フォームの「レシートを撮影」（スマホは背面カメラが起動）・「画像を選ぶ」から読取り画面を開く。画像は EXIF（位置情報など）を除去して縮小する
  - 読み取る場所（店名・日付・明細・合計）を自動で認識し、種類別の色の半透明の枠で画像に重ねて表示する。枠は読み取る前に、移動・大きさの変更・追加・削除・種類の変更ができる（タッチ・マウス対応）
  - 「読み取る」で枠ごとに読み取り、取引日・説明（店名）・金額（合計）・明細（品名・金額）を記入フォームに反映する。収支は支出にする。読み取れなかった項目は知らせる。反映した内容はすべて手で修正できる
  - 読取りは端末のブラウザ内の OCR（Tesseract.js、日本語 + 英数字）で行い、AI API は使わない。レシート画像を外部に送信しない。OCR は読取り画面を開いたときだけ読み込む（初回はエンジンと言語データを取得するため時間がかかる）
  - 「読み取らずに添付」で、画像だけを領収書として添付することもできる
- **台帳の明細**（`ledger_entry_items`）。記入フォームで明細を追加・編集・削除できる（レシートを読み取らない手入力も可）。値引きは負の金額。明細の合計と金額が一致しないときは注意を表示する（記入はできる）
- **領収書画像の保存**。private バケット `receipts` に保存し、台帳の `receipt_url` に記録する（従来は「準備中」で保存できなかった）
- **台帳の一覧で、領収書・明細のある行を開くと明細と領収書画像を表示する**（画像はタップで拡大）。行に「領収書あり」「明細n件」を表示する
- DB（`supabase/migrations/20261121000001_ledger_receipt_items.sql`）: 明細テーブル `ledger_entry_items`（RLS は台帳と同じ会計の5ロール・在籍条件。変更・削除は不可）、関数 `create_ledger_entry_with_items`（台帳 1 件と明細を 1 トランザクションで登録。SECURITY INVOKER、記録者は `auth.uid()` に固定、anon は実行不可）、バケット `receipts` とポリシー（閲覧・アップロードは会計の5ロール、削除はアップロードした本人が台帳から参照されていない画像だけ）
- 依存の追加: `tesseract.js` ^7.0.0

### Changed

- **台帳の記入を関数 `create_ledger_entry_with_items` の 1 回にした**。画像を先に保存し、台帳と明細を 1 トランザクションで登録する。登録に失敗したときは保存した画像を削除する。金額は 1 円以上の整数だけを受け付ける。入金記録からの自動計上（`createLedgerEntry`）は変更なし
- **記入に失敗してもフォームを残し、「記入」ボタンの上にエラー内容を表示する**。従来はページ全体がエラー表示に置き換わり、入力内容が消えていた
- 台帳の一覧取得（`getLedgerEntries`）で明細も一緒に取得する
- 署名URLで解決するバケットに `receipts` を追加（`src/lib/supabase/storage.ts`）

### Notes

- 抽出のルール（`src/lib/utils/receipt-parse.ts`）: 日付は 2026/11/21・2026年11月21日・令和8年11月21日・R8.11.21・26-11-21 などの表記、合計は「合計」「お買上げ計」などの行（「小計」「お預り」「お釣り」「内消費税」は合計にしない）、明細は行末の金額とその手前の品名。OCR で「¥」が「\」「Y」、「,」が「.」と読まれる場合や、金額部分の O / l の誤読も金額として扱う
- テスト: 単体テスト 97 件を追加（`receipt-parse.test.ts` 68 件、`receipt-box.test.ts` 10 件、`ledger-items.test.ts` 19 件）。全体は 41 ファイル・443 件が成功。`npm run lint`・`npm run build` も成功
- 動作確認: レシートの写真を模した画像（背景・傾き・ぼかしあり）で、Playwright（Chrome、スマホの画面サイズ）から読取り画面を操作し、枠の自動認識・移動・大きさの変更・追加・削除・枠ごとの読取りを確認した。記入フォーム（ログインが必要な画面）の通し操作と、スマホ実機のカメラ・実物のレシートでの確認は行っていない
- 本番 DB: 適用後に、実在の会計を管理できるメンバーでの登録成功、不正な画像 URL・金額 0 の拒否、保護者の登録・閲覧の拒否を確認した（確認後に強制ロールバック。本番のデータは変更していない）
- 読取りの精度は、感熱紙のかすれ・しわ・斜め・手書きで下がる。読み取った内容は記入前に確認すること

## [Unreleased] - 2026-11-02 第38弾（ヘッダーの未読件数の Realtime をやめ、1 回の RPC で取得する）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261102000001` は push 前に本番 DB へ適用済み。`20261102000002` は新しいコードのデプロイ後、旧コードの Realtime の接続が止まったことを確かめてから本番に適用済み）。ADR-0113 改訂。

### Changed

- **未読通知件数と未読連絡件数を DB 関数 `get_unread_counts` の 1 回で取得するようにした**（F-NOTIF-003・F-COM-003）。以前は HEAD `notifications` と HEAD `posts` の 2 リクエスト
  - `get_unread_counts(p_team_id uuid) RETURNS jsonb`（`supabase/migrations/20261102000001_get_unread_counts.sql`。SECURITY INVOKER・`search_path = public`・anon は実行不可）。数え方は以前の 2 つの HEAD と同じ（通知は自分の `is_read = false`、連絡は今のチームの連絡のうち自分の `post_read_status` がないもの）。他人の通知・他チームの連絡は RLS で数えられない
  - 取得するのは、ページの読み込み、アプリに戻ったとき、自分が既読にした直後、タブが表示されている間の 60 秒ごと（非表示の間は止める）。表示中の件数の更新は最大 60 秒（10/26 より前と同じ）
  - レイアウトの `useUnreadPostCount`・`useUnreadNotificationCount` を `useUnreadCounts` にまとめた（`src/app/(main)/layout.tsx`、`src/lib/supabase/queries/unread-counts.ts`）。チームの読み込みが終わってから取得し、後から始めた取得の結果だけを使う
- **既読にした直後の取り直しを 1 回にした**。以前はアプリ内のイベントでの取り直しと Realtime の UPDATE を受けた 3 秒後の取り直しで 2 回だった。あわせて、既読にした行が 0 件のとき（既読済みの連絡を開き直したとき・開いた連絡に未読の通知がないとき・未読がないのに「すべて既読」を押したとき）はイベントを送らない（`markAsRead`・`markPostNotificationsAsRead`・`markAllNotificationsAsRead` が `count: "exact"` で更新した行数を見る。行数が分からないときは送る）

### Removed

- **未読件数の Supabase Realtime をやめた**（第33弾〔2026-10-26〕の取り消し）。Realtime のテナントの起動・停止（1 日 18〜31 回、1 回で realtime_logs 約 16 件・postgres_logs 約 5 件）と起動中の 5 分ごとの checkpoint で、Supabase のログがかえって増えたため（10/31 に Realtime のために増えた分は約 800 件）。詳しくは ADR-0113 の改訂
  - クライアント: `src/lib/utils/realtime-refresh.ts`（と単体テスト）・`src/lib/supabase/realtime-channel.ts`・`subscribeToMyNotificationChanges`・`subscribeToTeamPostChanges`・`getUnreadCount`・`getUnreadNotificationCount` を削除。Realtime はほかの機能でも使っておらず、WebSocket の接続はしない
  - DB: `supabase/migrations/20261102000002_drop_unread_counts_realtime.sql` で posts のトリガ `posts_broadcast_change`・関数 `broadcast_team_post_change`・`realtime.messages` のポリシー `team_posts_broadcast_read_active_member` を削除し、publication `supabase_realtime` から `notifications` を外す。notifications・posts・post_read_status の RLS は変更なし

### Notes

- リクエスト数（ローカル next start → 本番 DB のテスト用チーム、Playwright Chromium。保護者・監督とも同じ。連絡詳細の全体だけ、監督は既読者一覧の分が多い）。全体 / うち未読件数の取得 / WebSocket

  | 場面 | 変更前（Realtime） | 変更後（RPC） |
  |---|---|---|
  | ログイン | 5 / 2 / 1 | 4 / 1 / 0 |
  | ホームを 10 分表示 | 4 / 4 / 0 | 10 / 10 / 0 |
  | 画面を 5 回移動 | 10 / 0 / 0 | 10 / 0 / 0 |
  | 非表示 60 秒・表示 30 秒を 3 回 | 6 / 6 / 3 | 3 / 3 / 0 |
  | 通知を「すべて既読」 | 3 / 2 / 0 | 2 / 1 / 0 |
  | 未読の連絡を開く（保護者 / 監督） | 8 / 2 / 0、11 / 2 / 0 | 7 / 1 / 0、10 / 1 / 0 |
  | 既読の連絡を開き直す（保護者 / 監督） | 8 / 2 / 0、11 / 2 / 0 | 6 / 0 / 0、9 / 0 / 0 |

- 保護者の画面を開いたまま、監督が Supabase API で連絡と保護者宛ての通知を作成すると、52 秒後にベル（0 → 1 件）と連絡タブ（3 → 4）が更新された
- 本番 DB の RLS の確認（`set role authenticated` と JWT の sub で再現）: `get_unread_counts` の件数は以前の 2 つの HEAD と同じ（保護者: 通知 2・連絡 1、監督: 通知 1・連絡 0）。他チーム（連絡 13 件）を渡すと連絡は 0、他人の未読通知（1,403 件）は数えない。anon は `permission denied for function get_unread_counts`
- 本番の 1 日あたりの見積もり（10/31 並みの利用）: Realtime 方式 約 1,090 件 → 約 170〜190 件（未読の取得だけ。realtime_logs は 0、postgres_logs は Realtime 化の前の水準に戻る）。デプロイ 24 時間後にユーザーが確認する
- デプロイ後の本番: 旧コードの WebSocket・HEAD notifications / posts は 2026-11-01 22:48:53Z（UTC）が最後。Realtime のテナントは 22:56:34Z に停止し、realtime.subscription 0 件・レプリケーションスロットなし。50 分止まったことを確かめてから `20261102000002` を適用し、publication は空・realtime.messages のポリシーなし・posts のトリガは `set_updated_at_posts` だけになった。notifications・posts・post_read_status の RLS は変更なし。テスト用チームで連絡を作成・削除しても realtime.messages の行数は 6 → 6（最後の行は削除前の 22:41:58Z のまま）。新しいコードの `get_unread_counts` は表示中のタブから 60 秒ごとに呼ばれている
- テスト `src/lib/supabase/queries/unread-counts.test.ts`（5 件）・`src/lib/supabase/queries/read-events.test.ts`（5 件）を追加し、`realtime-refresh.test.ts` を削除。テスト（346 件）・lint・型チェック・build とも成功

---

## [Unreleased] - 2026-11-01 第37弾（ライブ入力の延長・引き分けの選択とタイブレーク）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261101000001`・`20261101000002`。push 前に本番 DB へ適用済み）。

### Added

- **規定イニング終了時に同点なら「延長」か「引き分け」を選べるようにした**（F-SCR-004）。これまでは規定イニング以降の同点では確認なしに延長へ進んでいた
  - 規定最終回裏が3アウトで終わった時点で同点なら次の半イニングへ自動で進めず、選択ダイアログを出す: 「延長（タイブレークなし）」「延長（タイブレーク：1塁・2塁から）」「延長（タイブレーク：1塁から）」「引き分けで試合終了」（既存の試合終了処理。結果は `draw`）。最終回表の終了時点で同点なら従来どおり裏へ進む
  - 判定はエンジンの `needsExtraInningDecision`（`src/lib/scorebook/game-engine.ts`）。3アウトを判定するすべての箇所（自チームの打席 `confirmPlay`、相手のプレー `commitOpponentPlay`、相手の攻撃の終了 `finishOpponentHalf` / `handleEndOpponentHalf`、盗塁死・牽制死）で `isGameOver` の後に確認する。相手の攻撃で3アウトになったときの試合終了の確認は、同点のときは出さずこの選択に置き換わる
  - 延長を選ぶと規定+1回表へ進め、タイブレーク設定と現在位置を `games` に保存する（await し、失敗したら進めずにエラーを表示）。延長に入った後は選択を出さない（同点で延長の回が終わればそのまま次の回へ。同点のまま終える場合はメニューの「試合終了」）
  - ダイアログを「戻る」で閉じた場合は、自チームの攻撃中は「延長・引き分けを選ぶ」ボタン、相手の攻撃中は攻守交代ボタン（「{規定}回裏終了（延長・引き分けを選ぶ）」）で開き直せる。3アウト目が誤りなら「入力取消」で戻せる
  - 再開時（`rebuildStateFromPlays`）: 最後のプレーが規定最終回裏の3アウト・同点で、`live_inning` / `live_half` がそれより先へ進んでいなければ3アウトのまま復元し、画面を開くと同じダイアログを出す
- **延長のタイブレーク**（走者を置いた状態から始める）
  - `games.tiebreak_mode`（`first` / `first_second` / NULL）を追加（`supabase/migrations/20261101000001_games_tiebreak_mode.sql`。既存テーブルへの列追加のため RLS は既存の games のポリシーで足りる）
  - 延長回の自チームの攻撃の開始時（`advanceInning`）に、その回の先頭打者の打順の前の打者を置く（1・2塁: 1塁＝1つ前・2塁＝2つ前、1塁: 1塁＝1つ前。選手交代・代走後の出場中の打順で数え、一巡して巡回する。`getTiebreakRunners`）。相手の攻撃は走者を追跡していないため置かない
  - `LiveGameState.tiebreakMode` を追加（`createInitialState` は null、`rebuildStateFromPlays` は `game.tiebreak_mode` から）。再開時は延長回の自チームの攻撃でその半イニングにまだプレーが無ければ走者を置く
  - タイブレークの走者は1つ目のプレーの `runners_before` に入り、生還すれば通常どおり得点・打者の打点になる。その回の1つ目のプレーを取り消すと走者を置いた状態に戻る
  - `LiveGameSource` に `tiebreak_mode` を追加し、取得経路（`getGame`〔`select *`〕・`get_home_summary`〔`20261101000002_get_home_summary_tiebreak_mode.sql` で in_progress_games に追加〕・公開ページ `src/lib/supabase/public-game.ts`）で返す。`Game` / `PublicGameRow` / `LiveGameSummary` の型にも追加
  - ライブ入力画面のイニング表示の下に「タイブレーク（1・2塁）」「タイブレーク（1塁）」を表示（延長回のみ）

### Fixed

- スコアシート（`ScoresheetGrid`。スコアシート画面・公開の試合結果ページ）が規定イニングの列までしか表示せず、延長回の打席が表示されなかった。規定イニングとプレー記録の最大イニングの大きいほうまで列を出す

### Notes

- イニングスコアボードの「×」（実施されなかった最終回裏）は得点表の最後の回で判定しており、延長で終わった試合でも最後の延長回が対象になることを確認した（同点で迎えた延長回の表の終了時に後攻がリードすることはないため、延長で終わった試合に「×」は付かない）。変更なし
- ホームのライブスコアボード（`live-scoreboard.ts`）は `rebuildStateFromPlays` を通すため、延長回のイニング・打者・得点表（延長回まで）がライブ入力画面と一致する（テストで確認）。ホームのカードは走者を表示しないため、タイブレークの走者は表示されない。公開ライブ速報はプレーごとの走者状況（`runners_before`）を表示するため、延長回の1つ目のプレーではタイブレークの走者が表示される
- 選手個人の得点（runs）は成績として集計していないため、タイブレークの走者の生還はチームの得点と打者の打点として集計される
- テスト `src/lib/scorebook/extra-innings.test.ts`（19 件）を追加。テスト（343 件）・lint・型チェック・build とも成功

---

## [Unreleased] - 2026-10-26 第36弾（LIFF SDK を v2.31.1 以降へ更新〔CVE-2026-112148 対応〕）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Security

- **LIFF SDK を v2.31.1 以降へ更新（CVE-2026-112148 対応）**。`@line/liff` を 2.28.0 → 2.31.2 に更新（`package.json` は `^2.31.2`）。v2.20.0〜v2.31.0 には、外部ブラウザで細工したクエリパラメータ付きの URL から LIFF アプリを開くと XSS になる脆弱性があり、2026-11-24 頃に旧バージョンの利用制限が予定されている（[LINE Developers のお知らせ](https://developers.line.biz/ja/news/2026/10/20/liff-sdk-issue/)）
  - `package-lock.json` で変わったのは `@line/liff` と配下の `@liff/*` だけ（`@liff/activity`・`@liff/calendar`・`@liff/verify-id-token` が新たに入る）。`npm install` は推移的依存の `@line/bot-sdk`（10.6.0、`@liff/send-messages` の `^10.0.0` を満たす）・`axios` なども上げようとしたため、それらは元の版に戻した（`npm ci` で入り、`npm install` を再実行しても lock が変わらないことを確認）
  - 2.29.0〜2.31.2 のリリースノートに、アプリが使う API（`init` / `login` / `logout` / `getProfile` / `getIDToken` / `getAccessToken` / `isInClient` / `isLoggedIn` / `openWindow`）の破壊的変更はない。v2.31.2 で LIFF ブラウザ内のクエリパラメータ値の `?` を `&` に置き換えなくなったが、ログイン後の戻り先は `liff.login` の `redirectUri`（`/login` 固定）に含めず Cookie で受け渡している（ADR-0065、`src/lib/utils/login-return-path.ts`）ため影響しない
  - 型チェック（`tsc --noEmit`）・lint・テスト（324 件）・build とも成功し、非推奨 API の警告もない

---

## [Unreleased] - 2026-10-26 第35弾（仮予定の確定先に大会を追加）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Changed

- **仮予定の確定先に「大会」（公式戦 = `game`）を追加**（F-CAL-005）。確定の仕組み（種別を固定した編集フォーム → 同じ `events` 行を UPDATE、`event_attendances` には触れない、確定済み・削除済みはエラー、作成時と同じ通知）は練習・練習試合と同じ。確定後は通常の公式戦として子供の出欠・準備手伝い・役割チェックを回答できる
  - `TENTATIVE_CONFIRM_OPTIONS` に `game`（ボタン文言「大会」）を追加。`isTentativeConfirmType` / `getTentativeConfirmLabel`（`src/lib/utils/event-types.ts`）を追加し、`confirmTentativeEvent` は確定先以外の種別をエラーにする。確定フォームの見出し・既定タイトルは確定ボタンの呼び名（「大会として確定」「大会」）
- 予定の詳細の確定ボタンの文言を「練習」「練習試合」「大会」だけにし、ボタンの上に「確定として登録する場合は、ボタンを押してください」を表示（作成・編集の権限がある人のみ）
- 予定の詳細の「仮予定です。…」の案内を、戻るリンクの直下（タイトルより上）に移動（文言は同じ）
- 仮予定の一括登録画面の案内文を「「練習」「練習試合」「大会」に確定できます」に変更

---

## [Unreleased] - 2026-10-26 第34弾（Supabase のログ量削減: サムネイルの画像をタブのメモリに持つ）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Changed

- **一覧の写真のサムネイル（avatars の `-thumb.webp`、画像最適化を通さない img）を、1 回だけ取得してタブのメモリに blob URL で持つようにした**（ADR-0114）。2026-10-24 の edge_logs では、同じタブの中で予定 → 参加者リストを開くたびに、iPhone の Safari は同じ署名URLのサムネイルを 200 で取り直し（ある端末は 8 分間に 41 回）、Android は毎回 304 の問い合わせをしていた
  - `createImageObjectUrlCache` / `avatarThumbnailCache`（`src/lib/utils/image-object-url-cache.ts`）: キーごとに 1 回だけ `fetch`（CORS・クッキーなし）して blob URL を覚える。同時に同じキーを求められたら 1 回にまとめる。保持は 300 枚まで（一番長く使っていないものから捨てて `revokeObjectURL`）
  - キーは「バケット＋パス＋?t=」（`useAvatarImageUrls` が返す `thumbnailKey`。例 `avatars/{teamId}/{ファイル名}-thumb.webp?t=…`）。署名URLのトークンを含まないので、署名URLが作り直されても取り直さない。写真を差し替えると `?t=` が変わり、新しい画像を取得する
  - `AvatarThumbnail`: 取得済みなら blob URL を img に渡す。取得を待つ間は透明な画像（以前の読み込み中の img と同じく何も描かない）で、最初に見える範囲（eager）以外は画面に近づいてから取得する（IntersectionObserver）。取得に失敗したら今までどおり img に署名URLをそのまま渡す（失敗したキーは覚え、二重に取りに行かない）
  - ログアウト・別ユーザーでのログインで、署名URLのキャッシュと一緒に捨てて blob URL を解放する（`useSignedImageUrl` の `onAuthStateChange`）
  - 元の写真（画像最適化経由の next/image）・選手詳細・カードの写真は変えていない。端末には保存しない（タブを閉じる・再読み込みで消える）
- 画面の表示内容は変えていない（変更前後のビルドで、保護者・監督ともホーム・メンバー・連絡・通知・カレンダー・予定の参加者リストのスクリーンショットがピクセル単位で同じ）
- **サムネイルの取得回数**（ローカルの `next start` から本番 DB のテスト用チーム、WebKit〔iPhone 15〕。edge_logs を User-Agent で絞って数えた）

  | | 保護者 変更前 → 後 | 監督 変更前 → 後 |
  |------|------|------|
  | 同じタブで画面を行き来（メンバー 3 回・予定 → 参加者リスト 3 回など 14 画面） | 18 → 18 | 18 → 18 |
  | ログイン → ホームを 3 回開き直し → 巡回 → メンバーを 3 回開き直し | 12 → 48 | 12 → 48 |

  エミュレーターの WebKit は同じページの中では一度読み込んだ画像を使い回すため、実機（iPhone は 200、Android は 304 で毎回）の再取得は再現せず、同じタブの行き来は変更前から 1 枚 1 回だった。変更後は、どのブラウザでも同じタブの中では 1 枚 1 回（キャッシュの単体テストと、変更後のページが出すサムネイルのリクエストが `fetch` の 1 枚 1 回だけであることで確認）。開き直したときは、WebKit の `fetch` がブラウザのキャッシュを使わないため 1 枚 1 回取得する（エミュレーターでは変更前は 2 回目以降ブラウザのキャッシュから読んでいたため増える。実機では変更前も開き直しのたびに取得していた。ユーザー了承済み）

- 確認: vitest（全 321 件。追加: `image-object-url-cache.test.ts` 7 件〔1 回だけ取得・同時の要求をまとめる・失敗を覚える・上限で古いものを解放・トークンが変わっても取り直さない・?t= が変わったら取り直す・clear で解放〕）・tsc・eslint・`npm run build`

---

## [Unreleased] - 2026-10-26 第33弾（Supabase のログ量削減: ヘッダーの未読件数を Supabase Realtime で更新する）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261026000001`、push 前に本番適用済み）。あわせて第31弾の `20261025000002`（旧 `shared_signed_urls`・`get_shared_avatar_urls` の削除）を、第31弾のデプロイ後に旧関数の呼び出しが止まったこと（edge_logs で約 50 分）を確かめてから本番適用した。

### Changed

- **ヘッダーの未読通知件数（ベル）と未読連絡件数（下部タブ・ホーム）を、60 秒ごとのポーリングから「変更があったときだけ取り直す」にした**（ADR-0113）。2026-10-24 の edge_logs では HEAD `notifications` 223・HEAD `posts` 191（どちらも 60 秒ごと）
  - 通知: 自分の `user_id` の `notifications` の INSERT・UPDATE を Realtime（postgres_changes、filter `user_id=eq.{自分}`）で購読（`subscribeToMyNotificationChanges`）。`notifications` を publication `supabase_realtime` に追加した
  - 連絡: 自分のチームの連絡の追加・削除を、posts のトリガが送る private の Broadcast（トピック `team-posts:{team_id}`、イベント `post_changed`、中身は操作の種類だけ）で購読（`subscribeToTeamPostChanges`）。postgres_changes の DELETE は filter が効かず RLS も確かめられないため（他チームの連絡の削除まで届く）、Broadcast にした。受け取れるのは `realtime.messages` のポリシーでそのチームの在籍中のメンバーだけ
  - 自分の既読: 通知は今までどおり `notifications:updated`、連絡は新しいアプリ内のイベント `posts:read-updated`（`markAsRead` の成功後）で取り直す。連絡を読むと、未読連絡件数がすぐ減るようになった（以前は最大 60 秒後）
  - 変更の通知は 3 秒まとめて 1 回だけ取り直す。購読が SUBSCRIBED の間は念のため 5 分ごとに取得し、SUBSCRIBED でない間（接続中・切断・エラー）は今までと同じ 60 秒ごとに取得する。いったんつながってから切れて、つながり直したときは 1 回取り直す
  - タブが表示されている間だけ購読する。非表示になったら購読をやめ、表示に戻ったら 1 回取得してから購読し直す（`startRealtimeAwareRefresh`、`src/lib/utils/realtime-refresh.ts`。同じトピックの解除が終わってから購読し直す `subscribeRealtimeChannel`、`src/lib/supabase/realtime-channel.ts`）
- DB（`20261026000001_unread_counts_realtime.sql`）: `notifications` を publication に追加、`broadcast_team_post_change()`（SECURITY DEFINER。理由は ADR-0113）と posts の AFTER INSERT OR DELETE トリガ `posts_broadcast_change`、`realtime.messages` の SELECT ポリシー `team_posts_broadcast_read_active_member`（authenticated、Broadcast で、トピックがそのチームの在籍中のメンバー）
- 画面の表示内容は変えていない（変更前後のビルドで、保護者・監督ともホーム・メンバー・連絡・通知・カレンダーの表示テキスト・画像の数・ベルと連絡の件数が同じ）
- **リクエスト数**（第31弾と同じ方法。WebKit〔iPhone 15〕）

  | | 保護者 変更前 → 後 | 監督 変更前 → 後 |
  |------|------|------|
  | ログイン後、ホームを 10 分間表示したまま（ログインを除く） | 20 → 4 | 20 → 4 |
  | 　うち HEAD notifications / HEAD posts | 10・10 → 2・2（5 分ごと） | 同じ |
  | ログインと巡回（第31弾と同じ手順。ページの読み込み 7 回） | 95 → 102 | 95 → 102 |

  巡回で増えた 7 件は Realtime の WebSocket の接続（ページを読み込むたびに 1 回）。REST のリクエストは同じ。表示したままなら 1 分あたり 2 件減るため、1 回の表示が 30 秒を超えると少なくなる。

- 確認: (1) 本番のテスト用チームで、保護者が `team-posts:{テスト用チーム}` を購読すると SUBSCRIBED、別チーム（亀山クラブ）のトピックは CHANNEL_ERROR（参加できない）。監督が連絡を追加・削除すると INSERT・DELETE が届き、中身は `op` と送信 ID だけ。保護者・コーチ宛ての通知を作ると、保護者には自分の通知の INSERT・UPDATE（既読）だけが届き、コーチの `user_id` で filter した購読・filter なしの購読にもコーチの通知は届かない、(2) ローカルの `next start`（変更後）を WebKit で保護者として表示したまま、監督が連絡を投稿すると連絡の件数が 1 → 2、保護者宛ての通知を作るとベルが 2 → 3（それぞれ取得 1 回）、コーチ宛ての通知では取得しない、連絡を削除すると 2 → 1、保護者がその連絡を開くとすぐ 2 → 1。確認用の連絡・通知は削除済み（既読の行は連絡の削除で消える）、(3) `realtime.messages` のパーティションが本番になかったため、最初の購読は `MissingPartition` で CHANNEL_ERROR になり、Realtime がパーティション（10/25〜10/29）を作った後はつながった（Realtime が使われている間は Realtime が日ごとに作る。つながらない間は 60 秒ごとの取得で補う）。vitest（全 314 件。追加: `realtime-refresh.test.ts` 7 件）・tsc・eslint・`npm run build`

---

## [Unreleased] - 2026-10-26 第32弾（Supabase のログ量削減: ログイン時の users の upsert を減らす）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Changed

- **ログイン時に、登録済みで内容が変わらないときは public.users に書き込まないようにした**（ADR-0112）。2026-10-24 の edge_logs では、サーバーから `users` の upsert（`POST ?on_conflict=id`）が 39 件あった。書き込んでいたのは次の 2 か所
  - `/api/auth/line`（LINE ログイン）: `id`・`line_id`・`line_display_name`・`line_picture_url`・`display_name`（LINE の名前）を毎回上書き
  - `/api/auth/email`（メールログイン・ログイン画面の既存セッション復帰。LINE の利用者も通る）: `ensureUserProfile` が「行が無ければ作る」（`ON CONFLICT (id) DO NOTHING`。行があっても毎回リクエストが出ていた）
- 読み取りを 1 回にまとめた: 新しい `getLoginUserState`（`src/lib/supabase/login-destination.ts`）が、users の本人の行と、その人の `team_members`（在籍状態を問わず。遷移先の判定用）を埋め込みで 1 回に取る
  - LINE: もともとあった `line_id` の逆引きを、この 1 回に置き換えた。書き込む行（`buildLineUserRow`）と登録済みの行が同じなら（`isLineUserRowUpToDate`、`src/lib/utils/line-user-row.ts`）書き込まない。遷移先は同じ 1 回で取った所属で決める。初回ログイン（逆引きで見つからない）のときは今までどおり upsert と `team_members` の問い合わせ
  - メール: 行があれば書き込まず、同じ 1 回で取った所属で遷移先を決める。行が無ければ今までどおり `ensureUserProfile` で作る（users の行が無い人は `team_members` も無い〔外部キー〕ので、所属は空として決める）。読み取りに失敗したときは今までどおり書き込みと `team_members` の問い合わせ
  - 書き込む内容・初回ログインと内容が変わったときの登録・遷移先は以前と同じ
- **リクエスト数**（第31弾と同じ方法。WebKit〔iPhone 15〕でメールログイン → 巡回）: サーバーから Supabase 保護者 7 → 6・監督 7 → 6（ログイン時の users の upsert ＋ `team_members` の 2 → users の読み取り 1）。LINE ログイン（ローカルでは LINE のトークンがないため実行できない）は、内容が同じなら逆引き・upsert・`team_members` の 3 → 1 の見込み
- 確認: 本番の LINE ログインの利用者 5 人（読み取りのみ）で、`line_id` の逆引きの 1 回で取った所属が `team_members` の直接の取得と同じ件数で、遷移先は /home。プロフィールが同じなら「書き込まない」、名前が変わったら「書き込む」になる。5 人中 2 人はアプリで変えた表示名が LINE の名前と違うため、今までどおりログインのたびに LINE の名前で上書きされる（既存の動き。変えていない）。存在しないユーザーは行なし・所属なし。vitest（全 307 件。追加: `line-user-row.test.ts` 7 件）・tsc・eslint・`npm run build`

---

## [Unreleased] - 2026-10-26 第31弾（Supabase のログ量削減: アバター共有署名URLの API の問い合わせを減らす）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更あり（`20261025000001`〔新しいテーブル・関数。push 前に本番適用済み〕、`20261025000002`〔旧テーブル・関数の削除。新しいコードのデプロイ後に本番適用〕）。

### Changed

- **`POST /api/storage/avatar-urls` の Supabase への問い合わせを減らした**（ADR-0111）。2026-10-24 の edge_logs では、サーバーから `/auth/v1/user` 98・`rpc/get_shared_avatar_urls` 47・`shared_signed_urls` の DELETE 16・POST 16 があった
  - 本人確認: 保存済みの URL を返すだけのときは `getClaims`（`resolveRequesterForRead`。署名と有効期限の検証で、公開鍵はサーバーのメモリに 10 分キャッシュ）。新しく署名して書き込むときだけ `getUser`（`resolveRequester`）でセッションが今も有効なことを確かめる（ログアウト済みは 401）
  - 認可: 新しい関数 `get_avatar_signed_urls(p_user_id, p_paths)`（SECURITY INVOKER・`search_path` 固定・service_role だけが実行可）の中で、avatars の storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）を満たすパスの行だけを返す。渡すユーザー ID は検証したトークンの `sub` だけ。条件と返す URL は以前と同じ
  - 保存先を「パスごとに 1 行」の `avatar_signed_urls` にした（`?t=` は版 `version` として持つ）。写真を差し替えると新しい版で同じ行を上書きするため、古い行の削除が要らず、作り直しは 1 回の upsert だけ（以前は upsert と期限切れの行の DELETE の 2 回）。古い `?t=` の URL で問い合わせた人には、保存済みの新しい写真の URL を返す（版を戻さない）
  - 旧テーブル `shared_signed_urls`・旧関数 `get_shared_avatar_urls` は `20261025000002` で削除（デプロイ前のコードが使うため、デプロイ後に適用）
- 画面の表示内容は変えていない（変更前後のビルドで、保護者・監督ともホーム・メンバー・連絡・通知・カレンダーの表示テキストと画像の数が同じ）
- **リクエスト数**（ローカルの `next start` から本番 DB のテスト用チーム。Playwright の WebKit〔iPhone 15 のエミュレーション〕でログイン → ホームを 3 回開き直し → メンバー → 連絡 → ホーム → メンバー → メンバーを 3 回開き直し。サーバーから Supabase への fetch を数えた）

  | | 保護者 変更前 → 後 | 監督 変更前 → 後 |
  |------|------|------|
  | サーバーから Supabase（合計） | 11 → 7 | 11 → 7 |
  | うち `/auth/v1/user` | 5 → 1（ログイン時の 1 件だけ） | 5 → 1 |
  | うち署名URLの関数 | 4 → 4 | 4 → 4 |
  | 署名し直すとき（関数のほか） | getUser・署名・upsert・DELETE の 4 → getUser・署名・upsert の 3 | 同じ |

  ブラウザから Supabase へのリクエスト（95 件）は変わらない。サーバーの公開鍵（JWKS）の取得はサーバーのプロセスごとに 10 分に 1 回加わる。

- 確認（B1 のビルド〔ローカルの `next start`〕に対して）: (1) 別チーム（亀山クラブ）の画像のパスを渡すと URL は返らず missing になる、(2) 署名を改ざんしたトークン・中身（sub）を書き換えたトークン・トークンなしは 401、(3) ログアウト済みのトークンは、新しい URL の発行が必要なとき 401（保存済みの URL を返すだけのときは、RLS と同じ基準で 200）、(4) テスト選手05 の写真を差し替える（同じ画像を同じパスにアップロードし、`card_photo_url` の `?t=` を更新）と新しい URL が返り、古い `?t=` の URL で問い合わせても新しい URL が返る。vitest（全 300 件。`shared-signed-urls.test.ts` を版の比較に合わせて書き換え・追加）・tsc・eslint・`npm run build`
- 本番のテスト用チームのデータ変更: テスト選手05 の写真を同じ画像で差し替え（`card_photo_url` の `?t=` が変化）

---

## [Unreleased] - 2026-10-25 第30弾（課題の本文・コメントの URL をリンクにし、スマホでは YouTube アプリで開く）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 変更なし。

### Added

- **課題の本文・コメントの URL をリンクにした**（F-STAT-006、ADR-0110）: 課題画面のカード（`task-card.tsx`）の本文・コメントを `LinkifiedText`（`src/components/features/player-tasks/linkified-text.tsx`）で表示する。改行・空白はそのまま、リンクは新しいタブ（`rel="noopener noreferrer"`）
  - `splitTextWithUrls`（`src/lib/utils/linkify.ts`）: http(s) の URL を ASCII の URL 文字で切り出す（日本語に直結した URL は日本語の手前で終える）。末尾の句読点と、対応しない閉じ括弧はリンクに含めない
  - `isYouTubeUrl` / `buildAndroidYouTubeIntentUrl`（`src/lib/utils/youtube-link.ts`）: YouTube の判定（ポート・ユーザー情報付きは対象外）と、Android で YouTube アプリを開く intent URL（未インストール時はブラウザ）
  - リンクの開き方: LINE アプリ内ブラウザは `liff.openWindow({ external: true })`（`liff.ts` の `openExternalUrl`）で外部ブラウザ・OS に渡す。Android の YouTube は intent URL。それ以外は通常の遷移（iOS はユニバーサルリンクで YouTube アプリが開く）
  - `@line/liff` は LINE アプリ内ブラウザのときだけ動的 import する（課題画面のバンドルに含めない）

### Fixed

- **LINE 内で課題画面を直接開いた・再読み込みしたとき、リンクが LINE 内ブラウザで開き YouTube アプリが開かなかった**: LIFF の初期化（`initializeLiff`）はログイン画面とマイページでしか呼ばれておらず、未初期化のままだったため
  - `LinkifiedText` で、URL があり LINE の UA のときに、LIFF の読み込みに続けて未初期化なら初期化する。読み込みと初期化の Promise はモジュールで共有し、複数のカードが同時に表示されても 1 回だけ行う。失敗してもエラーは出さない
  - LINE の UA なのに LIFF 経由で開けないとき（LIFF URL 以外から開いた LINE 内ブラウザ・初期化前のクリック・初期化失敗、または `openExternalUrl` が false）は、`openExternalBrowser=1` を付けた URL に遷移して LINE に外部ブラウザで開かせる。付けるのはクリック時だけで、`<a href>` は元の URL のまま
  - `withOpenExternalBrowser`（`youtube-link.ts`）: `URL` の `searchParams` で追加し、既存のクエリ・ハッシュは残す。すでに付いていれば重複させない。URL として解釈できなければそのまま返す
- 確認: vitest（全 296 件。追加: `linkify.test.ts` の `withOpenExternalBrowser` 5 件）・tsc・eslint・`npm run build`

---

## [Unreleased] - 2026-10-20 第29弾（Supabase のログ量削減: カレンダー画面の取得を 1 回にまとめる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 関数の追加（`20261020000004`、push 前に本番適用済み）。

### Changed

- **カレンダー画面の取得を Postgres 関数 `get_calendar_data` の 1 回にした**（ADR-0109）: 予定一覧（events の全列・開始順）・その予定の「参加」の出欠行（event_id・player_id・user_id・status）・「参加」と回答した保護者のうち続柄が「父」の人の user_id を 1 回で受け取る（以前は events・event_attendances・user_children の 3 回）。関数は SECURITY INVOKER で、今と同じ RLS が効く
  - 繰り返し予定の展開（`expandRecurringEvents`）・参加人数（同じ選手は 1 人）・父の人数・表示フィルタ（自分 / 子供）の集計は以前と同じ TypeScript の関数（`summarizeCalendarAttendance`・`collectAttendingParentUserIdsByEvent` → `tallyFathersByEvent`）。「参加」の表記（`present` / `attend` / `attending`）は `ATTENDING_DB_STATUSES` を関数に渡す
  - 月を切り替えても取り直さない・カレンダーを開くたび（予定の作成・編集・削除や出欠回答のあとに戻ったとき）と予定の作成後に取り直す動きは変えていない
  - 削除: `getCalendarAttendance`・`countFathersByEvent`（events.ts）。`getEvents` はアルバムのアップロード画面で使うため残した
- 画面の表示内容は変えていない
- **リクエスト数**（ローカルの `next start` から本番 DB のテスト用チーム、Playwright でブラウザから Supabase へ）

  | 画面 | 保護者 変更前 → 後 | 監督 変更前 → 後 |
  |------|------|------|
  | アプリを開き直してホーム画面 | 4 → 4 | 4 → 4 |
  | ホーム → カレンダー | 4 → 2 | 4 → 2 |
  | メンバー画面（開き直し） | 15 → 15 | 15 → 15 |

  カレンダーの残りの 2 件は get_calendar_data と JWT の公開鍵（JWKS。タブで最初に getClaims したとき）。

- 確認: vitest（全 262 件。追加: `calendar-data.test.ts` 4 件）・tsc・eslint・`npm run build`。変更前後のビルドで、カレンダー（月表示・父の人数の表示・リスト表示・表示フィルタ「自分」「子供」）・ホーム・メンバー画面の表示内容が保護者・監督とも同じ。出欠を変えてからカレンダーに戻ると参加人数が変わる（取り直す）ことを確認。テスト用チームの保護者・監督・コーチで、旧コードの `getEvents` ＋ `getCalendarAttendance` と新しい `getCalendarData` ＋ `toCalendarData` の結果（予定・参加人数・父の人数・表示フィルタ・繰り返しの展開）が一致。本番の実在の保護者・監督（3 チーム。亀山クラブは予定 46 件・「参加」の出欠 359 行・父 11 人）として RLS 越しに（関数の作成ごとロールバック）、予定の行と並び・出欠行・父の対象者が個別のクエリと一致（開始日時が同じ予定はなく、並びは一意）。anon は関数を実行できない
- テスト用チームで、確認のために予定 `…00e1` の選手04 の出欠を一時的に「参加」にした（確認後に「未定」・回答日時を元に戻した）。第27弾から計測のため退避していた選手10〜18 のサムネイルを元に戻し、退避中に「ファイルなし」として共有テーブルに記録された 9 行を削除した

---

## [Unreleased] - 2026-10-20 第28弾（Supabase のログ量削減: アプリ起動時の自分の情報を 1 回にまとめる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 関数の追加（`20261020000003`、push 前に本番適用済み）。

### Changed

- **アプリ起動時の自分の所属チーム・プロフィール・子供を Postgres 関数 `get_my_context` の 1 回にした**（ADR-0108）: 在籍中の `team_members`（id・役割・チーム管理者）＋ `teams`、`users`、`user_children` ＋ `players` ＋ チーム名を 1 回で受け取り、`my-data.ts` の 30 分のキャッシュで共有する（`getMyContext`。`getMyProfile`・`getMyChildLinks`・新しい `getMyMemberships` / `getMyMembershipInTeam` はここから取り出す）。関数は SECURITY INVOKER で、今と同じ RLS が効く
  - 所属チームのストア（`useCurrentTeam`）は起動時の最初の取得だけ共有の結果を使い、取り直し（30 分たってからの mount・参加 / 退団 / 役割変更のあとの `refreshCurrentTeam`）と所属が空だったときの再試行は必ず問い合わせる（取り直した結果でプロフィール・子供も新しくなる）
  - キャッシュを捨てるきっかけは以前のまま（参加・退団・役割変更、子供の追加・編集、プロフィール編集、ログアウト、別ユーザーでのログイン）。プロフィール・子供のどちらかを捨てると 3 つまとめて次の取得で取り直す（1 回のリクエスト）
  - 選手詳細・マイ選手カード・選手の課題（`getMyPlayerTaskAccess`）で、自分のその選手のチームでの役割を `team_members` に問い合わせ直していたのを、このキャッシュから取り出すようにした（`getMyMembershipInTeam`）
  - チーム設定画面は編集フォームの元データ（チームの全設定）なので、これまでどおり開くたびに取得する
- 画面の表示内容は変えていない
- **リクエスト数**（ローカルの `next start` から本番 DB のテスト用チーム、Playwright でブラウザから Supabase へ。メンバー画面は第27弾と同じ条件〔写真 18 枚、うち 9 枚はサムネイルなし〕）

  | 画面 | 保護者 変更前 → 後 | 監督 変更前 → 後 |
  |------|------|------|
  | アプリを開き直してホーム画面 | 5 → 4 | 5 → 4 |
  | ホーム → カレンダー | 5 → 4 | 5 → 4 |
  | メンバー画面（開き直し。サーバー側は変化なし） | 16 → 15 | 16 → 15 |
  | ホーム → 選手詳細（テスト選手03） | 11 → 8 | 11 → 8 |
  | 選手詳細 → マイ選手カード | 5 → 4 | 5 → 4 |

- 確認: vitest（全 258 件。追加: `my-data.test.ts` 6 件・`current-team-store.test.ts` 1 件）・tsc・eslint・`npm run build`。変更前後のビルドで上の画面の表示内容が保護者・監督とも同じ。テスト用チームの保護者・監督で、旧コードの取得（所属・`getMyProfile`・`getMyChildLinks`・各画面の役割の問い合わせ）と新しい `getMyContext`・`getMyMembershipInTeam` の結果が一致。本番の実在の保護者・監督 8 人（所属が 2 チームある人を含む）として RLS 越しに（関数の作成ごとロールバック）、所属の行と並び・プロフィール・子供と選手の情報が個別のクエリと一致。anon は関数を実行できない
- 補足: 指示にあった「タブが表示に戻ったとき」にキャッシュを捨てる処理は以前からない（タブ復帰時は supabase-js がセッションを確かめ、同じユーザーならキャッシュを使い続ける）。今回もそのまま

---

## [Unreleased] - 2026-10-20 第27弾（Supabase のログ量削減: アバター画像の署名URLを全員で共有する）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。テーブル・DB 関数の追加（`20261020000002`、push 前に本番適用済み）。

### Changed

- **avatars（選手の写真・サムネイル）の署名URLを、サーバーが画像ごとに 1 つだけ発行して全員で共有するようにした**（ADR-0107）。バケットは非公開のまま
  - 新しい API `POST /api/storage/avatar-urls`（`src/app/api/storage/avatar-urls/route.ts`）: 保存済み URL（public URL 形式 + `?t=`）を最大 200 件まとめて受け取り、保存済みで有効期限が 2 時間より多く残っている署名URLはそのまま、ないもの・期限が近いものは service_role で新しく署名（有効期限 1 日）して `shared_signed_urls` に保存してから返す。保存のキーは「パス＋`?t=`」なので、写真を差し替えると新しい URL になる
  - 本人確認は `getUser`（テーブルに書き込むため）。認可は avatars の storage の SELECT ポリシーと同じ条件（パスの先頭のチームの在籍中のメンバー）を DB 関数 `get_shared_avatar_urls` で確かめ、満たさないパスの URL は返さない（ファイルがないものと同じ扱い）
  - ファイルがない（サムネイル未作成など）ことも 1 時間覚え、毎回署名を頼まない
  - ブラウザ: avatars の署名だけをこの API に切り替えた（`src/lib/supabase/shared-avatar-urls.ts`。albums / scorebooks は従来どおりブラウザで署名）。タブ内のメモリキャッシュ・同じ描画の要求を 1 回にまとめる仕組みはそのままで、同じ URL を API が決めた期間（作り直しの 2 時間前まで）使う。サムネイル（`<img>`）・マイ選手カードの写真の取り込みも同じ共有の URL
- **画像最適化のキャッシュ時間を 1 日にした**（`next.config.ts` の `images.minimumCacheTTL = 86400`）。共有の署名URLの有効期間中は、古い写真（`Cache-Control: max-age=3600` で保存された 18 枚）も Vercel のキャッシュから返る。同じ URL のまま中身が変わらないよう、チームのロゴ・バナーの URL にも差し替えのたびに `?t=` を付けるようにした（`src/app/(main)/settings/page.tsx`）
- `storage.ts` の `getSignedImageUrl`・`resolveImageUrl` を削除（使われなくなった）。`fetchImageAsDataUrl` は解決する関数を受け取る形に
- 画面の表示内容・画像最適化（next/image）は変えていない
- **リクエスト数**（ローカルの `next start` から本番 DB のテスト用チーム、Playwright。メンバー画面は選手 20 人〔写真 18 枚。うち 9 枚はサムネイルなし＝画像最適化で表示〕。「画像の取得」はサーバー〔Vercel の画像最適化に当たる〕が Supabase から元の写真を取得した回数）

  | メンバー画面 | ブラウザ → Supabase 変更前 → 後 | サーバー → Supabase 変更前 → 後（うち画像の取得） |
  |------|------|------|
  | 保護者が開く（1 人目） | 17 → 16 | 9（9）→ 11（9） |
  | 監督が開く（2 人目） | 17 → 16 | 9（9）→ 2（0） |
  | 同じブラウザでもう一度開く（保護者・監督とも） | 17 → 7 | 9（9）→ 2（0） |

  変更後のサーバーの 2 件は本人確認（getUser）と `get_shared_avatar_urls`。誰も署名していない写真があるときは、署名・保存・期限切れの行の削除の 3 件が加わる（初回 14 件）。ブラウザの残りは、そのブラウザで初めて見るサムネイル 9 枚と画面のデータ 7 件。ホーム・カレンダーは変化なし（5 / 5）

- 確認: vitest（全 251 件。追加: `shared-signed-urls.test.ts` 8 件・`signed-url-cache.test.ts` 1 件）・tsc・eslint・`npm run build`。変更前後のビルドでホーム・カレンダー・メンバー画面の表示内容が保護者・監督とも同じ。保護者と監督（2 人目）のメンバー画面で、18 枚とも同じ署名URLが返ることを確認。API: 別チーム（亀山クラブ）の写真のパスは返らない・改ざんしたトークン／トークンなし／anon キーは 401・ログアウト済みのトークンは 401・写真を差し替えると新しい URL が返る。本番の全メンバー × avatars の全ファイル（5,766 組）で、関数の判定が storage の SELECT ポリシーの条件と一致。利用者（anon / authenticated）は `shared_signed_urls` を読み書きできず、関数も実行できない
- テスト用チームで、確認のためにテスト選手03 の写真を同じ画像で 2 回差し替えた（`card_photo_url` の `?t=` が変わった）。計測中は選手10〜18 のサムネイルを `…-thumb.webp.bak` に退避している（第29弾の計測後に戻す）

---

## [Unreleased] - 2026-10-20 第26弾（Supabase のログ量削減: ホーム画面の取得を 1 回にまとめる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 関数の追加（`20261020000001`、push 前に本番適用済み）。

### Changed

- **ホーム画面の取得を Postgres 関数 `get_home_summary` の 1 回にした**（ADR-0106）: 最新の連絡 3 件（投稿者の表示名つき）・直近の予定 3 件（集合情報つき）・進行中の試合（試合ごとのラインナップ・プレー記録・選手交代を含む）・最近の試合結果 3 件・おすすめ商品・チームチャレンジ・自分の子供の進行中の目標 3 件を 1 回で受け取る（`src/lib/supabase/queries/home-summary.ts`）。関数は SECURITY INVOKER で、今と同じ RLS が効く
  - 取得条件・並び順は以前の各クエリと同じ。画面用の形への変換（アプリからの連絡の投稿者を出さない・`inning_scores` の正規化・プレー記録の列名の変換・表示できるピン留めの絞り込み）も以前と同じ関数（`toPlayByPlays` / `toSubstitutions`〔scorebook-live.ts〕・`toVisibleTeamPinnedProducts`〔shop.ts〕）
  - 連絡の未読件数は以前どおりレイアウト（ヘッダー・下部タブ）の値を使う（ホームからは問い合わせない）。ヘッダーの 60 秒ごとのポーリング、ホームの試合自動更新（30 秒ごと、タブ表示中のみ）の間隔は変えていない（試合自動更新も 1 回の取得になる）
  - 削除: `getLatestPosts`（posts.ts）・`getUpcomingEventsWithMeeting`（events.ts）・`getInProgressGames` / `getRecentCompletedGames` と取得列の定数（games.ts）・`getMyChildrenActiveGoals`（kids.ts）
- 進行中の試合のプレー記録などの取得だけが失敗したときにスコアだけを表示する扱いは、プレー記録の復元（`buildLiveScoreboard`）に失敗したときだけになった（1 回の取得が失敗すればホーム全体が以前の取得失敗時と同じ空の表示）
- 画面の表示内容・画像最適化（next/image）は変えていない
- **リクエスト数**（ローカルの `next start` から本番 DB のテスト用チーム、Playwright でブラウザから Supabase へのリクエストを数えた。サーバー側から Supabase へのリクエストはどの画面も 0）

  | 画面 | 保護者 変更前 → 後 | 監督 変更前 → 後 |
  |------|------|------|
  | アプリを開き直してホーム画面 | 13 → 5 | 12 → 5 |
  | 同（進行中の試合が 1 件あるとき） | 16 → 5 | 15 → 5 |
  | ホーム → カレンダー | 3 → 5 | 3 → 5 |
  | メンバー画面（開き直し） | 26 → 26 | 26 → 26 |

  ホーム → カレンダーが増えたのは、自分の子供（`user_children`）と JWT の公開鍵（JWKS）の取得がホームからカレンダーへ移ったため（ホーム＋カレンダーの合計は 16 → 10 / 15 → 10）。

- 確認: vitest（全 242 件。追加: `home-summary.test.ts` 5 件）・tsc・eslint・`npm run build`。変更前後のビルドでホーム・カレンダー・メンバー画面の表示内容が保護者・監督とも同じ（テキスト一致。進行中の試合のライブスコアボード・おすすめ商品を含む）。テスト用チームの保護者・監督でログインし、旧コードの各クエリ関数（`getLatestPosts` ほか）と新しい `getHomeSummary` の結果が全項目一致することを確認（進行中の試合 1 件〔ラインナップ 12・プレー 17・選手交代 14〕・ピン留め 2 件を含む）。本番の実在の保護者・監督 6 人（3 チーム）として RLS 越しに（トランザクションをロールバック）、関数が返す各項目の行と並びが個別のクエリと一致することを確認。anon は関数を実行できない
- テスト用チームで、確認のために一時的に試合 `b959b90a…` を進行中にし、おすすめ商品のピン留め 2 件を追加した（確認後に試合は終了に戻し、ピン留めは削除。試合の `updated_at` は更新された）

---

## [Unreleased] - 2026-10-15 第25弾（Supabase のログ量削減: 予定詳細の取得を 1 回にまとめる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB 関数の追加（`20261015000001`、push 前に本番適用済み）。

### Changed

- **予定詳細の取得を Postgres 関数 `get_event_detail` の 1 回にした**（ADR-0105）: 予定本体・添付画像・出欠の全行（選手名・回答者の表示名と写真つき）・在籍中の選手・在籍中のメンバーの区分・回答者の続柄を 1 回で受け取る（`src/lib/supabase/queries/event-detail.ts`）。関数は SECURITY INVOKER で、今と同じ RLS が効く（見えない予定は「データが見つかりませんでした。」のまま）。「練習なし」は出欠を取らない
  - 集計は以前と同じロジックを純粋関数に移して使う（`src/lib/utils/event-attendance-summary.ts`。同じ選手の行は最新の回答だけ・母数は在籍中の players / team_members・3区分・役割・回答率・父の人数）。カレンダーの父の人数も同じ関数
  - 削除: `getEvent`・`getAttendances`・`getParentRelationships`・`getEventAttendanceSummary`（`countFathersByEvent` はカレンダー用の非公開関数に）
- **参加者リスト・出欠回答は予定詳細の取得結果を使い回す**: 予定詳細を開いてから 60 秒以内に移動したときは問い合わせない。出欠を登録したら（一部でも成功したら）捨て、予定詳細に戻ると取り直して最新の集計を表示する。再読み込み・家族の回答済みエラー後の表示し直しは取り直す。予定の削除・ログアウト・別ユーザーでのログインでも捨てる
- 予定詳細で添付画像・出欠集計の取得だけが失敗したときに本体を表示し続ける扱いはなくなった（1 回の取得が失敗すれば再試行の表示）
- 画面の表示内容・権限によるボタンの出し分け・画像最適化（next/image）・署名 URL の発行は変えていない
- **リクエスト数**（ローカルの `next start` から本番 DB のテスト用チーム、Playwright でブラウザから Supabase へのリクエスト〔REST・Auth・Storage の画像〕を数えた。予定詳細は新しいタブで開き直し、参加者リスト・出欠回答は予定詳細〔練習試合〕からリンクをタップしたときの分）

  | 画面 | 保護者 変更前 → 後 | 監督 変更前 → 後 | うち予定の分 |
  |------|------|------|------|
  | 予定詳細（練習） | 10 → 5 | 10 → 5 | 6 → 1 |
  | 予定詳細（練習試合。添付画像 1 枚） | 11 → 6 | 11 → 6 | 6 → 1 |
  | 予定詳細（練習なし） | 6 → 5 | 6 → 5 | 2 → 1 |
  | 予定詳細 → 参加者リスト | 26 → 19 | 26 → 19 | 7 → 0（残りは選手の写真 18 枚と署名 1 回） |
  | 予定詳細 → 出欠回答 | 9 → 5 | 6 → 2 | 4 → 0（残りは自分の子供・家族・JWKS） |

- 確認: vitest（全 230 件。追加: `event-attendance-summary.test.ts` 5 件・`event-detail.test.ts` 8 件）・tsc・eslint・`npm run build`。変更前後のビルドで上の 5 画面の表示内容（出欠集計の数字・父の人数・参加者の並びと写真・添付画像・編集／複製／削除ボタン）が保護者・監督とも同じで、コンソールのエラー・Supabase の 4xx がないことを確認。本番の実データ（実在の保護者・監督として RLS 越しに、トランザクションをロールバック）で全 37 件の予定について、関数が返す出欠の行・行の並び・在籍選手数・メンバー数・父の対象者・添付画像・予定本体が以前の個別の取得と一致することを確認。保護者で出欠を変更 → 予定詳細の集計・参加者リストに反映されることを確認（テストデータは元に戻した）。anon は関数を実行できない（42501）
- テスト用チームに測定用の予定 2 件（練習試合 `…00e2`〔出欠 11 件・添付画像 1 枚〕・練習なし `…00e3`）と、テストコーチを選手20 の「父」とする紐づけを追加した

---

## [Unreleased] - 2026-10-13 第24弾（service_role で書き込む API の本人確認を getUser に戻す）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB の変更なし。

### Changed

- **service_role で書き込み・削除を行う API Route は `getUser(token)` で本人を確かめる**（ADR-0104 の決定 2 を改訂）: service_role は RLS を通らないため、ログアウト済みのセッション・削除されたユーザーのトークンを有効期限内でも弾けるようにした
  - `getUser` に戻したもの: `resolveRequester`（`/api/push/subscribe`・`/api/push/unsubscribe`・`/api/push/send`〔解除済み購読の削除〕・`/api/teams/leave`・`/api/teams/members/profile`、`requireTeamAdmin` 経由の `/api/teams/players` の POST / PUT / DELETE・`/api/teams/players/guardians`、`requireMemberManager` 経由の `/api/teams/members/approve`・`/reject`・`/display-name`）、`/api/teams/join`・`/api/users/children`・`/api/notifications/line`・`/api/players/fitness/bulk`・`/api/inter-team/calendar`（`src/lib/supabase/api-auth.ts` の `fetchVerifiedUserId`）
  - `getClaims` のままのもの（読み取りだけ）: `/api/scorebook/analyze`（`verifyAccessToken`）、`/api/teams/search`・`/api/teams/basic-info`・`GET /api/teams/players`（新設の `resolveRequesterForRead`）
  - 画面表示の Supabase へのリクエスト数（第23弾の表）は変わらない（API Route はサーバーからの呼び出しで、上の計測には含まれない）

---

## [Unreleased] - 2026-10-13 第23弾（Supabase のログ量削減: 自分のデータの使い回し・getClaims・画面ごとの重複取得の解消）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB の変更なし。

### Changed

- **ユーザー ID は getClaims で得る**（ADR-0104）: クライアントの `supabase.auth.getUser()`（ページごとに `/auth/v1/user` へ問い合わせていた）を `getAuthUser()`（`src/lib/supabase/my-data.ts`。JWT〔ES256〕の署名と有効期限をローカルで検証、同時の呼び出しは 1 回にまとめる）に置き換えた（約 40 ページ・部品）。マイページのログイン設定（最新のメール・パスワードの設定状態）は `getUser()` のまま
  - API Route: `resolveRequester` と `/api/teams/join`・`/api/users/children`・`/api/notifications/line`・`/api/players/fitness/bulk`・`/api/scorebook/analyze`・`/api/inter-team/calendar` は `verifyAccessToken`（`src/lib/supabase/api-auth.ts`。`getClaims(token)`、`role = authenticated` のみ）。`/api/auth/update-credentials`・`/api/auth/email` は `getUser` のまま
- **所属チーム（team_members）はログイン中は取り直さない**: 共有ストア（`current-team-store.ts`）の mount 時の取り直しを「2 秒たっていれば」→「30 分たっていれば」にした。参加（招待ページで承認不要のチームに参加したとき `refreshCurrentTeam()` を追加）・退団・役割変更・チーム設定の変更のあとは従来どおり取り直す。マイページの所属チーム一覧もこのストアを使う（`getMyTeamsWithRole` を削除）
- **自分の子供（user_children）・プロフィール（users）を共有する**（`src/lib/supabase/my-data.ts`・`session-cache.ts`）: 子供は全チーム分を `players(*)`・チーム名つきで 1 回取得し、`getMyChildren`（players.ts / events.ts）・`getMyAllChildren`・`getMyChildPlayerIds`・`getFamilyGuardians`・`getMyPlayerTaskAccess`・ホームのマイチャレンジで使う。プロフィールはヘッダーの表示名・マイページ・連絡の作成／編集の投稿者名・招待ページの初期値で使う（`getProfile` を削除し `getMyProfile` に）
  - 捨てて取り直すタイミング: 子供の追加・編集、選手・保護者の紐づけの変更（`callApi` の `/api/teams/players*` 成功時）、選手情報の更新・写真の登録、チームへの参加（子供）／プロフィール・通知設定・LINE 連携の保存、メンバーの表示名変更、チームへの参加（プロフィール。ヘッダーの表示名も取り直す）／ログアウト・別ユーザーでのログイン（すべて）。ほかの人による変更に備え、30 分たった結果は使わない
- **画面ごとの重複取得をなくした**
  - ホーム: 未読連絡件数をレイアウト（下部タブのバッジ）の値を Context（`src/hooks/useUnreadPostCount.ts`）で使い、ホームでは取得しない
  - 未読連絡件数（`getUnreadCount`）: チームの連絡 ID を全部取得してから既読を照会していた（2 回）のを、`posts` に自分の `post_read_status` を左結合して結合先がないものを HEAD + count で数える 1 回にした（60 秒ごとのポーリングも 1 回に）
  - 予定: `event_attendances` を参加人数・自分の参加・子供の参加で 3 回取得していたのを、`getCalendarAttendance` の 1 回にした（自分・子供の参加は同じ行から `summarizeCalendarAttendance`〔`src/lib/utils/calendar-attendance.ts`〕で求める。`getEventAttendanceCounts`・`getMyAttendingEventIds`・`getChildrenAttendingEventIds` を置き換え）
  - 連絡詳細: いいねの件数（HEAD）といいね済みの確認を `getReactionSummary` の 1 回にした
  - 背番号の重複チェック（`checkDuplicateNumber`・招待ページ）は行を取得せず HEAD + count
- 写真の画像最適化（next/image）は変えていない
- **リクエスト数**（ローカルの `next start` から本番 DB、Playwright でブラウザの Supabase へのリクエスト〔REST・Auth・Storage の画像〕を数えた。テスト用チーム。メンバー画面は選手の写真〔サムネイル〕18 枚を含む）

  | 画面 | 保護者 変更前 → 後（開き直し） | 監督 変更前 → 後（開き直し） | 保護者 変更前 → 後（画面の移動） | 監督 変更前 → 後（画面の移動） |
  |------|------|------|------|------|
  | ホーム | 16 → 13 | 15 → 12 | 16 → 13（最初の表示） | 15 → 12（最初の表示） |
  | 連絡一覧 | 10 → 9 | 10 → 9 | 6 → 4 | 6 → 4 |
  | 連絡詳細 | 12 → 10 | 15 → 15 ※ | 8 → 5 | 11 → 8 |
  | 予定 | 13 → 9 | 11 → 9 | 9 → 3 | 7 → 3 |
  | メンバー | 27 → 26 | 27 → 26 | 23 → 22 | 23 → 22 |
  | ホーム（再訪） | — | — | 12 → 7 | 11 → 6 |
  | 合計 | 78 → 67 | 78 → 71 | 74 → 54 | 73 → 55 |

  ※ 監督の連絡詳細（開き直し）の変更後には、3 秒表示による通知の既読化（PATCH）とベルの件数の取り直し（HEAD）の 2 件が含まれる（第21弾の機能。変更前の測定では計測時間内に発生しなかった）。開き直しでは `/auth/v1/user` の代わりにタブごとに 10 分に 1 回まで `/auth/v1/.well-known/jwks.json` を取得する
- 確認: vitest（全 217 件。追加: `session-cache.test.ts` 6 件・`auth-claims.test.ts` 5 件・`calendar-attendance.test.ts` 4 件。`current-team-store.test.ts` の取り直しのテストを 30 分に合わせて変更）・tsc・eslint・`npm run build`。変更前後のビルドで 7 画面（上の 5 画面とマイページ・予定の詳細。予定は「自分」「子供」の表示フィルタも）の表示内容が保護者・監督とも同じで、コンソールのエラー・Supabase の 4xx がないことを確認。API は正しいトークンで認可の判定まで進み、署名を改ざんしたトークン・anon キーは 401 になることを確認

## [Unreleased] - 2026-10-12 第22弾（Supabase のログ量削減: 非表示タブのポーリング停止・署名URLのキャッシュ）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB の変更なし。

### Changed

- **タブが非表示の間はポーリングを止める**（`startVisibilityAwarePolling`、`src/lib/utils/visibility-polling.ts`）: `document.visibilityState` が hidden の間はタイマーを止め、visible に戻ったらすぐ 1 回取得してからポーリングを再開する
  - 対象: ヘッダーの未読連絡件数（posts / post_read_status、60 秒）・未読通知件数（notifications の HEAD count=exact、60 秒）（`src/app/(main)/layout.tsx`）、ホームの進行中の試合の自動更新（最新の連絡・未読件数も取り直す、30 秒。`src/app/(main)/home/page.tsx`）。SWR / React Query の定期取得は使っていない
- **署名URLのキャッシュ**（ADR-0103、`src/lib/supabase/signed-url-cache.ts`・`src/hooks/useSignedImageUrl.ts`）: 保存済み URL（バケット + パス + `?t=`）をキーに、有効期限の手前（残り 10 分）まで同じ署名URLを使う。同じ写真の URL が変わらないため、ブラウザと Vercel の画像最適化のキャッシュが効き、Storage への画像の取得が減る
  - 対象は署名する 3 バケット（albums / avatars / scorebooks）。ファイルがない URL（未作成のサムネイル）も覚え、問い合わせの失敗は覚えない。ログアウト・別ユーザーでのログインで消す
  - フックの再解決は 5 分ごと（キャッシュがあれば通信なし）、タブが非表示の間は行わない
  - `signImageUrls`（`src/lib/supabase/storage.ts`）を追加し、「ファイルがない」と「問い合わせの失敗」を区別する。`resolveImageUrls` / `getSignedImageUrls` の結果は従来どおり
- 写真の `next/image` の画像最適化は残した（`unoptimized` にするとサムネイルのない元の写真〔本番で 39 枚中 18 枚程度〕をそのまま読み込み、ADR-0099 で直した遅さに戻るため。ユーザー確認済み）
- 確認: vitest（全 202 件。追加: `visibility-polling.test.ts` 6 件・`signed-url-cache.test.ts` 8 件）・tsc・eslint・`npm run build`

## [Unreleased] - 2026-10-12 第21弾（連絡詳細を3秒表示したら該当通知を既読にする）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューなし**。DB のデータ補正あり（`20261012000001`、スキーマ変更なし。本番はユーザーが SQL Editor で適用）。

### Fixed

- **連絡詳細を開いてもヘッダーのベルの未読が残り続けていた**: 投稿通知が `link: "/posts"` 固定で `reference_type` / `reference_id` が未設定だったため、詳細画面から該当通知を特定できず、既読にする処理もなかった
  - 通知に投稿IDを持たせる: `sendNotification`（`src/lib/notifications/send.ts`）と `/api/notifications/line` に `reference_type` / `reference_id` を追加（未指定時は null、`reference_id` は UUID 形式でなければ null）。投稿作成時は `link: /posts/{postId}`・`reference_type: "post"`・`reference_id: postId` を送る
  - `markPostNotificationsAsRead(userId, postId)`（`src/lib/supabase/queries/notifications.ts`）: 本人の未読の投稿通知のうち、`reference_id = postId` または `link = /posts/{postId}` のものを既読にする
  - 連絡詳細（`src/app/(main)/posts/[postId]/page.tsx`）: 投稿の取得後に3秒表示し続けたら既読化（失敗は画面に出さない）。3秒未満で離れた場合・タブが非表示になった場合はタイマーを破棄し、再表示で数え直す。同じ連絡では1回だけ。`post_read_status` の既読登録は従来どおり
  - ベルの件数の即時更新: 通知の既読化に成功したら `notifications:updated` イベントを発火し、`useUnreadNotificationCount`（`src/app/(main)/layout.tsx`）が受信時に件数を取り直す（60秒ポーリングは残す）
- 既存データの補正（`20261012000001_backfill_post_notification_references.sql`、冪等）: (a) `link = '/posts'` の旧投稿通知を、同じチーム・タイトル一致・投稿から10分以内の投稿と突き合わせて投稿IDを補完（複数一致は更新しない）、(b) 投稿通知のうち `post_read_status` で既読済みのものを既読にする
- 確認: tsc・eslint・`npm run build`。本番で BEGIN…ROLLBACK のお試し実行を行い、旧投稿通知 142 件のうち 140 件が補完され、未読の投稿通知が 98 件 → 54 件になることを確認（変更は取り消し済み）

## [Unreleased] - 2026-10-10 第20弾（出欠の UPDATE ポリシーをリポジトリの定義にそろえる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは 1 回だけ**（APPROVE：Blocker / Critical / Warning すべて 0 件、Info 1 件〔対応不要〕）。DB の変更あり（`20261010000002`、push 前に本番適用）。アプリのコードの変更なし。

### Fixed

- **本番の `event_attendances_update` が `20260403000001` の定義のままだった**（captain が更新できない・在籍中〔`is_active = true`〕の条件がない・WITH CHECK がない）ため、マイグレーション `20261010000002_align_event_attendances_update_policy.sql` で `20260501000002_fix_event_attendances_rls.sql` と同じ定義（USING・WITH CHECK）に作り直した。家族の代理入力の条件（`is_family_guardian`）は UPDATE には入れない（家族の回答済み行は他の保護者が更新できないまま。ADR-0102）。他のポリシー・関数・インデックスは変更なし
  - 変わる点: 在籍中の captain がチーム内の出欠を更新できる。在籍していない監督・副会長・captain・コーチ・チーム管理者は、管理権限ではチームの出欠を更新できない（自分の行・自分の子供の行は今までどおり更新できる）。WITH CHECK により、更新後の行も同じ条件を満たす必要がある
  - アプリの更新処理（`upsertUserAttendance` / `upsertPlayerAttendance`）は自分の行・自分の子供の行だけで、team_id・user_id・player_id を変えないため影響なし
- 確認: 本番に適用後、`pg_policies` の `qual` / `with_check` が `20260501000002` の定義と一致することを、同じ定義の一時ポリシーとの比較（ROLLBACK）で確認。BEGIN…ROLLBACK のお試し実行（役割・在籍状態の変更も取り消し）で、在籍中の captain は同じチームの保護者行・選手行を更新できる（各 1 行）、在籍していないコーチは他人の保護者行・選手行を更新できない（0 行）が自分の行は更新できる、保護者は自分の行・自分の子供の行を更新できる（各 1 行）、家族の回答済み行・代理入力済みの行は 0 行、自分の行の `user_id` を家族に書き換える更新は WITH CHECK で拒否（42501）。vitest（全 188 件）・tsc・eslint・`npm run build`

## [Unreleased] - 2026-10-10 第19弾（家族〔他の保護者〕の出欠代理入力）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは 1 回だけ**（APPROVE_WITH_WARNINGS：Warning 1 件・Info 3 件。Warning と Info 1 件を修正し、再レビューは行っていない）。DB の変更あり（`20261010000001`、push 前に本番適用）。

### Added

- **ご家族の出欠回答**（F-CAL-004、`src/app/(main)/calendar/[eventId]/attendance/page.tsx`、ADR-0102）: 出欠回答の画面の「保護者の出欠回答」の下に「ご家族の出欠回答」を置き、同じ選手に紐づく他の保護者（父・母など）の出欠・コメント・準備手伝い／役割チェックを代わりに入力できるようにした
  - 家族 = 現在のチームで自分と同じ `player_id` を `user_children` で共有している、在籍中（`team_members.is_active = true`）の他のユーザー。取得は `getFamilyGuardians`（`src/lib/supabase/queries/events.ts`。判定は純粋関数 `pickFamilyGuardians`〔`src/lib/utils/family-guardians.ts`〕で、重複なし・表示名順）。取得に失敗しても本人・子供の出欠は回答できるよう、家族なしとして続ける
  - 代理入力は家族本人の保護者行（`user_id` = 家族、`player_id` なし）に保存し、`responded_by` に入力した人を入れる。保存は `insertFamilyAttendance`（INSERT のみ。UNIQUE 違反〔23505〕は `FamilyAttendanceAlreadyAnsweredError`）
  - **家族が回答済み（行がある）なら代理入力はできない**: 出欠・コメント・役割チェックを読み取り専用で表示し「回答済み」バッジを付ける。未回答の家族だけ入力できる。本人は自分の行を今までどおり変更できる（家族に代理入力された行も）
  - 役割チェックは準備・運搬／スコアラー（試合系）・救護係／投球数カウント（公式戦）で、表示と操作の条件は本人分と同じ（「参加」のときだけ操作でき、参加以外は false で保存）。審判役割（球審・塁審）は対象外
  - 送信時に家族が既に回答していた場合は、家族名を入れたメッセージを表示し、画面は移らずに再取得して回答済みの内容を表示する。他のエラーで失敗したときも、登録できた家族分は回答済み（読み取り専用）に切り替える（再送で自分の入力分に「回答済み」と誤って案内しないため）
  - 選手の出欠（後勝ちで上書き）と、締切（廃止済み）は変更なし
  - 出欠ボタンと役割チェックを `StatusButtons` / `RoleCheckboxes` にまとめ、本人・子供・家族の欄で共用した（見た目と動きは変更なし）
- **マイグレーション `20261010000001_family_attendance.sql`**: (1) 保護者行の重複を解消してから `idx_event_attendances_event_user`（`(event_id, user_id) WHERE player_id IS NULL AND user_id IS NOT NULL` の部分 UNIQUE。`20260331000004` と同じ定義）を `IF NOT EXISTS` で作成。(2) 家族判定の関数 `is_family_guardian(target_user_id, target_team_id)`（SECURITY DEFINER・STABLE・`SET search_path = public`。双方とも在籍中で、そのチームの同じ選手を共有し、自分自身でないとき true。EXECUTE は authenticated のみ）。(3) `event_attendances_insert` を `20260501000002` の定義のまま作り直し、「`player_id IS NULL` かつ `responded_by = auth.uid()` かつ `is_family_guardian(user_id, team_id)` かつイベントが同じチーム」を OR で追加。`event_attendances_update` は変更しない（家族の回答済み行は他の保護者が更新できない）
  - **本番の INSERT ポリシーは `20260501000002` と違っていた**（captain なし・`is_active` 条件なし）。今回の作り直しでリポジトリの定義（captain あり・在籍中のみ）にそろう
- テスト: `src/lib/utils/family-guardians.test.ts`（5 件）・`src/lib/supabase/queries/events-family-attendance.test.ts`（3 件。Supabase クライアントをモック）
- 確認: 本番で BEGIN…ROLLBACK のお試し実行（一般の保護者として）: 家族分の INSERT 可、同じ家族の 2 回目は 23505、家族の回答済み行・代理入力した行の UPDATE は 0 行、家族以外・他の選手の行・他チーム・他チームのイベントへの INSERT は 42501、自分の行の INSERT 可。vitest（全 188 件）・tsc・eslint・`npm run build`。実際の画面での表示は確認していない

## [Unreleased] - 2026-10-08 第18弾（参加者リストの選手を回答の種類ごとに並べる）

> `main` 直接コミット。reviewer のレビューは 1 回目で APPROVE（Blocker / Critical / Warning すべて 0 件）。DB の変更なし。

### Changed

- **参加者リストの「部員」カードの並び順**（F-CAL-003、`src/app/(main)/calendar/[eventId]/members/page.tsx` の `buildPlayerList`）: 参加 → 欠席 → 未定 → 未回答 のグループ順にし、各グループの中は学年の降順 → 名前の昇順で並べるようにした（以前は「回答あり（参加・欠席・未定を区別しない）→ 未回答」で、その中を学年 → 名前）。グループは画面の回答バッジと同じ表示ステータス（`toUiStatus`）で決めるため、遅刻（`late`）は「未定」のグループに入る
- 比較関数 `compareAttendancePlayers`（`src/lib/utils/attendance-player-sort.ts`）: 比較に使う項目を `hasResponse: boolean` から `status: AttendancePlayerStatus`（`"attending" | "absent" | "undecided" | "no_response"`）に変更し、ページの表示ステータスの型もこれに合わせた。学年と名前の比較は従来どおり `comparePlayersDefault`（学年の未設定は各グループの末尾）。単体テスト `src/lib/utils/attendance-player-sort.test.ts` を新しい並び順に合わせて更新（7 件）
- 変更なし: 保護者カードの並び順、カード右上の集計、各行の表示（バッジ・薄い表示・コメント）、メンバー画面の並び順
- 確認: vitest（全 180 件）・tsc・eslint・`npm run build`。実際の画面での表示は確認していない

## [Unreleased] - 2026-10-07 第17弾（ランキングの成績の内訳をスマホで横スクロールなしに）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB の変更なし。

### Changed

- **ランキングの「〇〇さんの成績の内訳」をスマホ幅で横スクロールなしに表示**（F-RANK-001、`src/components/features/ranking/ranking-breakdown-card.tsx`）: sm（640px）未満では 1 試合を「試合」列 1 つの 2 行にまとめる。1 行目は試合日（年を省いた `MM/DD`。試合詳細へのリンクはそのまま）と対戦相手、2 行目は種別・大会名を小さく（例:「大会・ノーブルホームカップ」）。数値の列は右にそろえ、2 行分の高さの縦中央に置く。対戦相手・大会名は空白のない長い英字でも折り返し（`overflow-wrap:anywhere`）、数値の列と見出しは折り返さない
  - 合計行もスマホ幅では 1 列（「合計 打率 0.462」）＋数値の列にして収める（`colSpan` は画面幅で変えられないため、スマホ用と広い画面用の見出しセルを分けた）
  - 数値の列が 3 つ以上（OPS: 打数・安打・二塁打・三塁打・本塁打・四球）のときは、スマホ幅だけ見出しを「二」「三」「本」「四」に短くする（`abbr` の title に元の見出し）。2 文字の見出し（打数・安打・打点・盗塁）はそのまま
  - 640px 以上は従来の表（試合日・種別・対戦相手を別の列）のまま。体力の指標（遠投・ソフトボール投げ・50m走）は以前から内訳を出さない
- 確認: 本番のテスト用チームに大会名・対戦相手の長い試合 4 件と成績（テスト選手01・02）を追加し、Playwright で全指標の内訳を幅 320px・390px で開き、表の領域・表とも `scrollWidth` が `clientWidth` を超えないこと・ページの横スクロールがないことを確認した。幅 1024px（サイドバーあり）の OPS は従来の表のままのため、長い名前の試合があると表の幅（約 780px）がページを広げる（変更前から。今回は対象外）

## [Unreleased] - 2026-10-07 第16弾（参加者リストのアイコンがつぶれる問題）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB の変更なし。

### Fixed

- **参加者リストで長いコメントがある行のアイコンが細くつぶれる問題**（`src/app/(main)/calendar/[eventId]/members/page.tsx` の `PlayerRow` / `ParentRow`）: アイコン（選手の写真・頭文字、保護者の頭文字）を `h-8 w-8 shrink-0` にして、コメントの長さにかかわらずほかの行と同じ 32px の正円で表示する。行と左側を `items-start` にし、コメントが複数行でもアイコンが行の上端（名前の高さ）にそろうようにした（左側は `min-w-0 flex-1`）。コメントは今までどおり折り返して全文を表示し、回答バッジは縮まず折り返さない
- 確認: 本番のテスト用チームのテスト用イベントで、写真のある選手（01）・写真のない選手（19）・保護者に 3 行以上の長いコメントを入れ、Playwright で幅 320px・390px の全行のアイコンが 32×32px・上端が名前とそろうこと・バッジが 1 行・横スクロールなしを確認した

## [Unreleased] - 2026-10-07 第15弾（連絡のカテゴリ「アプリ」）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。**DB の変更なし（マイグレーションなし・RLS 変更なし）**。`posts.category` は text で CHECK 制約がない（本番で確認）ため `'app'` はそのまま保存できる。ADR-0101。

### Added

- **カテゴリ「アプリ」**（F-COM-001、新規 `src/lib/utils/post-category.ts`、`src/types/index.ts` の `PostCategory`）: 値 `'app'`。新規投稿（`src/app/(main)/posts/create/page.tsx`）・編集（`src/app/(main)/posts/[postId]/edit/page.tsx`）のカテゴリの選択肢で「その他」の右に置く。選べるのはチーム管理者（`team_members.is_admin`）だけで、それ以外の人には出さない（編集中の投稿がすでに「アプリ」のときは、投稿者本人・監督が編集しても今のカテゴリを保てるよう出す）。カテゴリのラベル・色の定義（連絡一覧・ホーム）は `POST_CATEGORIES` に一本化した。連絡一覧にカテゴリでの絞り込みはない（以前から）
- **アプリからの連絡としての表示**: 「アプリ」の連絡は、投稿者の名前とアイコンの代わりに「アプリ」とアプリのロゴ（`/icons/icon-192x192.png`）を表示する
  - 連絡一覧（`src/app/(main)/posts/page.tsx`）: 投稿者名 →「アプリ」
  - 連絡の詳細（`src/app/(main)/posts/[postId]/page.tsx`）: 投稿者の行のイニシャルのアイコン → アプリのロゴ、名前 →「アプリ」。「LINEで共有」の本文の「投稿者：」も「アプリ」
  - ホームの「最新の連絡」（`src/app/(main)/home/page.tsx`）: 投稿者名 →「アプリ」、行頭の封筒のアイコン → アプリのロゴ
  - 投稿時の通知: LINE グループ通知（`/api/notifications/line` に渡す `meta.author_name`）を「アプリ」に。投稿後の LINE 共有の本文の「投稿者：」も「アプリ」、編集後の「更新者：」も「アプリ」。アプリ内通知（題名「新しい投稿: …」）と Web Push（「📝 新しい連絡」・本文は題名）はもともと投稿者名を含まない
  - 取得（`src/lib/supabase/queries/posts.ts` の `getPosts` / `getLatestPosts` / `getPost`）: アプリからの連絡は投稿者の表示名を引かず `users = null` にする（画面に個人名が出る余地をなくす）
- `posts.author_id` には実際に投稿した人をこれまでどおり保存する（記録用。画面には出さない）。編集・削除の権限（投稿者本人・監督・チーム管理者、`canManagePostRole` と RLS）、コメント・いいね・既読は変更なし（コメントはコメントした人の名前で表示）
- 単体テスト `src/lib/utils/post-category.test.ts`
- 確認: 本番のテスト用チームで、テスト監督（チーム管理者）が「アプリ」で投稿し、Playwright で一覧・詳細・ホーム・LINE 共有の本文・通知 API への送信内容（ローカル）と、アプリ内通知の画面（本番デプロイ後）で「アプリ」と表示され個人名が出ないこと、いいね・コメントができること、コーチ（チーム管理者ではない）にはカテゴリ「アプリ」が出ないことを確認した。`author_id` は実際の投稿者（テスト監督）のまま

## [Unreleased] - 2026-10-07 第14弾（参加者リストのコメントを読みやすくする）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB の変更なし。

### Changed

- **参加者リストのコメントの文字色**（F-CAL-003、`src/app/(main)/calendar/[eventId]/members/page.tsx`）: 欠席・未定・未回答の行は行全体に `opacity-50` がかかっていたため、名前の下のコメントも薄く読みにくかった。選手（部員）のカード・保護者のカードの両方で、薄くする対象をアバター（保護者はイニシャルのアイコン）・名前の行（学年・背番号、続柄・役割のバッジ）・回答バッジに個別にかけ直し、コメントは回答内容にかかわらず本文と同じ濃い色（`text-foreground`、#171717）にした。名前・アバター・回答バッジの薄い表示は以前と同じ。アプリはライトモード固定（`globals.css`。端末がダークモードでも白背景）のため、ダークモードでも同じ色で読める
- **回答バッジを折り返さない**（同ファイルの `StatusBadge`）: 長いコメントで行が狭くなると「参加」が2行に折り返していたため、バッジを縮めない（`shrink-0 whitespace-nowrap`）ようにした
- 確認: 本番のテスト用チームのテスト用イベントで、参加・欠席・未定の選手・保護者の行にコメントを入れ、Playwright でライト・ダークの両方の配色設定について、コメントの実効の不透明度が 1・色が #171717、名前・アバター・回答バッジの不透明度が参加 1／それ以外 0.5 であることを確認した

## [Unreleased] - 2026-10-07 第13弾（出欠のコメントを保護者と選手で分ける）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。**DB の変更なし（マイグレーションなし・RLS 変更なし）**。ADR-0100。

### Changed

- **出欠回答の画面**（F-CAL-003、`src/app/(main)/calendar/[eventId]/attendance/page.tsx`）: コメント欄が1つだけで、保護者自身の行（`player_id` なし）の `note` にだけ保存していた（選手の行の `note` は常に空。子供が2人以上でもコメントは保護者の行に1つ）。保護者自身のコメント欄（保護者自身の行の `note`）と、子供ごとのコメント欄（その選手の行の `note`）に分けた。変更画面では保存済みのコメントを各欄に入れた状態で開く（子供の欄は、別の保護者が入力したコメントも復元する。選手の行は保護者間で共有のため）
- **コメントを消せるように**（新規 `src/lib/utils/attendance-note.ts` の `toAttendanceNote`、`src/lib/supabase/queries/events.ts` の `upsertUserAttendance` / `upsertPlayerAttendance`）: 以前は空のコメントを `undefined`（更新しない）で送っていたため、コメントを消して登録しても前のコメントが残っていた。前後の空白を除いて空なら `null` で保存する。単体テスト `src/lib/utils/attendance-note.test.ts`
- **参加者リスト**（`src/app/(main)/calendar/[eventId]/members/page.tsx`）: 保護者のカードは保護者のコメント（今までどおり）、選手のカードは選手のコメントを、同じ形で名前の下に表示する（選手のカードは以前から選手の行の `note` を表示する作りだったが、保存されることがなかった）。ほかにコメントを表示している画面はない（イベント詳細の出欠集計は人数のみ）
- 既存のコメント（本番では保護者自身の行に 36 件、選手の行には 0 件）は移動・削除せず、保護者のコメントのまま表示する。選手のコメントの閲覧範囲は出欠の行と同じ（`event_attendances` の既存の RLS）
- 確認: 本番のテスト用チームに保護者のテストユーザー（ybapp-test-parent@example.com、子供はテスト選手03・14）を作り、Playwright で保護者・子供2人のコメントの登録・変更・消去と、参加者リストでの表示の分かれ方、変更画面の初期値を確認した

## [Unreleased] - 2026-10-07 第12弾（一覧の選手写真の表示速度の回復）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。**DB の変更なし（マイグレーションなし・RLS 変更なし）**。avatars バケットは private のまま、署名URLで在籍メンバーだけが見られる方式は変えない。ADR-0099。

### Fixed（1. メンバー画面・参加者リストの選手の写真が遅い）

- **原因**: 第10弾（08cbbd1、ADR-0095）で一覧の写真を「サムネイルを next/image を通さずに表示し、なければ元の写真」にしたが、既存の写真にはサムネイルがまだない（`scripts/generate-avatar-thumbnails.mjs` は本番で未実行）。サムネイルのない写真は元の写真（亀山クラブで 1 枚 14〜323KB、18 枚で約 2.5MB）を縮小せずにそのまま読み込んでいた（以前は Vercel の画像最適化で 1 枚約 1KB）。ないサムネイルを読み込んで失敗させる動きはなかった（createSignedUrls がファイルのないパスをエラーで返すため、最初から元の写真を使っていた）。第11弾の先読みの停止・所属チームの共有は、写真の読み込み開始を遅らせていない（署名URLの作成開始は早くなっている）
- **サムネイルがない写真は画像最適化で表示**（`src/components/features/AvatarThumbnail.tsx`）: サムネイルがあればそのまま img で表示し、ない・読み込めないときは元の写真を `next/image`（画像最適化で表示サイズに縮小）で表示する（第10弾より前と同じ経路）。サムネイルの作成スクリプトの実行前でも実行後でも遅くならない
- **署名URLの作成を画面全体で1回に**（新規 `src/lib/supabase/signed-url-batch.ts` の `createBatchedImageUrlsResolver`、`src/hooks/useSignedImageUrl.ts`）: 同じ描画で発生した署名URLの解決要求を次のタスクまで集め、1回の `createSignedUrls` にまとめる。参加者リストは `PlayerAvatar` が行ごとに解決していたため選手の人数分（18件）の問い合わせになっていた → 1件。フックの使い方は変えていない。単体テスト `src/lib/supabase/signed-url-batch.test.ts`
- **最初に見える範囲の写真は遅延読み込みにしない**（`src/lib/utils/avatar-thumbnail.ts` の `AVATAR_EAGER_COUNT`〔12〕、`AvatarThumbnail` / `PlayerAvatar` の `eager`、`src/app/(main)/members/page.tsx`、`src/app/(main)/calendar/[eventId]/members/page.tsx`）: 一覧の先頭 12 人は `loading="eager"`、それ以降は `loading="lazy"`

### 測定結果（ローカルの next start・本番 DB のテスト用チーム。選手 20 人中 18 人に写真〔亀山クラブと同じサイズ分布の 800px の JPEG〕。390×844・DPR 3、キャッシュなし、3回の中央値。秒）

| 状態 | メンバー：最初の範囲 / 全員（Slow 4G） | 参加者リスト：最初の範囲 / 全員（Slow 4G） | 署名URLの問い合わせ（メンバー / 参加者） | 画像の合計 |
|---|---|---|---|---|
| (a) 08cbbd1 より前 | 4.02 / 4.30 | 4.48 / 4.77 | 1 / 18 | 31KB / 20KB（画像最適化） |
| (b) 修正前・サムネイルなし | 10.72 / 14.66 | 13.34 / 15.43 | 1 / 18 | 2,486KB（元の写真） |
| (c) 修正前・サムネイルあり | 2.82 / 3.01 | 3.57 / 3.68 | 1 / 18 | 111KB（サムネイル） |
| 修正後・サムネイルなし | 3.37 / 3.37 | 3.48 / 3.78 | 1 / 1 | 31KB / 20KB（画像最適化） |
| 修正後・サムネイルあり | 2.85 / 3.07 | 3.74 / 3.80 | 1 / 1 | 111KB（サムネイル） |

- 画像の取得の失敗はどの状態も 0 件。本番での修正後の測定は作業報告に記載

### Changed（2. 参加者リストの選手の並び順）

- **参加者リストの「部員」カード**（F-CAL-003、`src/app/(main)/calendar/[eventId]/members/page.tsx`）: 回答あり（参加・欠席・未定のいずれか）の選手を先、未回答の選手を後にし、その中を学年の降順 → 名前の昇順で並べるようにした（以前は回答の有無によらず学年 → 名前）。回答ありの中では参加・欠席・未定の種類では並べ替えない
- 比較関数 `compareAttendancePlayers`（新規 `src/lib/utils/attendance-player-sort.ts`）。学年と名前の比較は `src/lib/utils/player-sort.ts` の `comparePlayersDefault` をそのまま使う。メンバー画面の並び順は変更なし。単体テスト `src/lib/utils/attendance-player-sort.test.ts`

## [Unreleased] - 2026-10-06 第11弾（アプリ全体の表示速度の改善）

> `main` 直接コミット（1〜5 は別コミット）。**ユーザーの指示により reviewer のレビューは行っていない**。**DB の変更なし（マイグレーションなし・RLS 変更なし）**。画面の見た目・権限・動作は変えず、速さだけを変える。測定は Playwright（390×844・DPR 3、Slow 4G 相当〔RTT 150ms・下り 1.6Mbps〕と制限なし、キャッシュなし、3回の中央値。本番・テスト用チーム）。

### Changed（1. 認証の確認〔getUser〕の回数を減らす）

- **ログイン中のユーザー ID の共有**（新規 `src/lib/supabase/auth-user-store.ts`・`src/hooks/useAuthUser.ts`）: 通信しない `getSession()` で1回だけ取得し、`onAuthStateChange` でログアウト・別ユーザーでのログインに追従するストア。画面内のどこで使っても認証の確認は1回。**表示・絞り込み用で、権限の判断には使わない**（権限はサーバー側の RLS・API の `getUser()` のまま。ADR-0096）
- **レイアウト**（`src/app/(main)/layout.tsx`）: 画面上部の名前表示（`useCurrentUserDisplay`）・連絡の未読数（`useUnreadPostCount`）・通知の未読数（`useUnreadNotificationCount`）が、それぞれ `supabase.auth.getUser()` を呼んでいたのをやめ、共有のユーザー ID を使うようにした。`getUser()` は認証のロックを握ったまま Supabase Auth へ通信し、その間ほかのクエリが全部待たされていた（1画面あたり4〜5回、Slow 4G で約0.75秒）。表示名・未読数はユーザー（・チーム）とペアで持ち、ユーザーが変わったら前の値を出さない
- 単体テスト `src/lib/supabase/auth-user-store.test.ts`

### Changed（2. LINE ログイン用ライブラリをログアウトの操作のときだけ読み込む）

- **レイアウト・メニューのログアウト**（`src/app/(main)/layout.tsx` の `SidebarLogoutButton`、`src/app/(main)/menu/page.tsx`）: `@/lib/line/liff` の `logout` を静的に import していたため、LINE ログイン用ライブラリ（`@line/liff`、gzip 約29KB）が全画面の最初の JavaScript に入っていた。ログアウトのボタンを押したときに `import("@/lib/line/liff")` で読み込むようにした（ログアウトの処理・遷移先は同じ）。メニューは下部タブからプリフェッチされるため、メニューも同じにした
- ログイン画面・承認待ち画面・マイページ（LINE 連携）は最初から必要なため今のまま

### Changed（3. 所属チームの確認〔useCurrentTeam〕を共有する）

- **所属チームのストア**（新規 `src/lib/supabase/current-team-store.ts`〔仕組み〕・`src/lib/supabase/current-team.ts`〔アプリで1つのストアと `refreshCurrentTeam`〕、`src/hooks/useCurrentTeam.ts` はストアを読むだけに）: 以前は `useCurrentTeam` を使う部品ごとに `getSession` + `team_members` を問い合わせていた（1画面で7回）。さらにレイアウトの確認が終わってから mount するページが、もう一度問い合わせる順番待ちがあった。1回の取得結果を全部品で共有し、取得済みならページは mount した時点で使える（読み込み中にならない）。使う側（64ファイル）の書き方・戻り値は同じ
  - 鮮度: 画面の移動などで部品が mount したとき、前回の取得から2秒以上たっていれば裏で1回だけ取り直す（以前のページを開くたびの取得と同じ鮮度。表示は止めない）。取り直した結果が同じなら `teams` / `currentTeam` / `currentMembership` の参照を変えない（`currentTeam` を依存に持つページの読み込みが二重に走らない）
  - チーム設定・権限の変更のあと: `updateTeam`・`updateRequireApproval`・`updateTeamRankingConfig`（`queries/teams.ts`）、`updateMemberRole`・`updateMemberAdminManual`・`deactivateMember`（`queries/members.ts`）、チーム設定画面のロゴ・バナー・公開ページの設定の保存で `refreshCurrentTeam()` を呼び、ヘッダーなどにすぐ反映する（取得中に呼ばれたら、終わったあとにもう一度取る）
  - ログアウト・別ユーザーでのログイン: `onAuthStateChange` でユーザーが変わったら、前のユーザーのチーム・権限を消して取り直す（取得中の古い結果も捨てる）
  - セッション未確立・所属なし（チーム作成直後）・通信エラー時の再試行は以前と同じ。`refetch` は表示を読み込み中に戻さず裏で取り直す（呼び出し箇所なし）
- **表示名の取得を1回に**（`src/app/(main)/layout.tsx`）: 画面上部の名前表示（`TeamBrandingHeader`）とサイドバーがそれぞれ `users?select=display_name` を問い合わせていたのを、レイアウトで1回取得してヘッダーに渡すようにした
- 単体テスト `src/lib/supabase/current-team-store.test.ts`（1回だけの取得、あとから mount した部品、裏での取り直しと参照の維持、refresh、チームの切り替え〔保存してあるチームの変更〕、別ユーザーでのログイン・ログアウト、再試行）

### Changed（4. 下部タブ・選手カードの自動の先読み〔プリフェッチ〕をやめる）

- **タップを始めたときだけ先読みするリンク**（新規 `src/components/ui/intent-prefetch-link.tsx` の `IntentPrefetchLink`）: `prefetch={false}` の `next/link` に、`onTouchStart`・`onMouseEnter` で `router.prefetch(href)` を呼ぶ処理を足したもの（`prefetch={false}` の `next/link` はマウスを乗せたときの先読みもしないため）
- **下部タブ**（`src/app/(main)/layout.tsx`。ホーム・カレンダー・連絡・メンバー・メニュー）と**メンバー画面の選手カード**（`src/app/(main)/members/page.tsx`）を `IntentPrefetchLink` にした。以前は画面に入ったリンクを全部先読みし（下部タブ5画面分の画面データと JavaScript 約90KB、選手カードは人数分）、Slow 4G では本来の通信と帯域を奪い合っていた。タップ・クリックでの移動先・見た目は同じ
- ヘッダーの通知ベル・PC 用サイドバー（スマホでは非表示のため先読みされない）・保護者・スタッフのカードは今のまま

### Changed（5. メンバー画面の問い合わせを1段階にまとめる）

- **保護者・スタッフの表示名の結合**（`src/lib/supabase/queries/members.ts` の `getActiveMembers`、`src/app/(main)/members/page.tsx`）: 「選手・在籍メンバー」→「メンバーの users（表示名・アイコン）」の2段階だった問い合わせを、`team_members` の問い合わせに `users(id, display_name, avatar_url)` を結合して1段階にした（戻り値の型 `ActiveMemberRow`）。users の行は users の RLS で見える範囲だけ結合され、見えない行は `null`（「名前未設定」表示。以前の分割取得と同じ結果であることを本番のテスト用チームで監督・コーチの両方で確認）。ADR-0006（分割クエリパターン）の例外として ADR-0098 に記録
- 選手の写真の署名付きURLは、一覧の表示後に `useAvatarImageUrls` で別に解決する（一覧の文字の表示を待たせない。変更なし）

### 測定結果（本番・4画面の表示完了〔読み込み中の表示が消えるまで〕の中央値）

| 時点 | メンバー（Slow 4G / 制限なし） | ホーム | 試合一覧 | カレンダー |
|---|---|---|---|---|
| 変更前（08cbbd1） | 4.02 / 0.80 秒 | 4.13 / 0.80 | 3.81 / 0.81 | 4.28 / 0.89 |
| 1. getUser の削減 | 3.53 / 0.76 | 3.72 / 0.77 | 3.28 / 0.62 | 3.76 / 0.78 |
| 2. LIFF の遅延読み込み | 3.37 / 0.79 | 3.65 / 0.91 | 3.17 / 0.65 | 3.62 / 0.80 |
| 3. useCurrentTeam の共有 | 2.53 / 0.53 | 2.74 / 0.54 | 2.04 / 0.40 | 2.73 / 0.55 |
| 4. 先読みの停止 | 2.29 / 0.51 | 2.62 / 0.57 | 2.02 / 0.42 | 2.57 / 0.74 |

- 1画面あたりの認証の確認（`/auth/v1/user`）: 4〜5回 → 0〜1回（残りはホーム・カレンダーのページ自身の `getUser()`）。`team_members`（所属チーム）の問い合わせ: 7回 → 1回。メンバー画面の REST の問い合わせ: 15件 → 8件（3 の時点）
- 5 の測定結果は報告に記載

## [Unreleased] - 2026-10-06 第10弾（選手写真のサムネイル自動作成・一覧での遅延読み込み・キャッシュ延長）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。**DB の変更なし（マイグレーションなし・列の追加なし・RLS 変更なし）**。ADR-0095。

### Added

- **アップロード時のサムネイル自動作成**（`src/lib/supabase/storage.ts` の `uploadAvatarThumbnail`、新規 `src/lib/utils/avatar-thumbnail.ts`）: avatars バケットへの写真のアップロード（`uploadPlayerPhoto` = 選手詳細・マイページ・招待フローの選手写真、`uploadPlayerCardImage` = マイ選手カードの写真）で、元の写真はこれまでどおり保存し、それとは別に一覧用のサムネイルをブラウザで作って保存する
  - 長い辺 320px（320px 以下は縮小しない）、WebP 品質 0.8。WebP を書き出せないブラウザ（iOS Safari など。`toBlob` が PNG を返す）は JPEG 品質 0.8（Content-Type は image/jpeg）
  - ファイル名は元のファイル名（拡張子込み）+ `-thumb.webp`（例: `{teamId}/{playerId}.jpg-thumb.webp`）。拡張子の前に付けないのは、avatars の Storage RLS の「承認待ちの保護者が自分の子のパスに書き込める」枝が、2階層目の最初の `.` より前を playerId として判定しているため
  - DB の URL を書き換える前にサムネイルを保存する（同じパスへの上書き）。作成・保存に失敗しても元の写真の登録は成功させ、差し替え前のサムネイルが残って表示されないよう削除を試みる
  - 新しく保存する元の写真とサムネイルの Cache-Control を `max-age=31536000`（1年）にした（従来は既定の 3600）
- **既存写真のサムネイル作成スクリプト**（新規 `scripts/generate-avatar-thumbnails.mjs`）: avatars バケットの既存の写真すべてについて、同じ規則のサムネイル（sharp で縮小。EXIF の向きを反映、メタデータなし）を追加する。元の写真・DB は変更しない。既にサムネイルがある写真は飛ばす（`--force` で作り直し）。`--dry-run`・`--team <teamId>` あり。service_role キーが必要（anon ロールのキーを渡すと止まる）。動作確認用に、1チーム分をそのチームの在籍メンバーとしてログインして実行することもできる
- 単体テスト `src/lib/utils/avatar-thumbnail.test.ts`（サムネイルのパス・URL の決め方、縮小サイズ、WebP → JPEG の書き出しの切り替え）

### Changed

- **一覧ではサムネイルを表示**（新規 `src/hooks/useAvatarImageUrls.ts`・`src/components/features/AvatarThumbnail.tsx`）: 元の写真とサムネイルを同じ一括署名で解決し、サムネイルを `<img loading="lazy" decoding="async" width height>` でそのまま表示する（next/image の最適化を通さない。署名URLが毎回変わるため Vercel の画像最適化が毎回キャッシュミスになり、元の写真〔数MBのこともある〕を取得し直していた）。サムネイルがない（署名できない）・読み込めない（`onError`）ときは元の写真に切り替える
  - サムネイルにした画面: メンバー画面の選手カード、`PlayerAvatar` を使う一覧・小さい表示（イベントの参加者リスト、ランキング、ベストプレー、表彰、マイページのお子さま一覧、成長記録・振り返りの見出し）、キッズのチームメンバー図鑑（`PlayerCard` の compact 表示）
  - 元の写真のまま: 選手詳細ページの写真（`PlayerAvatar` の `original`）・写真の変更欄と拡大表示（`PlayerPhotoUpload`）、選手カード（`PlayerCard` の通常表示、マイ選手カード）
- ホーム・試合のスタメンには選手写真の表示がないため変更なし

### 測定（メンバー画面・テスト用チームの12人に 4000×3000px・約2.7MB の JPEG。Playwright、390×844・DPR 3、Slow 4G 相当〔RTT 150ms・下り 1.6Mbps〕、キャッシュなし）

- 変更前（本番）: 写真12枚はすべて `/_next/image` 経由（毎回 `x-vercel-cache: MISS`）。画像の要求から表示まで 0.4〜1.1 秒、ブラウザが受け取る画像は合計約 10KB。メンバー画面を開いてから全員の写真が出るまで中央値 5.0 秒
- 変更後（ローカルの本番ビルド・本番 Supabase）: サムネイル12枚を Supabase から直接取得。要求から表示まで約 0.27 秒、画像は合計約 31KB、全員の写真が出るまで中央値 4.3 秒

## [Unreleased] - 2026-10-06 第9弾（ライブ入力の守備位置の変更を最大5人まで・守備成績をプレー時点の守備位置で集計・守備位置の番号表示）

> `main` 直接コミット（1〜3 は別コミット）。**ユーザーの指示により reviewer のレビューは行っていない**。**DB の変更なし（マイグレーションなし・RLS 変更なし）**。複数人の守備位置の変更は既存の `game_substitutions` の列だけで保存する。ADR-0093。

### Changed（1. 守備位置の変更を最大5人まで同時に登録）

- **守備位置の変更（旧「ポジション交換」）**（F-SCR-004、`src/app/(main)/games/[gameId]/live/page.tsx` の `SubstitutionModal`）: 出場中の選手どうしの守備位置の変更を、「選手（出場中）」と「新しい守備位置」の行で最大5人分まとめて登録できるようにした（3人以上のローテーション、2組の交換の同時登録など）。行は2行から始まり「＋ 行を追加」で5行まで増やせる。6行目を追加しようとすると「一度に変更できるのは5人までです」と案内する
  - 確定前のチェック（`validatePositionChanges`、`src/lib/scorebook/position-change.ts`）: 未選択・出場中でない選手・同じ選手を2回・今と同じ守備位置・新しい守備位置の重複・変更しない選手の守備位置と重なる・動いた選手の元の守備位置が空く・6人以上。エラーは「2行目: 1行目と同じ選手（○○）です」のように行番号付きで、その行の下に出す（選び終えた行は入力中から、未選択の行は「変更を登録」を押した後に表示）
  - 保存: 1人1行で `game_substitutions` に保存する（`sub_type = 'position_swap'`、`player_out_id = player_in_id = 動く選手`、`new_position = 新しい守備位置`）。1回の操作の行は1つの INSERT 文（`saveSubstitutionGroup`）で保存するため、全行が保存されるか1行も保存されないかのどちらかで、`created_at`（`now()` = トランザクション開始時刻）が同じになる。`created_at` が同じ連続した行を1つの交代として扱う（`groupSubstitutions`）
  - 投手交代で出場中の選手を投手にする操作も、同じ形（2人分の守備位置の変更）で保存するようにした
  - エンジン（`src/lib/scorebook/game-engine.ts` の `recordSubstitution`）: 新形式の行はその選手の守備位置を `new_position` にし、投手（P）になった選手を現在の投手にする（投球数はその投手の分から数え直す）。**旧形式（2026-10-06 以前の2人の交換、`player_out_id ≠ player_in_id`）は今までどおり2人の守備位置を交換する**ので、過去の試合の表示・集計は変わらない
- **入力取消で選手交代も取り消せるように**（`live/page.tsx`）: 「入力取消」は、直前のプレーと直前の選手交代のうち記録時刻が新しい方を取り消す。選手交代は1回の操作の行（複数人の守備位置の変更なら全員分）を1つの DELETE 文（`deleteSubstitutions`。削除できた件数が合わなければエラー）でまとめて削除し、スタメンに残りの交代記録を適用し直して打順表・守備位置・現在の投手・投球数を戻す（`replaySubstitutions`）。控えとの交代を取り消した場合、入っていた控え選手は控えの候補に戻る
- **再開時の復元**（`rebuildStateFromPlays`）: 最後のプレーより後に記録した交代（守備位置の変更・投手交代）があれば、交代を適用した後の投手を現在の投手にする（以前は最後のプレーの投手のままだった）。再開時の控えの候補から、既に交代で入った選手を外す
- `saveSubstitution`（1行の INSERT）は `saveSubstitutionGroup` に置き換えて削除。`getSubstitutions` は `created_at` → `id` の順に並べる

### Changed（2. 守備成績をプレー時点の守備位置で付ける）

- **プレー時点の守備位置**（F-SCR-004、新規 `src/lib/scorebook/fielding-timeline.ts`）: `resolveFieldersByPlay(スタメン, 交代記録, プレー記録)` で、プレーごとに「守備番号 → そのプレーの時点でその守備位置にいた選手」を求める。スタメンの守備位置に、そのプレーより前に記録した交代（控えとの交代・守備位置の変更〔新旧どちらの形式も〕・投手交代）を `recordSubstitution` で順に適用する。前後は記録時刻（`created_at`）で比べ、どちらかに時刻がなければイニング・表裏で比べる（同じ半イニングの交代はプレーより前とみなす）
- **守備成績の集計**（`src/lib/scorebook/stats-calculator.ts`）: `calculateFieldingStats` / `aggregateAllStats` が `fieldersByPlay` を受け取り、守備経過（"6-3"・"8"・"4-3E"・牽制死の "1-3"・牽制悪送球の "1E-3" など）の数字を、試合の最後の守備位置ではなくプレー時点の守備位置の選手に割り当てる。渡さない場合は従来どおり打順表の守備位置で割り当てる。ライブ入力の試合終了時の成績確定（`live/page.tsx` の `handleGameEnd`）で使う
- **三振の刺殺**: ライブ入力は相手の打席の三振に守備経過 "2" を保存しているため、捕手の刺殺もプレー時点の捕手に付く。守備経過のない三振（空振り・見逃し）の行も、プレー時点の捕手（守備番号 2）の刺殺として数えるようにした（振り逃げは打者が出塁するため対象外）
- 試合終了時に確定する `player_game_stats` の値が変わるだけで、既に確定済みの試合の成績は再計算しない

### Changed（3. 守備位置の表示に番号を付ける）

- **守備位置の定数**（`src/lib/constants/baseball.ts`）: `POSITIONS` に漢字の守備位置名 `name`（投手・捕手…）と守備番号 `number`（1〜9、DH は null）を追加し、番号付きの表示を `formatPositionLabel`（"1 投手"・"8 中堅"、DH は "DH"）と `formatPositionShort`（"1投"・"8中"）に集約した。`FIELDING_NUMBERS` も `POSITIONS` から作る（値は変わらない）。画面ごとの対応表（スコアブック解析画面のローカルの `POSITION_SHORT_MAP`、ライブ入力の守備経過ボタンの一覧）はこの定数から作るか削除した
- **番号付きにした画面**: ライブ入力（現在の打者、選手交代の選手の候補・守備位置の変更の「新しい守備位置」・変更内容の確認・エラーメッセージ）、試合登録・試合編集のスタメン・控えの守備位置の選択肢と守備位置の重複エラー（`useLineupEditor`）、試合詳細のスタメン（番号のバッジ＋守備位置名）と控え・途中出場、スコアシート（`ScoresheetGrid`）、スコアブック解析の結果の表
- **守備位置の変遷の表示**（新規 `buildPositionHistory` / `formatPositionHistory`、`src/lib/scorebook/fielding-timeline.ts`）: スタメンに交代記録を適用し、1回の操作ごとに守備位置が変わった選手・途中出場した選手の守備位置をイニング付きで求める（新旧どちらの形式の守備位置の変更も、控えとの交代も反映）
  - スコアシート: 選手名の下の守備位置を「1投→8中(4回)」のように表示（変遷がなければ「1投」）
  - 試合詳細: スタメンの守備位置の下に「→ 8 中堅（4回）」、控え・途中出場の選手に「出場: 8 中堅（5回）」
  - 公開の試合結果ページ: 個人成績を表示する設定のときだけ、サーバー側（`getPublicGameData`）で交代記録から変遷を求めて出場登録の行に `position_history` として返し、スコアシートに表示する（交代記録そのものは返さない。`game_substitutions` の取得列に `new_position` を追加）
- 選手の登録ポジション（マイページ・選手詳細・メンバー一覧など。試合の守備位置とは別の語彙）は変更していない

### 確認

- 単体テスト追加: `src/lib/scorebook/position-change.test.ts`（検証・適用・取り消し・旧形式・再開時の投手）、`src/lib/scorebook/fielding-timeline.test.ts`（プレー時点の守備位置・守備成績の割り当て・守備位置の変遷）、`src/lib/constants/baseball.test.ts`（番号付きの表示）
- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test` 通過
- 本番 Supabase のテスト用チーム「テスト用チーム（開発）」（`7e570000-0000-4000-8000-000000000001`。亀山クラブとは別チームで、亀山クラブの監督からは RLS で0行）の試合 `b959b90a-a9f4-47dd-a4d7-57e4d9c23343` で、ローカルのビルド（`next start`）からライブ入力を操作して確認: 2人の交換・3人・4人・5人のローテーション・2組の同時交換、エラーになる入力（同じ選手・守備位置の重複・空き・今と同じ守備位置・6人目）、5人の変更の取り消し、入れ替えの前後の守備のプレー（"6-3"・"8"・三振・"4-3E"・牽制死 "1-3"）、同じ回の控えとの守備交代。試合終了後の `player_game_stats` の刺殺・補殺・失策がプレー時点の守備位置の選手に付いていることと、スコアシート・試合詳細の番号付きの表示・守備位置の変遷を確認した




---

## [Unreleased] - 2026-10-06 第8弾（選手カードの課題の数を在籍中のメンバー全員に表示）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 関数の追加あり（マイグレーション `20261006000003_open_player_task_counts.sql`。**作成済み・本番未適用。ユーザーが本番に適用する**）。適用前に push しても、関数がないためメンバー画面の課題の数のバッジが出ないだけで、画面の他の部分は普通に表示される。`player_tasks` のテーブル・RLS は変更なし。ADR-0092（ADR-0091 の決定1・3 を置き換え）。

### Changed

- **選手カードの課題の件数を全員に表示**（F-STAT-006、`src/app/(main)/members/page.tsx`）: 第7弾では監督・コーチ・サイト管理者にだけ出していた「課題 N」のバッジを、役割に関係なく在籍中のメンバー全員（会長・副会長・部長・会計・広報・保護者など）に表示するようにした。`canManagePlayerTasksRole` / `useSiteAdmin` による出し分けと、それに使っていた import・変数を削除
- **件数の取得方法**（`src/lib/supabase/queries/player-tasks.ts` の `getOpenTaskCountsByTeam`）: `player_tasks` を直接読んで数える方法から、件数だけを返す DB 関数 `get_open_player_task_counts` を `supabase.rpc` で呼ぶ方法に変えた
  - 戻り値は `src/lib/utils/player-task-status.ts` の `toOpenTaskCountMap`（型ガード `isOpenPlayerTaskCountRow`）で検証して「選手 ID → 件数」の Map にする。関数の結果に出てこない選手は「課題 0」
  - 関数の呼び出しに失敗したとき（関数が未作成の PGRST202 など）や戻り値の形が違うときは、全員「課題 0」ではなくバッジ自体を出さない（0 行が返った場合とは区別する）
  - 「取り組み中」（`cleared_at IS NULL`）の判定は関数側で行う。`isOpenPlayerTask` は課題画面のタブ分けで引き続き使う
  - 使われなくなった `countOpenTasksByPlayer` と `PlayerTaskCountRow` を削除し、単体テスト（`src/lib/utils/player-task-status.test.ts`）を `toOpenTaskCountMap` 用に入れ替えた

### Added

- **DB 関数**（`supabase/migrations/20261006000003_open_player_task_counts.sql`）: `public.get_open_player_task_counts(p_team_id uuid) RETURNS TABLE (player_id uuid, open_count integer)`。`SECURITY DEFINER`・`STABLE`・`SET search_path = public`。取り組み中の課題を選手ごとに数え、呼び出した人がそのチームの在籍中メンバーでなければ 0 行を返す。`EXECUTE` は `authenticated` のみ

### 変更していないもの

- `player_tasks` / `player_task_comments` のテーブルと RLS（課題の本文・コメント・登録者を読めるのは引き続き監督・コーチ・サイト管理者と、その選手の保護者だけ）
- バッジの見た目・位置、課題画面・選手ダッシュボード

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test` 通過

---

## [Unreleased] - 2026-10-06 第7弾（メンバー画面の選手カードに取り組み中の課題の数を表示）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB の変更なし（マイグレーションなし・RLS 変更なし）。ADR-0091。

### Added

- **選手カードの課題の件数**（F-STAT-006、`src/app/(main)/members/page.tsx`）: メンバー画面の選手タブの各選手カードで、名前の右に取り組み中の課題の件数バッジ（「課題 2」）を表示するようにした。0 件の選手も「課題 0」と灰色で表示し、1 件以上は選手ダッシュボードの「課題」ボタンと同じアンバー系の色にする（`src/components/features/player-tasks/open-task-count-badge.tsx`）
  - 「取り組み中」の条件は選手ダッシュボードの「取り組み中の課題」カード・課題画面の「取り組み中」タブと同じ `player_tasks.cleared_at IS NULL`。判定を `src/lib/utils/player-task-status.ts` の `isOpenPlayerTask` に共通化し、課題画面（`src/app/(main)/players/[playerId]/tasks/page.tsx`）のタブ分けもこれを使うようにした（挙動は変更なし）
  - 件数はチームの取り組み中の課題を 1 回のクエリでまとめて取得し、選手ごとに数える（`getOpenTaskCountsByTeam`、`src/lib/supabase/queries/player-tasks.ts`。`team_id` で絞り `player_id, cleared_at` だけを取得。1000 件を超えるときだけ続きをページングで取得）。集計は純粋関数 `countOpenTasksByPlayer` にし、単体テスト `src/lib/utils/player-task-status.test.ts` を追加
  - 件数を表示するのは、RLS（`player_tasks_select`）で全選手の課題を読める在籍中の監督・コーチとサイト管理者だけ（`canManagePlayerTasksRole` + `useSiteAdmin`）。それ以外の人（会長・副会長・部長・会計・広報・保護者、監督・コーチ以外のチーム管理者）は自分の子供の課題しか読めず、他の選手が誤って「課題 0」に見えるため、クエリも投げずバッジ自体を出さない
  - 件数の取得に失敗してもメンバー一覧は表示し、バッジを出さないだけにする
  - 幅 320px で、長い名前・長いポジション・3 桁の背番号や件数の組み合わせでもはみ出さず、カードの高さも変わらないことを、実際のビルド CSS と headless Chrome で確認した（名前は従来どおり省略表示になる）

### 変更していないもの

- 保護者・スタッフタブ、並び替え（1st／2nd）の選択肢、学年の絞り込み
- `player_tasks` の RLS・テーブル

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test` 通過

---

## [Unreleased] - 2026-10-06 第6弾（試合登録を在籍中のメンバー全員ができるようにする）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。RLS の変更あり（マイグレーション `20261006000002_allow_all_members_create_games.sql`。**作成済み・本番未適用。ユーザーが本番に適用する**。適用前に push すると、監督・コーチ・チーム管理者以外にボタンが出ても保存時に RLS で失敗する）。`20261006000001`（第4弾）が未適用でも、0002 は 0001 のポリシーを `DROP POLICY IF EXISTS` で消すため、0001 → 0002 の順でも 0002 だけでも同じ結果になる。ADR-0090（ADR-0089 の決定1・2 を置き換え）。

### Changed

- **試合登録の権限**（F-SCR-003）: 試合一覧（`src/app/(main)/games/page.tsx`）の「+ 試合登録」ボタンと試合登録画面（`src/app/(main)/games/create/page.tsx`）を、役割を問わず在籍中のチームメンバー全員が使えるようにした（第4弾では監督・コーチ・保護者・チーム管理者だけ）
  - `usePermission` の `canCreateGame`（`src/hooks/usePermission.ts`）を `!!currentPermission || isAdminFlag` にした。`currentMembership` は在籍中（`is_active = true`）のメンバーシップだけなので、役割があれば在籍中とみなせる
  - 会長・副会長・部長・会計・広報にもボタンが出て、登録できるようになる。第4弾で副会長にはボタンが出なくなったが、今回から再び出る（今回は登録画面・RLS とも登録できる）
- **RLS**（`supabase/migrations/20261006000002_allow_all_members_create_games.sql`）: 第4弾の保護者用 `games_insert_parent` / `game_lineups_insert_parent` を削除し、役割を問わない在籍中メンバー用のポリシーに置き換えた。既存の `games_insert` / `game_lineups_insert`（監督・コーチ・チーム管理者用）は変えていない
  - `games_insert_member`: 在籍中のメンバーが、自分を登録者（`created_by = auth.uid()`）とする自チームの試合だけを INSERT できる
  - `game_lineups_insert_member`: 在籍中のメンバーが、自分が登録した同じチームの試合に、そのチームの選手だけを INSERT できる

### 変更していないもの

- 試合の編集・削除・ライブ入力の権限（画面・RLS とも監督・コーチ・チーム管理者のまま）。それ以外のメンバーは自分が登録した試合でも編集・削除・ライブ開始はできない
- `games` / `game_lineups` の UPDATE・DELETE、`game_play_by_play` / `game_substitutions` / `player_game_stats` のポリシー

### 既知の課題

- **副会長の成績入力の食い違い**（第4弾から変わらず）: 試合詳細の成績入力ボタンと成績入力画面（`/games/[gameId]/stats`）は副会長にも出るが、`player_game_stats` の書き込み RLS は director / coach / `is_admin` だけのため、副会長は保存時に弾かれる。今回も変更していない
- 登録できる人が増えたため、同じ試合が重複して登録されることがある（重複を防ぐ仕組みはない。削除は監督・コーチ・チーム管理者が行う）

---

## [Unreleased] - 2026-10-06 第5弾（参加者リストに出欠対象の選手全員を表示）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB の変更なし（マイグレーションなし）。

### Changed

- **参加者リストの「部員」カード**（F-CAL-003、`src/app/(main)/calendar/[eventId]/members/page.tsx`）: 回答した選手だけでなく、出欠対象の選手全員を最初から表示するようにした
  - 出欠対象 = チームの在籍中の選手全員（`getPlayers(team_id)`。`team_id` 一致かつ `is_active = true`。メンバー画面・イベント詳細の出欠集計の母数と同じ条件）。イベントに対象学年・対象者を絞る仕組みはないため絞り込みはしない
  - 回答していない選手には灰色の「未回答」バッジを付け、カード右上の集計を「参加・欠席・未定・未回答 N」にした（未回答は 0 人でも表示。幅が足りないときは折り返す）
  - 回答した後に退団した選手（在籍中でない選手）も、回答の記録を残すため一覧に含める（未回答の人数は在籍中の選手だけで数える）
  - 選手の名前の後ろに学年（「N年」。メンバー画面と同じ表記、`players.grade` 未設定なら非表示）を表示。背番号（`#N`）の表示はそのまま
  - 並び順は 学年の降順 → 名前の昇順（メンバー画面の選手タブの既定と同じ比較）。回答の状態では並べ替えない。対象の選手が 0 人なら「対象の選手がいません」
  - 出欠の回答は選手単位（`event_attendances.player_id` あり、選手1人1行。保護者が代理回答）のため、「その選手の行があるか」で回答済みを判定する
  - `getAttendances`（`src/lib/supabase/queries/events.ts`）が返す選手情報に `grade` を追加した（退団済みの回答者の学年表示用。出欠回答画面への影響はない）
- **選手の比較関数の共通化**: メンバー画面（`src/app/(main)/members/page.tsx`）の選手の比較処理を `src/lib/utils/player-sort.ts`（`comparePlayersBy`・`comparePlayersDefault`・既定の並び順の定数）に切り出し、参加者リストと共用した。学年の未設定は 0、背番号の未設定は 999、名前は `localeCompare(…, "ja")` の比較方法は変えておらず、メンバー画面の挙動は変わらない。単体テスト `src/lib/utils/player-sort.test.ts` を追加

### 変更していないもの

- 参加者リストの「保護者」カード（回答した人だけを表示）
- RLS・テーブル。保護者が在籍選手全員と出欠行を読めることは、コーディネーターが本番で確認済み（`players_select_team_member`・`event_attendances_select_team` とも、そのチームのメンバーなら全行を閲覧可）

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test` 通過

---

## [Unreleased] - 2026-10-06 第4弾（試合登録を保護者もできるようにする）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。RLS の変更あり（マイグレーション `20261006000001_allow_parent_create_games.sql`。**作成済み・本番未適用。ユーザーが本番に適用する**。適用前に push すると、保護者にボタンが出ても保存時に RLS で失敗する）。ADR-0089。

### Changed

- **試合登録の権限**（F-SCR-003）: 試合一覧（`src/app/(main)/games/page.tsx`）の「+ 試合登録」ボタンと試合登録画面（`src/app/(main)/games/create/page.tsx`）を、監督・コーチ・チーム管理者（`is_admin`）に加えて保護者（`permission_group = 'parent'`）も使えるようにした
  - 権限判定は `usePermission` に追加した `canCreateGame`（director / coach / parent、`is_admin` は常に可）に集約し、一覧のボタンと登録画面の両方で使う。登録画面はこれまで `canManageScorebook`（director / coach）で判定していた
  - 一覧のボタンはこれまで director / vice_president / coach に出していたが、副会長は登録画面と RLS の両方で登録できなかった（ボタンを押すと「試合登録の権限がありません」）。`canCreateGame` に揃えたため副会長にはボタンが出なくなる（副会長ができることは変わらない）
- **RLS**（`supabase/migrations/20261006000001_allow_parent_create_games.sql`）: 既存の `games_insert` / `game_lineups_insert`（監督・コーチ・チーム管理者用）は変えず、保護者用の INSERT ポリシーを追加
  - `games_insert_parent`: 在籍中（`is_active = true`）の parent が、自分を登録者（`created_by = auth.uid()`）とする自チームの試合だけを INSERT できる
  - `game_lineups_insert_parent`: 在籍中の parent が、自分が登録した同じチームの試合に、そのチームの選手だけを INSERT できる（試合登録画面の先発・控え選手の登録〔`upsertGameLineup`〕に必要。他人が登録した試合のラインナップには追加できない）

### 変更していないもの

- 試合の編集・削除・ライブ入力の権限（画面・RLS とも監督・コーチ・チーム管理者のまま）。保護者は自分が登録した試合でも編集・削除・ライブ開始はできない（入力ミスの修正や試合開始は監督・コーチに依頼する）
- `games` / `game_lineups` の UPDATE・DELETE、`game_play_by_play` / `game_substitutions` / `player_game_stats` のポリシー
- 試合を書き込む API ルート・Server Action はない（登録画面はブラウザの Supabase クライアントから直接書き込む）。middleware はログインの有無だけを確認する

### 確認

- ローカルの PostgreSQL 16 に本番相当のポリシーを再現し、適用前後で比較: 保護者の「試合の作成 → 先発・控えの登録」が通るようになり、退団済みの保護者・副会長・登録者を他人にした INSERT・他チームの試合や選手・監督が登録した試合へのラインナップ追加は拒否され、保護者による UPDATE / DELETE は自分が登録した試合でも0行のまま。監督の結果は変わらない。2回続けて適用しても成功（冪等）
- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test` 通過

### 既知の課題

- **副会長の成績入力の食い違い**: 試合詳細の「詳細入力 →」「成績入力・編集」ボタンと成績入力画面（`/games/[gameId]/stats`）は director / vice_president / coach に表示するが（`src/app/(main)/games/[gameId]/page.tsx` の `canEdit`、`src/app/(main)/games/[gameId]/stats/page.tsx`）、`player_game_stats` の書き込み RLS は director / coach / `is_admin` だけのため、副会長は保存時に弾かれる。今回は変更していない

---

## [Unreleased] - 2026-10-06 第3弾（ホームの試合中カードから「試合を続ける」ボタンを外す）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし（RLS の変更もなし）。

### Changed

- **ホームの試合中カード（実況中継）のボタン**（`src/components/features/home/live-scoreboard-card.tsx`）: スコアブック管理権限（監督・コーチ・チーム管理者）があるときに出していた「試合を続ける」（→ `/games/{id}/live`）を表示しないようにした。ボタンは権限に関係なく全員「試合詳細を見る」（→ `/games/{id}`。従来、権限がない人に出していたものと同じ見た目）
  - 使われなくなった `canContinue` prop を削除。ホーム（`src/app/(main)/home/page.tsx`）からこの prop を渡すのをやめ、そのためだけに使っていた `usePermission` の import・呼び出しと `currentMembership` の受け取りも削除（`canManageScorebook` 自体はライブ入力画面などで使っているため残す）
  - スコア・イニング別スコア・BSO・打者／投手・直近のプレー・30秒ごとの自動更新の表示は変更なし

### 補足

- ライブ入力を続ける導線は、試合一覧 → 試合詳細（`src/app/(main)/games/[gameId]/page.tsx` のアクションボタン）の「試合を続ける」（→ `/games/{id}/live`）として残っている。表示条件は `game.status === "in_progress"` かつ `canEditGame`（director / coach、チーム管理者〔is_admin〕は常に可）で、ホームで使っていた `canManageScorebook` と同じ範囲
- 監督・コーチ・チーム管理者がホームのカードのボタンを押したときの遷移先は、ライブ入力画面から試合詳細に変わる。それ以外の人の遷移は変更なし

---

## [Unreleased] - 2026-10-06 第2弾（体力測定カードでソフトボール投げを得点化）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。ADR-0088（ADR-0085 の決定4を置き換え）。

### Added

- **ソフトボール投げの新体力テストの得点**（F-STAT-005、`src/lib/utils/fitness-score.ts`）: `FITNESS_SCORE_KEYS` の立ち幅跳びの次に `softball_throw` を追加し、文部科学省（スポーツ庁）「新体力テスト実施要項（6歳～11歳対象）」p.11 の項目別得点表で 1〜10 点に換算する。性別の判定はほかの種目と同じ（`players.sex`）。実施要項どおりメートル未満を切り捨てて判定（例: 男子 39.9m → 9点、40m → 10点）
  - 得点表（各得点の下限）: 男子 10点 40m・9点 35・8点 30・7点 24・6点 18・5点 13・4点 10・3点 7・2点 5（それ未満は1点）、女子 10点 25m・9点 21・8点 17・7点 14・6点 11・5点 8・4点 6・3点 5・2点 4（それ未満は1点）
- 得点換算の単体テスト `src/lib/utils/fitness-score.test.ts`（ソフトボール投げの男女の全境界・小数の切り捨て・浮動小数の誤差・値なし、7軸の並び、カードの行の順、記録がないときに行・軸を出さないこと、性別未登録で得点なし。既存の握力・50m走の境界も確認）

### Changed

- **成長ダッシュボードの体力測定カード**（`src/components/features/measurements/latest-fitness-score-card.tsx`）: 一覧とレーダーチャートにソフトボール投げを追加（立ち幅跳びの次。記録がなければ行も軸も出さない）。遠投は従来どおり最後に記録のみ
  - レーダーチャートは最大7軸。軸ラベルはソフトボール投げだけ短い名前「ソフト投げ」（`getFitnessRadarData`）にし、半径を 58% → 54% に縮めた。幅 320px では「ソフトボール投げ」のままだとグラフの左端で 19px 切れていたため（headless Chrome で実測。変更後は幅 320 / 360 / 375px で全ラベルがグラフ内に収まり、重ならない）
- `fitness-score.ts` 冒頭の「ソフトボール投げは記録項目がない」という古いコメントを現状に合わせて修正

### 補足

- **得点表の出典との照合**: 依頼に添えられたソフトボール投げの得点表（男子 10点 25m〜2点 3m、女子 10点 19m〜2点 3m）は、既存の6種目と同じ出典の公式PDF（p.11）の値と全段で異なっていたため、カードに表示している出典と一致する公式の値を採用した。既存の6種目の得点表は公式PDFと一致していた
- 総合評価（A〜E）と合計点はこれまでどおり出さない（総合評価は反復横とびを含む8種目の合計による段階のため）。合計・段階表を使う処理はなく、種目が増えても既存の6種目の得点は変わらない
- `fitness-score.ts` を使うのは成長ダッシュボード（`/players/[playerId]`）の体力測定カードだけ。マイ選手カード（`player-card-measurements.ts`。ソフトボール投げは出さない）・キッズ画面・ランキング・体力測定画面は変更なし

---

## [Unreleased] - 2026-10-06（試合の成績表を打順・登板順に並べる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし（RLS の変更もなし）。表示内容は変更せず、並び順だけを変更。

### Added

- **成績表の並び順の関数**（`src/lib/utils/game-stat-order.ts`、単体テスト `src/lib/utils/game-stat-order.test.ts`）
  - `buildBattingOrder(lineups, substitutions)`: スタメン（`is_starter` かつ打順あり）を打順の順に並べ、選手交代の記録（`game_substitutions`）をイニング → 表裏 → 記録した時刻の順に追って、入った選手を「退いた選手の打順」の枠の末尾に加える（代打 → さらに代走のような連鎖も同じ枠）。守備位置の入れ替え（`position_swap`）は打順を変えないので飛ばし、再出場した選手は最初の位置のまま。交代の記録に出てこないが打順を持つ登録行（旧データ）はその枠の末尾。スコアシートの途中出場の行（`ScoresheetGrid` の `buildRows`）と同じ規則
  - `buildPitchingOrder(lineups, plays)`: 相手の打席（`game_play_by_play.is_opponent_play = true`）の `pitcher_id` が初めて出てくる順（イニング → プレー番号 → 記録した時刻）。相手の打席の記録がない試合は、スタメンで守備位置が投手（P）の選手だけを返す
  - `sortByPlayerOrder(rows, order)`: 並び順にいる選手を先に、いない選手（成績入力画面で手で追加した選手など）を最後に元の順番のまま並べる
- 試合詳細画面用の軽い取得 `getOpponentPlayPitchers(gameId)`（`src/lib/supabase/queries/scorebook-live.ts`。相手打席の行のイニング・プレー番号・投手・記録時刻だけ）
- 公開試合のデータ（`PublicGamePayload`）に成績表の並び順 `stat_order`（`PublicStatOrder`: `batting` / `pitching` の選手 ID の並び。`stats` にいる選手だけ。個人成績を表示しない設定では空）

### Changed

- **試合詳細画面**（F-SCR-003、`/games/[gameId]`）: 打撃成績・守備成績を打順の順（途中出場の選手は交代した打順の枠で元の選手のすぐ下）に、投手成績を登板した順に並べる。これまでは `player_game_stats` の取得順（決まった順番なし）だった。選手交代・相手打席の記録が取得できなくても画面は表示する（その場合はスタメンの打順だけで並べ、投手は今までの順番）
- **スコアシート画面**（F-SCR-004、`/games/[gameId]/scoresheet`）: 投手成績を登板した順に、プレー記録がない試合の打撃成績の表を同じ打順の並びに（これまでは出場登録の打順で、途中出場の選手は最後）
- **公開の試合結果ページ**（F-SCR-005、`/public/games/[gameId]`）: 打撃成績・投手成績を同じ並び順に。並び順はサーバー側（`getPublicGameData`、service role）で出場登録・選手交代・相手打席の記録から決めて返し、交代・相手打席の記録そのものは返さない。選手交代の記録は個人成績を表示する設定のときだけ取得する

### 補足

- 投手の登板順を選手交代の記録ではなくプレーの記録から決める理由: 投手交代は `pitcher` だけでなく出場中の選手同士の守備位置の入れ替え（`position_swap`）でも記録され、入れ替えの訂正（同じ2人の入れ替えの繰り返し）も記録に残るため、交代の記録からは実際に投げた順を取り出しにくい。相手の打席の行の `pitcher_id` はその打席で投げていた投手（ライブ入力の現在の投手）なので、打者に投げずに訂正された入れ替えは並びに入らない
- 試合の成績入力画面（`/games/[gameId]/stats`）の「全選手打撃成績一覧」は入力画面のため対象外（出場登録の順のまま）

---

## [Unreleased] - 2026-10-05（試合を並べるほかの画面も試合日・開始時間の順にそろえる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。表示内容は変更せず、並び順だけを変更。

### Added

- **試合の並び順の共通化**: 「試合日の降順 → 同じ日の中では開始時間（`games.start_time`）の降順（未入力は同じ日の末尾）→ 各箇所のタイブレーク」を次の2か所に集約した
  - クエリ用 `orderGamesByDateTimeDesc(query, { tiebreak, referencedTable })`（`src/lib/supabase/game-order.ts`）: `game_date.desc` → `start_time.desc.nullslast` → タイブレーク列（既定は `created_at` の降順）の order を順に掛ける。`referencedTable` は埋め込み側の並びにしか効かない（親行は並ばない）ことをコメントに明記
  - 画面・メモリ上用 `compareGamesByDateTimeDesc(a, b, tiebreak?)` と、試合に紐づく行用の `byGameDateTimeDesc(getGame, tiebreak?)`（`src/lib/utils/game-order.ts`）。開始時間の null・undefined・空文字は同じ日の末尾、試合が取れない行（RLS で埋め込みが null など）はすべての試合の後ろ。単体テスト `src/lib/utils/game-order.test.ts`

### Changed

- 前回の試合一覧（`getGames`）・ホームの最新の試合結果（`getRecentCompletedGames`）も `orderGamesByDateTimeDesc` を使うようにした（順番は変わらない）
- **ホームの「試合中」カード**（`getInProgressGames`）: 試合日だけで並べていたのを共通の並び順に（タイブレークは `created_at` の降順。これまでタイブレークはなかった）
- **対戦成績画面**（F-INTER-005 の `/teams/records`、`getGameRecordsByOpponent`）: 試合日 → 登録日時の順だったのを、試合日 → 開始時間 → 登録日時の順に。相手チームごとの試合の並びに反映される
- **ランキングの成績の内訳**（F-RANK-001、`buildPlayerBreakdown`）: 試合日 → 試合 ID の順だったのを、試合日 → 開始時間 → 試合 ID の順に。`getTeamAllPlayerStats` の `games` 結合に `start_time` を追加し、`RankingGameInfo` 型にも追加
- **選手詳細の試合成績**（`getPlayerAllStats`）: 成績の登録日時の順だったのを、紐づく試合の試合日 → 開始時間 → 成績の登録日時の順に。PostgREST の埋め込み（`games`）の列での order は親行（`player_game_stats`）を並べないため、取得後に `byGameDateTimeDesc` で並べ替える（件数の上限はないため並べ替え前に切られることはない）。`games` 結合に `start_time` を追加し、戻り値の型を `PlayerStatsWithGame`（`src/types/index.ts`）として定義。なお選手詳細画面はこの結果を合計に使うだけで一覧表示はしていないため、画面上の見た目は変わらない
- **`getHeadToHeadRecords`**（`head_to_head_records`、F-INTER-005）: このテーブルは開始時間の列を持たないため、`game_id`（`games` への外部キー、`20260330000008` で定義）で `games!game_id(start_time)` を結合し、試合日（`head_to_head_records.game_date`）→ 結合した開始時間（試合なしは同じ日の末尾）→ 登録日時の降順に取得後に並べ替える。現在この関数を呼ぶ画面はない
- **チーム公開ページの試合一覧**（F-SCR-005、`src/lib/supabase/public-team.ts`）: 試合日だけで並べていたのを共通の並び順に（タイブレークは `created_at` の降順）。DB 側で並べてから上限（20件）を掛けるため、上限で切られる試合もこの順番どおり。PostgREST は取得しない列でも order できるため、`start_time` は select に追加していない（表示も変えない）

---

## [Unreleased] - 2026-10-05（試合一覧・最新の試合結果を開始時間の新しい順に並べる）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。

### Changed

- **試合の並び順**（F-SCR-003、`src/lib/supabase/queries/games.ts`）: 試合一覧画面（`src/app/(main)/games/page.tsx`、`getGames`）とホームの「最新の試合結果」（`src/app/(main)/home/page.tsx`、`getRecentCompletedGames`）を、試合日の降順 → 同じ日の中では開始時間（`games.start_time`）の降順 → 登録日時（`created_at`）の降順で並べる。開始時間が未入力（NULL）の試合は、同じ日の中で開始時間のある試合より下に並ぶ（`nullsFirst: false`）。例: 2026-10-04 は 12:26 の試合が 08:00 の試合より上。これまで試合一覧は試合日だけで並べており、同じ日の試合の順番が決まっていなかった。ホームの「最新」3件（`limit`）もこの順番の先頭から選ぶため、同じ日に複数試合があれば開始時間の遅い試合が優先される
- 並び順はクエリの order だけで決めている（両画面とも画面側の並べ替えはなく、試合一覧の種別フィルタも順番を保つ）。ベストプレー登録フォームの試合候補（`src/app/(main)/kids/best-plays/page.tsx`）は `getGames` の結果を試合日だけで安定ソートしているため、同じ日の試合はこの変更で開始時間の降順になる

---

## [Unreleased] - 2026-10-05（プレー種別に牽制悪送球を追加、守備経過の失策〔E〕を集計）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし（`game_play_by_play.result` に CHECK 制約がないことは本番で確認済み）。ADR-0087。

### Added

- **プレー種別 `pickoff_error`（牽制悪送球）**（F-SCR-004、`src/types/scorebook.ts`、`src/lib/constants/baseball.ts`）: 牽制の送球の失策で走者が進塁したことを記録する。暴投・捕逸と同じ打席途中の走者のプレー。表示ラベル（`PLAY_RESULTS`: 牽制悪送球 KE、速報「牽制悪送球で進塁」「牽制悪送球で生還」、ライブ入力の `PLAY_RESULT_LABEL`）
- **守備経過の解析を `src/lib/scorebook/fielding-sequence.ts` に集約**: 失策した野手の番号の後ろに E を付ける形式（"1E-3"・"1-3E"・"4-3E"）の解析（刺殺・補殺・失策）と形式の検証（`isValidFieldingSequence` / `isValidErrorFieldingSequence`）
- **分類**（`src/lib/scorebook/play-kinds.ts`）: 盗塁以外での走者の進塁（暴投・捕逸・牽制悪送球。`RUNNER_ADVANCE_RESULTS` / `isRunnerAdvanceResult`）を追加し、走者のプレー・打席継続中のプレーに牽制悪送球を含める
- **ゲームエンジン**（`src/lib/scorebook/game-engine.ts`）: `recordPickoffErrorAdvances(state, selections, fieldingSequence)`（自チームの走者の牽制悪送球。走者1人1行、守備経過が E を含む正しい形式でなければ記録しない）。`recordOpponentRunnerPlay` が `pickoff_error`（守備経過あり・アウトなし）を受け付ける。生還の判定（`isRunnerScoredOnPlay`）・取消時の得点の戻しも牽制悪送球に対応
- **ライブ入力: 自チームの攻撃中**: 「走塁」モーダルに「牽制悪送球」を追加。走者ごとに進塁先（得点を含む）を選び、「次へ（守備経過）」で守備経過（必須。スキップ不可）を入力して記録する
- **ライブ入力: 相手の攻撃中**: 「相手の走塁」に「牽制悪送球」ボタンを追加。走者のいた塁を選び、守備経過（必須）を入力して記録する。生還した場合は記録後に「+1点」の案内を出す
- **守備経過モーダルの「E」ボタン**: 直前に選んだ野手に E を付ける（もう一度押すと外す）。E の付いた野手がいなければ「確認」できず、案内を出す
- **スコアシート（早稲田式）**（`DiamondCell.tsx` / `ScoresheetGrid.tsx` / `ScoresheetLegend.tsx`）: 走者が出塁した打席のマスの、進塁した塁の位置に「KE＋守備経過」を表示（読み上げ用ラベル・凡例にも追加）。公開結果ページも走者状況を渡して同じ表示にする
- **テスト**（`src/lib/scorebook/runner-plays.test.ts`、13件追加）: 牽制悪送球の記録・取消・分類・ラベル、守備経過の解析・検証、成績での扱い、打席結果の失策 "6-3E" の集計

### Changed

- **成績集計**（`src/lib/scorebook/stats-calculator.ts`）: 牽制悪送球は打数・打席・安打・打点・盗塁・盗塁死に数えない。相手の攻撃中の牽制悪送球に紐づいた失点は自責点に含めない。守備成績は守備経過で E の付いた野手に失策を1つ付け（`error_by` と同じ選手なら1つ）、牽制悪送球では刺殺・補殺を付けない
- **相手の打席の「エラー」でも守備経過を入力できるように**（`src/app/(main)/games/[gameId]/live/page.tsx`）: 失策した野手に E を付ける（スキップ可）。E の野手に失策が付く
- DB から読み戻すとき、`result_detail` の E 付きの守備経過（"1E-3" など）を補足ではなく守備経過として扱う（`src/lib/supabase/queries/scorebook-live.ts`）
- 実況中継（`live-scoreboard.ts`）・公開ライブ速報（`live-game-content.tsx`）の直近のプレーで、牽制悪送球を「{走者名} 牽制悪送球で進塁」の形で表示

### Fixed

- **ライブ入力で記録した試合で失策が誰にも付かなかった**: 守備成績の失策は `error_by` だけで数えていたが、ライブ入力に `error_by` を入れる画面がなく、相手の打席の「エラー」は守備経過も入力しなかった。守備経過の E で失策を付けるようにした（過去の試合データは変わらない）
- **守備経過 "4-3E" の失策した野手に刺殺が付く解析**: 旧解析は `parseInt("3E")` で 3 と読み、一塁手の刺殺にしていた。E のある守備経過では刺殺を付けないようにした（これまで E を入力する経路がなかったため、実データへの影響はない）

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test`（50件）が通ることを確認
- エンジンの関数と `savePlayByPlay`（Supabase クライアントをモック）を呼び、相手の攻撃中の牽制悪送球（1E-3 で生還＋「+1点」、1-3E）と打席結果の失策（4-3E）で保存される行・成績を確認
- スコアシートのマス（`DiamondCell`）を SSR で描画し headless Chrome で、2塁・3塁・本塁の KE 表示と WP・PB・牽制死との重なりを確認（ライブ入力画面の操作は実画面・実機で確認していない）

---

## [Unreleased] - 2026-10-05（試合一覧に開始時間を表示）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし（既存の `games.start_time` を使用）。

### Changed

- **試合一覧に開始時間を表示**（F-SCR-003）: 試合一覧画面（`src/app/(main)/games/page.tsx`）とホームの「最新の試合結果」（`src/app/(main)/home/page.tsx`）で、日付の横に試合開始時間を HH:mm で表示する（例: 試合一覧「2026-10-04 12:27」、ホーム「10/4（土） 12:27」。日付の表示形式は従来どおり）。取得元は `games.start_time`（TIME 型、試合作成・編集画面で手入力）で、秒は `formatTimeHm` で落とす。開始時間が未入力（NULL）の試合は日付のみ表示する。スマホ幅で日付と時刻が改行で分かれないよう `whitespace-nowrap` を付けた。取得クエリ（`getGames` は全列、`getRecentCompletedGames` は `GAME_SUMMARY_COLUMNS`）は既に `start_time` を含んでいたため変更なし

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test` が通ることを確認（実機・ブラウザでの表示確認はしていない）

---

## [Unreleased] - 2026-10-05（プレー種別に捕逸・暴投・牽制死を追加）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし（`game_play_by_play.result` に CHECK 制約がないことを本番・リポジトリのマイグレーションの両方で確認）。ADR-0086。

### Added

- **プレー種別 `passed_ball`（捕逸）・`wild_pitch`（暴投）・`picked_off`（牽制死）**（F-SCR-004、`src/types/scorebook.ts`、`src/lib/constants/baseball.ts`）: 盗塁・盗塁死と同じ打席途中の走者のプレーとして扱う。表示ラベル（`PLAY_RESULTS`: 暴投 WP / 捕逸 PB / 牽制死 牽、速報表示「暴投で進塁」「捕逸で進塁」「牽制死」、生還時「暴投で生還」「捕逸で生還」〔`getRunnerPlayDisplayLabel`〕）とライブ入力のラベルにも追加
- **プレー結果コードの分類を `src/lib/scorebook/play-kinds.ts` に集約**: 走者のプレー（`RUNNER_PLAY_RESULTS`）・打席継続中のプレー（`AT_BAT_CONTINUING_RESULTS`。`public-game-view.ts` からも再エクスポート）・投球による進塁（`PITCH_ADVANCE_RESULTS`）。エンジン（`isAtBatContinuing` / `isRunnerScoredOnPlay` / `undoLastPlay` / 再開時の打順復元）・スコアシート・公開ライブ速報・実況中継で共用
- **ライブ入力: 自チームの攻撃中**（`src/app/(main)/games/[gameId]/live/page.tsx`）: 「走塁」モーダルの切り替えを「盗塁・盗塁死」「暴投」「捕逸」「牽制死」に。暴投・捕逸は走者ごとに進塁先（そのまま／次の塁／2つ先の塁／本塁）を選ぶ（`src/components/features/scorebook/pitch-advance-form.tsx`。旧 `wild-pitch-advance-form.tsx` を種別対応にして改名）。牽制死は走者を1人選び（`pickoff-form.tsx`）、「次へ」で守備経過（任意・スキップ可）を入力して記録する。3アウトになれば攻守交代・試合終了判定を行う
- **ライブ入力: 相手の攻撃中**: 「相手の盗塁」を「相手の走塁」に改め、「暴投」「捕逸」「牽制死」のボタンを追加。モーダル（`OpponentRunnerPlayModal`）で走者のいた塁と結果を選ぶ。牽制死は守備経過の入力を挟む。暴投・捕逸を選ぶと「生還した場合は記録後に『+1点』」の案内を出す
- **ゲームエンジン**（`src/lib/scorebook/game-engine.ts`）: `recordPitchAdvances(state, kind, selections)`（`recordWildPitchAdvances` を種別対応にして置き換え。`isValidWildPitchAdvance` → `isValidPitchAdvance`）、`recordPickoff`（走者を除いてアウト +1、守備経過は任意）、`recordOpponentRunnerPlay`（相手走者の盗塁・盗塁阻止・暴投・捕逸・牽制死。盗塁阻止・牽制死はアウト +1、牽制死の守備経過を `fielding_sequence` に残す）。`recordOpponentStolenBase` は `recordOpponentRunnerPlay` の呼び出しとして残し挙動は同じ
- **スコアシート（早稲田式）**（`ScoresheetGrid.tsx` / `DiamondCell.tsx` / `ScoresheetLegend.tsx`）: 走者が出塁した打席のマスに、左上の「WP」「PB」（1行ずつ。2回以上は「WP×2」）、右上の「牽＋守備経過」とその下のアウトカウント（Ⅰ・Ⅱ・Ⅲ）を表示。読み上げ用ラベル・凡例にも追加。公開結果ページでもアウトカウントを出すため、公開 API のプレー行に `outs_after` を含めた（`src/types/index.ts` の `PublicPlayRow`、`src/lib/supabase/public-game.ts`、`src/app/public/games/[gameId]/page.tsx`）
- **テスト** `src/lib/scorebook/runner-plays.test.ts`（16件）: 記録・取消・分類・ラベルと、打撃・投手・守備成績での扱い（盗塁・盗塁阻止の従来どおりの挙動を含む）

### Changed

- **成績集計での扱い**（`src/lib/scorebook/stats-calculator.ts`）: 打撃成績は3種別とも打数・打席・安打・打点・盗塁に数えない。投手成績は相手走者の牽制死をアウト数に含め、捕逸のプレーに紐づいた失点は自責点に含めない（暴投は含める）。守備成績は相手走者の牽制死の守備経過を刺殺・補殺に反映（自チームの攻撃中の牽制死の守備経過は相手野手のため含めない）。スコアシート画面の打撃成績の簡易集計（`scoresheet/page.tsx`）も走者のプレーを打席から除く
- **暴投の新しい記録は `wild_pitch`**: 旧形式の `wild_pitch_advance`（2026-10-05 以前の記録）は型・ラベルに残し、成績・スコアシート・速報・取消・再開で `wild_pitch` と同じ扱いで読む（既存データは書き換えない）
- 実況中継（`live-scoreboard.ts`）・公開ライブ速報（`live-game-content.tsx`）の直近のプレーで、暴投・捕逸・牽制死を「{走者名} 捕逸で進塁」の形（「→」でつながない）で表示。盗塁・盗塁死の表示は従来どおり

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test`（37件）が通ることを確認
- スコアシートのマス（`DiamondCell`）を SSR で描画し headless Chrome で、WP・PB・牽制死が重なったときに記号が重ならないことを確認（ライブ入力画面の操作は実画面・実機で確認していない）

---

## [Unreleased] - 2026-10-05（詳細画面の「LINEで共有」ボタンをタイトルの行へ移動）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。

### Changed

- **連絡の詳細画面の「LINEで共有」ボタンをタイトルと同じ行の右端へ移動**（F-COM-001、`src/app/(main)/posts/[postId]/page.tsx`）: いいね・コメント数の行の右端から削除し（いいね・コメント数の行はそのまま）、タイトル（`h1`）と横並びの行（`flex items-start gap-3`）の右端に置いた
- **イベントの詳細画面の「LINEで共有」ボタンをイベント名と同じ行の右端へ移動**（F-CAL-001、`src/app/(main)/calendar/[eventId]/page.tsx`）: イベント情報カード下端のボタンと、ボタンのための区切り線・余白（`border-t pt-3` の行）を削除し、種別ラベル・「↺ 繰り返し」・イベント名の行の右端に置いた。種別ラベル・「↺ 繰り返し」・イベント名の並びと見た目は従来どおり（「↺ 繰り返し」はイベント名が長いときに押しつぶされないよう縮まない指定にした）
- 両画面共通: タイトル・イベント名が長いときはテキストだけが折り返し（`min-w-0`・`break-words`。区切りのない英数字も枠内で折り返す）、ボタンは縮まず（`shrink-0`）1行目の上端にそろえて右端に固定、タイトルとの間は 12px（`gap-3`）空ける。ボタンが表示されない人ではボタンを描画しないので、タイトルが右端まで使える。ボタンの見た目・押したときの共有ダイアログ・表示条件は変更なし

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test`（21件）が通ることを確認
- 実際のビルド CSS を当てた同じ構造の HTML を幅 375px の headless Chrome で描画し、短いタイトル・長い和文・区切りのない英数字・ボタンなし・種別ラベル付きのイベント名で、ボタンが1行目の右端に残りテキストだけが折り返すことを確認（実画面・実機での確認はしていない）

---

## [Unreleased] - 2026-10-05（メンバー画面の検索欄・ポジション絞り込みを削除）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。

### Removed

- **メンバー画面（`/members`）の「名前で検索...」の検索欄を削除**（`src/app/(main)/members/page.tsx`）: 選手タブ・保護者・スタッフタブで共通に使っていた検索欄と、選手名・表示名での部分一致の絞り込みを削除した。
- **選手タブの「ポジション: 全て」の絞り込みを削除**（同上）: ポジションの選択欄と、選手の `position` が一致するものだけに絞る処理を削除した。
- あわせて使われなくなった state（`searchQuery` / `filterPosition`）、定数 `POSITIONS`、`lucide-react` の `Search` アイコンの import を削除した。
- 並び替え（1st／2nd）、選手タブの学年の絞り込み、保護者・スタッフタブの役割の絞り込みと、選手カードのポジション表示はそのまま。

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test`（21件）が通ることを確認
- 画面での確認はしていない

---

## [Unreleased] - 2026-10-05（詳細画面の「LINEで共有」ボタン、下部タブの「メンバー」）

> `main` 直接コミット。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。

### Added

- **連絡の詳細画面に「LINEで共有」ボタンを常に表示**（F-COM-001、`src/app/(main)/posts/[postId]/page.tsx`）: 投稿・修正のときに共有し忘れても後から共有できるようにした。いいね・コメント数の行の右端に置き、押すと投稿・修正後と同じ共有ダイアログ（`LineShareDialog`。本文のプレビュー・「LINEで共有」・「本文をコピー」・「閉じる」）を開く。本文は投稿時と同じ `formatPostShareText`（【連絡】・本文の先頭100文字・「投稿者：〇〇」〔投稿者の表示名〕・詳細ページ URL）
  - 表示条件: 投稿・修正後に共有ダイアログが出る人と同じ。投稿できる人（`canPost`。チームメンバー全員）または修正できる人（`canManagePostRole`。投稿者本人・監督・チーム管理者）
- **イベントの詳細画面に「LINEで共有」ボタンを常に表示**（F-CAL-001、`src/app/(main)/calendar/[eventId]/page.tsx`）: イベント情報カードの下端に置き、作成・編集後と同じ共有ダイアログを開く。本文は作成時と同じ `formatEventShareText` の `mode: "create"`（【予定】・日時・集合時間・場所・詳細ページ URL）
  - 表示条件: 作成・編集と同じ `canCreateEvents`（保護者〔parent〕以外の役割とチーム管理者）
- **モバイルの下部タブに「メンバー」を追加**（`src/app/(main)/layout.tsx`）: 並びは ホーム／カレンダー／連絡／メンバー／メニュー。遷移先はメニューの「メンバー」と同じ `/members`。メニュー側に表示条件がないため全員に表示する。アイコン（人物2人の線画）・文字の大きさ・44px のタップ領域・アクティブ判定（パスが一致、または `/members/` で始まる）は他のタブと同じ。5つでも幅 320px で1つあたり約 64px あり、一番長いラベル「カレンダー」（約 50px）も収まる計算（実機での確認はしていない）

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test`（21件）が通ることを確認
- 画面での確認・LINE の共有 URL を開く操作の確認はしていない

---

## [Unreleased] - 2026-10-05（体力測定にソフトボール投げを追加）

> `main` 直接コミット。reviewer レビュー2回（#1 APPROVE_WITH_WARNINGS〔Warning 2件〕→ #2 APPROVE）。DB 変更あり（`20261005000005_add_softball_throw.sql`、本番適用済み）。ADR-0085。

### Added

- **体力測定に「ソフトボール投げ」（`player_fitness_records.softball_throw`、NUMERIC(5,1)、単位 m）を遠投（`throw_distance`）とは別の種目として追加**（F-STAT-002）
  - 種目定義 `FITNESS_FIELDS`（`src/lib/utils/fitness-fields.ts`）の遠投の直後に追加（短い名前「ソフト投げ」、step 0.1、入力例 20、大きいほど良い、推移グラフの色はオレンジ `#ea580c`）。個人の体力測定画面（入力フォーム・最新結果と前回比のカード・推移グラフ・測定履歴）、キッズの記録一覧・一括入力画面、一括保存 API（`POST /api/players/fitness/bulk`）は `FITNESS_FIELDS` から作られるため、これで8種目になる
  - 個人画面の新規保存（`createPlayerFitnessRecord`）と型（`PlayerFitnessRecord` / `FitnessRecordValues`）に `softball_throw` を追加
  - 最新結果のカードは8種目で横4列×2行がちょうど埋まる。種目名が7文字以上のとき（「ソフトボール投げ」）は文字を 9px・字間を詰めて1行に収める（`fitness-latest-grid.tsx`。10px のままだと幅 360px の画面でカードからはみ出すため）
- **ランキングに「ソフトボール投げ」を追加**（F-RANK-001・F-RANK-002）: `RankingMetric` / `RankingFitnessMetric` と `METRIC_CONFIG`（`src/lib/utils/ranking-metrics.ts`）に `softball_throw`（「ソフトボール投げ」、m、小数1桁、説明「文部科学省 新体力テストのソフトボール投げの記録。」）を追加。体力測定の指標として各選手の最新記録で降順に並べる（`ranking-stats.ts` の `isFitnessMetric`・`buildFitnessRanking`）。設定画面の非表示設定にも自動で出る。週次ランキング通知は体力測定の指標を対象外にしているため変更なし

### Changed

- **既存の遠投の値をすべてソフトボール投げに移行**（`supabase/migrations/20261005000005_add_softball_throw.sql`）: これまで体力テストのソフトボール投げを「遠投」として記録していたため。`softball_throw` 列がまだ無いとき（初回適用時）だけ、列の追加と `softball_throw = throw_distance, throw_distance = NULL` の移行を1つの `DO` ブロックで行う。2回目以降は何もしないため、適用後に入力した遠投が再実行で移ることはない（使い捨ての Postgres で1回目の移行と2回目の無変化を確認）
  - **遠投は移行で空になる**: 新しく遠投を入力するまで、遠投ランキング・成長ダッシュボードの体力測定カード（得点カード）の遠投の行・マイ選手カードの遠投は空（記録なし／「-」）になる
- **マイ選手カードにはソフトボール投げを出さない**（F-KIDS-001、`src/lib/utils/player-card-measurements.ts`）: 測定結果は身長・体重＋7種目の3列×3行でスマホの1画面に収まるよう作っているため、`FITNESS_FIELDS` に増えた種目のうちソフトボール投げを除外し、カードの表示は従来どおりにした
- 新体力テストの得点（成長ダッシュボードの体力測定カード・レーダーチャート）は、ソフトボール投げを得点化していない（得点カードにも出さない）。得点を出すかどうかの判定を型ガード `isFitnessScoreKey` に置き換えた（`src/lib/utils/fitness-score.ts`。動作は同じ）

### 確認

- `npx tsc --noEmit`・`npx eslint src`・`npm run build`・`npm test`（21件）が通ることを確認
- 画面での確認・実機での表示確認はしていない

---

## [Unreleased] - 2026-10-05（連絡・イベントの LINE 共有ボタン、イベント編集で場所を空にできない問題の修正）

> `main` 直接コミット。LINE 共有ボタン（`61f2d4a`）・場所の不具合修正・連絡の修正時の共有ボタンは別々にコミットする。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。ADR-0084。

### Added

- **連絡・イベントの追加／修正後に「LINEで共有」ダイアログを表示**（F-COM-001・F-CAL-001、`61f2d4a`）: LINE Bot は使わず、LINE の URL スキーム（`https://line.me/R/share?text=`）で投稿者本人の LINE からグループなどへ手動で送る。既存の LINE Bot 通知・アプリ内通知・Web Push は変えていない
  - 共有ダイアログ（`src/components/features/share/line-share-dialog.tsx`）: 共有する本文のプレビュー、「LINEで共有」（新しいタブ／LINE アプリで開く）、「本文をコピー」（PC で LINE アプリが開かない場合の代わり。コピーしたら「コピーしました」と表示）、「閉じる」。閉じると、これまでの成功時の動作（画面遷移・モーダルを閉じる）を行う
  - 本文の組み立て（`src/lib/line/share.ts`）: `buildLineShareUrl`（本文を `encodeURIComponent`）、`formatPostShareText`（チーム名・「【連絡】タイトル」・本文の先頭100文字〔超えたら「…」。絵文字を途中で切らない〕・「投稿者：〇〇」・投稿の詳細ページ URL）、`formatEventShareText`（追加時は「【予定】イベント名」・日時・集合時間・場所・詳細ページ URL、修正時は「【予定変更】イベント名」と変わった項目ごとに「項目名：変更前 → 変更後」）。URL は `window.location.origin` を基準にし、日時はイベント詳細ページと同じ表記（JST。終日は「（終日）」、練習なしは日付のみ、終了未定は「09:00〜未定」）
  - 表示する条件: 連絡は投稿したとき（`posts/create`）。イベントは作成したとき（カレンダーからの作成・詳細ページの「複製」。画像のアップロードに失敗した場合は共有ダイアログを閉じると失敗の表示に戻る）と、編集で `start_at`・`end_at`・`meeting_time`・`location` のいずれかが変わったとき（`getEventShareChanges`）。日時は時刻の値で比べ（`+00:00` と `+09:00` の表記の違いは変更にしない）、場所は前後の空白を除いて比べる。開始・終了の変更は「日時」の1行にまとめ、集合時間は時刻が同じで日付だけ変わった場合に日付を添える。空の値は「なし」
  - 投稿者名は `users.display_name`（`getProfile`）、取得に失敗したら認証情報の表示名
  - チーム間の練習試合の承認でサーバー側が自動登録する予定（`/api/inter-team/calendar`）は、操作する画面がないため対象外
  - **単体テストの仕組みを追加**: Vitest 3（`vitest.config.ts`、`@/` の別名に対応）と `npm test`（`vitest run`）。`src/lib/line/share.test.ts` に本文の切り詰め・変更項目の行・URL エンコード・変更判定のテスト。Vitest 4 / 5 は npm の依存解決のエラー（`@types/node` 20 との peer 依存・`edgesOut`）で入らなかったため 3 にした
- **連絡の修正時にも「LINEで共有」ダイアログを表示**（F-COM-001、`src/app/(main)/posts/[postId]/edit/page.tsx`）: 更新に成功したら表示し、閉じると投稿詳細へ移動する（従来の遷移先）。本文は「【連絡（更新）】タイトル」・本文の先頭100文字・「更新者：〇〇」・詳細ページ URL（`formatPostShareText` の `mode: "update"`。追加時の形式は変えていない）。更新者名は追加時と同じく `getProfile`、失敗したら認証情報の表示名

### Fixed

- **イベント編集で場所を空にして保存しても元の場所が残っていた**（F-CAL-001、`src/app/(main)/calendar/[eventId]/page.tsx`）: 編集モーダルが空欄の場所を `undefined` で送っていたため、`update` の対象から列が外れて DB の値が変わらなかった。空欄（空白のみを含む）は `null` を送るようにした（`updateEvent` の `location` の型も `string | null` に）。共有ダイアログでは「場所：変更前 → なし」と表示される
- **イベント編集でメモを空にして保存しても元のメモが残っていた**（F-CAL-001、同ファイル）: 場所と同じ原因（空欄を `undefined` で送っていた）。空欄（空白のみを含む）は `null` を送るようにした（`updateEvent` の `description` の型も `string | null` に）。同じ編集モーダルで空欄を `undefined` で送る項目はほかに無い

### 確認

- `npx tsc --noEmit`・`npm run lint`・`npm run build`・`npm test`（21件）が通ることを確認
- 実際の通知送信・LINE の共有 URL を開く操作・画面での確認はしていない（ユーザーの指示）

---

## [Unreleased] - 2026-10-05（実況中継のカウント保存・走塁モーダル・スコアシートの WP 表示）

> `main` 直接コミット。修正1〜3（カウント保存値の丸め・案内文の色・ボタンの文言）と修正4（スコアシートの WP 表示）は別々にコミットする。**ユーザーの指示により reviewer のレビューは行っていない**。DB 変更なし。2026-10-04 第4弾の既知の課題（レビューの Suggestion）の解消。

### Fixed

- **実況中継用に保存するカウントが上限を超えうる**（F-SCR-004、`src/app/(main)/games/[gameId]/live/page.tsx`）: `games.live_balls` / `live_strikes` を保存する直前に、ボール 0〜3・ストライク 0〜2 に丸める（`toLiveCountColumns`）。試合開始・得点欄の同期（`persistLineScore`）・投球ごとの保存（`saveLiveCount`）の3か所すべてで使う。画面のカウント（状態）は変えず、DB に保存する値だけを丸める
- **走塁モーダルの「暴投で進塁」の案内文の文字色が薄かった**（`src/components/features/scorebook/wild-pitch-advance-form.tsx`）: 「暴投になった投球（ボールなど）は、投球ボタンで記録してください」を `text-gray-400` から、同じフォームの補足文と同じ `text-gray-500` にした（文字の大きさ 11px は変えていない）
- **確定ボタンの文言が「記録」と「記録する」で混在していた**: ライブ入力画面とそこから開くモーダルの確定ボタンを洗い出し、走塁モーダルの「盗塁・盗塁死」と相手の盗塁のモーダルの「記録」を「記録する」にそろえた（暴投進塁・三振/四球の確認はもともと「記録する」。「確定」「保存」など意味の違うボタンは変えていない）

### Added

- **スコアシートに暴投による進塁（WP）を表示**（F-SCR-004、`src/components/scorebook/ScoresheetGrid.tsx` / `DiamondCell.tsx`）: 走者が暴投で進塁（生還を含む）した場合、その走者が出塁した打席のマスの左上に「WP」を表示する。1つの打席の出塁後に2回以上なら「WP×2」のように回数を付ける。文字の大きさ・色は打点（7px・赤）に合わせた。得点のマークはこれまでどおり
  - 出塁した打席は、`wild_pitch_advance` の行（`batter_id` は走者）と同じイニングで、その行より前（`play_number` が小さい）の、その走者の直近の打席とする。打者一巡で同じイニングに2打席ある場合も、暴投より前の最後の打席のマスに付く。打席のない走者（代走など）は表示しない
  - ログイン後のスコアシート（`/games/[gameId]/scoresheet`、ライブ入力の「スコアシートを見る」）と、公開の試合結果ページのスコアシート（「個人成績を表示」がオンのとき）の両方に反映される（共通の `ScoresheetGrid`）。マスの読み上げにも「暴投で進塁N回」を付けた
  - 記号の説明（`ScoresheetLegend.tsx`）に「左上の WP」を追加した
  - 2026-10-04 第4弾の判断（スコアシートに WP を表示しない）を変更した

### 確認

- 一時ファイルで `ScoresheetGrid` をサーバー描画し、同じイニングで単打の後に暴投2回 → 2打席目（四球）の後に暴投1回の走者が、1打席目に「WP×2」・2打席目に「WP」、別の走者（四球の後に暴投1回）に「WP」と表示されることを確認
- 各コミット前に `npx tsc --noEmit`・`npm run lint`、最終状態で `npm run build` が通ることを確認
- 本番環境・LINE のアプリ内ブラウザでの確認はしていない

---

## [Unreleased] - 2026-10-05（公開試合の取得・公開ページの幅・チーム検索・チーム名の取得失敗の修正）

> `main` 直接コミット。修正1（公開試合の取得）・修正2（公開ページの幅）・修正3（チーム検索）・修正4（チーム名の取得失敗）は別々にコミットする。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `supabase/migrations/20261005000003_drop_games_select_public.sql`（削除系）・`20261005000004_team_search_directory.sql`（追加系）。ADR-0082・ADR-0083。
> **デプロイ順**（ADR-0082）:
> 1. `20261005000004_team_search_directory.sql`（ビューの追加。新しいコードの `/api/teams/search` が依存）を本番に適用
> 2. push → Vercel のデプロイ完了（READY）を確認
> 3. `20261005000003_drop_games_select_public.sql`（ポリシーの削除）を本番に適用

### Security

- **未ログインで公開試合の `games` の行（全列）を直接読めた**（F-SCR-005）: 本番の `games_select_public`（`USING (is_public = true)`、対象 public）により、チームの「公開ページ」がオフでも、試合予定・中止を含む `is_public = true` の試合の全列（メモ・共有トークン・会場など）を Supabase の API から直接読めた。ポリシーを削除した（`20261005000003`。リポジトリにだけある `games_select_public_live` も `IF EXISTS` で削除。本番には無い）
  - 公開ページの `games` はもともと全箇所がサーバー側（service role）で取得していた（結果ページ・ライブ速報・それぞれの OGP〔generateMetadata〕・`/api/public/games/[gameId]`・チーム公開ページ・`/api/public/teams/[teamId]`。ライブ速報の30秒ごとの更新も公開試合 API 経由で、Realtime は使っていない）。ログイン後の画面は自チームの試合だけを読み（`games_select_team`）、このポリシーに依存する箇所は無かった
  - 公開試合の取得（`getPublicGameData`）は `select("*")` で取ってから絞っていたのを、取得の時点で公開ページが使う12列（id・team_id・opponent_name・game_date・result・score_team・score_opponent・game_type・status・is_home・inning_scores・total_innings）だけにした

### Fixed

- **公開ライブ速報ページが、公開の条件を満たさない試合でも 200 を返していた**（F-SCR-005、`src/app/public/games/[gameId]/live/page.tsx`）: サーバー側で公開の条件（チームの公開ページ・試合の一般公開・進行中または終了）を確かめ、満たさなければ 404。終了した試合は結果ページへ移動する（これまではクライアントの取得で「試合データが見つかりません」と出すだけだった）
- **公開ページがパソコンでもスマホと同じ幅だった**（F-SCR-005）: 試合結果・チーム公開ページ・ライブ速報の本文幅を `max-w-md` から `max-w-2xl`（672px。左右の余白を除く本文 640px）に広げた（`PUBLIC_PAGE_CONTAINER_CLASS`）。7回までのスコアシートは 1280px で横スクロールなしで収まる（打者一巡で分割された列が2列程度までカード内に収まり、超える分はセクション内で横スクロール）。ヘッダー・他のカードと左右の端をそろえるため、スコアシートだけを広げることはしていない
- **プロフィールを公開しているチームが201件を超えるとチーム検索が動かなかった**（F-INTER-002〜004）: 検索のたびに公開プロフィールの全チームの ID を `/api/teams/basic-info`（上限200件）に渡していたため、201件目から 400 になり、チーム検索・メッセージの宛先検索・練習試合の相手選択が使えなくなっていた
  - 新規 `GET /api/teams/search`（service role、ログイン必須）: キーワード（チーム名・紹介文・ホームグラウンドの部分一致）・地域（前方一致）・リーグ（完全一致）の絞り込み、チーム名順の並べ替え、件数の制限を DB 側で行い、1回最大50件（`TEAM_SEARCH_PAGE_SIZE`）を返す。続きは「もっと見る」で取得する。自チームはサーバー側で除ける（`excludeTeamId`）
  - 新規ビュー `team_search_directory`（`20261005000004`）: `team_profiles`（`is_public = true`）と `teams` を結合し、検索結果のカードに使う列だけを持つ。`security_invoker = true`、anon / authenticated には権限なし（service role だけが読む）
  - キーワードは LIKE の特殊文字（`%` `_` `\`）をエスケープし、`or()` の値はダブルクォートで囲む（フィルタ文字列へのインジェクション対策、`src/lib/utils/postgrest-filter.ts`）。`*` は PostgREST がワイルドカードに変えるため任意の1文字に置き換える
  - 0件のときは「該当するチームが見つかりませんでした」と表示する。検索画面は「〇チームが見つかりました（〇チームを表示中）」
  - 練習試合の申し込みの相手チームの候補も50件ずつ「もっと見る」で取得し、相手チームを指定して開いたときはそのチームが最初の候補に無くても個別に取得して選択済みにする
  - `/api/teams/basic-info` への問い合わせは200件（`TEAM_BASIC_INFO_MAX_IDS`）ごとに分けるようにした（お気に入り・メッセージ・練習試合の相手が多い場合）
- **メッセージの宛先候補にチーム名ではなくチーム ID が表示されていた**（F-INTER-003、既存）: 検索結果の `team` を `teams` として読んでいたため。チーム名と地域を表示する
- **相手チーム名の取得に失敗すると、メッセージ一覧・練習試合一覧が表示されなかった**（F-INTER-003 / F-INTER-004）: チーム名（`/api/teams/basic-info`）の取得に失敗しても一覧は表示し、名前が取れなかったチームは「チーム名を取得できませんでした」と表示する。一覧の上に「一部のチーム名を読み込めませんでした」と再読み込みボタン（チーム名だけを再取得、`src/components/features/inter-team/team-names-warning.tsx`）を出す。一覧本体の取得に失敗した場合は従来どおりエラー表示

### 確認

- 本番のスキーマ（データなし）をダンプして Supabase の Postgres イメージに復元し、PostgREST と `next start` で動かした環境で確認
  - 修正前は anon で予定の試合・公開ページがオフのチームの試合が読めることを再現。`20261005000003` の適用後は anon で0行、ログインユーザーは自チームの試合だけ
  - 公開ページオン・公開試合（終了）の結果ページは 200、公開ページオン・公開試合（進行中）のライブ速報は 200 で、DB の更新が30秒後に画面に反映され、終了すると結果ページへ移動。公開ページオフの公開試合・非公開の試合・試合予定は結果ページ・ライブ速報とも 404。公開試合 API のレスポンスは12列だけ
  - ヘッドレス Chrome で3画面を 375 / 768 / 1280px で測定（ページの横スクロールなし、ヘッダーとカードの左右の端が一致。7回＋分割1列のスコアシートは幅 537px でカード内幅 622px に収まり、375px ではセクション内で横スクロール）
  - チーム検索は上限を一時的に2件にして、230チームで続きの取得（231件中2件 → 4件）と0件の表示、特殊な名前（`100%` / `A_B` / `\` / カンマ・括弧 / `"` / `*`）が狙ったチームだけに当たること、`or()` への注入を狙った文字列や不正な値が0件または 400 になること、地域とリーグを組み合わせた件数が SQL と一致することを確認（確認後に50へ戻した）。宛先検索・練習試合の申し込みの「もっと見る」も画面で確認
  - メッセージ一覧・練習試合一覧で、チーム名の取得失敗（お知らせと「チーム名を取得できませんでした」）・再読み込み後の名前の表示・一覧本体の取得失敗時のエラー表示を確認
- 各コミット前に `npx tsc --noEmit`、最終状態で `npm run lint`・`npm run build` が通ることを確認
- 本番環境・LINE のアプリ内ブラウザでの確認はしていない

---

## [Unreleased] - 2026-10-05（メール/パスワードの新規登録・ログインの修正）

> `main` 直接コミット。修正1（ログイン時のユーザー情報の作成）・修正2（新規登録・ログインの案内）は別々にコミットする。reviewer のレビューは純粋 APPROVE（Blocker / Critical / Warning すべて0件）。DB 変更なし。ADR-0081。
> **本番の Supabase Authentication の設定（ダッシュボードでユーザーが変更する）**: 「Confirm email」オフ、Site URL `https://youth-baseball-app.vercel.app`、Redirect URLs に `https://youth-baseball-app.vercel.app/**` を含める。

### 原因

- 2026-08-10 に移行した現行の本番 Supabase プロジェクトで「Confirm email」がオンになっていた。`signUp` がセッションを返さず、新規登録画面は「アカウント作成に失敗しました」と表示して止まっていた。確認メールは組み込みのメール送信の上限（429 `over_email_send_rate_limit`）と Site URL 未設定のため、まともに届かなかった
- `public.users` の行は新規登録時の `/api/auth/email`（`isSignUp: true`）と LINE ログインでしか作られない（DB トリガーなし）。メールアドレスを確認して `/login` からログインした人は行が無いままで、チームへの参加（`team_members.user_id`）・作成（`teams.created_by`）が外部キーで失敗した

### Fixed

- **新規登録でメールアドレスの確認を行わない方針にした**（F-AUTH-001b、ADR-0081）: 「Confirm email」をオフにし、メールアドレスの所有確認はしない。確認待ちで止まっていた8人は SQL で確認済みにし、登録時のパスワードでログインしてもらう（本修正の push 後）
- **ログイン時に `public.users` の行が無ければ作る**（F-AUTH-001、`src/lib/supabase/ensure-user-profile.ts`）: `/api/auth/email` が新規登録・ログインの区別なく、`INSERT ... ON CONFLICT (id) DO NOTHING` で行を作る。既にある行（表示名など）は変更しない。対象はセッション（`access_token`）のユーザーだけで、リクエストボディの `userId` は受け取らなくなった。表示名は登録時の表示名 → メールアドレスの `@` より前 → 「ユーザー」。作成に失敗した場合はログインを失敗として返す。LINE ログインの利用者の行は上書きしない
- **新規登録・ログインの案内**（F-AUTH-001 / F-AUTH-001b、`src/lib/utils/auth-errors.ts`）: エラーコードで判定し、英語のエラーメッセージをそのまま出さないようにした
  - 登録済みのメールアドレス（`user_already_exists` / `email_exists`）: 「このメールアドレスはすでに登録されています。ログイン画面からログインしてください」とログイン画面へのリンク
  - 登録は成功したがセッションが無い（「Confirm email」が誤ってオンに戻された場合の保険）: 「登録は完了しました。ログイン画面からログインしてください」とログイン画面へのリンク
  - その他の登録の失敗: 「アカウント作成に失敗しました。再度お試しください。」
  - ログインでメールアドレスの確認が済んでいない（`email_not_confirmed`）: 「メールアドレスの確認が済んでいません。チームの管理者にお問い合わせください」（`/login` と招待ページ）。従来は「メールアドレスまたはパスワードが正しくありません」と表示していた
  - 招待リンクから新規登録画面に来た場合、ログイン画面へのリンク（下部の「ログイン」を含む）は招待を引き継ぐ（`/login?redirect=…`）

### 確認

- `@supabase/auth-js` 2.101.0 のエラー処理に、GoTrue の形の応答（422 `user_already_exists` / `email_exists`、400 `email_not_confirmed`、`weak_password`、確認オン時の identities が空のユーザー）を通し、エラーコードと画面の案内の対応を確認
- ユーザー情報の作成が `POST /rest/v1/users?on_conflict=id`（`Prefer: resolution=ignore-duplicates`）になること、初期値（表示名の代わりの値・LINE のダミーメールを保存しない・`line_id` を取らない）を確認
- 実際の Supabase（GoTrue）への登録・ログインでの確認はしていない
- 各コミット前に `npx tsc --noEmit`・`npm run lint`、最終状態で `npm run build` が通ることを確認

---

## [Unreleased] - 2026-10-05（招待コードからのチーム検索・公開ページの修正）

> `main` 直接コミット。修正1（招待コード）・修正2（チーム公開ページ）・修正3（個人成績の設定）・修正4（レイアウト）は別々にコミットする。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `supabase/migrations/20261005000001_drop_teams_select_by_invite_code.sql`・`20261005000002_drop_public_game_detail_policies.sql`。ADR-0080。
> **デプロイ順（実際の順番）**: ① push → ② Vercel のデプロイ完了（READY）を確認 → ③ `20261005000001`・`20261005000002` を本番に適用。どちらも削除系（ポリシーの削除）のため、新しいコードが本番に出てから適用した（2026-10-05 の当初の記載「どちらが先でも動く・push と同時期に適用」を実際の順番に直した。決め方は ADR-0082）。

### Security

- **誰でも全チームの招待コードを読めた**（F-AUTH-003）: 本番の `teams_select_by_invite_code`（`USING (invite_code IS NOT NULL)`、対象 public）により、未ログインでも `teams` の全行・全列（招待コードを含む）が読めていた。ポリシーを削除し（`20261005000001`）、招待コードからのチームの検索はサーバー側の API に移した
  - 新規 `GET /api/teams/invite/[code]`（service role）: 返すのは id・チーム名だけ。該当なし・期限切れ・形式不正はいずれも 404（「招待リンクが無効か期限切れです」）。招待ページはこの API を使い（`fetchTeamByInviteCode`）、通信・サーバーのエラーは「無効」と区別して再試行つきのエラーにする
  - 参加処理（`/api/teams/join`）・参加前の選手一覧（`/api/teams/players`）は元から service role で招待コードを確認しており変更なし（`findTeamByValidInviteCode` がチーム名も返すようにした）
  - このポリシーに隠れて依存していたチーム間連携（F-INTER-001〜004）の他チームの名前などを、新規 `POST /api/teams/basic-info`（service role、ログイン必須）で取得するようにした。返すのは所属チーム（承認待ち・退団済みを含む）・チームプロフィールを公開しているチーム・在籍チームとメッセージ・練習試合の申し込みをやり取りしているチームの id・名前・地域・リーグ・ロゴだけ。チーム検索・プロフィール・お気に入り・メッセージ一覧・練習試合一覧の相手チーム名が対象（`src/lib/supabase/queries/inter-team.ts`）
  - 未使用で、作成直後の読み戻しが RLS に弾かれる `createTeam`（`queries/teams.ts`）を削除した（チーム作成は `/api/teams/create`〔service role〕）
  - `20260330100001`（冪等ファイル）の同ポリシーはコメント化し、再適用で戻らないようにした
- **個人成績を表示しない設定でも、未ログインで公開試合の個人成績を読めた**（F-SCR-005）: 本番で anon キーにより `player_game_stats` 18行・`game_play_by_play` 23行が読めた（`stats_select_public` / `pbp_select_public` / `lineups_select_public`）。3つのポリシーを削除し（`20261005000002`）、公開ページのデータはすべて service role で取得する

### Fixed

- **チーム公開ページ（`/public/teams/[teamId]`）が本番で 404**（F-SCR-005）: 自分の API を `NEXT_PUBLIC_SITE_URL` / `VERCEL_URL` で HTTP 呼び出ししていたため。取得処理を `src/lib/supabase/public-team.ts`（`getPublicTeamData`）にまとめ、ページは直接呼ぶ（React の `cache()` で OGP と本体の取得を1回に）。チーム・試合とも service role で取得し、公開ページがオフ・存在しないチームは 404。返すのはチーム名・地域・ロゴと一般公開で終了した試合の一覧だけ（招待コード・公開設定は返さない）
- **「個人成績を表示」（`teams.show_player_stats`）がオフでも個人成績が出ていた**（F-SCR-005、`src/lib/supabase/public-game.ts`）
  - オフのとき、結果ページのスコアシート・打撃成績・投手成績を出さず、公開試合 API・取得処理も返さない（打撃・投手成績は空、打席ごとの結果は試合中のライブ速報の「現在の打者」「直近のプレー」に使う直近5件と最後の打席だけ、終了後は空。出場登録は返したプレーに出てくる選手だけ）
  - イニングスコア・チーム合計の得点・安打数・失策数は設定にかかわらず表示する。安打数・失策数はサーバー側で数えて `summary` で返す（`src/lib/utils/public-game-view.ts`）
  - ライブ速報の「現在の打者」「直近のプレー」は試合経過としてオフでも表示し、名前は「選手名を表示」に従う
  - あわせて、公開試合 API が返す各行を公開ページで使う列だけに絞った（`games` の `select("*")` で `notes`・`share_token` なども返していた）。相手打席（守備時の記録）も返さない
- **公開ページのヘッダーと本文の左右位置がずれていた**（F-SCR-005）: ヘッダーの文字が本文のカードより 16px 左にあり、パソコンの画面幅で本文が右に寄って見えた。ヘッダーと本文を同じ幅・同じ左右余白のコンテナ（`PUBLIC_PAGE_CONTAINER_CLASS`〔`mx-auto w-full max-w-md px-4`〕、`src/lib/constants/public-page.ts`）に入れ、結果ページ・ライブ速報・チーム公開ページの3画面で同じ指定にした。なお、本番の 1280px で左右の余白が非対称になる現象は再現しなかった（左右とも 416px で中央）

### 確認

- ローカルの PostgreSQL 16（docker）で、`20261005000001` の適用前は anon で `teams` が3行、適用後は0行。在籍中・承認待ちのユーザーは自分のチームだけ、未所属は0行
- Supabase クライアントを差し替えて、招待コードの API（正常・期限切れ・該当なし・形式不正）、`/api/teams/basic-info`（認証なし 401・範囲外のチームは返さない・不正 ID 400）、チーム公開 API とページ（公開・非公開・存在しない ID、招待コードを返さない）を確認
- 公開試合のデータとページを、選手名・個人成績の4通り（オン/オン、オン/オフ、オフ/オン、オフ/オフ）で確認（オフで stats・終了後の plays・lineups が空、ライブは直近5件、`summary` は常に返る、メモ・招待コード・相手打席を含まない）
- ヘッドレス Chrome で、ビルド後の CSS を使い3画面を 375 / 768 / 1280px で測定（見出しと本文の左端が一致、左右の余白が同じ、横スクロールなし）。ライブ速報は成績オフで現在の打者・直近のプレーが名前／「#背番号」で表示されることを確認
- 各コミット前に `npx tsc --noEmit`・`npm run lint`、最終状態で `npm run build` が通ることを確認

---

## [Unreleased] - 2026-10-04 第5弾（交代選手の打順・本盗の取消・公開ページの選手名）

> `main` 直接コミット。修正1（交代選手の打順）・修正2（本盗・暴投での生還の取消）・修正3（公開ページの選手名）は別々にコミットする。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning: ライブ入力の共有画面の公開 URL と試合結果の通知の URL が、チームの公開ページがオンになるまで理由の案内なく 404 になる／結果ページで `players.number` に null を入れて `as GameLineup[]` で型を外している〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `supabase/migrations/20261004000005_public_page_settings_and_player_names.sql`（**本番は push 前に適用すること**）。ADR-0079。

### Fixed

- **交代で入った選手が打順表の最後に追加され、打順がずれる不具合**（F-SCR-004、`src/lib/scorebook/game-engine.ts`）: 代打・代走・守備交代・投手交代で入った選手を、打順表の退いた選手の直後に、退いた選手と同じ打順で入れるようにした（退いた選手は出場していない状態で残す。position_swap は対象外）。現在の打者は出場中の選手の並びの位置で引くため、末尾に追加すると代打がその打席に入らず、以降の打順もずれていた。ライブ入力画面・再開時の復元・ホームの実況中継のいずれも直る
  - 交代は `game_substitutions` から適用し直すため、進行中の試合も再開時に正しい打順で復元される
  - 再開時・取消時の打者は、その打順に今いる出場中の選手から求める（`findActiveIndexOfSlot`）。最後の打者に代走を出した直後に再開すると、次の打者が1番に戻っていた不具合も直った
  - 再開時に交代で入った選手の名前・背番号が空欄になっていたため、出場登録（控えを含む）から補う
- **本盗・暴投での生還を取り消したときに得点が戻らない不具合**（F-SCR-004、`undoLastPlay`）: 本盗（`stolen_base`）の行も暴投進塁と同じく、走者が本塁に生還していれば自チームの得点を1点戻す（打点は 0 のため `score_team_after - rbis` では戻らなかった）。得点欄（`games.inning_scores` / `score_team`）は取消後の値で保存し直す
  - あわせて、相手打席（相手の得点を紐づけた行）を取り消すと、自チームの得点が相手の得点の分だけ減る不具合を直した（相手打席では自チームの得点を変えない）
- **公開ページの選手名をサーバー側で取得し、選手名を表示する設定に従うようにした**（F-SCR-005）
  - 公開試合の取得処理を `src/lib/supabase/public-game.ts`（`getPublicGameData`）にまとめ、`/api/public/games/[gameId]` と結果ページで共用する。試合が公開（`is_public`）かつ進行中・終了で、チームの公開ページが有効なときだけ返す（それ以外は 404）
  - チーム設定と選手は service role で取得する。選手はその試合の出場登録の選手だけ、列は id・名前・背番号だけ。`show_player_names` がオフなら名前を null で返す（名前をクライアントに送らない）。試合・出場登録・成績・プレー記録は anon キーのまま
  - 結果ページ・ライブ速報ページ（現在の打者・直近のプレー）とも、名前がなければ「#背番号」、背番号もなければ「選手」と表示する（`src/lib/utils/public-player.ts` の `formatPublicPlayerName`）。スコアシートでは名前を出さないとき背番号欄を空にする（「#5 #5」と重ねない）
  - 公開チーム API（`/api/public/teams/[teamId]`）もチーム設定を service role で取得する
  - スコアシートの部品（`ScoresheetGrid`）の入力を使う列だけの型（`ScoresheetLineupEntry`。背番号の null を許す）にし、結果ページの `as GameLineup[]` をなくした。公開試合データの型（`PublicGamePayload` ほか）を `src/types/index.ts` にまとめた
- **公開試合の結果ページが本番で 404 になる不具合**（F-SCR-005）: Server Component が自分の API を `NEXT_PUBLIC_SITE_URL` / `VERCEL_URL` で HTTP 呼び出ししており、本番では届いていなかった（API は 200 を返していた）。取得処理を直接呼ぶようにした（React の `cache()` で OGP と本体の取得を1回に）。ライブ速報ページの OGP も同じ
- **ライブ入力の共有画面と試合結果の通知**（`src/app/(main)/games/[gameId]/live/page.tsx`）: チームの公開ページがオフなら、共有画面に URL・コピー・LINE で送るを出さず「チームの公開ページがオフのため、このリンクは表示されません。設定画面で公開ページをオンにしてください。」と案内する。試合結果の通知は公開ページがオンのときだけ結果ページの URL を付ける（オフなら勝敗のみ）
- **設定画面の公開設定のトグル**（`src/app/(main)/settings/page.tsx`）: 保存のエラー・更新0件（権限なし）を失敗として扱い、表示を元に戻す（これまで supabase-js のエラーを検知していなかった）。表示の初期値を既定値の false にそろえた

### Changed

- **DB**（`supabase/migrations/20261004000005_public_page_settings_and_player_names.sql`）
  - `teams.public_page_enabled` / `show_player_names` / `show_player_stats` を BOOLEAN NOT NULL DEFAULT false で追加（本番には3列が無かった。リポジトリの `20260502000005` が未適用）。列が既にある環境は既定値だけ false に変更し、既存行の値は変えない。**既定値 false はユーザーの決定**（リポジトリの元の既定値 true より公開範囲を狭める）
  - `players_select_public`・`teams_select_public` を削除（本番には無かった）。anon の `players` の列 GRANT は変更しない（ポリシーが無いので0行）
  - 冪等。`20260502000005` / `20260502000006` には削除・既定値変更の参照コメントだけを追記

### 判断事項

- 既定値 false のため、**本番の既存の公開試合2件（亀山サンダーズ）は、チームが設定画面で「公開ページ」をオンにするまで 404 になる**（公開試合 API はこれまで 200 だったが、結果ページはもともと 404）。オンにした後も「選手名を表示」をオンにするまでは「#背番号」で表示する
- `teams_select_public` もリポジトリから削除した（チーム設定はサーバー側で読むため不要で、残すと公開ページを有効にしたチームの全列が anon で読める）
- 公開ページの背番号は選手の登録上の背番号（`players.number`）。試合ごとの背番号（`game_lineups.game_number`）は使わない
- `import "server-only"` はパッケージが未導入のため入れていない（service role を使う `public-game.ts` はサーバー側の route・ページからだけ読み込まれ、クライアントのビルド成果物に含まれないことを確認）

### 確認

- node:test（一時ファイル）で、修正1は指示書の7ケース（3番に代打 → 次は4番／5番の代走 → 打順そのまま／7番の守備交代／9番に代打 → 次は1番／同じ打順で2回交代／再読み込み後の打者・打順／実況中継）と代走直後の再開・代打の打席の取消・投手交代・ポジション交換・再出場の計10件（変更前のコードでは8件失敗）、修正2は本盗・暴投の生還・相手打席・相手の盗塁の取消の6件（変更前は2件失敗）、修正3は Supabase クライアントを差し替えて公開試合 API の選手名オン・オフ・非公開・試合予定・公開ページ無効・取得する列と、結果ページの描画の7件を確認
- ヘッドレス Chrome で公開ライブ速報ページを描画し、オンで名前、オフで「選手」「#5」と表示されること、共有画面の3つの状態の表示を確認
- ローカルの PostgreSQL 16（docker）で、本番相当（3列・2ポリシーなし）とリポジトリ相当（あり）の両方に `20261004000005` を2回続けて適用でき、anon で `players` が0行、公開系のポリシーが `players` を参照していないことを確認
- 本番（読み取りのみ）: 公開試合 API は 200 で `team` が null・選手9件すべて null、結果ページは 404、anon キーで `players` は0行
- 修正1〜3の各段階で `npx tsc --noEmit`、最終状態で `npm run lint`・`npm run build` が通ることを確認

### 既知の課題

- ライブ入力のメニューの「公開中」表示は、試合の公開設定だけを見ており、チームの公開ページがオフでも表示する
- ライブ入力の再開時、すでに出場した控え選手が交代の候補に残る
- 公開ライブ速報ページの「現在の打者」は、実際には直前に打席を終えた打者を表示している（既存）

---

## [Unreleased] - 2026-10-04 第4弾（実況中継の打順・カウント表示／暴投による進塁の入力）

> `main` 直接コミット。修正1（打順）・修正2（カウント）・修正3（暴投進塁）は別々にコミットする。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `supabase/migrations/20261004000004_games_live_count.sql`（**本番は push 前に適用すること**）。ADR-0078。

### Fixed

- **実況中継（ホームのライブスコアボード）に打者の打順を表示**（F-SCR-004、`src/lib/scorebook/live-scoreboard.ts`・`src/components/features/home/live-scoreboard-card.tsx`）: 現在の打者を「3番 #10 山田 太郎」の形式で表示する（打順は交代を反映した打順表の値。代打・代走で入った選手は入った打順。不明なら打順の部分を出さない）。「直近のプレー」も「#10 (3番) 名前」から同じ形式（「3番 #10 名前 → 安打」）にそろえた
- **実況中継に進行中の打席のボール・ストライクを表示**（F-SCR-004）: これまで投球は打席確定時にまとめて保存するため B / S が常に 0 だった
  - ライブ入力画面（`src/app/(main)/games/[gameId]/live/page.tsx`）が、投球（攻撃時・守備時）・カウント修正・三振/四球の確認待ち（画面と同じ 2ストライク・3ボール）・「カウントを戻す」のたびに `games.live_balls` / `live_strikes` を保存する。失敗しても入力は止めず、エラーも表示しない
  - 打席確定（自チーム・相手）・攻守交代・取消・相手得点の増減では得点欄の同期（`persistLineScore`）に含める。打席確定はこれまで得点が変わったときしか同期していなかったが、カウントを 0 に戻すため毎回同期する。試合開始・終了時は 0
  - `games` への書き込みは直列化し（`enqueueGameWrite`）、送信前の投球は最新の値だけを送る。得点欄の同期を積んだら未送信の投球は送らない
  - 表示とライブ入力の再開時は、保存時の `live_inning` / `live_half` が復元した現在位置と一致する場合のみ保存値を使う（`restoreLiveCount`）。再開時の打席の投球数はボール数＋ストライク数
  - 取得列 `LIVE_GAME_COLUMNS`、型 `Game` / `LiveGameSummary` / `LiveGameSource`、`updateGame` に列を追加
- **公開ライブ速報ページの「直近のプレー」の結果・表裏・打点が表示されない不具合**（F-SCR-005、`src/app/public/games/[gameId]/live/live-game-content.tsx`）: 公開 API は `game_play_by_play` を DB の列名（`half` / `result` / `rbi`）のまま返すが、画面は別名（`inning_half` / `play_result` / `rbis`）で読んでいた。取得時に `toPlayRow` で正規化した（暴投進塁の表示に必要だったため修正）

### Added

- **ライブ入力で走者の暴投による進塁を記録**（F-SCR-004、自チームの攻撃中のみ）
  - 「盗塁」ボタンを「走塁」に改め、モーダルで「盗塁・盗塁死」（既存の入力のまま）と「暴投で進塁」を切り替える
  - 「暴投で進塁」は塁にいる走者ごとに進塁先（そのまま / 次の塁 / 2つ先の塁 / 本塁）を選び「記録する」で確定（`src/components/features/scorebook/wild-pitch-advance-form.tsx`）。初期値はすべて「そのまま」で、1人も進塁しなければ押せない。他の走者と重なる・追い越す進塁先は選べない。「暴投になった投球（ボールなど）は、投球ボタンで記録してください」と案内
  - 結果コード `wild_pitch_advance`（`PLAY_RESULTS`: 暴投進塁 / WP、表示ラベル「暴投で進塁」、生還時「暴投で生還」）。進塁した走者1人につき1行（`batter_id` は走者）を先の塁から順に、直前の走者を適用した後の状態から記録する（`recordWildPitchAdvances` / `isValidWildPitchAdvance`）。打席継続中のプレー（打者・打順・カウントは変わらない）。生還は得点 +1・打点 0
  - 打撃成績の打席・打数・盗塁・打点に数えない。スコアシートには盗塁・盗塁死と同じく表示しない（凡例にも載せない）
  - 実況中継（ホームの直近のプレー・公開ライブ速報）は「{走者名} 暴投で進塁」／「{走者名} 暴投で生還」
  - 「入力取消」で1行ずつ取り消せる（生還していた場合は得点も戻す。`isRunnerScoredOnPlay`）
- **DB**（`supabase/migrations/20261004000004_games_live_count.sql`）: `games.live_balls`（SMALLINT NOT NULL DEFAULT 0、CHECK 0〜3）/ `live_strikes`（同、CHECK 0〜2）。RLS 変更なし。冪等。`game_play_by_play.result` には CHECK がないため、暴投進塁の追加に DB 変更は不要（本番・リポジトリとも確認）

### 判断事項

- 指示の「直近のプレーで打順が表示されていなければ同じ形式で表示」について、打順は「#10 (3番)」で表示済みだったが、打者欄と形式をそろえた
- スコアシートの「WP」表示は、盗塁がもともとスコアシートに表示されていないため、「盗塁と同じ扱い」として表示しないことにした
- 走塁モーダルは「盗塁」「盗塁死」「暴投で進塁」の3つではなく「盗塁・盗塁死」「暴投で進塁」の2つの切り替えにした（既存の盗塁入力〔走者ごとに盗塁・盗塁死を混在して選べる〕を変えないため）
- 再開時の打席の投球数は、復元したカウント分（ファウルを含まない最小値）とした（0 のままだとその打席の投球数が少なく記録されるため）

### 確認

- node:test（一時ファイル）で、暴投進塁の進塁先の判定を全走者配置 × 全進塁先で参照実装と照合、満塁全員進塁の記録順・play_number・走者状況・得点の連続、指定外の走者が消えないこと、追い越し・重なり・守備時は記録しないこと、取消・再開時の復元、カウントの復元条件、実況中継の打順・カウント・直近のプレー、打撃成績に数えないこと、書き込みの直列化（乱数 3000 通りで最後に呼んだ値が残る、失敗後も後続が届く）を確認
- ローカルの PostgreSQL 16（docker）で `20261004000004` を2回続けて適用でき、範囲外の値が CHECK で拒否されることを確認
- ヘッドレス Chrome（320px 幅・実ビルドの CSS）で、暴投進塁フォームと実況中継カードのはみ出しがなく、ボタンの高さが 44px 以上であること、進塁先の選択可否の切り替わりと送信内容を確認
- 修正1〜3の各段階で `npx tsc --noEmit`・`npm run lint`、最終状態で `npm run build` が通ることを確認

### 既知の課題

- `getPlayByPlays` の並びに `created_at` のタイブレークがない（既存）
- 最終回裏などでのサヨナラ（得点で試合が決まる場合）の自動終了はない（既存。打席結果・盗塁・暴投進塁とも3アウトでのみ終了判定）

---

## [Unreleased] - 2026-10-04 第3弾（成長ダッシュボードの課題・編集ボタンの色分け）

> `main` 直接コミット。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。DB 変更なし。

### Changed

- **成長ダッシュボードのヘッダーボタン**（`src/app/(main)/players/[playerId]/page.tsx`）: 同じ見た目で区別しにくかった「課題」「編集」ボタンを色とアイコンで区別した。表示条件・未クリア件数バッジは変更なし、タップ領域は 44px 以上を維持
  - 課題: `bg-amber-50` / `border-amber-300` / `text-amber-700`（ホバー `bg-amber-100`）、アイコン `ClipboardList`
  - 編集: `bg-blue-50` / `border-blue-300` / `text-blue-700`（ホバー `bg-blue-100`）、アイコン `Pencil`

### Known Issues

- 幅 360px 前後の端末で両方のボタンが出る場合（監督・コーチが自分の子を見るとき）、見出し「成長ダッシュボード」が2行に折り返す（崩れはなし）
- 未クリア件数バッジ（白文字 / `bg-green-600`、10px）のコントラストは約 3.3:1 で AA 基準未満（今回の変更前からの状態）

---

## [Unreleased] - 2026-10-04 第2弾（課題の編集・削除とサイト管理者の権限／成長ダッシュボードの測定結果カード）

> `main` 直接コミット（CLAUDE.md の現行フロー）。修正1（課題）と修正2（測定結果カード）は別々にコミットする。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning: 既存 RLS `players_select_public` により、公開試合に出た選手の行が anon に全列見え、新しい `sex` も anon キーで読める。Suggestion: 編集開始時のフォーカスと終了後の戻り先／再読み込みで編集中の課題がクリア・削除済みなら編集を閉じる／出典の文字色／`20261004000001` の再実行の注意〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `supabase/migrations/20261004000002_player_tasks_edit_delete_admin.sql`・`20261004000003_players_sex.sql`（**本番は push 前に適用すること**）。ADR-0076・ADR-0077（ADR-0075 に注記）。

### Added

- **課題の編集・削除**（F-STAT-006、`src/components/features/player-tasks/task-card.tsx`、`src/app/(main)/players/[playerId]/tasks/page.tsx`）: ログイン中のユーザーが登録者本人の課題に「編集」（未クリアのみ）「削除」（クリア済みも可）を表示する
  - 編集は本文をその場で入力欄（文字数カウンタ・保存・キャンセル）に切り替える。同時に編集できるのは1件で、他の課題の「編集」は押せない。編集を始めると入力欄にフォーカスし、保存・キャンセル後は「編集」ボタンに戻す。本文が変わっていなければ保存できない
  - 削除は確認ダイアログ（「この課題を削除しますか？コメントも一緒に削除され、元に戻せません。」）。コメントも一緒に削除される
  - 編集済みの課題は登録日時の横に「（編集済み）」を表示する
  - 再読み込みで編集中の課題がクリア済み・削除済みになっていたら、編集フォームを閉じる
  - クエリ `updatePlayerTask` / `deletePlayerTask`（0 行なら `PlayerTaskNotUpdatedError`。操作の種類を持たせ、エラー文言を edit / delete に対応）、型 `PlayerTask.updated_at`
- **成長ダッシュボードの身体測定・体力測定カード**（F-STAT-005、`src/components/features/measurements/latest-body-measurement-card.tsx`・`latest-fitness-score-card.tsx`）: 「身体測定」「体力測定」ボタンを、測定日が最新の1件を表示するカードに置き換えた（取得中はスケルトン、記録がなければ「まだ記録がありません」、下部に「記録を見る」リンク）
  - 身体測定: 測定日（YYYY/M/D）、身長（cm）・体重（kg）
  - 体力測定（幅いっぱい）: 性別が登録済みで得点を出せる種目が3つ以上なら、新体力テストの得点（0〜10）のレーダーチャートと、種目ごとの記録・得点（例: 50m走 9.2秒 7点）。遠投は記録のみ。性別が未登録なら記録だけを並べ「性別を登録すると、新体力テストの得点でレーダーチャートを表示できます」と案内。出典「得点は文部科学省 新体力テスト（6〜11歳）の項目別得点表による」を表示
  - 表示範囲は各測定テーブルの既存の RLS のまま。取得に失敗してもカードだけのエラー表示に留める
- **新体力テストの得点換算**（`src/lib/utils/fitness-score.ts`）: スポーツ庁「新体力テスト実施要項（6歳～11歳対象）」の項目別得点表（男女別）で、握力・上体起こし・長座体前屈・シャトルラン・50m走・立ち幅跳びを 1〜10 点に換算（`getFitnessScore` / `getFitnessRadarData` / `getFitnessScoreRows`）。握力・長座体前屈・立ち幅とびは小数を切り捨て、50m走は小数第2位を切り上げて小数第1位で判定
  - 得点表は公式 PDF（p.11）と1行ずつ照合した。指示値のうち**女子シャトルランの 6点（27→26）・5点（21→19）・4点（15→14）は公式と異なったため、公式の値を採用**した。他の値は一致
- **選手の性別**（`players.sex`、任意）: メンバー管理の選手追加・編集フォーム（`/api/teams/players`）と、マイページの「お子さまの情報」の追加・編集（`/api/users/children`）で入力・保存する（未選択／男子／女子。API で許可値を検証、未選択は NULL）。`SEX_OPTIONS` / `SEX_VALUES` / `isPlayerSex` / `parseOptionalSex`（`src/lib/utils/player-options.ts`）、型 `PlayerSex` / `Player.sex`。チーム公開ページ・招待フロー（参加前の選手一覧）には含めない
- `StatsRadarChart` に省略可能な `maxValue`（目盛りを 0〜maxValue に固定）・`outerRadius` を追加（既存の呼び出しは変更なし）。`pickLatestRecord` / `toMeasuredNumber`（`src/lib/utils/fitness-records.ts`）

### Changed

- **課題の権限にサイト管理者を追加**（F-STAT-006）: 登録・コメント追加・クリア・閲覧（と登録者本人としての編集・削除）を、そのチームに在籍中のサイト管理者（`platform_admins`、DB の `public.is_site_admin()`）にも許可した。チーム管理者（`team_members.is_admin`）だけでは引き続き不可。画面は `useSiteAdmin` の結果を `usePermission` の第3引数 `isSiteAdminFlag` に渡し、`canManagePlayerTasksRole(permissionGroup, isSiteAdmin)` で判定する（非在籍は不可）。課題画面はサイト管理者の判定が終わるまで「権限がありません」を出さない
- **DB**（`supabase/migrations/20261004000002_player_tasks_edit_delete_admin.sql`）: `player_tasks.updated_at` を追加。両テーブルの SELECT・INSERT とクリア用 UPDATE の役割条件を「在籍中かつ（director / coach または `public.is_site_admin()`）」に変更。編集用 UPDATE（`player_tasks_update_edit`）と DELETE（`player_tasks_delete`）のポリシーを追加。`player_tasks_guard_update` を差し替え、本文の編集（登録者本人のみ。`updated_at` を `now()` に）とクリアのどちらか一方だけを許し、他の列の変更・クリア済みの更新・本文とクリアの同時変更を拒否（service_role も対象）。登録時のトリガ関数を `player_tasks_set_insert_times`（`created_at` を `now()`、`updated_at` を NULL）に分けた。冪等
- **DB**（`supabase/migrations/20261004000003_players_sex.sql`）: `players.sex`（TEXT、NULL 可、CHECK `'male'` / `'female'`）を追加。**anon の `players` の SELECT を列単位にした**（`REVOKE SELECT ON players FROM anon; GRANT SELECT (id, name, number, position) ON players TO anon;`）。未ログインで `players` を読む経路をコードで全探索し、公開試合 API（`/api/public/games/[gameId]`）の埋め込み（`id, name, number, position`）だけと確認した。authenticated・service_role は変更なし。冪等
- `20261004000001_player_tasks.sql` のヘッダーに「`20261004000002` の適用後は再実行しない（ポリシーとトリガ関数が旧版に戻る）」と追記

### 確認

- ローカルの PostgreSQL 16（docker）で、`20261004000002`・`20261004000003` を2回続けて適用できること（`20261004000001` 適用済み・データありの状態からも）、利用者11種（登録者の監督・他の監督・コーチ・在籍中のサイト管理者〔役割は保護者〕・非在籍／退団のサイト管理者・会長〔`is_admin` のみ〕・紐づけのある保護者・他の保護者・退団した登録者・他チームの監督）× 操作20種（閲覧・登録・本文の編集・クリア・同時変更・クリア者の付け替え・クリアの取り消し・他の列の変更・削除・コメントの追加／編集／削除）が表のとおりになること、`updated_at` が本文の編集時だけ現在時刻になりクリアや手入力では変わらないこと、課題の削除でコメントも消えること、service_role でも本文を編集できないことを確認
- anon で公開試合と同じ形の埋め込みが読め、`sex`・`birth_date`・`team_id`・`*` は permission denied になること、authenticated の権限が変わらないことを確認
- 得点換算は node:test で、男女・6種目の全範囲（整数 0〜260、50m走 5.0〜20.0 秒の 0.1 秒刻み）が公式表の範囲表記と一致すること、境界（切り捨て・切り上げ）を確認
- ヘッドレス Chrome（320px 幅・実ビルドの CSS）で、課題カード・測定カードのはみ出しがなく、ボタン・リンクの高さが 44px であること、レーダーチャートの軸ラベルが切れないこと、編集の開始・キャンセル・保存後のフォーカスを確認
- `npx tsc --noEmit`・`npm run lint`・`npm run build` が通ることを確認

### 既知の課題

- **本番の `players_select_public` の不在（ドリフト）**: レビューで本番の `pg_policies` を確認したところ、`players` に RLS `players_select_public`（リポジトリでは `20260502000006` で作成）が存在しなかった。本番では公開試合 API（anon）から選手の行が読めず、公開試合ページの選手名等が表示されない可能性がある（未確認）。`20261004000003` の列単位の GRANT は、ポリシーの有無にかかわらず anon が読める列を4列に限る。ポリシーを本番に作り直すか、リポジトリ側を本番に合わせるかは別途判断が必要
- `players_select_public` はロール指定がないため、ポリシーがある環境では、ログイン済みの他チームのユーザーが公開試合に出た選手の全列（生年月日・性別など）を読める（authenticated の権限は今回変えていない。ADR-0077）
- 登録者が監督・コーチでなくなったり退団したりすると、その課題は誰も編集・削除できない（他の監督・コーチはクリアとコメントのみ。ADR-0076）
- 身体測定の閲覧権限がない人（他の選手の保護者など）には、身体測定カードが「まだ記録がありません」と表示される（既存の身体測定画面と同じ挙動）
- 性別の入力欄は成長ダッシュボードの「編集」フォームにはない（メンバー管理とマイページのみ）

## [Unreleased] - 2026-10-04（選手の課題）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning: `created_at` をクライアントが指定できる／スマホの固定ヘッダーにスクロール先のカード上端が隠れる。軽微: 不正なハッシュでページ全体がエラー／クリア失敗時に文字数の文言〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `supabase/migrations/20261004000001_player_tasks.sql`（**本番は push 前に適用すること**）。ADR-0075。

### Added

- **選手の課題**（F-STAT-006、`src/app/(main)/players/[playerId]/tasks/page.tsx`）: 監督・コーチが選手ごとに課題を登録し、途中経過のコメントを追加し、達成したらクリアにする。クリア済みの課題とコメントも閲覧できる
  - 登録・コメント追加（未クリアの課題のみ）・クリア（登録者本人でなくても可）は在籍中の監督・コーチだけ。チーム管理者（`is_admin`）であることは条件にしない（`usePermission.canManagePlayerTasks`、`roles.ts` の `canManagePlayerTasksRole`）
  - 閲覧は在籍中の監督・コーチと、その選手に `user_children` で紐づく在籍中の保護者だけ。それ以外の人には課題ボタン・セクションを出さず、課題画面を直接開くと「権限がありません」
  - 「取り組み中」「クリア済み」のタブ（件数表示）。取り組み中は登録の新しい順、クリア済みはクリアの新しい順、コメントは古い順。課題・コメントとも「名前（役割）・日時（YYYY/M/D H:mm）」を表示し、クリア済みは「クリア: 名前（役割）・日時」とチェックアイコン付きの「クリア」バッジ。取得できない人は「退会したメンバー」、在籍中でない人は名前だけ
  - 「+ 課題を登録」とコメント入力欄に「xxx / 1000」の文字数カウンタ。クリアは確認ダイアログ（「この課題をクリアにしますか？クリア後はコメントを追加できません。」）。成功したら一覧を読み込み直し、完了を3秒表示
  - `#task-<id>` で開くと該当のタブに切り替えてカードまでスクロールする（スマホの固定ヘッダーの分は `scroll-mt-32` で空ける。不正なハッシュは無視）
- **成長ダッシュボードの課題表示**（F-STAT-005 / 006、`src/app/(main)/players/[playerId]/page.tsx`、`src/components/features/player-tasks/open-tasks-section.tsx`）: 閲覧できる人にだけ、ヘッダーに「課題」ボタン（取り組み中の件数バッジ）と、プロフィールの直後に「取り組み中の課題」（新しい順、本文2行、登録者・役割・登録日、コメント件数。タップで課題画面の該当カードへ）を表示。0件なら「取り組み中の課題はありません」。取得中はスケルトン。取得に失敗してもダッシュボードの他の表示は壊れない
- **DB**（`supabase/migrations/20261004000001_player_tasks.sql`）: `player_tasks`（本文1〜1000文字、`cleared_at` / `cleared_by` は両方 NULL か両方 NULL 以外）と `player_task_comments`。RLS は上の権限と同じ条件で、`player_tasks` の UPDATE はクリア専用、両テーブルとも DELETE（コメントは UPDATE も）のポリシーなし。トリガでクリア以外の列の変更・クリア済みの課題の更新を拒否し、`created_at`（両テーブル）と `cleared_at` を DB の `now()` に固定する。`created_by` / `cleared_by` は `users` への FK（ON DELETE 指定なし）。冪等
- クエリ `src/lib/supabase/queries/player-tasks.ts`（`getPlayerTasks` / `getOpenPlayerTasks` / `createPlayerTask` / `clearPlayerTask` / `addPlayerTaskComment` / `getMyPlayerTaskAccess` / `toPlayerTaskErrorMessage`、`PLAYER_TASK_MAX_LENGTH`）、型 `PlayerTask` / `PlayerTaskComment`（`src/types/index.ts`）、日時の表示 `formatJstDateTimeCompact` / `formatJstDateCompact`（`src/lib/utils/datetime.ts`）

### 確認

- ローカルの PostgreSQL 16 でマイグレーションを2回続けて適用できること、権限の組み合わせ（監督・コーチ・その選手の保護者・他の選手の保護者・会長〔is_admin〕・会計・退団したコーチ／保護者・他チームのコーチ × 閲覧・登録・コメント・クリア・編集・削除）が表のとおりになること、クリア済みの課題へのコメント・再クリア・クリアの取り消し・本文の変更が拒否されること、`created_at` / `cleared_at` に過去の日時を指定しても現在時刻になることを確認
- `npx tsc --noEmit`・`npm run lint`・`npm run build` が通ることを確認

## [Unreleased] - 2026-09-29 第4弾（マイ選手カードをスマホの1画面に収まる大きさに）

> `main` 直接コミット（CLAUDE.md の現行フロー）。DB 変更なし。ADR-0074 に注記。 レビュー: #1 APPROVE_WITH_WARNINGS（幅のインラインスタイル）→ #2 APPROVE（Blocker / Critical / Warning 0件）。

### Changed

- **マイ選手カードの大きさを画面の高さに合わせる**（F-KIDS-001、`src/components/features/kids/trading-player-card.tsx`・`src/app/(main)/kids/card/[playerId]/page.tsx`）: カードの上端から下端（測定結果まで）が、スクロールなしで下部タブより上に収まるよう、写真の 2:3 を保ったまま表示領域の高さから幅を CSS で逆算する。高さに余裕がある画面では従来の幅（384px）が上限。高さがとても低い画面（横向きのスマホ等）では幅 184px を下限にし、スクロールで見る
  - 表示領域の高さ（`--card-max-h`）は、lg 未満は 100dvh − ヘッダー 108px − 下部タブ 65px − ページの見出し 49px − 余白 24px、lg 以上（サイドバー表示）は 100dvh − 見出し 49px − 余白 24px（`(main)/layout.tsx` の実際の高さから計算）。dvh に対応していないブラウザでは 100vh を使う（カスタムプロパティは値を検証せず、並べて書くと後の dvh 版が勝って幅の計算が無効になるため、dvh 版は `supports-[height:100dvh]:` の中だけで指定）
  - 幅は Tailwind の任意値クラス（`w-[min(100%,24rem,max(11.5rem,calc((var(--card-max-h,100vh)_-_167px)/1.5_+_22px)))]`）で指定する（インラインスタイルは使わない。レビュー #1 の Warning）
  - 写真の左下の「+N」は見た目の「+N」を読み上げ対象から外し、読み上げ用に「ほか N 個」（sr-only）を添えた
  - 写真以外の部分の高さを一定（167px）にするため、名前は1行（長い名前は省略）、ポジション・学年も1行、獲得バッジは写真の左下にアイコンで3個まで（残りは「+N」。バッジ名は読み上げ用）、測定結果の表は見出し「測定結果」をなくして行間・余白を詰めた。枠線 3px・内側の余白 8px
  - 表の幅が 180px 未満のときは、測定結果の項目名を短い名前（「50m」「幅跳」「起こし」「シャトル」「前屈」等。`FITNESS_FIELDS` の `shortLabel`）にし、値を 11px にする。文字はすべて 10px 以上
- **ダウンロード・LINE共有の画像の解像度**（`src/lib/utils/player-card-export.ts`）: `pixelRatio` を固定の 2 から、表示幅から計算する倍率（出力幅が 768px 以上になる倍率。下限 2・上限 6）にした。カードを小さく表示していても、出力幅は従来（320px 幅の画面で 576px、広い画面で 768px）以上になる

### 確認（ヘッドレス Chrome で実測。アドレスバー・システムバーを除いた innerHeight を仮定）

| 画面 | 仮定した innerHeight | カードの上端〜下端 | 下部タブの上端 | カードの幅 | 画像の出力 |
|------|------|------|------|------|------|
| 412×915（Android Chrome） | 773（ヘッダー・下部タブを除いた領域 600px） | 173〜700 | 708 | 262px | 770×1549 |
| 360×800 | 658 | 173〜582 | 593 | 185px | 769×1701 |
| 390×844 | 702 | 173〜629 | 637 | 215px | 771×1637 |
| 390×844（iOS Safari 相当） | 664 | 173〜588 | 599 | 189px | 769×1689 |
| 768×1024 | 900 | 173〜827 | 835 | 347px | 770×1451 |
| 1280×720（lg） | 720 | 65〜712 | （画面下端 720） | 342px | 769×1455 |
| 1440×900（lg） | 900 | 65〜775 | （画面下端 900） | 384px | 768×1420 |

写真あり・なし、バッジ 0・2・5 個（+N を含む）、長い名前のすべてで同じ位置・高さ（写真以外の高さは 164〜167px）。最小の文字は 10px。省略されたのは長い名前だけ

## [Unreleased] - 2026-09-29 第3弾（マイ選手カードのカード写真に切り抜き画面を使う）

> `main` 直接コミット（CLAUDE.md の現行フロー）。DB 変更なし。ADR-0074 に注記。

### Changed

- **カード写真の設定・変更で、アイコン画像と同じ切り抜き画面を使う**（F-KIDS-001、`src/app/(main)/kids/card/[playerId]/page.tsx`）: ファイルを選ぶと `ImageCropper`（`src/components/ui/image-cropper.tsx`）が 2:3 の枠で開き、アイコン画像と同じ操作（範囲の拡大縮小・移動、確定／キャンセル）で範囲を選べる。確定すると選んだ範囲がカード写真になる。キャンセルしたときは写真も `card_image_url` も変わらない
  - HEIC/HEIF は切り抜き画面で表示できないため、アイコン画像（`PlayerPhotoUpload`）と同じく切り抜きを省いてそのままアップロードする（カードの枠には中央が表示される）
  - 以前の「写真の中央を自動で 2:3 に切り抜く」処理と、ボタンの下の「写真の中央を縦長（2:3）に切り抜いて使います」の注記を削除した
- **保存処理**（`uploadPlayerCardImage`、`src/lib/supabase/storage.ts`）: 切り抜き画面の出力（元画像の実寸・JPEG、PNG 入力なら PNG）を必ずデコードし、縦横比を保って長辺 1200px までに縮小して（拡大はしない）、JPEG に描き直す。EXIF は残らない。保存先（`avatars/{teamId}/{playerId}-card.jpg`、upsert）と `card_image_url` の更新は従来どおり
- `src/lib/utils/card-image-crop.ts`（中央切り抜きの計算）を `src/lib/utils/card-image-resize.ts`（縦横比 `CARD_IMAGE_ASPECT_RATIO` と縮小サイズの計算 `computeCardImageSize`）に置き換えた
- `ImageCropper` 本体とアイコン画像側（`PlayerPhotoUpload`・設定画面・招待ページ）は変更なし

## [Unreleased] - 2026-09-29 第2弾（マイ選手カードを縦長写真のトレーディングカード型に）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 REQUEST_CHANGES〔Critical: 広い画面で画像化するとカードが右にずれて切れる。Warning: 完了メッセージが下部タブに重なる／ダウンロード・共有のボタンが閲覧者全員に出ている。Suggestion: 写真の取得のタイムアウト／`<a download>` が効かない環境の案内〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `20260928000007_players_card_image_url.sql` は 2026-09-29 に本番適用済み。**依存追加**: `html-to-image@^1.11.13`。ADR-0074。

### Added

- **マイ選手カード専用の写真**（F-KIDS-001）: `players.card_image_url`（TEXT、NULL 可、`supabase/migrations/20260928000007_players_card_image_url.sql`）と `Player` 型の `card_image_url`。保存は `uploadPlayerCardImage`（`src/lib/supabase/storage.ts`）で、`avatars/{teamId}/{playerId}-card.jpg` に upsert し、public URL 形式 + `?t=` を `card_image_url` に保存する
  - 選んだ画像は HEIC/HEIF も含め必ず canvas で描き直す（中央を 2:3 で切り抜き、長辺 1200px まで縮小・拡大はしない、JPEG）。EXIF は残らない。デコードできない画像は「この画像は読み込めませんでした。JPEG または PNG の画像を選んでください」
  - アイコン画像（`card_photo_url`）とその画面（メンバー一覧・ランキング・成長ダッシュボード・マイページ）は変更なし
- **カード画像のダウンロード・LINE共有**（要件定義書 F-KIDS-001。以前はボタンの処理が空だった）: カード全体（写真と測定結果を含む）を `html-to-image` で PNG にする（`src/lib/utils/player-card-export.ts`）
  - ダウンロードは「{選手名}_選手カード.png」
  - LINE共有は Web Share API のファイル共有で OS の共有シートを開く。非対応の環境ではダウンロードに切り替え、「画像を保存しました。LINE で送ってください」と案内する。共有シートを閉じた場合（AbortError）はエラーにしない。タップの有効時間切れ（NotAllowedError）のときは「もう一度『LINEで共有』を押してください」と案内し、次のタップですぐ共有する
  - 子供の写真を公開 URL にしないため、LIFF の shareTargetPicker や URL の共有は使わない
- 新しいファイル: `src/components/features/kids/trading-player-card.tsx`（縦長のカード）、`src/components/features/kids/card-rank-config.ts`（`RANK_CONFIG` を `PlayerCard.tsx` から切り出し）、`src/lib/utils/card-image-crop.ts`、`src/lib/utils/player-card-measurements.ts`、`src/lib/utils/player-card-export.ts`

### Changed

- **マイ選手カード**（`src/app/(main)/kids/card/[playerId]/page.tsx`）を縦長のトレーディングカード型にした。上部に 2:3 の写真（未設定なら背番号のプレースホルダー）、その下に名前・背番号・ポジション・学年・ランク、バッジ（名前付きで3個まで、残りは「+N」）、測定結果。ランク別の枠色・背景・光沢は従来の `RANK_CONFIG` を引き継ぐ。320px 幅でもはみ出さない
- **測定結果をカード内に表示**: 身長・体重と体力測定7種目（`FITNESS_FIELDS` の定義順）を3列の表で。各項目は最新の「値がある記録」の値（値がなければ「-」）。差分は出さない
- 画面から丸いアイコン画像（`PlayerPhotoUpload`）を外し、「カード写真を設定／変更」ボタンにした（表示条件は従来の編集権限と同じ: その子の保護者、`is_admin`、副会長）
- **ダウンロード・「LINEで共有」のボタンは、その子の保護者と管理者（`is_admin` / 副会長）だけに表示する**（以前は閲覧者全員に出ていた。子供の写真を端末の外へ出す操作のため。オーナー判断）
- 図鑑（`kids/members`）の `PlayerCard` は、`RANK_CONFIG` の読み込み先が変わっただけで見た目は変更なし

### Security

- **メンバー申請の拒否で選手を物理削除するとき、カード写真も削除する**（`src/app/api/teams/members/reject/route.ts`）。以前はアイコン画像（`{playerId}.jpg` / `.png`）だけを削除していた

### 判断した点

- **写真の切り抜き位置は中央固定**（切り抜き画面は出さない）。HEIC はクロッパーで表示できないため。ボタンの下に「写真の中央を縦長（2:3）に切り抜いて使います」と表示する
- **写真は署名URLから取得して data URL にしてから表示する**（15 秒で打ち切り、取得できなければ背番号を出して「カード写真を読み込めませんでした」と案内）。`html-to-image` は data URL の画像を取り直さないため、画像化で写真が欠けない。画像化の前に `<img>` の decode 完了を待ち、Safari の初回の取りこぼし対策として1回目の結果は捨てる
- **カード要素に外側のマージンを持たせない**（中央寄せはラッパー）。`toBlob` にも `style: { margin: "0" }` を渡す（レビュー #1 の Critical）
- アップロード失敗時、画像の形式・変換の問題は `CardImageError` の日本語メッセージをそのまま出し、Storage / DB のエラーは「カード写真のアップロードに失敗しました」にする
- 完了メッセージは shop・bugs 画面と同じ位置（`bottom-20 lg:bottom-6`）。ボタンの下に「保存されない場合は、LINE などのアプリ内ではなく Safari や Chrome でこのページを開いてお試しください」を常時表示する（画面のカードは画像ではないため「長押しで保存」の案内にはしない）
- 身体測定を閲覧できない人がカードを開くと、身長・体重は「-」になる（RLS のとおり。RLS は変更しない）

## [Unreleased] - 2026-09-29（身体測定・体力測定の修正・削除、体力測定の7種目表示）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔W1: 編集フォームへのスクロールで、フォームの上端がモバイルの固定ヘッダーの下に隠れる〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。**DB 変更あり**: `20260928000006_player_measurements_update_delete_policies.sql`（案B）は、ユーザーの確認後に Claude が `apply_migration` で本番に適用済み（両テーブルとも INSERT / UPDATE / DELETE が1本ずつ、6本すべてに在籍条件と `players.team_id` の一致、UPDATE は USING と WITH CHECK の両方、SELECT は変更なしを `pg_policies` で確認）。ADR-0073。

### ユーザーの回答

- RLS は案B（強化案）を採用する。身体測定・体力測定の INSERT / UPDATE / DELETE の6ポリシーすべてに、実行者が在籍中であることと、選手の所属チーム（`players.team_id`）と記録の `team_id` の一致を足す
- 保護者は、自分の子の身体測定を記録・修正・削除できる（現行どおり）。要件定義書 2.2 の権限マトリクスを実装に合わせる
- 体力測定の記録・修正・削除と「+ 記録」ボタンは、監督・コーチ・チーム管理者だけ（保護者は不可のまま）
- シャトルランは「回」の整数にそろえる（本番に小数の値の記録は0件）
- 差分の色は、下がったら赤（琥珀色ではない）
- 今月のふりかえりの古い値は、今回は対応しない

### Security

- **身体測定・体力測定の書き込みポリシーの抜け穴を塞いだ**（`supabase/migrations/20260928000006_player_measurements_update_delete_policies.sql`）。既存の条件では、(1) 退団済み・承認待ちのメンバーも書き込める、(2) 保護者が自分の子の身体測定の `team_id` を他チームへ付け替えられる、(3) 監督・コーチが `team_id` を自チームのまま `player_id` を他チームの選手に書き換えられる、の3つがあった（ローカルで再現）
  - 両テーブルの INSERT / UPDATE / DELETE / ALL のポリシーを `pg_policies` から名前に頼らず削除し、6本を作り直した（SELECT は変更なし）。冪等
  - 6本すべてに `EXISTS (SELECT 1 FROM players p WHERE p.id = <表>.player_id AND p.team_id = <表>.team_id)` と、実行者の `is_active = true` を必須にした。UPDATE は USING と WITH CHECK の両方
  - 身体測定の保護者の条件は、`user_children` と `team_members` を JOIN して、紐づけのチーム = 記録の `team_id`、かつそのチームに在籍中であることを確かめる
  - 以前は DELETE のポリシーがなく、誰も削除できなかった

### Added

- **測定結果の修正・削除**（身体測定・体力測定の両方。`src/app/(main)/players/[playerId]/measurements/page.tsx`・`fitness/page.tsx`）: 測定履歴の行をタップすると、入力済みの編集フォーム（新規記録と同じ項目。測定日を含む）が開き、保存と削除ができる。削除は確認ダイアログを出す
  - 修正・削除できるのは、記録できる人と同じ範囲。身体測定は監督・コーチ・チーム管理者、または現在のチームで紐づいた自分の子の保護者。体力測定は監督・コーチ・チーム管理者だけで、「+ 記録」ボタンもこの範囲にだけ出す。どちらも、この選手が現在のチームの選手であること（`getPlayerTeamId`）を条件にする
  - 権限のない人の行には、ボタン・cursor・ホバーの色を付けず、タップしてもフォームを開かない
- 新しいコンポーネント（`src/components/features/measurements/`）: `measurement-form.tsx`・`fitness-record-form.tsx`（新規記録と修正で共用）、`delete-record-dialog.tsx`、`record-history-row.tsx`（押せる行と押せない行の出し分け。押せる行は日付のセルをボタンにしてキーボードでも開ける）、`fitness-latest-grid.tsx`、`fitness-trend-charts.tsx`、`fitness-history-table.tsx`
- 新しいユーティリティ: `src/lib/utils/fitness-records.ts`（並び順・日付の表示・最新の値と差分・グラフの点。純粋関数）、`src/lib/utils/measurement-errors.ts`（画面にそのまま出すエラーメッセージ2つ）、`src/lib/utils/measurement-input.ts`（入力欄の文字列を数値にする。空欄は null）
- クエリ関数（`src/lib/supabase/queries/players.ts`）: `updatePlayerMeasurement` / `deletePlayerMeasurement` / `updatePlayerFitnessRecord` / `deletePlayerFitnessRecord` / `getPlayerTeamId`。型 `FitnessRecordValues`（`src/types/index.ts`）

### Changed

- **体力測定の最新結果**: 7種目すべてを `FITNESS_FIELDS` の定義順に、横4列×2行のコンパクトなカードで表示する（1枚に種目名・値・単位・差分）。値は各種目で最新の「値がある記録」の値で、値のある記録がない種目は「-」。差分は、日付順でひとつ前の、同じ種目の値がある記録との実際の増減を符号付きで出す（「-0.50秒」「+4.0m」「±0回」）。良くなったら緑、下がったら赤、変化なしは灰色。比べる記録がなければ差分は出さない。以前は最後の行とその前の行を比べ、最新の行に値のない種目のカードが出ず、50m走だけ符号を反転していた
- **体力測定のグラフ**: 50m走・遠投の2種目から7種目に（値が1件もない種目は出さない）。色・Y 軸ラベルは `FITNESS_FIELDS` の定義を使い、横軸は日まで表示する（「2026/4/15」）
- **体力測定の履歴**: 4列から7列に（列見出しは短い名前と単位）。はみ出す分は表の中だけ横スクロールにし、日付の列は左に固定する。日付は日まで表示する
- **`FITNESS_FIELDS`**（`src/lib/utils/fitness-fields.ts`）に `shortLabel`・`decimals`・`integer`・`betterDirection`（50m走だけ `lower`）・`chartColor`・`yAxisLabel` と、入力値の判定 `isValidFitnessValue` を追加した
- **シャトルラン**は「回」の整数（step 1、表示も整数）。個人画面は step 0.01 だった。一括入力画面と一括入力 API（`src/app/api/players/fitness/bulk/route.ts`）も、整数の種目は整数だけを受け付ける（入力欄のキーボードも数字用）
- 身体測定・体力測定の取得の並びを、測定日 → 登録日時 → `id` に固定した（同じ測定日の行の順番が決まらなかった）
- 身体測定の最新結果（身長・体重）の差分表示とグラフは変更なし

### 判断した点

- **並び順**: 測定日 → `created_at` → `id` の昇順。体力測定は `(player_id, measured_at)` の一意制約で同じ日付はないが、身体測定は同じ日付があり得るため、後から入力した記録を新しい方とする
- **丸め**: 差分の桁は、種目の `decimals` と2つの値の小数部の桁数の大きい方（最大2桁）。浮動小数点の誤差（25.3 − 21.1 = 4.199…）を消し、定義より細かい値（150.5cm など）の情報も落とさない
- **±0**: 丸めた差が 0 なら「±0」で灰色（-0 も 0 にそろえる）。50m走は「±0.00秒」
- **体力測定の個人画面を共通の `FITNESS_FIELDS` に切り替えた**（自前の4種目版を削除）。一括入力画面は `label` / `unit` / `step` / `example`、記録一覧（`kids/fitness`）は `key` / `label` / `unit` を使っており、表示は変わらない（ランキングは `FITNESS_FIELDS` を使っていない）
- **上体起こしも整数**にした（DB が INTEGER のため、小数を入れると DB エラーになっていた）
- **身体測定の履歴の日付を日まで表示**した（同じ月に2回測ったとき、どの行を修正するか区別できないため。指示外の変更）
- **修正フォームを開いたら `window.scrollTo({ top: 0 })` でページの一番上へ戻す**（W1 の修正）。フォームは常に内容の先頭にあるため、モバイルの固定ヘッダーの高さ（約108px）に関係なく見出しと測定日の欄が見える。`scroll-mt-*` はヘッダーの高さに合わせた数値になり、ヘッダーが変わると再び隠れるため採らなかった
- **保存・削除と、そのあとの再読み込みを分けた**（レビューの Suggestion）。保存・削除が成功した時点でフォームを閉じ、再読み込みだけが失敗したときは「最新の記録を読み込めませんでした。ページを開き直してください。」を別に出す。以前の形では、保存できているのに「保存に失敗しました」と出て、身体測定の新規記録をもう一度押すと重複した
- 修正・削除で RLS により対象外になった行は0行で終わるため、0行ならエラー（「記録が見つからないか、変更する権限がありません」）にする。体力測定の 23505 は「同じ日の記録があります」。それ以外の DB エラーの原文は画面に出さない

### 検証

- マイグレーション: ローカルの使い捨て PostgreSQL 16 で、本番と同じ前状態（`players_select_team_member`・`get_my_team_ids()` を含む）に2回適用して冪等を確認。監督・コーチ・チーム管理者・保護者・会長・承認待ちの保護者・退団した保護者・承認待ちのコーチ・退団したコーチ・他チームの監督・他チームの保護者の11人 × 16操作で、通常の記録・修正・削除（身体測定: 監督・コーチ・チーム管理者・自分の子の保護者、体力測定: 監督・コーチ・チーム管理者）が通り、3つの抜け穴と権限のない人がすべて拒否（42501）か0行になることを確認。service_role の UPSERT（一括入力 API 相当）は RLS を通らず成功し、SELECT は変わらないことも確認
- 差分の計算関数: jiti で実物の関数を PostgREST と同じ形のデータで実行し、9件すべて成功（値が抜けている記録を飛ばす、50m走は減れば緑・増えれば赤、±0 は灰、比べる記録がなければ差分なし、同じ日付の並び順、小数の桁、グラフの点、整数の種目の判定）
- 表示: `npm run build` の実物の CSS と、実物のコンポーネントを描画した再現ページ（`(main)` レイアウトと同じ枠組み）を headless Chrome で実測。320 / 375px で最新結果は4列×2行（1枚 69×62px / 82.8×62px、文字の切れなし）、ページ全体の横はみ出しなし、履歴の表だけが横スクロール（日付の列は固定）。押せる行は cursor: pointer・高さ 45px（全体指定の min-height 44px によるボタン）、押せない行は cursor: auto・29px
- W1: 固定ヘッダー（108px）を入れた再現ページで、ページの一番下から修正フォームを開くと、修正前は見出しと測定日の欄がヘッダーの下に隠れ（上端 33px / 93px）、修正後は隠れない（210px / 270px）ことを 320 / 375px で確認
- `npx tsc --noEmit`、変更したファイルへの `npx eslint`、`npm run build` は成功

### 既知の課題

- 今月のふりかえり（`monthly_reviews`。cron `src/app/api/cron/monthly-review/route.ts`）は生成時の値を保存するため、生成済みの月には修正・削除の前の値が残る。また、対象の月に限らず全期間の最新2件の測定を使っている（ユーザーの指示で今回は対応しない）
- マイルストーン（`src/lib/supabase/milestones.ts` の `detectAllMilestones`）・バッジ（`src/lib/supabase/badges.ts` の `checkBadgeConditions`）の自動検出処理と、選手カードのステータス・カードランクの自動更新は、どこからも呼び出されていない（測定の修正・削除で古い自動生成データが残ることはない）
- 再読み込みの失敗の表示は `role="status"` のため、スクリーンリーダーの読み上げの強さが保存の失敗（`role="alert"`）と違う（レビューの Info）
- 保存中でも、ヘッダーの「閉じる」ボタンは押せる（レビューの Info）

---

## [Unreleased] - 2026-09-28 第14弾（ホーム「直近の予定」・カレンダーのリストの余分な余白を修正）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。DB 変更なし。

### Fixed

- **ホーム「直近の予定」で、場所名の下・場所名と「集合」の行の間・予定と予定の間に大きな余白が残っていた**（実機で報告）。原因は `src/app/globals.css` の全体指定 `button, a, [role="button"], … { min-height: 44px; min-width: 44px; }`（タップ領域確保用）。この指定はビルド後の CSS で `@layer` の外にあるため、`@layer utilities` の Tailwind クラス（`min-h-0` 等）より優先され、`block` の `<a>` である場所名・集合場所名の地図リンク（`MapNameLink`）の行が 16px ではなく 44px になっていた。幅に関係なく（320〜768px のすべて）発生していた
  - `src/components/features/calendar/map-name-link.tsx`: リンクのクラスを `min-h-0! min-w-0!`（`!important`）にして全体指定を打ち消した
  - カレンダーのリスト表示（`src/app/(main)/calendar/page.tsx`）も、題名リンク（flex の子）と場所・集合の行が同じ原因で 44px になっていたため、題名リンクに `min-h-0! min-w-0!` を付けた（詳細を開く当たり判定は題名リンクの `::after` でカード全体のまま）
  - ホームの題名リンクは `<p>` 内の inline 要素で min-height が効かないため変更不要
  - `globals.css` はアプリ全体のボタン・リンクに影響するため変更していない（`@layer base` へ移す案は影響範囲が大きいため採らなかった）
  - 当たり判定（`::after` で上下 2px、`extendTop` / `extendBottom`）と、名称のタップで地図・それ以外で詳細画面の動作は変更なし
- 第12弾・第13弾の確認は、`globals.css` を読み込まない簡易ページ（Tailwind を作り直した CSS）で測っていたため、この全体指定の影響を見逃していた。今回は `npm run build` の実物の CSS（`.next/static/css`）を読み込んだ再現ページで測った

### 検証

- 本番は b77d1ba（READY）で配信されていた。Service Worker（`public/sw.js`）はページ遷移のみネットワーク優先でオフラインページだけをキャッシュするため、JS / CSS の古いキャッシュが残る原因にはならない（開いたままのホーム画面アプリは再読み込みまで古い画面のまま）
- 実物の CSS・headless Chrome で 320 / 375 / 390 / 430 / 640 / 768px を実測。「最新の連絡」の行は 76px・間隔 12px。予定の行は、場所・集合なし 76px（一致）、場所だけ 92px（+16）、場所と集合場所名 108px（名称が2行に折り返す幅では +16）で、場所名と集合の行の間の空きは 0。修正前は同じ予定が 120〜164px だった。カレンダーのリストは題名の行 44→20px、場所・集合の行 44→16px
- `elementFromPoint`（各幅 108 点）で、名称と上下 2px 以内は地図リンク、それ以外は詳細リンクに当たり、境目で重ならないことを確認
- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功

### 既知の課題（今回の範囲外）

- 他の画面で `a` / `button` に付けている `min-h-0` / `sm:min-h-0` 等（`settings/members/page.tsx`、`settings/page.tsx` など）も、同じ理由で効いていない可能性がある
- 1〜2文字の短い名称では、地図リンクの横幅が 44px より狭くなる（名称以外のタップは詳細リンクに当たる）

---

## [Unreleased] - 2026-09-28 第13弾（ホーム「直近の予定」のレイアウトを「最新の連絡」にそろえる）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。DB 変更なし。

### 比較した差分（変更前）

- 同じだった点: 行の外側のクラス（`flex items-start gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50`。予定は `<div>` に `relative` を加え、タイトルのリンクを `after:absolute` で行全体に広げる構造、連絡は行全体が `<Link>`）、行どうしの間隔（`space-y-3`）、アイコン（`mt-0.5 h-10 w-10 rounded-lg`・上揃え）、日時の行（`mt-0.5 text-xs text-gray-500`）。押下時の表示はどちらも `hover:bg-gray-50` だけ（`active:` の指定はない）
- 違っていた点: 予定は種別バッジの右に題名を並べていた（`flex items-center gap-2`）。連絡はバッジの行（`flex items-center gap-1.5 flex-wrap`）の下に題名の `<p>`（`mt-0.5 truncate text-sm font-medium text-gray-900`）。予定の場所名・集合の行は `text-gray-400` で、連絡の補足行（`text-gray-500`）と色が違っていた
- 場所名の下や場所名と「集合」の行の間の余分な空きは、第12弾で `min-h` を外した時点でなくなっていた（実測で間隔 0px）

### Changed

- **ホーム「直近の予定」の行の並び**（`src/app/(main)/home/page.tsx`）: 種別バッジ（`EventTypeBadge`）を単独の行（`flex flex-wrap items-center gap-1.5`）にし、その下に題名の `<p>`（連絡と同じクラス）、日時、場所名、「集合 07:30 / 集合場所名」の順に縦に並べた。詳細へのリンクは題名の `<p>` の中に置き、`after:absolute after:inset-0` で行全体に広げる構造（名称リンクを入れ子にしないため）は変えていない
- **補足行の色**: 場所名・集合の行と「集合 HH:MM」だけの行を、連絡の補足行と同じ `text-xs text-gray-500` にした（名称リンクは青字・下線のまま）
- **`MapNameLink` に `className` を追加**（`src/components/features/calendar/map-name-link.tsx`）: 行（`<p>`）に足すクラスで、`cn`（tailwind-merge）で合成するため `text-gray-500` が既定の `text-gray-400` を上書きする。ホームだけが `className="text-gray-500"` を渡し、カレンダーのリストは渡さない（表示は変わらない）。リンクの見た目・`extendTop` / `extendBottom`・当たり判定は変えていない
- **押下時の表示**: 行の外側の div は連絡と同じ `hover:bg-gray-50` のまま。タイトルのリンクの ::after を押すと祖先の div にも hover が付くため、連絡と同じ `bg-gray-50` になる。連絡に `active:` の指定はないため `has-[a:active]` は付けていない（付けると地図リンクを押したときにも行の背景が変わるため）
- カレンダーのリスト表示（`src/app/(main)/calendar/page.tsx`）は変更していない

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功。ホームのクラスをソースから取り出し、実物の `MapNameLink` / `EventTypeBadge` / `Badge` で「直近の予定」4行と「最新の連絡」3行の模擬ページを作り、headless Chrome（320px）で実測した
  - 横スクロールなし。両セクションとも padding 8px・角丸 8px・アイコンとの間隔 12px・上揃え、行どうしの間隔 12px、アイコンは行の左上から (8, 10)px・40×40px・角丸 8px
  - 文字の位置（行の上端から）: 予定はバッジ 8px（高さ 19px）→ 題名 29px（14px/20px・太さ 500・gray-900）→ 日時 51px（12px/16px・gray-500）で、重要度なしの連絡と同じ。場所・集合のない予定の行の高さは 75px で、重要度なしの連絡と同じ（「重要」バッジ付きの連絡はバッジの行が 20px のため、題名以降が 1px 下がる）
  - 場所名・集合の行は 16px・gray-500・間隔 0px で続く
  - `elementFromPoint` 64 か所がすべて期待どおり: 名称の中央・上端 −1・−2px・下端 +1・+2px は地図リンク、−3・+3px は詳細リンク。場所名と集合場所名の境目は −2・−1px が場所名、+0・+1・+2px が集合場所名で重ならない。バッジ・題名・日時・アイコン・「集合 07:30 /」（中央・上端・「/」の右端）・「集合 09:00」・名称の右の外・行の右下の空きは詳細リンク

### 既知の課題（レビューの Info）

- スマホのタップ時のハイライト（`-webkit-tap-highlight-color`。プロジェクトでは指定していない）は、連絡では行全体の `<a>` に出るが、予定ではタイトルの `<a>` に出るため、::after の範囲まで塗られるかはブラウザ次第で、見え方が連絡と違う可能性がある（headless Chrome では確認できず、実機で未確認）

---

## [Unreleased] - 2026-09-28 第12弾（ホーム・カレンダーのリストの場所名・集合場所名リンクの上下の余白を詰める）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。DB 変更なし。

### Changed

- **場所名・集合場所名の行の高さ**（`src/components/features/calendar/map-name-link.tsx`。ホーム「直近の予定」とカレンダーのリストで共用）: 行の `min-h-[44px]` を外し、行の高さを文字の高さ（text-xs の行の高さ 16px。折り返せば 32px・48px…）にした。日時の行と同じ間隔で並ぶ。「集合 07:30 / 」は、集合場所名が折り返しても1行目にそろうよう上寄せにした
- **当たり判定は ::after で上下 2px 広げる**（レイアウトは広げない）: 名称リンクに `after:absolute after:inset-x-0` と上下 −2px（`after:-top-0.5` / `after:-bottom-0.5`）を付けた。横はリンクの幅のままで、「集合 07:30 / 」には重ならない
  - 2px の根拠: 一覧の各行は text-xs（文字 12px・行の高さ 16px）で、文字の上下に (16 − 12) / 2 = 2px の空きがある。隣の行（日時の行など）とは間隔 0px で接しているため、はみ出しをその空きの 2px までにすれば隣の行の文字に重ならない
  - 名称リンクは `relative z-10` のため、::after はリンク自身の重なりの中に描かれ、カード全体を覆う詳細リンク（タイトルの `after:absolute inset-0`）より上に来る
- **場所名と集合場所名の境目は props で調整する**: `MapNameLink` に `extendTop` / `extendBottom`（既定 true）を追加した。場所名の行は、集合場所名のリンク行が続くときだけ下に広げない。集合場所名の行は、場所名の行の直後のときだけ上に広げない。境目は行の境界（両方の文字のちょうど中間）になり、当たり判定は重ならない
  - 呼び出し側（`src/app/(main)/home/page.tsx`・`src/app/(main)/calendar/page.tsx`）は、集合場所名のリンク行を出すときの名称 `meetingPlaceLinkName`（練習なしでなく、集合時間と集合場所がある）を表示と props の両方に使い、判断が食い違わないようにした
  - CSS の `:has()` による自動判定は使わない。LINE アプリ内ブラウザや古い Android の WebView など `:has()` に対応しない環境でも同じ動作にするため（未対応だと場所名の下側 2px が残り、「集合 07:30 / 」の上端が場所名の地図に当たる）
- 名称のタップは地図、名称以外のタップは詳細画面、という動作は変えていない。予定の詳細画面の地図アイコン（`MapLinkIcon`）も変更していない

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功。実物の `MapNameLink` を SSR で描画し、ホーム4行・カレンダーのリスト（今後の予定3件・過去の予定4件。場所名なしで集合場所名だけの予定を含む）の模擬ページを headless Chrome（320px）で実測した（`elementFromPoint` 249 か所、すべて期待どおり）
  - 横スクロールなし。名称の行は 16px 刻みで、日時の行と同じ間隔。長い名称は折り返す
  - 名称の上端 −1・−2px と下端 +1・+2px は地図リンク、−3・+3px は詳細リンクに当たる（2〜4行に折り返した名称、集合場所名だけの予定でも同じ）
  - 場所名と集合場所名の境目: 境目 −2・−1px は場所名、+0・+1・+2px は集合場所名に当たる
  - 「集合」の上端 +0・+1px、「/」の上端は詳細リンクに当たる（場所名の地図には当たらない）
  - 名称以外（予定名・日時・「集合 07:30 /」・「集合 09:00」・名称の右の空き・人数）は詳細リンクに当たる。過去の予定（`opacity-50`）でも同じで、リンクは青字・下線・`pointer-events: auto` のまま

### 既知の課題（レビューの Info）

- 当たり判定の高さは、単独の行で 20px（16px + 上下 2px）、場所名と集合場所名が続く場合はそれぞれ 18px（境目の側は広げない）。WCAG 2.5.8（ターゲットサイズ 最低限）の 24px には数値上届かないが、ユーザーの判断で、レイアウトを広げない（行の間隔を詰める）ことを優先した

---

## [Unreleased] - 2026-09-28 第11弾（カレンダーのリスト表示の地図ボタンを場所名・集合場所名のリンクに変更）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。DB 変更なし。

### Changed

- **カレンダーのリスト表示の地図の開き方**（`src/app/(main)/calendar/page.tsx`）: 予定カードの「場所」「集合場所」の地図ボタン（`EventMapLinks`）を削除し、第10弾のホームと同じく、場所名と集合場所名の文字（青字・下線）を地図リンクにした。開く先は従来どおり `buildMapHref`（地図リンクがあればそれ、なければ名称で自動検索）。`target="_blank"` / `rel="noopener noreferrer"`、読み上げ名は「{予定名}の場所「{場所名}」の地図を開く（新しいタブ）」
  - 「集合 07:30 / 」は文字のまま残し、集合場所名の部分だけをリンクにした。集合場所がない・練習なし・集合時間なしの表示は従来どおり
  - カードは元からホームと同じ構造（`Card` が `relative`、タイトルのリンクを `after:absolute after:inset-0` でカード全体に広げた形）のため構造は変えず、名称リンクを `relative z-10` で上に重ねた。名称のタップは地図だけが開き、名称以外（予定名・日時・「集合 07:30 /」・人数・空き部分）のタップは従来どおり詳細へ遷移する
  - 過去の予定（`opacity-50` で薄く表示）でも同じ動作。カード全体が薄くなるが、リンクは青字・下線のままで `pointer-events` も変わらない
- **名称リンクの共通化**: ホームの名称リンク（`MAP_NAME_LINK_CLASS` と `<a>`）を共通コンポーネント `MapNameLink`（`src/components/features/calendar/map-name-link.tsx`。props は `name` / `mapUrl` / `eventTitle` / `kind`〔`location` / `meeting`〕/ `prefix`）にし、ホーム「直近の予定」とカレンダーのリストの両方で使う。高さ 44px の行・リンクの見た目・読み上げ名・ツールチップ・開く先はホームの実装をそのまま移した。ホームはリファクタのみで、見た目と動作は変わらない（場所の行の外枠に `text-gray-400` が付いたが、リンクが `text-blue-600` で上書きするため表示は同じ）
  - （注記）第12弾で、高さ 44px の行をやめて文字の高さ（16px）にし、当たり判定は ::after で上下 2px 広げる方式に変えた
- 予定の詳細画面の地図アイコン（`MapLinkIcon`）は変更していない

### Removed

- `src/components/features/calendar/event-map-links.tsx`（`EventMapLinks`）: どこからも使われなくなったため削除した

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功。実物の `MapNameLink` を SSR で描画し、ホーム3行・カレンダーのリスト（今後の予定3件・過去の予定3件）の模擬ページを headless Chrome（320px）で実測した
  - 横スクロールなし（ページ幅 320px）。長い場所名・集合場所名・長い英字の名称は枠内で折り返す。名称リンクはすべて高さ 44px 以上
    - （注記）第12弾で行の高さを 16px に詰めたため、高さ 44px 以上ではなくなった（当たり判定は 18〜20px）
  - `elementFromPoint` で、名称の上（中央・左上・左下）は地図リンク、名称以外（予定名・日時・「集合 07:30 /」・「集合 09:00」だけの行・名称の右の余白・名称のすぐ下・人数・カードの余白）は詳細リンクに当たる。過去の予定のカードと、回帰確認したホームの行でも同じ
  - 過去の予定のリンクは、カードの不透明度 0.5 の中でも青字・下線・`pointer-events: auto` のまま

### 既知の課題（レビューの Suggestion）

- 過去の予定は既存の仕様（カード全体に `opacity-50`）により、名称リンクの青字と背景のコントラストが約 2.3:1 になる（下線があるためリンクとは判別できる）
- 名称にマウスを乗せても、カード全体の hover 表示（`hover:bg-gray-50`）が出る

---

## [Unreleased] - 2026-09-28 第10弾（ホーム「直近の予定」の地図ボタンを場所名・集合場所名のリンクに変更）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。DB 変更なし。

### Changed

- **ホーム「直近の予定」の地図の開き方**（`src/app/(main)/home/page.tsx`）: 「場所」「集合場所」の地図ボタン（`EventMapLinks`）を削除し、場所名と集合場所名の文字（青字・下線）を地図リンクにした。開く先は従来どおり `buildMapHref`（地図リンクがあればそれ、なければ名称で自動検索）。`target="_blank"` / `rel="noopener noreferrer"`、読み上げ名は「{予定名}の場所「{場所名}」の地図を開く（新しいタブ）」
  - 集合時間の表示（「集合 07:30 / 集合場所名」）は残し、集合場所名の部分だけをリンクにした。集合場所がない・練習なし・集合時間なしの表示は従来どおり
  - カードは詳細へのリンク（タイトルのリンクを `after:absolute inset-0` で行全体に広げた形）のため、`<a>` は入れ子にせず、名称リンクを `relative z-10` で上に重ねた。名称のタップは地図だけが開き、名称以外のタップは従来どおり詳細へ遷移する
  - タップしやすさのため、名称の行は高さ 44px 以上にしてリンクを行の高さいっぱいに広げた（上下に当たり判定を広げる方式は隣の行と重なるため採らなかった）。そのぶん行の間隔が少し広がった
    - （注記）第12弾で、行の高さを文字の高さ（16px）に詰め、当たり判定を ::after で上下 2px 広げる方式に変えた。隣の行と重ならないよう、はみ出しは文字の上下の空き（2px）までにし、場所名と集合場所名の境目では props（`extendTop` / `extendBottom`）で広げない
- カレンダーのリスト（地図ボタン `EventMapLinks`）と詳細画面（地図アイコン）は変更していない
  - （注記）カレンダーのリストは第11弾で同じ名称リンクに変更し、`EventMapLinks` は削除した。名称リンクは共通コンポーネント `MapNameLink` になった

### 調査（コード変更なし）: 地図リンクがないときの自動検索 URL（1fb9247 の前後の比較）

- URL の形式は変わっていない（前後とも `https://www.google.com/maps/search/?api=1&query=`）
- query に渡す文字列も変わっていない（前後とも場所名〔集合場所名〕だけを `encodeURIComponent` したもの。ほかの情報は含めていない）
- 1fb9247 より前は、自動検索は詳細画面の場所だけ（`calendar/[eventId]/page.tsx` にインラインで組み立て）。1fb9247 で `buildMapHref`（`src/lib/utils/map-link.ts`）に集約し、ホーム・カレンダーのリスト・詳細の場所と集合場所がすべて同じ関数で組み立てるようになった。変わったのは「形式の正しい地図リンクがあればそれを開く」点だけで、自動検索の組み立て自体は同じ

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功。headless Chrome（320px）で横スクロールがないこと、`elementFromPoint` で名称の上は地図リンク、名称以外（予定名・日時・「集合 08:00 /」・空き部分）は詳細リンクに当たることを確認した

---

## [Unreleased] - 2026-09-28 第9弾（連絡一覧の並び順の既定値を「新着順」にする）

> `main` 直接コミット（CLAUDE.md の現行フロー）。ユーザーの指示によりレビューは行っていない。DB 変更なし。

### Changed

- **連絡一覧（「連絡」タブ）の並び順の既定値を「重要度順」から「新着順」に変更した**（`src/app/(main)/posts/page.tsx` の `sortMode` の初期値）。画面上の切り替え（重要度順 / 新着順）はそのまま。「未読のみ / すべて」の既定値（すべて）は変更なし。ピン留めした連絡を先頭に置く動作はどちらの並び順でも従来どおり
- 並び順は画面の state のみで保持しており（URL パラメータ・localStorage 等には保存しない）、連絡タブを開くたびに既定値（新着順）に戻る
- ホームの「最新の連絡」など、ほかの画面の並び順は変更していない

---

## [Unreleased] - 2026-09-28 第8弾（予定: 場所・集合場所の地図リンク、終了時間「未定」、作成時からの画像添付、出欠締切の廃止、ホームのアイコン色と種別バッジの統一）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔W1: 地図リンクのパスに `..` を含むものが検証を通る〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし（F-CAL-001〜004 の変更。要件定義書の F-CAL-001〜004 と DB 設計の `events` を更新）。**DB 変更あり**（`supabase/migrations/20260928000005_events_map_urls_and_deadline.sql` をリポジトリに追加。本番〔`zmzllmpqurgzrqcqybqs`〕には、maps.google.co.jp を許可ホストに追加したあと、ユーザーの確認後に Claude が `apply_migration` で適用済み）。ADR-0072。
>
> ユーザーの回答: (1) 前後関係のチェックを追加する（未定でないとき、終了が開始より前ならエラー。作成・編集とも）、(2) maps.google.co.jp も許可する（アプリ側の正規表現もマイグレーションと同じにする）、(3) ホームと詳細の種別バッジも `EVENT_TYPE_COLORS` にそろえる、(4) 画像の公開範囲（public バケット）は今回は対応しない（別作業）。

### Added

- **「場所」「集合場所」の地図リンク（任意）**（F-CAL-001、ADR-0072）: 作成・編集フォームのそれぞれに入力欄（`src/components/features/calendar/map-url-field.tsx`）を追加し、`events.location_map_url` / `meeting_place_map_url` に保存する
  - 受け付けるのは https の Google マップのリンクだけ（maps.app.goo.gl / goo.gl/maps / (www.)google.com/maps / (www.)google.co.jp/maps / maps.google.com / maps.google.co.jp）。前後の空白は取り除き、空欄は NULL。不正なら入力欄の下と送信ボタンの上にエラーを表示して保存しない
  - 検証は `src/lib/utils/map-link.ts` の純粋関数（`normalizeMapUrl` / `isValidMapUrl` / `validateEventMapUrls`）。DB の CHECK と同じ正規表現（i フラグ）に加えて、`new URL()` で正規化した後の hostname / pathname で再判定する（maps.app.goo.gl はホストだけで可、goo.gl・(www.)google.com・(www.)google.co.jp は `/maps` 配下のみ、maps.google.com・maps.google.co.jp は `/` と `/maps` 配下のみ）
  - 表示は `buildMapHref`（地図リンクが判定に通ればそれを、なければ名前で Google マップを検索）。予定の詳細は場所・集合場所の横の地図アイコン（`map-link-icon.tsx`、44×44px）、ホーム「直近の予定」とカレンダーのリスト表示は「場所」「集合場所」のボタン（`event-map-links.tsx`、高さ44px。読み上げ名は「〇〇の場所の地図を開く（新しいタブ）」）。外部リンクは `target="_blank" rel="noopener noreferrer"`
    - （注記）ホームは第10弾、カレンダーのリストは第11弾で、ボタンをやめて場所名・集合場所名の文字を地図リンク（`MapNameLink`）にした。`event-map-links.tsx` は第11弾で削除した
  - 複製でもコピーする。繰り返し予定は親の予定の列として、場所・集合場所と同じに扱う
- **終了時間「未定」**（F-CAL-001、ADR-0072）: 作成・編集フォームの終了時間の下に「未定」のチェックボックス（44px）を追加した。選ぶと `end_at` を NULL で保存する（終日・練習なしは従来どおり）。編集画面は `end_at` が NULL の予定を未定の状態で開き、複製でも未定をコピーする
- **時間帯の表示の共通関数 `formatEventTimeRange`**（`src/lib/utils/event-time.ts`）: 「09:00〜12:00」、未定なら「09:00〜未定」、終了が別の日の既存データは「22:00〜10/4 01:00」。予定の詳細・ホーム・カレンダーのリスト・作成/編集時の通知文で使う
- **終了と開始の前後関係のチェック**（ユーザーの回答 (1)）: 未定でも終日でもないとき、終了が開始より前なら「終了時間は開始時間より後にしてください」で保存しない（作成・編集とも。`isEndTimeBeforeStart`）
- **作成時の画像添付**（F-CAL-001、ADR-0072）: 作成モーダルに添付画像欄（`pending-attachment-picker.tsx`。練習なしを除く全種別）を追加した。選んだ画像は手元に保持してプレビューし、予定の作成に成功してから既存の `uploadEventAttachment`（stripExif を含む）で1枚ずつアップロードする。繰り返し予定は作成した行（親の予定）に添付する。アップロードに失敗しても予定の作成は取り消さず、「予定は作成しました。画像N枚中M枚のアップロードに失敗しました」と表示し、「閉じる」でカレンダーに戻る。プレビューの objectURL は取り消し時とモーダルを閉じた時に解放する。枚数・サイズの上限は編集側と同じく設けない
- 共通コンポーネント `EventTypeBadge`（`src/components/features/calendar/event-type-badge.tsx`）と型 `PendingEventImage`（`src/types/index.ts`）

### Changed

- **ホーム「直近の予定」のアイコン色**（F-CAL-002）: 固定の緑から、カレンダーの種別色（`EVENT_TYPE_COLORS` の bg / text。練習試合は薄い緑）にした
- **ホームと予定の詳細の種別バッジ**（ユーザーの回答 (3)）: `Badge` の variant（練習は青・公式戦は赤・ほかは灰）から、カレンダーと同じ `EventTypeBadge`（`EVENT_TYPE_COLORS`）にした。詳細だけ文字を text-xs にしている
- **時間帯の表示**: カレンダーのリスト表示の「09:00 - 12:00」を「09:00〜12:00」に、予定の詳細の開始日時と「〜 終了日時」の2行を「2026年10月3日（土）09:00〜12:00」の1行にした
- **ホームとカレンダーのリストの行の作り**: 行全体が詳細へのリンク（`<Link>` で行を包む）だったのを、タイトルのリンクを `after:absolute after:inset-0` で行全体に広げる形にした（地図ボタンを置くため。`<a>` の入れ子を避ける）。行のどこをタップしても詳細に移動する点は変わらない。読み上げでのリンク名はタイトルだけになった
- **編集モーダルの添付欄**: 練習なしのときは出さないようにした（作成モーダルと同じ条件）。添付欄の見出しを `<label>` から `<p>` にした（どの入力欄とも結びついていなかったため）
- **作成モーダルの送信中の操作**: 送信中（予定の作成・画像のアップロード中）は閉じるボタンとキャンセルを押せないようにした（作成途中に閉じるとカレンダーが更新されないため）
- 型 `Event`（`src/types/index.ts`）と `createEvent` / `updateEvent`（`src/lib/supabase/queries/events.ts`）: `end_at` を `string | null` に、地図リンクの2列を追加、`rsvp_deadline` を削除。ホーム用の `getUpcomingEventsWithMeeting` は地図リンクの2列も取得する
- DB（`20260928000005`）: `events` に `location_map_url` / `meeting_place_map_url`（TEXT、NULL 可）と CHECK 制約 `events_location_map_url_format` / `events_meeting_place_map_url_format`（2000文字以下・空白/制御文字なし・許可ホストの正規表現。ホストの直後は `/` `?` `#` か末尾）を追加。`end_at` に COMMENT（NULL = 未定）を追加（DB の対応は不要だった）
- 要件定義書: F-CAL-001（地図リンク・終了時間「未定」と前後チェック・画像添付）、F-CAL-002（種別の配色の統一・「09:00〜未定」）、F-CAL-003（「出欠の締切日時を設定可能」を削除し、締切を設けないと明記）、F-CAL-004、DB 設計の `events`（地図リンクの2列、`ends_at` の NULL の意味、`rsvp_deadline` は廃止）を更新した。ADR-0037 に注記

### Removed

- **出欠締切**（F-CAL-003、ADR-0072）: 作成・編集フォームの締切の入力、予定の詳細の締切表示（「締切済み」を含む）、出欠回答画面の「出欠回答は締め切りました」の表示と回答不可の制御（`isRsvpClosed`）を削除した。既に締切が設定されている予定も締め切らない。アプリは `rsvp_deadline` を読み書きしない
  - DB（`20260928000005`）: 列は削除せず、既存の値を NULL にし（本番で対象は1件）、COMMENT で「廃止（未使用）」と明記した。リポジトリのマイグレーションに締切で回答を拒否する RLS・トリガ・関数はなかった
  - 予定の詳細の「集合情報」カードの表示条件から締切を外した。本番の締切はすべて NULL のため、カードの出方は変わらない

### Fixed

- **レビュー #1 の W1: 地図リンクのパスに `..` を含むものが検証を通った**: `https://goo.gl/maps/../abcd`・`https://goo.gl/maps/%2e%2e/abcd`（開くと汎用の短縮 URL `https://goo.gl/abcd`）や `https://google.com/maps/../url?q=…`（Google のリダイレクトページ）が正規表現のチェックを通っていた。上の正規化後の再判定を加えて拒否するようにした。あわせて `https://maps.google.com/url?q=…` などのリダイレクト経路も拒否する。表示時の `buildMapHref` も同じ判定を通るため、DB に既にある値にも効く（判定に通らなければ名前での検索に切り替わる）

### 判断した点

- 前後関係のチェックで**同時刻は許可する**（終日・練習なしは開始と同じ値を終了に入れて保存しており、これまで前後のチェックがなく同時刻のデータがあり得るため。未定を外したときの終了時刻の初期値も開始時刻になる）
- **地図リンクだけを入れて場所名（集合場所名）が空ならエラー**にする（名前がないと地図リンクを表示する場所がないため）
- **練習なしでは集合場所の地図リンクを NULL にする**（練習なしでは集合場所を入力しないため）。場所の地図リンクは練習なしでも保存する
- **地図リンクの判定はアプリ側が DB の CHECK より厳しい**（正規化後のパスで再判定。maps.google.* は `/` と `/maps` 配下のみ）。DB の CHECK はユーザー承認済みのまま変えていない
- **`rsvp_deadline IS NULL` の CHECK は入れない**（マイグレーションの適用からアプリの push までの間は旧アプリが締切を書き込めるため）
- ホームとカレンダーのリストでは、集合場所に加えて場所にも地図ボタンを付けた。集合場所のボタンは、従来どおり集合時間があって集合場所が表示されているときだけ出る
  - （注記）地図ボタンは第10弾（ホーム）・第11弾（カレンダーのリスト）で場所名・集合場所名のリンクに置き換えた。集合場所名のリンクが出る条件は同じ
- 送信中はモーダルを閉じられないようにした

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- scratchpad で jiti により実物の `map-link.ts` / `event-time.ts` / `recurrence.ts` を実行した。地図リンクはマイグレーションと同じ許可15例・拒否29例（`..` 入り・`%2e%2e`・`/url` などを含む）と、maps.google.* の `/`・`/?q=`・`/maps?q=` の許可、`/url?q=` の拒否、空白の除去・空欄の NULL・場所名なしのエラー、`buildMapHref` が不正な既存値で名前検索に切り替わること、「09:00〜未定」の表示、同時刻の許可・1分前のエラー、`end_at` が NULL の繰り返し予定を展開すると3回とも NULL のまま「09:00〜未定」になることを確認した
- マイグレーションをローカルの使い捨て PostgreSQL 16 で2回適用し（冪等）、CHECK 制約の許可・拒否（2列とも）と `end_at = NULL` の INSERT を確認した
- 作成モーダル（未定の予定の複製）とホーム・リスト・詳細の行を SSR で描画し、headless Chrome の幅 320px で実測した（横スクロールなし、地図ボタンは高さ44px で1行に収まる、場所の文字のタップは詳細へのリンクに、地図ボタンのタップはボタンに当たる、「未定」にチェックが入り終了時間が無効で開く、締切の欄がない）
- `src` に `rsvp` の参照が残っていないことを確認した

### 予定（push 後）

- アプリの push 後に、`20260928000005` の `rsvp_deadline` を NULL にする UPDATE（`UPDATE events SET rsvp_deadline = NULL WHERE rsvp_deadline IS NOT NULL;`）をもう一度実行する。マイグレーションの適用から push までの間に旧アプリが書き込んだ締切を消すため（冪等）

### 既知の課題（本コミットのスコープ外、ADR-0072）

- 画像バケット `event-attachments` は public のため、URL を知っていればチーム外からも画像を見られる。全種別で添付できるようになり、子供が写る画像が増えうる（CLAUDE.md の「子供の写真はチームメンバーのみ閲覧可」との関係。ユーザーの回答 (4) で別作業）
- HEIC / HEIF は `stripExif` で変換できず、EXIF（位置情報など）が残る
- 練習なしの予定に既にある画像は、編集モーダルに添付欄が出ないため消せない（詳細画面には表示される）
- 編集モーダルの既存画像の削除ボタンが 24px のまま（作成モーダルの取り消しボタンは 44px）
- 編集で場所を空にしても `location` が消えない（空欄を `undefined` で送るため更新されない。以前から）
- `..%2f` のように `%2f` を含むパスは、ブラウザの正規化ではパスの区切りとして扱われないため判定を通る（遷移先のサーバーの解釈次第。レビューの Info）

---

## [Unreleased] - 2026-09-28 第7弾（ピン留めした商品を非公開にしたとき、おすすめ欄・お知らせから外し、詳細は「商品が見つかりません」にする）

> `main` 直接コミット（CLAUDE.md の現行フロー）。**ユーザーの指示により reviewer のレビューは行っていない**。機能IDの追加なし（F-SHOP-003 / F-SHOP-004 の表示の修正。要件定義書の両機能に非公開商品の扱いを追記）。**DB 変更なし**（RLS も変更していない）。第4弾（ADR-0070）の既知の課題「ピン留めした商品を非公開にすると…」の解消。

### Fixed

- **ピン留めした商品を非公開にすると、一般ユーザーのおすすめ欄に空のカード（商品名が空・「¥〜」・プレースホルダー画像）が出た**（F-SHOP-003 / F-SHOP-004）: `20260928000003` 以降、`shop_products` の SELECT は「公開中 or サイト管理者」のため、一般ユーザーが読むとピン留めの埋め込み `shop_products` が null になっていた
  - `getTeamPinnedProducts`（`src/lib/supabase/queries/shop.ts`）の埋め込みを `shop_products!inner(...)` にし、`.eq("shop_products.is_active", true)` を加えた。RLS で商品が見えないピン留めは行ごと除外され、非公開商品も読めるサイト管理者でも公開中の商品だけになる（埋め込みへのフィルタは `!inner` と組み合わせたときだけ親行を絞り込む。通常の埋め込みのままだと親行が残り、埋め込みが null になる）。戻り値は型 `VisibleTeamPinnedProduct[]`（`product` が必ずある）
  - 取得後にも同じ条件で絞り込む純粋関数 `isVisiblePinnedProduct` / `filterVisiblePinnedProducts` を `src/lib/utils/shop-pinned-products.ts` に追加し、クエリ関数と、買い物画面のおすすめ欄（`src/app/(main)/shop/page.tsx`）・ホームのおすすめ商品（`src/app/(main)/home/page.tsx`）の両方で使う。ホームは絞り込んでから先頭3件を選ぶため、非公開分があっても公開中のピン留めで3件を埋める
  - ピン留めとコメントのデータは削除しない。商品を再公開すれば元どおり表示される
- **非公開・削除済みの商品の詳細ページを通知や古いリンクから開くとエラー画面になった**（`src/app/(main)/shop/[productId]/page.tsx`）: `getShopProduct` を `.single()` から `.maybeSingle()` にし、該当行がなければ null を返すようにした（戻り値 `ShopProduct | null`）。画面の既存の「商品が見つかりません」の表示に乗る。通信エラーなどそのほかのエラーは従来どおりエラー表示
- **商品詳細のピン留め情報の取得を1件取得にした**: 新設の `getTeamPinForProduct(teamId, productId)`（`team_pinned_products` を `team_id` / `product_id` で `.maybeSingle()`。商品の公開状態では絞り込まない）を使う。サイト管理者が非公開商品の詳細を開いたときも、ピン留めが残っていればコメントと削除ボタンが表示され、未ピン留めと誤認して重複登録（`UNIQUE(team_id, product_id)` 違反）に進むことがない。商品が見つからない場合はピン留めを取得しない

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- scratchpad で jiti により実物の `src/lib/supabase/queries/shop.ts` を、実物の supabase-js（2.101.0）と `fetch` のスタブで実行した。`getTeamPinnedProducts` の URL が `select=*,shop_products!inner(...)...&team_id=eq.<id>&shop_products.is_active=eq.true&order=sort_order.asc` になること、応答に商品 null・非公開が混ざっても公開中だけを返すこと、再公開後は同じピン留めが返ること、`getShopProduct` が 0 件で null・1 件で商品・500 で例外になること、`getTeamPinForProduct` が商品を埋め込まず 1 件または null を返すことを確認した
- ピン留めの件数上限はコード・DB とも存在しない（`UNIQUE(team_id, product_id)` のみ）。上限判定を追加する場合は、表示用の `getTeamPinnedProducts` ではなく `team_pinned_products` の実データ数で数えること（関数のコメントに明記）

---

## [Unreleased] - 2026-09-28 第6弾（商品リクエストの宛先をサイト管理者にする。全チーム分がサイト管理者に直接届き、承認・却下もサイト管理者だけが行う）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし（F-SHOP-007 の宛先・権限の変更。要件定義書に F-SHOP-007 の仕様を追記）。**DB 変更あり**（`supabase/migrations/20260928000004_product_requests_site_admin.sql` をリポジトリに追加。本番〔`zmzllmpqurgzrqcqybqs`〕には、ユーザーの確認後に Claude が `apply_migration` で適用済み）。ADR-0071。

### Added

- **DB 関数 `public.get_product_requests_for_site_admin()`**（`supabase/migrations/20260928000004_product_requests_site_admin.sql`、ADR-0071。ユーザーが採用した追加の1点目）: 全チームの商品リクエストを、チーム名（`team_name`）とリクエスト者の表示名（`requester_name`）付きで新しい順に返す（引数なし）。`users` / `teams` の RLS をサイト管理者向けに広げると `users` の email / phone なども全チーム分読めてしまうため、RLS は広げず SECURITY DEFINER の関数で一覧に必要な列だけを返す（`SET search_path = pg_catalog, public`）。サイト管理者以外が呼ぶと 0 行ではなく例外（42501）。**EXECUTE は authenticated のみ**（PUBLIC・anon・service_role から剥がした）
- 要件定義書: 3.12 に F-SHOP-007（商品追加リクエスト）の仕様（宛先・対応者・本人の閲覧・通知なし）を追記し、2.1 のサイト管理者の役割に商品リクエストの承認・却下を加え、2.2 の権限マトリクスに「商品リクエストの送信」「商品リクエストの承認・却下」の2行を追加した（承認・却下はサイト管理者のみで、表中のどの役割・チーム管理者も不可。注記に追加）。5.1（セキュリティ要件）は変更していない。画面一覧の48番「商品管理」の説明にリクエストの承認・却下を加えた

### Changed

- **`product_requests` の RLS を作り直した**（F-SHOP-007、同マイグレーション）: SELECT / UPDATE（と ALL）のポリシーを名前に依存せず全削除し、次で再作成した。INSERT（`product_requests_insert_member`: 本人名義かつ在籍チーム）は変更なし
  - SELECT: リクエストした本人の行、またはサイト管理者なら全チーム分（`product_requests_select_own_or_site_admin`: `requested_by = auth.uid() OR is_site_admin()`）。以前は在籍チームメンバー全員がチームのリクエストを全件読めた
  - UPDATE（承認・却下）: サイト管理者のみ（`product_requests_update_site_admin`。USING / WITH CHECK とも `is_site_admin()`）。以前はそのチームのチーム管理者（`team_members.is_admin`）
  - チーム管理者・同じチームの他のメンバーは、閲覧も更新もできなくなった
- **UPDATE できる列を `status` だけにした**（同マイグレーション、ADR-0071。ユーザーが採用した追加の2点目）: anon / authenticated からテーブル単位の UPDATE を剥がし、authenticated に `UPDATE (status)` だけを付与した。RLS は行単位の制御しかできず、UPDATE ポリシーだけではサイト管理者が商品名・URL・チーム・リクエスト者まで書き換えられるため。アプリの更新は `.update({ status })` だけなので影響しない
- **商品管理画面のリクエスト一覧を全チーム分にした**（`src/app/(main)/admin/shop/page.tsx`、`src/lib/supabase/queries/product-requests.ts`）: `getProductRequests(teamId)` を、`supabase.rpc("get_product_requests_for_site_admin")` を呼ぶ `getProductRequestsForSiteAdmin()` に置き換えた。戻り値は `unknown` として受け、型ガード（`isProductRequest`。`status` の3値、`team_name` / `requester_name` の null を含む）で検証し、形の合わない行があればエラーにする（黙って落とさない）
  - `useCurrentTeam`（`currentTeam` / `teamLoading`）への依存を外した。データ取得は所属チームの確定を待たない
  - 各リクエストにチーム名を表示する（「チーム名 · リクエスト者名」の行と日時の行に分けた）。取得できない場合は「チーム不明」「不明」
  - 説明文を「全チームのメンバーからの商品追加リクエストです。…」にした
  - 承認・却下ボタンの表示条件は変えていない（画面自体がサイト管理者専用のため）
- **型 `ProductRequest`**（`src/types/index.ts`）: 関数の戻り値に合わせ、`team_name` / `requester_name`（いずれも `string | null`）を追加し、`users` の埋め込み（`users.display_name`）を削除した
- **`createProductRequest` から読み戻し（RETURNING の `.select()`）を外した**（`src/lib/supabase/queries/product-requests.ts`）: 登録結果は画面で使っておらず、型から `users` の埋め込みも消えたため、`Promise<void>` を返す。読み戻しを残しても本人の行は新しい SELECT ポリシーで読めるが、INSERT が SELECT ポリシーに依存しなくなる
- `updateProductRequestStatus` のコメントを「サイト管理者のみ（RLS と列権限で制限）」にした（処理は変更なし）

### Fixed

- **サイト管理者が他チームの商品リクエストを見られず、チーム管理者でなければ承認・却下もできなかった**（第4弾の既知の課題、ADR-0070）: 上の RLS と一覧の変更で、全チーム分がサイト管理者に届き、サイト管理者が承認・却下できるようになった
- **「買い物」画面の商品リクエストの説明文「ショップに追加してほしい商品をサイト管理者に伝えられます」**（`src/app/(main)/shop/page.tsx`）が実態（各チームのチーム管理者に届く）と合っていなかった: 宛先がサイト管理者になったため、文言を変えずに実態と一致した

### 検証

- `npx tsc --noEmit`、変更したファイルと `src/app/(main)/shop/page.tsx` への `npx eslint` は成功（エラー・警告 0 件）
- `grep` で `getProductRequests` の参照が残っていないこと、`product_requests` を参照するのは上のファイルと `src/lib/utils/url.ts`（コメントのみ）だけであることを確認した
- 商品リクエストの作成時・承認/却下時の通知の仕組みはないことを確認した（`src` と `supabase/functions` の grep、`20260923000002` / `20260928000004` にトリガなし）。通知は追加していない
- 本番（`zmzllmpqurgzrqcqybqs`）でポリシー・列権限・関数の適用を確認した（親が確認）

### 既知の課題（本コミットのスコープ外、ADR-0071）

- INSERT で `status` / `created_at` を指定できる。INSERT ポリシーは本人名義と在籍チームだけを見るため、PostgREST を直接呼べば `status = 'approved'` などのリクエストや、作成日時を偽ったリクエストを作れる（列単位の INSERT 権限やトリガでの固定はしていない）
- `get_product_requests_for_site_admin()` の結果には PostgREST の件数上限（`max_rows`）がかかり、ページングがない。上限を超えると古いリクエストが一覧に出ない

---

## [Unreleased] - 2026-09-28 第5弾（要件定義書・CLAUDE.md の管理者の呼び方を実装に合わせる）

> `main` 直接コミット（CLAUDE.md の現行フロー）。ドキュメントの文言修正のみ（コード・DB の変更なし。要件の中身は変えていない）。

### Changed

- **会計データの権限の記述**（要件定義書 5.1、CLAUDE.md のセキュリティ要件）: 「在籍中のサイト管理者・監督・会長・副会長・会計のみ」の「サイト管理者」を「チーム管理者」にした。第4弾でサイト管理者を全チーム横断の管理者（`platform_admins`）と定義したため、チーム単位の `team_members.is_admin` を指すこの記述とずれていた。実装（会計テーブルの RLS はチーム管理者を判定）に合わせるだけで、権限は変えていない
- **要件定義書に残っていた「システム管理者」4か所**を置き換えた
  - F-SHOP-004（登録しただけの商品はお知らせに出ない）→ サイト管理者
  - DB 設計の `shop_products.created_by` の説明 → サイト管理者
  - 画面一覧の48番「商品管理」→ サイト管理者（商品の登録・編集・削除・カテゴリ管理の画面で、第4弾でサイト管理者専用にした `/admin/shop` にあたるため）
  - F-KIDS-001 のカードのランクアップ条件 → サイト管理者（条件はチームごとの設定や承認ではなく、全チーム共通。実装も `src/app/(main)/kids/card/[playerId]/page.tsx` に全チーム共通の値として固定されている）
- 修正後、要件定義書と CLAUDE.md に「システム管理者」が残っていないことを grep で確認した（旧ロール名 `system_admin` の記述は対象外）

---

## [Unreleased] - 2026-09-28 第4弾（全チーム横断の「サイト管理者」を新設し、ショップの商品管理をサイト管理者だけにする）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし（F-SHOP-001 / F-SHOP-005 の権限変更）。**DB 変更あり**（`supabase/migrations/20260928000003_site_admin_and_shop.sql` をリポジトリに追加。本番〔`zmzllmpqurgzrqcqybqs`〕にはユーザーが適用済み）。ADR-0070。

### Added

- **`platform_admins` テーブル**（`supabase/migrations/20260928000003_site_admin_and_shop.sql`、ADR-0070）: チームに属さない全チーム横断のサイト管理者。登録・削除は SQL Editor からのみ（書き込みポリシーなし、anon / authenticated の書き込み権限を REVOKE）。RLS は本人の行の SELECT のみ。本番の登録は1名
- **DB 関数 `public.is_site_admin()`**（同マイグレーション）: `auth.uid()` が `platform_admins` に登録済みかを返す（SECURITY DEFINER・STABLE・`SET search_path = pg_catalog, public`）。EXECUTE は authenticated / service_role のみ（anon は不可）。RLS とアプリの RPC の両方で使う
- **フック `useSiteAdmin`**（`src/hooks/useSiteAdmin.ts`）: `supabase.rpc("is_site_admin")` をマウント時に1回呼んで `{ isSiteAdmin, isLoading }` を返す。エラーや例外（通信失敗）は false にし、`isLoading` は必ず false に戻す（fail-closed）。チーム管理者（`team_members.is_admin`）とは別の権限

### Changed

- **ショップ4テーブルの書き込みをサイト管理者だけにした**（F-SHOP-001 / F-SHOP-005、同マイグレーション）: `shop_categories` / `shop_products` / `shop_product_images` / `shop_product_links` の SELECT 以外のポリシーを名前に依存せず全削除し、INSERT / UPDATE / DELETE を `is_site_admin()` だけで再作成した（`*_site_admin`。UPDATE は WITH CHECK も同条件）。以前は「いずれかのチームのチーム管理者」が書き込めた
- **`shop_products` の SELECT を「公開中（`is_active = true`）の商品、またはサイト管理者」に絞った**（`shop_products_select_active_or_site_admin`）。以前は認証済み全員が非公開の商品も閲覧できた。`shop_categories` / `shop_product_images` / `shop_product_links` の SELECT は変更なし
- **`team-assets` バケットの `shop/` パス**（同マイグレーション）: 4ポリシー（admins can read / upload / update / delete）の `shop/` 枝を `is_site_admin()` に置き換えた。`{teamId}/...` 枝（在籍中の director / チーム管理者）は変更なし。バケットは public のまま
- **「買い物」画面の「商品管理」リンクをサイト管理者にだけ表示する**（`src/app/(main)/shop/page.tsx`）: 判定を `currentMembership?.is_admin` から `useSiteAdmin` の `isSiteAdmin` に変えた
- **商品管理画面 `/admin/shop` のガード**（`src/app/(main)/admin/shop/page.tsx`）: `usePermission.canManageShop` から `useSiteAdmin` に変えた。判定中はリダイレクトもデータ取得もせずローディング表示、判定後にサイト管理者でなければ `/shop` へリダイレクトしてデータを取得しない。サイト管理者の判定にチームへの所属は使わない（データ取得は、商品リクエストがチーム単位のため所属チームの確定を待ってから行う）
- **`usePermission` から `canManageShop` を削除した**（`src/hooks/usePermission.ts`）: `usePermission` はチーム内の権限判定専用とする
- 要件定義書: 2.1 にサイト管理者（`platform_admins`）を追加し、2.2 の「商品管理（登録・編集・削除）」をサイト管理者のみにした。F-SHOP-001 / F-SHOP-005 / 5.1 の「システム管理者」を「サイト管理者」にした（5.1 は名称の置き換えのみ。ユーザーの指示による）
- チームおすすめ（`team_pinned_products`。ピン留め・コメント）はチーム単位の機能のため変更していない

### Fixed

- **全チームの役員が全チーム共通のショップ商品を編集できた**（ADR-0069 の既知の課題、ADR-0070）: 上の RLS の変更で、商品・カテゴリ・画像・購入リンクと商品画像の保存先を編集できるのはサイト管理者だけになった

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- `grep -rn "canManageShop" src` は0件。`/admin/shop` への入口は「買い物」画面のリンク1か所のみ
- 本番（`zmzllmpqurgzrqcqybqs`）で `platform_admins` が1名・RLS 有効・ポリシーは select_own のみ、`is_site_admin()` は authenticated だけが実行できること、ショップ4テーブルの書き込みポリシーが `*_site_admin` だけであること、`team-assets` の `shop/` パスの書き込みが `is_site_admin()` だけであることを確認した（親が確認）
- 買い物画面の商品一覧は `getShopProducts` の `.eq("is_active", true)` で公開中だけを取得しており、SELECT の制限の前後で表示は変わらない

### 既知の課題（本コミットのスコープ外、ADR-0070）

- 商品管理画面の商品リクエストは `currentTeam` の分しか取得せず、承認・却下の RLS（`product_requests_update_admin`）もチーム管理者限定。そのため、サイト管理者は他チームのリクエストを見られず、チーム管理者でなければ承認・却下もできない（**2026-09-28 第6弾で解消済み**: 全チーム分を `get_product_requests_for_site_admin()` で取得し、承認・却下の RLS をサイト管理者だけにした。`20260928000004`、ADR-0071）
- 商品リクエストの説明文「サイト管理者に伝えられます」（`src/app/(main)/shop/page.tsx`）は、上の課題が解消するまで実態と合わない（**2026-09-28 第6弾で解消済み**: 宛先がサイト管理者になり、文言を変えずに実態と一致した）
- ピン留めした商品を非公開にすると、一般ユーザーのおすすめ欄に空のカードが出て、詳細ページはエラーになる（`20260928000003` の SELECT 制限による後退で、本番ではすでに起こりうる状態）（**2026-09-28 第7弾で解消済み**: おすすめ欄・ホームのお知らせは公開中の商品のピン留めだけを表示し、非公開商品の詳細は「商品が見つかりません」を表示する。ピン留めデータは保持）
- `useSiteAdmin` はセッションの復元に失敗すると false になり、サイト管理者本人でも `/admin/shop` から `/shop` に戻される（fail-closed）
- バグ報告の説明文「サイト管理者に報告できます」（`src/app/(main)/bugs/page.tsx`）は、実際にはチーム管理者（`team_members.is_admin`）に届く

---

## [Unreleased] - 2026-09-28 第3弾（退団済みメンバーの再参加で、チーム管理者の個別付与を引き継がない）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning 1件: 再参加前のスナップショットの型が `src/types/index.ts` と `route.ts` の交差型の2か所に分かれていた〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。**DB 変更あり**（`supabase/migrations/20260928000002_rejoin_reset_admin_manual.sql`。本番〔`zmzllmpqurgzrqcqybqs`〕には push の前に apply_migration で適用済み）。第2弾（チーム管理者の自動付与と個別付与）の後に適用する。

### Changed

- **DB 関数 `public.rejoin_team_member` を置き換え、再参加時に `is_admin_manual = false` にする**（F-AUTH-003 / F-AUTH-004、`supabase/migrations/20260928000002_rejoin_reset_admin_manual.sql`、ADR-0067 の 2026-09-28 の注記）: SET に `is_admin_manual = false` を追加した。それ以外（`permission_group = 'parent'`・`is_admin = false`・役職由来の情報を NULL・`joined_at` / `created_at` を DB の `now()` など）と、実行権限（`service_role` のみ）は `20260926000001` と同じ。冪等（CREATE OR REPLACE と REVOKE / GRANT の再掲）
- **再参加の途中失敗時の巻き戻しで、チーム管理者の個別付与を元の値に戻す**（`src/app/api/teams/join/route.ts`）: `restoreRetiredMembership` は `is_admin` を書かず、再参加前に取得した `is_admin_manual` を明示的に書き戻す。`is_admin` を直接書くと DB トリガ（`sync_is_admin_team_members`）の互換の読み替えで `is_admin_manual` が上書きされるため。再参加前の取得（select）から `is_admin` を外し、`is_admin_manual` を加えた
- 型 `TeamMemberRejoinSnapshot`（`src/types/index.ts`）: `is_admin` を外して `is_admin_manual` を追加し、説明を実態に合わせた

### Fixed

- **以前チーム管理者の個別付与を受けていた人が、退団後に招待リンクから再参加するとチーム管理者に戻っていた**（F-AUTH-004、ADR-0067 の 2026-09-28 の注記。ユーザー決定: 以前の管理者権限は引き継がない）: `20260928000001` は退団済みの行の `is_admin_manual` を保持する方針で、`rejoin_team_member` の `is_admin = false` は、退団済みの行が既に `is_admin = false` のためトリガの読み替えが働かず、`is_admin_manual = true` が残っていた。承認不要のチームでは再参加した時点で、承認制のチームでは承認された時点でチーム管理者になっていた。再参加の経路では `20260928000001` の「再入団時に復帰」を採らず、新規参加と同じ状態（保護者・チーム管理者なし）から始める。必要なら現在のチーム管理者が「管理者設定」で付け直す

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- ローカルの PostgreSQL 16 に `20260926000001` → `20260928000001` → `20260928000002` を適用し、service_role で確認した
  - 適用前: 個別付与ありの退団者が再参加すると `is_admin = true` / `is_admin_manual = true`（承認不要）、承認後に `is_admin = true`（承認制）になることを再現
  - 適用後: 再参加で `is_admin = false` / `is_admin_manual = false`（承認不要・承認制とも。承認後も false）。巻き戻しで `is_admin_manual = true`・退団済み・元の役割に戻る。再参加後に `is_admin_manual = true` にすると `is_admin = true` になる（個別付与はできる）
  - 再適用が成功すること（冪等）と、関数の実行権限が `service_role`（と所有者）だけであることを確認
- 退団済みの行の `is_admin_manual` を false にする既存データの UPDATE は入れていない（退団済みの行は `is_admin` が常に false で、在籍に戻るアプリ上の経路は `rejoin_team_member` だけのため。本番の退団済みメンバーは0件）

---

## [Unreleased] - 2026-09-28 第2弾（「サイト管理者」を「チーム管理者」にし、役員〔監督・会長・副会長〕には自動付与、役員以外は個別付与にする）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning 1件: `is_admin` を「サイト管理者」と呼ぶコメントが `roles.ts`・`usePermission.ts` などに残っていた〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。**DB 変更あり**（`supabase/migrations/20260928000001_team_admin_auto_grant.sql` をリポジトリに追加。本番〔`zmzllmpqurgzrqcqybqs`〕にはユーザーが適用済み。`supabase_migrations.schema_migrations` には記録なし）。

### Added

- **`team_members.is_admin_manual`（BOOLEAN NOT NULL DEFAULT false）**（`supabase/migrations/20260928000001_team_admin_auto_grant.sql`、ADR-0069）: チーム管理者の個別付与フラグ。役員以外に付与する場合に true
- **DB 関数 `public.is_officer_role(text)`**（同マイグレーション）: 役員（`director` / `president` / `vice_president`）の判定。アプリの `OFFICER_ROLES` / `isOfficerRole`（`src/lib/utils/roles.ts`、新規追加）と条件を一致させる
- **BEFORE INSERT / UPDATE トリガ `sync_is_admin_team_members`（関数 `team_members_sync_is_admin`）**（同マイグレーション、ADR-0069）: `is_admin` を常に `is_active AND (役員 OR is_admin_manual)` に正規化する。アプリから `is_admin` を直接更新しない
  - 互換の読み替え: `is_admin = true` で INSERT された役員以外（`/api/teams/create` のチーム作成者）は `is_admin_manual = true` として扱う。UPDATE で `is_admin_manual` を触らずに `is_admin` だけを変えた場合は、その値を `is_admin_manual` に読み替える
- **AFTER UPDATE トリガ `guard_last_admin_team_members`（関数 `team_members_guard_last_admin`、SECURITY DEFINER）**（同マイグレーション、ADR-0069）: 在籍中のチーム管理者が外れる UPDATE（役割変更・個別解除・退会）で、そのチームの在籍中のチーム管理者が0人になる場合に P0001「チーム管理者は最低1名必要です。先に別のメンバーをチーム管理者に設定してください」で拒否する。DELETE は対象外
- 既存データの移行（同マイグレーション）: `is_admin = true` の役員以外は `is_admin_manual = true`、役員は `is_admin_manual = false`（自動付与で `is_admin = true`。移行前 false の役員もチーム管理者になる）、承認待ち・退団済みの行は `is_admin = false`（`is_admin_manual` は保持）
- **`updateMemberAdminManual`**（`src/lib/supabase/queries/members.ts`）: `is_admin_manual` を更新する。更新行数を検証して fail-loud にする（`updateMemberAdmin` を置き換え）
- 型 `TeamMember`（`src/types/index.ts`）に `is_admin_manual` を追加し、`is_admin` に「DB トリガで自動計算。直接更新しない」の説明を付けた

### Changed

- **画面上の名称「⚙サイト管理者」を「⚙チーム管理者」に統一した**（F-AUTH-006、ADR-0069）: メンバー管理（`src/app/(main)/settings/members/page.tsx`）・メンバー一覧（`src/app/(main)/members/page.tsx`）・スタッフ詳細（`src/app/(main)/members/staff/[memberId]/page.tsx`）のバッジ、マイページの所属チーム（`src/app/(main)/mypage/page.tsx`）、PC ヘッダーのユーザー表示（`src/app/(main)/layout.tsx`）、バッジ管理の説明（`src/app/(main)/settings/badges/page.tsx`）、承認・拒否時の案内（「監督またはチーム管理者に…」）、退会 API のエラー文言（`src/app/api/teams/leave/route.ts`。「チーム管理者が他にいないため退会できません。先に別のメンバーをチーム管理者に設定してください。」）。`is_admin` を指すコード中のコメントも「チーム管理者（is_admin）」にした（`roles.ts`・`usePermission.ts`・`api-auth.ts`・`bug-reports.ts`・`product-requests.ts` など）
- **メンバー管理画面の管理者ボタン**（F-AUTH-006、`src/app/(main)/settings/members/page.tsx`）: 役員の行には「管理者（役員のため自動）」と表示し、解除操作を出さない。役員以外の行は「管理者設定 / 管理者解除」で `is_admin_manual` を切り替える（`handleToggleAdminManual`。解除時は従来どおり `countAdmins` で最後の1人かを事前に確認する）。ボタンはチーム管理者にだけ表示する（従来どおり）
- **オンボーディングの役割選択の説明**（F-AUTH-002、`src/app/(auth)/onboarding/page.tsx`）: 「チーム作成者と役員（監督・会長・副会長）にはチーム管理者権限が自動で付与されます。役割はチーム内での立場を表します。」
- 要件定義書の 2.1・2.2・F-AUTH-002・F-AUTH-006・F-AUTH-007・`team_members` の DB 設計の「サイト管理者」（`is_admin` の意味）を「チーム管理者」にし、役員への自動付与と個別付与を追記した

### Fixed

- **最後のチーム管理者を役割変更で外せた／DB が拒否しても画面に理由が出なかった**（F-AUTH-006、ADR-0069）: 役割変更には最後の1人の事前チェックがなかった。DB トリガ `guard_last_admin_team_members` で拒否するようにし、`updateMemberRole`・`updateMemberAdminManual`・`deactivateMember` は `error.code === "P0001"` のとき `new Error(error.message)` にして、画面の catch（`err instanceof Error ? err.message : …`）でトリガの文言を表示する（supabase-js は `throwOnError` なしだとエラーを `Error` のインスタンスではないオブジェクトで返すため、従来は「保存に失敗しました」などの固定文言になっていた。ADR-0056 と同じ方式）

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- ローカルの PostgreSQL 16 で、唯一のチーム管理者である監督をコーチに変える UPDATE が P0001 と上の文言で拒否されることを確認した
- team_members のトリガで RAISE しているのは `guard_last_admin` だけのため、P0001 をそのまま表示しても DB 内部の英文は出ない
- 本番の `team_members` の UPDATE ポリシーは `team_members_update_admin_vp`（WITH CHECK `is_admin = false`）と `team_members_update_site_admin` の2つで、リポジトリと一致（親が確認）

### 既知の課題（本コミットのスコープ外、ADR-0069）

- `guard_last_admin` は AFTER トリガで件数を数えるだけのため、2人のチーム管理者が同時に互いを外す（または同時に退会する）と、両方の UPDATE が通って0人になりうる（ロックは入れていない）
- 役員を役員以外の役割に変えると、個別付与（`is_admin_manual`）がなければチーム管理者の自動付与が黙って外れる（確認や通知は出さない）
- 個別付与を受けた人が役員になると `is_admin_manual = true` が残る。役員の間は解除操作が出ないため、後で役員以外に戻してもチーム管理者のままになる
- ショップ商品の管理用 RLS（`shop_products` の UPDATE、`shop_product_links` の DELETE など）は「いずれかのチームで `is_admin`」を条件にしているため、自動付与により商品を編集できる人が全チームの役員に広がった（**2026-09-28 第4弾で解消済み**: 全チーム横断のサイト管理者〔`platform_admins`〕を新設し、ショップの書き込みをサイト管理者だけにした。`20260928000003`、ADR-0070）
- バグ報告（`src/app/(main)/bugs/page.tsx`）とショップ（`src/app/(main)/shop/page.tsx`）の画面文言の「サイト管理者」は据え置いた（将来新設する全チーム横断のサイト管理者を指す可能性があるため。現在の判定はどちらも `team_members.is_admin`）（ショップの商品リクエストの文言は **2026-09-28 第6弾で実態と一致**: 宛先を全チーム横断のサイト管理者にした。ADR-0071）
- 要件定義書 5.1（セキュリティ要件）と CLAUDE.md の会計データの項の「サイト管理者」は変更していない（セキュリティ要件の記述のため）

---

## [Unreleased] - 2026-09-28（メンバー管理のメンバー一覧を表示名順に表示する）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし。RLS も変更なし）。

### Added

- **表示名の比較関数 `compareMemberDisplayName`**（F-AUTH-006、`src/lib/utils/member-sort.ts`、ADR-0068）: `users.display_name` を比べて `Array.prototype.sort` に渡す比較関数。並び順は次のとおり
  1. 先頭の文字がひらがな・カタカナ・漢字の名前（`Intl.Collator("ja")` で比較）
  2. それ以外（ローマ字など）の名前（大文字小文字を区別しないアルファベット順。数字は数値として比較）
  3. 表示名が空・空白だけ・null の人（画面では「不明」と表示される）
  - 先頭の記号・句読点・空白・異体字セレクタなどは、グループの判定と比較の両方で無視する（例: 「⭐︎NOZO⭐︎」は N の位置）。記号だけの名前は元の文字列で比較する
  - 比較結果が同じなら 0 を返すため、安定ソートと組み合わせると元の順序（`created_at` 順）が保たれる

### Changed

- **メンバー管理画面の「メンバー一覧」を表示名順に表示するようにした**（F-AUTH-006、`src/app/(main)/settings/members/page.tsx`、ADR-0068）: 変更前は `getTeamMembers` の取得順（`team_members.created_at` の昇順 = 参加順）のままだった。`members` を `compareMemberDisplayName` で並べ替えた `sortedMembers`（`useMemo`）で一覧を描画する
  - 並べ替えは表示側で行う。`getTeamMembers`（`src/lib/supabase/queries/members.ts`）は会計画面（請求作成・入金状況）でも使うため、取得順は変えていない
  - 承認待ち一覧、メンバーごとの保護者の表示、保護者を選ぶ候補の並びは変えていない
  - 見出しの人数（「メンバー一覧（N名）」）は従来どおり `members.length`

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- 比較関数を単体で実行し、ひらがな・カタカナ・漢字 → ローマ字（先頭の記号は無視）→ 空・null・空白だけ、の順になることを確認した
- 単体テスト基盤には追加していない（テスト基盤が未導入。ADR-0060）

### 既知の課題（本コミットのスコープ外）

- `users` には読み（ふりがな）の列がないため、表示名の文字列だけで並べる。漢字の名前は読みの順（五十音順）ではなく、ICU の日本語照合順（おおむね先頭の字の音読みに近い順）になる。たとえば「佐藤（さとう）」と「鈴木（すずき）」は読みどおりに並ぶとは限らず、かな書きの名前と漢字の名前も読みの順には混ざらない（ADR-0068）

---

## [Unreleased] - 2026-09-26 第6弾（退団済みメンバーが同じチームの招待リンクから再参加できるようにする）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning 1件: 再参加の申請を拒否すると、申請前からの親子の紐づけと退団の記録が消える〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。**DB 変更あり**（`supabase/migrations/20260926000001_team_members_rejoin.sql`。本番〔`zmzllmpqurgzrqcqybqs`〕には push の前に適用する）。

### Added

- **`team_members.previous_left_at`（TIMESTAMPTZ、NULL 可）**（`supabase/migrations/20260926000001_team_members_rejoin.sql`、ADR-0067）: 再参加で解除する前の退団日時。承認待ちの行でこの値が NULL 以外なら再参加の申請、NULL なら新規の申請と判定できる。再参加の申請を拒否したときに `left_at` へ書き戻す。承認待ちの行でのみ意味を持ち、承認後・再退団後の値は参照しない（次の再参加で上書きされる）
- **DB 関数 `public.rejoin_team_member(p_team_id uuid, p_user_id uuid, p_is_active boolean) RETURNS SETOF team_members`**（同マイグレーション、SECURITY INVOKER、ADR-0067）: 退団済み（`is_active = false` かつ `left_at IS NOT NULL`）の行だけを条件付き UPDATE で再参加用にリセットする。対象がなければ0行を返す
  - `is_active = p_is_active`、`previous_left_at = left_at`、`left_at = NULL`
  - `permission_group = 'parent'`、`is_admin = false`、`display_title` / `experience` / `motivation` を NULL
  - `joined_at` / `created_at` を DB の `now()`
  - 実行権限は `service_role` のみ（`public`・`anon`・`authenticated` から REVOKE）
- 型 `TeamMemberRejoinSnapshot`（再参加で書き換える列を含む本人の `team_members` 行。失敗時の巻き戻しに使う）と `RejoinedTeamMember`（`rejoin_team_member` の戻り値のうち判定・巻き戻しに使う列）を追加した（`src/types/index.ts`）

### Fixed

- **退団済みの人が同じチームの招待リンクから参加し直すと 500 になっていた**（F-AUTH-003 / F-AUTH-004、ADR-0067。第2弾・第3弾・ADR-0064 の既知の課題、2026-08-30 の既知の課題）: `team_members` には UNIQUE(team_id, user_id) があり、退会は行を消さない論理削除（`is_active = false`・`left_at` 設定）のため、常に INSERT していた `/api/teams/join` が一意制約違反（23505）で失敗していた。退団済みの行を `rejoin_team_member` で再利用するようにした（`src/app/api/teams/join/route.ts`）
  - 承認不要のチームでは在籍中（`is_active = true`）、承認が必要なチームでは承認待ち（`is_active = false` かつ `left_at IS NULL`）として再参加する。承認待ちとして再参加した人は、メンバー管理画面の承認待ち一覧に載り、ログイン後は承認待ち画面 `/pending` に着く
  - 以前のロール・サイト管理者権限・役職由来の情報（`display_title` / `experience` / `motivation`）は引き継がず、新規参加と同じ保護者（`parent`）になる
  - 本番では退団済みメンバー・承認待ちメンバーとも0件のため（2026-09-26 確認）、既存データの移行は不要

### Changed

- **チーム参加 API（`/api/teams/join`）の所属の確認を、在籍状態を問わず本人の `team_members` 全行で行うようにした**（`src/app/api/teams/join/route.ts`、ADR-0067）
  - 招待先チームに在籍中 → 409「既にこのチームに参加しています」、別チームに在籍中 → 409（従来どおり）
  - 招待先チームへの参加を申請中（承認待ち）→ 409「既にこのチームへの参加を申請中です。承認をお待ちください。」（従来は INSERT が一意制約違反で 500）
  - 招待先チームの退団済みの行がある → 再参加（上記）。それ以外 → 従来どおり INSERT
  - `rejoin_team_member` が0行を返した（取得後に別リクエストで再参加した等）→ 409「参加状況が変わりました。ページを再読み込みしてください。」。INSERT が一意制約違反（二重送信など）→ 409「既にこのチームへの参加を受け付けています。ページを再読み込みしてください。」
  - 所属の取得に失敗したときは 500 を返す（従来はエラーを確認していなかった）
- **再参加の途中で失敗したときは、行を削除せず退団済みの状態に戻すようにした**（同上）: 再参加前に取得した値（`is_active = false`・`left_at`・ロール・管理者権限・役職由来の情報・`joined_at`・`created_at`）を書き戻し、`previous_left_at` を NULL にする。対象は今回の再参加で更新した行（`created_at` が再参加時の値のまま）に限り、その後に別リクエストで再参加し直された行は上書きしない。新規参加の失敗は従来どおり作成した行を削除する。`rejoin_team_member` の結果で `left_at` が解除されていない（トリガが旧定義のまま等）ときも、巻き戻して 500 を返す
- **チーム参加 API が返す `playerIds` を、この申請で紐づけた選手だけにした**（同上）: 従来は本人の `user_children` 全件を返していたため、再参加では退団前からの紐づけが混ざり、参加フォームの「新規選手 ↔ 写真」の対応がずれるおそれがあった。紐づけに失敗した選手も、対応がずれないよう一覧に含める
- **再参加の申請を拒否したときは、行を物理削除せず退団済みの状態に戻すようにした**（`src/app/api/teams/members/reject/route.ts`、ADR-0067）: `previous_left_at` がある承認待ちの行は、`left_at` をその値に書き戻し `previous_left_at` を NULL にする（claim の条件に `previous_left_at` の値を含め、取得後に状態が変わった行は対象にしない）。新規の申請（`previous_left_at` が NULL）は従来どおり物理削除する
- **拒否で整理する紐づけを、この申請で作られた分に限定した**（同上、ADR-0067。reviewer #1 の W1）: `user_children` の洗い出しと削除を `created_at` が申請日時（claim した `team_members.created_at`）以降の行に限定した。再参加では退団前からの紐づけ（在籍中のきょうだい等）が残っており、`/api/teams/join` の upsert は既存の紐づけの `created_at` を変えないため、申請前からの紐づけには触れない
- **`team_members` の `left_at` 正規化トリガ `team_members_normalize_left_at` を置き換えた**（`supabase/migrations/20260926000001_team_members_rejoin.sql`、ADR-0067）: 非在籍の行どうしの遷移（退団済み ↔ 承認待ち）で、`current_user = 'service_role'`（サーバー API）に限り `left_at` を明示的に解除・設定できる枝を追加した（設定する値は未来時刻にしない）。`authenticated`（管理職のクライアント直接更新）には従来どおり「退団済み → 承認待ちへは戻せない」「承認待ちの行に `left_at` を付けない」の制約が掛かる。在籍中は常に NULL、在籍中 → 退団の遷移で自動設定する動作は変わらない。`team_members.left_at` の列コメントも更新した

### 本番適用手順

- [ ] `supabase/migrations/20260926000001_team_members_rejoin.sql` を本番（`zmzllmpqurgzrqcqybqs`）に適用する（Supabase SQL Editor / apply_migration。冪等。`20260830000002` の後）
- [ ] 適用後に push する（`/api/teams/join` は `rejoin_team_member` を呼び、`/api/teams/members/reject` は `previous_left_at` を参照するため、先に push すると参加・拒否が失敗する）

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- 本番の前提（2026-09-26 確認）: `team_members` に UNIQUE(team_id, user_id) があり 500 の原因であること、退団済みメンバー・承認待ちメンバーがともに0件であること、トリガ関数がリポジトリの旧定義（`20260830000002`）と同じであること、`user_children.created_at` が NOT NULL で存在すること
- 単体テスト基盤には追加していない（テスト基盤が未導入。ADR-0060）

### 既知の課題（本コミットのスコープ外）

- 退団前からの `user_children` の紐づけは再参加後も残るため、再参加が承認される（承認不要のチームでは参加した時点）と、以前紐づけていた選手の情報を再び閲覧できる。退団・退会時の紐づけの自動失効は従来からの残課題（ADR-0030、F-AUTH-009）
- 退団前に紐づけていた選手のうち退団済み（`players.is_active = false`）の選手は、承認しても有効化されない（承認 API は申請日時以降に作成された選手だけを有効化する）。必要なら管理者が選手一覧から扱う

---

## [Unreleased] - 2026-09-26 第5弾（承認待ちの人をログイン後に承認待ち画面 `/pending` へ振り分ける）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし。RLS も変更なし）。

### Added

- **承認待ち画面 `/pending`**（F-AUTH-003 / F-AUTH-004、`src/app/(auth)/pending/page.tsx`、ADR-0066）: 在籍中のチームがなく、参加申請の承認待ち（`team_members.is_active = false` かつ `left_at IS NULL`）がある人のログイン後の行き先
  - 申請中のチーム名（「「{チーム名}」への参加を申請中です。」）、承認を待つ旨、次回からのログイン方法の案内（`NextLoginGuide`）、「承認状況を確認する」ボタン、「ログアウト」ボタンを表示する
  - 表示のたびに本人の `team_members` 全行を取得し直し、承認済み（在籍中）なら `/home`、承認待ちでなければ（拒否・退団などで行が無い）`/onboarding` へ `window.location.replace` で移動する
  - 「承認状況を確認する」で承認されていれば `/home` へ移動し、まだなら「まだ承認されていません。承認されるまでお待ちください。」を表示する（`aria-live="polite"`）
  - 本人の行は RLS の `team_members_select_own`（`user_id = auth.uid()`）で在籍状態にかかわらず読める。チーム名は `teams_select_member`（在籍条件なし）で申請先チームの `name` を読める。チーム名の取得に失敗したときはチーム名の行を出さずに表示する
  - セッションの復元は `/onboarding` と同じく最大3回（1秒間隔）試し、復元できなければ `/login` へ移動する。所属の取得に失敗したときは、再試行つきのエラー（「参加状況の確認に失敗しました。時間をおいて再度お試しください。」）を出す
- **承認待ちの表示の共通部品 `PendingApprovalNotice`**（`src/components/features/auth/pending-approval-notice.tsx`）: 招待ページの承認待ち画面と `/pending` で共通に使う。招待ページの承認待ち画面にも申請中のチーム名が出るようになった。見出しを `h1` にし、アイコンに `aria-hidden="true"` を付けた
- **ログイン API の遷移先の判定 `getLoginDestination`**（`src/lib/supabase/login-destination.ts`、サーバーサイド専用）: service_role クライアントで本人の `team_members` 全行（`is_active, left_at`）を取得して遷移先を決める。`/api/auth/line` と `/api/auth/email` で共用する
- **所属状況からの遷移先の判定 `resolveMembershipDestination`**（`src/lib/utils/invite-membership.ts`）: 在籍中のチームが1つでもあれば `/home`、無く承認待ちの行があれば `/pending`、どちらも無ければ（退団済みの行だけの人を含む）`/onboarding`。あわせて型ガード `isMembershipStateRow`、承認待ちの判定 `isPendingMembership`、遷移先の定数 `MEMBER_HOME_PATH` / `PENDING_APPROVAL_PATH` / `ONBOARDING_PATH` を追加した。純粋関数のため、API Route とクライアントの両方から使う

### Fixed

- **承認待ちの人がログインすると、`/home` を経由して `/onboarding`（チーム作成）へ移動していた**（F-AUTH-003 / F-AUTH-004、ADR-0066。第3弾・ADR-0064 の既知の課題）: `?redirect=` を付けずに `/login` を開いた場合（招待ページの「すでにメンバーの方はこちらからログイン」を含む）、アプリの URL やブックマークから `/home` 等を開いた場合のどちらも、`/pending` に着くようになった。原因は次の3か所
  - ログイン API（`/api/auth/line`・`/api/auth/email`）が、`team_members` の行が1つでもあれば（承認待ち・退団済みでも）`/home` を返していた
  - `(main)` レイアウトのガード（`useTeamMembershipGuard`）が、在籍中のチームが無ければ一律に `/onboarding` へ移していた
  - `/onboarding` が在籍中の行だけを確認しており、承認待ちの人にチーム作成フォームを出していた
- **`/onboarding` で所属の取得に失敗すると、チーム作成フォームが出ていた**（F-AUTH-002、`src/app/(auth)/onboarding/page.tsx`）: チーム作成 API（`/api/teams/create`）は所属を確認しないため、在籍中・承認待ちの人がチームを作成できるおそれがあった。取得に失敗したときはフォームを出さず、再試行つきのエラーを出す

### Changed

- **ログイン API の遷移先を3通りにした**（`src/app/api/auth/line/route.ts`、`src/app/api/auth/email/route.ts`、ADR-0066）: 在籍中 → `/home`、承認待ちのみ → `/pending`、どちらも無し → `/onboarding`。退団済みの行だけの人は、`/home` を経由せず直接 `/onboarding` へ進む。所属の取得に失敗したときは `/home` を返す（`(main)` レイアウトのガードがクライアント側で所属を取得し直して振り分けるため、在籍メンバーを誤ってチーム作成へ送らない）
- **ログイン画面の遷移先の規則に `/pending` を追加した**（`SERVER_DESTINATION_RULES`、`src/lib/utils/safe-redirect.ts`、ADR-0065 / ADR-0066）: サーバーが `/pending` を返したときは、戻り先が招待ページ（`/invite/{code}`）なら招待ページへ戻し、それ以外の戻り先（チーム所属が前提の画面）は無視して `/pending` へ進む
- **`(main)` レイアウトのガードで、在籍中のチームが無いときの行き先を判定し直すようにした**（`src/app/(main)/layout.tsx`）: 本人の `team_members` 全行を取得し、承認待ちなら `/pending`、それ以外は `/onboarding` へ移す。取得に失敗したときは `/onboarding` へ移す（`/onboarding` でも同じ判定をして振り分け直す）
- **`/onboarding` で本人の `team_members` 全行を確認するようにした**（`src/app/(auth)/onboarding/page.tsx`）: 在籍中なら `/home`、承認待ちなら `/pending` へ `window.location.replace` で移動する。確認が済むまではローディングを表示し、チーム作成フォームを一瞬でも見せない
- **Middleware の認証不要パスに `/pending` を追加した**（`src/middleware.ts`）: Middleware は認証 Cookie の有無しか見ないため、`/onboarding` と同じく、セッションの確認（復元の再試行を含む）はページ側で行う
- **次回からのログイン方法の案内に `onInvitePage` prop を追加した**（`src/components/features/auth/next-login-guide.tsx`）: 招待ページでは「この招待リンクからもログインできます。」、`/pending` では「招待リンクからもログインできます。」と出し分ける。承認待ちの補足を「承認前にアプリのURLや招待リンクを開いた場合は、この承認待ちの画面が表示されます。」に改めた
- `MemberLoginNotice`（`src/components/features/auth/member-login-notice.tsx`）のコメントを、ログイン後の行き先（在籍中は `/home`、承認待ちは承認待ち画面）に合わせて更新した（動作の変更なし）

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- `resolveMembershipDestination` を確認した（行なし → `/onboarding`、退団済みのみ → `/onboarding`、承認待ちのみ → `/pending`、承認待ちと在籍中 → `/home`、退団済みと承認待ち → `/pending`）
- `resolveLoginDestination` にサーバーの `/pending` を渡した場合を確認した（戻り先なし・`/home` → `/pending`、`/invite/abc` → `/invite/abc`、`/invite/`・`//evil.com` → `/pending`。サーバーの `/home` と戻り先 `/pending` → `/pending`、サーバーの `/onboarding` と戻り先 `/pending` → `/onboarding`）
- RLS: 本番の `team_members` の SELECT ポリシーが `team_members_select_own`（`user_id = auth.uid()`）と `team_members_select_same_team`（`get_my_team_ids()`、在籍中のみ）の2本、`teams` が `teams_select_by_invite_code` と `teams_select_member`（在籍条件なし）であり、承認待ちの人も自分の行と申請先チームの `name` を読めることを確認した
- 単体テスト基盤には追加していない（テスト基盤が未導入。ADR-0060）

---

## [Unreleased] - 2026-09-26 第4弾（連絡詳細の既読状況を既読日時の新しい順に表示する）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Changed

- **連絡詳細の既読状況を、既読日時の新しい順に表示するようにした**（F-COM-003、`src/lib/supabase/queries/posts.ts`）: `getReadStatuses` の `post_read_status` の取得に `.order("read_at", { ascending: false, nullsFirst: false })` と `.order("user_id", { ascending: true })` を追加した。変更前は並び順を指定しておらず、DB の返す順のままだった
  - 同じ既読日時の行は `user_id` 順に並べ、再取得のたびに順序が入れ替わらないようにした
  - `read_at` は本番 DB で `NOT NULL DEFAULT now()` のため null の行は無いが、念のため null は末尾に置く指定にした
  - 表示側（`src/app/(main)/posts/[postId]/page.tsx`）は並べ替えずに取得順のまま表示するため、変更していない

---

## [Unreleased] - 2026-09-26 第3弾（招待ページから LINE でログインした人を招待ページへ戻す）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューで純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Added

- **戻り先の検証と遷移先の決定 `src/lib/utils/safe-redirect.ts`**（F-AUTH-001、ADR-0065）
  - `getSafeRedirectPath`: サイト内の相対パスだけを戻り先として受け付ける。`/` で始まり `//` で始まらないこと、バックスラッシュと制御文字を含まないこと、2048 文字以下であること、URL として解決してもオリジンが変わらないことを確認する（オープンリダイレクト防止）
  - `resolveLoginDestination`: ログイン API の遷移先（`/home` / `/onboarding`）と戻り先から、ログイン後の遷移先を決める。サーバーの遷移先ごとの規則を `SERVER_DESTINATION_RULES` に置き、`/onboarding` は戻り先が招待ページ（`/invite/{code}`）のときだけ戻り先を優先する。規則のない遷移先（`/home`）は戻り先があれば戻り先を優先する
- **LINE の認証画面をまたいで戻り先を引き継ぐ Cookie `login_return_path`**（F-AUTH-001、`src/lib/utils/login-return-path.ts`、ADR-0065）: `liff.login` を呼ぶ直前に、ログイン画面の `?redirect=` を検証して保存する（有効期限 10 分、`Path=/`、`SameSite=Lax`、HTTPS では `Secure`）。ログイン画面に戻ったら、`?redirect=` を優先し、無ければ Cookie の値を使う。ログインの成功・失敗にかかわらず、終わったら Cookie を消す
- **`LoginResult.isRedirectingToLine`**（`src/lib/line/liff.ts`）: `loginWithLine` が LINE の認証画面へ移動中であることを示す。ログイン画面はこのとき失敗として扱わず、エラー表示と Cookie の削除をしない

### Fixed

- **招待ページから LINE でログインした新規ユーザーが、招待ページに戻らず `/onboarding`（チーム作成）へ移動していた**（F-AUTH-001 / F-AUTH-003、ADR-0065。ADR-0064 の既知の課題）。原因は次のとおり
  - ログイン画面の `liff.login` の `redirectUri` が `/login` 固定で、`?redirect=` が LINE の認証画面を経由すると失われていた（`src/app/(auth)/login/page.tsx` と `src/lib/line/liff.ts` の2か所）
  - LIFF エンドポイントの URL がルートに設定されている場合の、Middleware による `/login` への転送にも `?redirect=` が含まれない
  - `resolveLoginDestination` が、サーバーの `/onboarding` を `?redirect=` より優先していた
- **承認待ちの人が招待ページから LINE でログインすると、`/home` を経由して `/onboarding` へ移動していた**（F-AUTH-003、ADR-0065）: 戻り先の招待ページへ戻り、承認待ち画面が出るようになった
- **新規登録画面の `?redirect=` を検証していなかった**（F-AUTH-001b、`src/app/(auth)/register/page.tsx`）: 登録後の遷移先を `getSafeRedirectPath` で検証し、外部 URL は無視して `/onboarding` へ進む

### Changed

- ログイン画面の戻り先の検証を、画面内の関数（`/` と `//` の判定のみ）から `getSafeRedirectPath` に置き換えた（`src/app/(auth)/login/page.tsx`）

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- `getSafeRedirectPath` と `resolveLoginDestination` は node:test で確認した（受け付けるパス 5 件、受け付けない値 16 件〔`//evil.com`・`/\evil.com`・タブや改行を含む値・`javascript:`・2049 文字など〕、遷移先の組み合わせ 12 件）
- Cookie の保存・取り出しは、`document.cookie` を差し替えた node:test で確認した（LINE の認証画面から戻ったときに招待ページへ進むこと、使った後に Cookie が消えること、`?redirect=` が Cookie より優先されること、不正な値・不正なエンコードは無視されること、http では `Secure` を付けないこと）
- 単体テスト基盤には追加していない（テスト基盤が未導入。ADR-0060）

### 既知の課題（本コミットのスコープ外）

- 退団済みの人が同じチームの招待リンクから参加し直すと、UNIQUE(team_id, user_id) 違反で 500 になる（ADR-0064 の既知の課題）
  - **2026-09-26 第6弾で解消**: `/api/teams/join` が退団済みの行を DB 関数 `rejoin_team_member` で再利用するようにした（`20260926000001`、ADR-0067）
- `?redirect=` を付けずに `/login` を開いた承認待ちの人は、従来どおり `/home` から `/onboarding` へ移動する（招待ページの「すでにメンバーの方はこちらからログイン」も `redirect` なしで `/login` を開く）
  - **2026-09-26 第5弾で解消**: ログイン API が承認待ちの人に `/pending` を返し、承認待ち画面に着くようにした（ADR-0066）

---

## [Unreleased] - 2026-09-26 第2弾（招待リンクから既存メンバーがログインできるようにする）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（同日の第1弾とまとめて #1 APPROVE_WITH_WARNINGS〔Warning は第1弾の1件のみ〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Added

- **「すでにメンバーの方はこちらからログイン」の案内**（F-AUTH-003、`src/components/features/auth/member-login-notice.tsx`、ADR-0064）: 招待ページの未ログインの画面と、無効・期限切れの招待リンクの画面の最上部に表示する。ボタンは `/login` へ移動し（`redirect` なし）、ログイン後は招待ページに戻らず `/home` に着く
- **参加完了画面と「次回からのログイン方法」の案内**（F-AUTH-004、`src/components/features/auth/next-login-guide.tsx`、ADR-0064）: 案内する内容は、アプリの URL（`window.location.origin`）、ホーム画面への追加またはブックマークの推奨、招待リンクからもログインできること
  - 承認不要のチームでは参加完了画面に案内を出し、「ホームへ進む」で `/home` へ移動する（以前は参加後すぐ `/home` へ移動していた）
  - 承認が必要なチームでは承認待ち画面に同じ案内を出す。承認前にアプリの URL を開いてもチームの機能は使えないため「承認後は」と案内する
- **所属状況の判定関数 `getInviteMembershipStatus`**（`src/lib/utils/invite-membership.ts`、型 `InviteMembershipStatus` は `src/types/index.ts`）

### Changed

- **招待ページを所属状況で振り分けるようにした**（F-AUTH-003、`src/app/(auth)/invite/[code]/page.tsx`、ADR-0064）
  - このチームの在籍メンバーは、「既にこのチームに参加しています」のエラーをやめ、`/home` へ移動する（`router.replace`）。招待ページ内のメール/パスワード・LINE でのログイン後も同じ判定を通る
  - 別チームに在籍中は、従来どおり「別のチームに所属中」の画面
  - 所属の取得に失敗したときは、参加フォームを出さず再試行つきのエラーを出す

### Fixed

- **承認待ちの人に参加フォームが出ていた**（F-AUTH-003、ADR-0064）: 所属の確認が `is_active = true` の行だけだったため、承認待ちの人にも参加フォームが出て、送ると UNIQUE(team_id, user_id) 違反で 500 になっていた。承認待ち（`is_active = false` かつ `left_at IS NULL`）は承認待ち画面を出す。退団済み（`left_at` あり）は承認待ちとして扱わない

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint`、`npm run build` は成功（エラー・警告 0 件）
- `getInviteMembershipStatus` は node:test で 11 ケースを確認した（在籍・承認待ち・退団済み・別チーム在籍と、それらの組み合わせ）
- 本番ビルドで、未ログインで `/` を開くと `/login?redirect=/` へ移動し、ログイン後は `/` から `/home` に着くことを確認した（変更不要）
- 新しい案内の表示は、320px 幅ではみ出さないことを headless Chrome で確認した
- 単体テスト基盤には追加していない（テスト基盤が未導入。ADR-0060）

### 既知の課題（本コミットのスコープ外）

- 新規ユーザーが招待ページから LINE でログインすると、招待ページに戻らず `/onboarding`（チーム作成）へ移動する（ADR-0064 の既知の課題）
- 承認待ちの人が LINE の認証画面を経由してログインした場合も、`/home` から `/onboarding` へ移動する
  - **2026-09-26 第5弾で解消**: 招待ページから来た場合は第3弾で招待ページへ戻るようにし、それ以外の場合も第5弾で承認待ち画面 `/pending` に着くようにした（ADR-0065 / ADR-0066）
- 退団済みの人が同じチームの招待リンクから参加し直すと、UNIQUE(team_id, user_id) 違反で 500 になる
  - **2026-09-26 第6弾で解消**: `/api/teams/join` が退団済みの行を DB 関数 `rejoin_team_member` で再利用するようにした（`20260926000001`、ADR-0067）

---

## [Unreleased] - 2026-09-26 第1弾（選手の顔写真をタップで全画面表示）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning 1件: 「写真を変更」ボタンのタップ領域〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕。同日の招待リンクの改修とまとめてレビュー）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Changed

- **顔写真のタップを「ファイル選択」から「全画面表示」に変更**（F-STAT-005・F-KIDS-001・マイページの子供編集、`src/components/features/PlayerPhotoUpload.tsx`、ADR-0063）
  - 写真があるときだけアバターをボタンにし、タップで共通の `ImageLightbox` を開く。黒背景で、ウィンドウに収まるよう縦横比を保って表示する。閉じる操作は右上の×ボタン・背景のタップ・Esc キー
  - 表示には `useSignedImageUrl` で解決した元の写真を使い、サムネイル（`next/image` の縮小版）は使わない
  - 写真が未設定（または表示できない）ときは操作できない表示にし、タップしても何もしない。アップロード中は押せない
  - アバターに重ねていたホバー時のカメラアイコンを削除した
  - 写真の変更は「写真を変更／写真を設定」ボタンからのみ。ファイル選択 → クロップ → アップロードの流れは変えていない。唯一の入口になったため、ボタンのタップ領域を高さ 44px 以上にした（`min-h-11`・`text-sm`）
  - `disabled` prop が止めるのは写真の変更だけで、拡大表示はできる（現在 `disabled` を渡している画面はない）
  - アクセシビリティ: 写真ボタンに `aria-label="{選手名}の写真を拡大表示"` と `aria-haspopup="dialog"`、ダイアログは `role="dialog"`・`aria-modal="true"`、×ボタンは `aria-label="閉じる"`
- **共通の `ImageLightbox` をモーダルとして補強**（`src/components/ui/image-lightbox.tsx`、ADR-0063）。連絡詳細・イベント詳細・スコアブックにも効く
  - 表示中は背面（`body`）のスクロールを止め、スクロールバーの幅だけ右余白を足してレイアウトのずれを防ぐ
  - Tab / Shift+Tab をダイアログ内のボタンで巡回させる
  - 閉じると、開く前にフォーカスしていた要素へフォーカスを戻す
  - 任意 prop の `alt`（省略時は従来の「添付画像 n/総数」）と `backdropClassName`（省略時は従来の `bg-black/80`）を追加。既存3画面の見た目は変えていない

### Fixed

- **マイページの子供編集で、アップロードした写真が編集を閉じるまで反映されなかった**（`src/app/(main)/mypage/page.tsx`）: 編集中の子供は編集開始時点のコピーのため、アップロード後に `card_photo_url` を新しい URL に差し替えるようにした。成長ダッシュボードとマイ選手カードはもともと選手を読み直しているため、3画面で同じ動作になる

### 検証

- `npx tsc --noEmit`、変更したファイルへの `npx eslint`、`npm run build` は成功（エラー・警告 0 件）
- headless Chrome で、実物のコンポーネントをバンドルして操作を確認した。確認した項目は次のとおり
  - 写真ありはボタン、写真なしはボタンなし（「写真を設定」のみ）
  - タップするとダイアログが開き、元の画像を `unoptimized` で表示する。フォーカスは×ボタンへ移る
  - 表示中は `body` の `overflow` が `hidden` になり、Tab は巡回する
  - Esc・×で閉じると、`overflow` とスクロール位置が戻り、写真ボタンへフォーカスが戻る
  - 「写真を変更」だけがファイル選択を開く
  - `disabled` 指定時も拡大表示はできる
- 単体テストは追加していない（テスト基盤が未導入。ADR-0060）

---

## [Unreleased] - 2026-09-24 第3弾（ランキングの成績の内訳への自動スクロールを削除）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（同日の父の人数・試合種別の空表示とまとめて #1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Removed

- **成績の内訳への自動スクロール**（F-RANK-001、`src/app/(main)/ranking/page.tsx`、ユーザー指示）: 上位3名のカードかランキング表の行をタップして選手を選んだときに、内訳カードまで自動でスクロールする処理を削除した。削除したのは、`flushSync` で選択を DOM に反映してから `scrollIntoView` する処理（視差効果を減らす設定ならアニメーションなし）。次の動作は変えていない
  - 選択のハイライト（上位3名のカードの枠、表の行の背景）
  - 画面の一番下への内訳カードの表示
  - もう一度タップすると選択を解除する動作
- **スクロールのためだけにあったもの**:
  - `ranking/page.tsx`: `flushSync` の import、`useRef`、`breakdownRef`、`RankingBreakdownCard` への `ref` の受け渡し
  - `src/components/features/ranking/ranking-breakdown-card.tsx`: `ref` prop と、モバイルの固定ヘッダーに隠れないようにするための `scroll-mt-32 lg:scroll-mt-4` のラッパー `div`。カードの `Card` がそのままルート要素になり、中身は変えていない

### 検証

- `npx tsc --noEmit` と、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- 単体テストは追加していない（テスト基盤が未導入。ADR-0060）

### 既知の課題（本コミットのスコープ外）

- 自動スクロールがなくなったため、モバイルでは選手をタップしても、内訳カードは画面外（ページの一番下）に出るだけで気づきにくい。案内文「選手をタップすると、成績の内訳を表示します」に「画面の一番下に」と補うと分かりやすい、という reviewer の提案（Suggestion）があったが、ユーザー指示の範囲外のため文言は変えていない

---

## [Unreleased] - 2026-09-24 第2弾（ランキングの試合種別で成績が0件に見える問題）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（同日の父の人数・ランキングの自動スクロールの削除とまとめて #1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Fixed

- **試合種別を「大会」「練習試合」にすると「データがありません」になっていた**（F-RANK-001、`src/app/(main)/ranking/page.tsx`、ADR-0062）: 「すべて」ではランキングが出るのに、「大会」「練習試合」のどちらを選んでも空表示になり、成績が取れていないように見えた
  - 調査の結果、データの取得に問題はなかった。`games!game_id` の結合（取得列・ネスト構造）と `game_type` の値（`tournament` / `practice`）は正しかった。本番のチームで `filterGameStats` の結果は、大会 3試合28行 ＋ 練習試合 2試合18行 ＝ すべて 5試合46行で一致した。選手ごとの内訳の試合数も、全選手で「大会＋練習試合＝すべて」だった
  - 0人になっていたのは打率・OPS の足切り（`MIN_AT_BATS` = 打数10）のためで、種別で絞ると全員が打数10未満（最大で大会 9・練習試合 8）だった。打点・盗塁・本塁打では、大会・練習試合とも 10人が表示される
  - 足切りは変えず（ユーザー決定）、空表示の文言で理由が分かるようにした。打率・OPS で、絞り込み後の成績行（`filteredStats`）が1件以上あるのに足切りで0人になった場合は「打数10以上の選手がいません」と表示する。成績行が0件のときと、ほかの指標のときは従来どおり「データがありません」。判定はレンダー時に求める値 `isEmptyByAtBatsCutoff` で行い、state や effect は追加していない
  - 子供向けの表示ルール（CLAUDE.md「キッズ機能の安全性」）に合わせ、成績を評価しない中立な文言にした
- **画面の注記の「打席数」を「打数」に修正**（`src/app/(main)/ranking/page.tsx`）: 「※ 打席数10以上の選手が対象」を、実際の判定に合わせて「※ 打数10以上の選手が対象」にした（2026-09-23 第8弾の既知の課題を解消）。要件定義書の「最低打席数」の記述は変えていない

### Changed

- **内訳の「種別」列を、絞り込みと同じ `games.game_type` から出すようにした**（F-RANK-001、`src/components/features/ranking/ranking-breakdown-card.tsx`、ADR-0062）: これまでは大会名（`tournament_name`）があると大会名だけを出していたため、種別が見えず、絞り込みの条件との対応が分からなかった。1行目は常に `getGameTypeLabel(game_type)`（大会 / 練習試合 / リーグ戦）を出し、大会名があれば2行目に小さいグレーの文字（`text-[10px]`・`text-gray-500`）で添える。幅の上限（10rem）と折り返しは従来どおり。「大会」の絞り込みにはリーグ戦も含むため、条件が「大会」でも種別列に「リーグ戦」と出る行がある（仕様どおり）

### 検証

- `npx tsc --noEmit` と、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- 原因の調査では、`src/lib/utils/ranking-stats.ts` の実物の関数を本番データで jiti から実行し、上記の件数（種別ごとの行数・試合数と、足切りで残る人数）を確認した
- 単体テストは追加していない（テスト基盤が未導入。ADR-0060）

### 既知の課題（本コミットのスコープ外）

- 試合数が少ないうちは、種別で絞ると打率・OPS のランキングが空になりやすい（足切りは打数10で固定。要件定義書の「足切り条件を設定可能」は未実装のまま）
- 要件定義書 F-RANK-001 の足切りは「最低打席数」と書かれているが、実装と画面の注記は打数で判定・表示している

---

## [Unreleased] - 2026-09-24（父の人数を全画面で同じ判定にそろえる）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

### Fixed

- **父の人数が画面によって違っていた**（F-CAL-002 / F-CAL-004、ADR-0061）: 本番の予定「通常練習」（2026-09-26 08:00 JST）で、参加者一覧は保護者の「うち父 2人」なのに、カレンダーは「父1」、イベント詳細も「（うち父 1人）」だった。2人とも `player_id` なしの行で「参加」（`present`）と回答し、`user_children.relationship` は `父` だが、うち1人の `team_members.permission_group` が `director`（監督）だった。カレンダー（`getEventAttendanceCounts` の `fathers`）とイベント詳細（`getEventAttendanceSummary` の `fatherCount`）は、旧判定（`getAttendingParentUserId`。ADR-0050 / ADR-0053）で監督・コーチ区分の人を父の集計から外していた。一方、参加者一覧は外さずに独自に数えていた。父の人数を次の定義にそろえ、3画面とも同じ共通関数から値を出すようにした
  - 定義（ユーザー指定）: その予定に「参加」と回答した保護者（`event_attendances` の `player_id` が null・`user_id` が非 null・`isAttendingStatus(status)` が true の行）のうち、そのチームの `user_children.relationship = '父'` の行を持つ人を、`user_id` で重複なしに数えた人数。**ロール（監督・コーチ）や在籍状態では除外しない**

### Changed

- **父の判定を共通関数 `countFathersByEvent` に一本化**（`src/lib/supabase/queries/events.ts`、ADR-0061）: `countFathersByEvent(teamId, rows)` を export した（`rows` は出欠行 `FatherCountAttendanceRow`〔`event_id` / `player_id` / `user_id` / `status`〕、戻り値はイベント ID → 父の人数の `Map`。キーがないイベントは 0 人）。関数内で、非公開の純粋関数 `collectAttendingParentUserIdsByEvent` が対象の `user_id` をイベント別に重複なしで集め、`user_children` を全イベント分まとめて1回だけ照会する。旧 `getAttendingParentUserId` は削除し、父の判定は監督・コーチの区分（`coachUserIds`）に依存しない。`classifyAttendanceRow` はイベント詳細の3区分の集計にだけ使う
  - カレンダー（月表示・リスト表示）: `getEventAttendanceCounts` が取得した出欠行を渡す
  - イベント詳細: `getEventAttendanceSummary` の select に `event_id` を加え、出欠行をそのまま渡す
  - 参加者一覧（`src/app/(main)/calendar/[eventId]/members/page.tsx`）: `getAttendances` の結果を渡す（続柄バッジ用の `getParentRelationships` と並列）。続柄バッジから数える独自の計算（`parentFatherCount`）は廃止した。続柄バッジはそのまま
- **カレンダーの照会を1回減らした**（`getEventAttendanceCounts`）: 監督・コーチの判定用だった `team_members` の照会を削除した。クエリは `event_attendances` と `user_children` の2回（「参加」した保護者がいなければ1回）。シグネチャと戻り値（`players` / `parents` / `fathers`）は変わらない。これで「父N」も「保護者N」と同じく監督・コーチを含む
- **イベント詳細の「うち父」を独立した行に移動**（`src/app/(main)/calendar/[eventId]/page.tsx`、ユーザー決定）: 監督・コーチ区分の父も数えるため、保護者行の参加数より多くなりうる。そこで保護者行の「参加 N」に添えていた「（うち父 N人）」をやめ、選手・監督・コーチ・保護者の3行の下（回答率の区切り線より上）に、1行で「うち父 N人（監督・コーチを含む）」を右寄せで出すようにした（`text-xs`・`font-medium`・`text-blue-600`。0人でも表示）。カレンダーと参加者一覧の表示位置は変えていない
- **型コメント**: `EventAttendanceCounts.fathers` と `EventAttendanceSummary.fatherCount` の JSDoc を新しい定義に合わせた（「監督・コーチは含めない」「常に `fatherCount <= parents.attending`」を削除し、`fatherCount` は `parents.attending` より多くなることがある旨を明記）。カレンダー画面（`src/app/(main)/calendar/page.tsx`）の父の人数のコメントも同様に更新した

### 検証

- `npx tsc --noEmit` と、変更したファイルへの `npx eslint` は成功（エラー・警告 0 件）
- 本番データ: 本番のチームの 2026-09〜10 の 29 イベントについて、保護者ユーザーとして RLS 越しに取得した本番データで実物の関数（`getEventAttendanceCounts` / `getEventAttendanceSummary` / `getAttendances` → `countFathersByEvent`）を jiti で実行した。カレンダー・イベント詳細・参加者一覧・SQL での独立集計の4つが全イベントで一致した（不一致 0）。該当の予定「通常練習」（9/26）は、修正前のカレンダー 1・イベント詳細 1 → 修正後は3画面とも 2。ほかに「ノーブルホームカップ」（9/12）と「通常練習」（9/27）も、修正前 1 → 修正後 3（監督・コーチの父を含む）に変わった
- reviewer が乱数データ 2,000 イベントで参照実装と突き合わせ、不一致 0

### 既知の課題（本コミットのスコープ外）

- 父の人数は続柄（`user_children.relationship`）で判定するため、続柄が未入力の父と、選手と紐づいていない父は数えられない（変更前から同じ。ADR-0050）
- 1人の保護者が子によって異なる続柄を持つ場合、父の人数（いずれかの子で「父」なら数える）と参加者一覧の続柄バッジ（最初の値）で扱いが揃わない（本番データには該当なし。変更前から同じ）
- カレンダーの `getEventAttendanceCounts` は全期間の出欠を1回で取得するため、PostgREST の件数上限（既定 1000 行）を超えると参加人数・父の人数が欠ける（2026-09-23 第2弾の既知の課題のまま）
- 要件定義書 v3.0 には父の人数の記載がない（2026-09-23 に追加した仕様書外の項目のまま）

---

## [Unreleased] - 2026-09-23 第8弾（ランキングの試合種別の絞り込み・選手ごとの成績の内訳・期間の絞り込みの修正）

> `main` 直接コミット（CLAUDE.md の現行フロー）。reviewer のレビューは2回（#1 APPROVE_WITH_WARNINGS〔Warning 2件: 自動スクロール後に内訳カードの上端がモバイルの固定ヘッダーに隠れる／ランキング用の体力測定の型が2か所に定義されている〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。DB 変更なし（マイグレーションなし）。

> **2026-09-24 第3弾で更新**: レビュー #1 の Warning（自動スクロール後に内訳カードの上端がモバイルの固定ヘッダーに隠れる）への対応（`scroll-mt-32 lg:scroll-mt-4` のラッパー）は、自動スクロールと一緒に削除した。詳細は [Unreleased] - 2026-09-24 第3弾セクションを参照。

### Added

> **2026-09-24 第3弾で更新: 以下の「選手ごとの成績の内訳」のうち、選手を選んだときに内訳カードまでスクロールする処理はユーザーの指示で削除した。** 選択のハイライトと、画面の一番下への内訳カードの表示はそのまま。詳細は [Unreleased] - 2026-09-24 第3弾セクションを参照。

- **試合種別の絞り込み**（F-RANK-001、`src/app/(main)/ranking/page.tsx`）: 期間（通算 / 今月 / 今シーズン）のピルの下に「すべて」「大会」「練習試合」のピルを追加した。大会は `games.game_type` が `tournament` と `league`、練習試合は `practice`。打率・本塁打・打点・盗塁・OPS に適用し、期間と組み合わせて（AND）絞り込む。遠投・50m走（体力測定の指標）を選んでいるときはピルを出さない（選んだ種別は保持する）
- **選手ごとの成績の内訳**（F-RANK-001、`src/components/features/ranking/ranking-breakdown-card.tsx`）: 上位3名のカードかランキング表の行をタップすると、その選手を選択し（行をハイライト、もう一度タップで解除）、画面の一番下に「〇〇さんの成績の内訳」カードを出してそこまでスクロールする
  - 現在の期間・試合種別で集計に使ったその選手の試合をすべて（値が 0 の試合も含む）試合日の新しい順に並べ、各行に試合日・種別（大会名があれば大会名、なければ試合種別）・対戦相手と、指標ごとの項目（打率: 打数・安打 / 本塁打 / 打点 / 盗塁 / OPS: 打数・安打・二塁打・三塁打・本塁打・四球）を表示する。最後の合計行はランキングの値と一致し、打率・OPS は合計から算出した値（例: 打率 0.357）もランキングと同じ形式で示す
  - 各行の試合日から試合詳細（`/games/[gameId]`）へ移動できる
  - 指標・期間・試合種別を切り替えると、内訳も切替後の条件で表示し直す。選手が切替後のランキングにいなくなった場合と、体力測定の指標に切り替えた場合は選択を解除する（条件を戻しても再選択しない）。切替ではスクロールしない
  - 選手名のボタンと上位3名のカードは `aria-pressed` で選択状態を伝え、タップ領域は 44px 以上。スマホ幅で列が収まらない場合は表をカード内で横スクロールし（キーボードでもスクロールできるよう領域をフォーカス可能にした）、長い大会名・チーム名は幅 10rem で折り返す
  - ランキングの上に「選手をタップすると、成績の内訳を表示します」の案内を出す

### Fixed

- **期間の絞り込みが効いていなかった**（F-RANK-001、`src/lib/supabase/queries/players.ts`）: `getTeamAllPlayerStats` が `games` を結合しておらず、画面側の試合日が常に `undefined` になって全件を通していたため、「今月」「今シーズン」を選んでも通算と同じ値だった。select に `games!game_id(game_date, game_type, opponent_name, tournament_name)` を加えて修正した（クエリの回数は変わらない）。RLS で試合が見えない場合の埋め込みの `null` は、集計から除く

### Changed

- **期間の基準を日本時間にした**（ADR-0059）: 画面の `getSeasonRange` / `getMonthRange`（端末のローカル時刻基準）を削除し、対戦成績画面と同じ `src/lib/utils/game-records.ts` の `getPeriodRange`（JST 基準。今月 = 月初〜月末、今シーズン = 4/1〜翌3/31）を使う。日本の端末では結果は変わらない
- **ランキングの集計を純粋関数に切り出した**（`src/lib/utils/ranking-stats.ts`、ADR-0059）: 期間・試合種別の絞り込み（`filterGameStats`）、指標値の計算（`calcMetricValue`）、ランキング（`buildGameRanking` / `buildFitnessRanking`）、内訳（`buildPlayerBreakdown`）。ランキングの値と内訳の合計は、どちらも `aggregatePlayerStats`（`src/lib/utils/baseball.ts`）→ `calcMetricValue` を通す。足切り（打率・OPS は打数10以上）、OPS の死球・犠飛を 0 とする扱い、並び順、体力測定の指標の処理は変えていない
- **足切りの定数を1か所にした**（F-RANK-002）: `MIN_AT_BATS` を `ranking-stats.ts` だけに定義し、週次ランキング通知（`src/app/api/cron/weekly-ranking/route.ts`）の重複定義と「ranking/page.tsx と同じ足切りライン」のコメントを削除して import に揃えた。通知の集計ロジックは変えていない
- **型**（`src/types/index.ts`）: `RankingGameCategory` / `RankingGameMetric` / `RankingFitnessMetric` / `RankingPlayerInfo` / `RankingGameInfo` / `RankingGameStats` / `RankingGameStatsWithGame` / `RankingFitnessRecord` / `RankingEntry` / `RankingBreakdown` を追加した。`getTeamAllPlayerStats` は `RankingGameStats[]`、`getTeamFitnessRecords` は `RankingFitnessRecord[]`（中身は変更前と同じ型）を返すようにし、ランキング画面の `as unknown as` などのキャストとローカルの型定義をなくした
- **ランキング画面のボタンの支援技術向け属性**: 期間・試合種別・指標のボタンに `type="button"` と `aria-pressed` を付け、各グループに `role="group"` と `aria-label`（期間 / 試合種別 / 指標）を付けた

### 検証

> **2026-09-24 第3弾で更新: 以下の3件目のうち、自動スクロール後のカード上端の位置（128px）の確認は、自動スクロールを削除したため現在の動作には当てはまらない。** 幅 320px・375px での横スクロールとタップ領域の確認はそのまま有効。

- `npx tsc --noEmit`・`npm run lint`・`npm run build` はいずれも成功（エラー・警告 0 件）
- Vitest は導入できなかった（ADR-0060）。代わりにリポジトリの外で Node 標準の `node:test` から実物の `ranking-stats.ts` を実行し、11 件すべて成功した。期間（今月・今シーズンの境界日、JST の 3/31 23:59:59 と 4/1 00:00、通算）× 試合種別（すべて / 大会 / 練習試合）の組み合わせ、乱数データで変更前の画面の集計と値・並び順・足切りが一致すること（8,076 件）、全5指標で内訳の合計から算出した値がランキングの値と一致すること（7,412 件）、足切り（打数 9 は対象外・10 は対象）、内訳の並び順（試合日の新しい順）、体力測定の指標を確認した
- 内訳カードを実物のコンポーネントから描画した模擬ページを headless Chrome で 320px・375px 幅で表示し、ページ全体が横スクロールしないこと（表はカード内でスクロール）、リンク・ボタンの高さが 44px 以上であること、固定ヘッダー（108px）の下で自動スクロール後のカード上端が 128px の位置に来ることを確認した

### 既知の課題（本コミットのスコープ外）

> **2026-09-24 第2弾で更新: 以下のうち、画面の注記の「打席数」（1件目）は「打数」に修正済み。** 詳細は [Unreleased] - 2026-09-24 第2弾セクションおよび ADR-0062 を参照。

- 画面の注記は「※ 打席数10以上の選手が対象」だが、足切りは打数で判定している
- 期間のピルは体力測定の指標（遠投・50m走）を選んでいるときも表示される（期間は体力測定の指標には効かない。変更前から同じ）
- `getTeamAllPlayerStats` はページングしていないため、PostgREST の上限（Supabase の既定は 1,000 行）を超えると一部の成績がランキングにも内訳にも出ない（変更前から同じ）
- 要件定義書 F-RANK-001 のうち、出塁率の指標、個別の大会ごとの切り替え（「大会別」）、足切り条件の設定（打数10で固定）は未実装
- 週次ランキング通知の集計は画面とは別の実装のまま（共有するのは足切りの定数だけ）
- 単体テスト基盤がない（Vitest の導入は npm 10.9.8 の内部エラーで見送り、ADR-0060）

---

## [Unreleased] - 2026-09-23 第7弾（カレンダーの父の人数表示）

- **カレンダーの「父N」を青の太字バッジにして強調**（`src/app/(main)/calendar/page.tsx`）: 月表示・リスト表示とも、切替ボタン（👨 父の人数）と同じ `bg-blue-600` の白抜き・`font-bold`・`whitespace-nowrap` のバッジにし、部員・保護者の人数と区別できるようにした

---

## [Unreleased] - 2026-09-23 第6弾（連絡の既読時刻）

- **連絡詳細を開くたびに既読時刻が更新されていた問題を修正**（`src/lib/supabase/queries/posts.ts` の `markAsRead`）: `post_read_status` への upsert に `ignoreDuplicates: true` を付け、2回目以降は既読時刻を上書きせず初回確認時のまま保持する

---

## [Unreleased] - 2026-09-23 第5弾（`canViewLedger` の定数化・PC サイドバーの表示条件をメニューに統一・会費設定の閲覧に在籍条件）

> `main` 直接コミット（CLAUDE.md の現行フロー）。コミット `85b43ed`（`canViewLedger` の定数化・サイドバーの表示条件）/ `2468b71`（会費設定の閲覧の在籍条件）/ `409ee65`（CLAUDE.md の会計データの記述）と本ドキュメント更新。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。第4弾の「既知の課題」のうち4件を解消した（同セクションに注記）。

### Changed

- **`canViewLedger` を `ACCOUNTING_MANAGER_GROUPS` で判定**（F-ACC-003、`src/hooks/usePermission.ts`、ADR-0058）: 同じ4ロール（director / president / vice_president / treasurer）の直書きをやめ、`hasPermission(ACCOUNTING_MANAGER_GROUPS)` にした（結果は変わらない）。これで `usePermission` の会計の判定（`canManageFees` / `canRecordPayments` / `canViewLedger`、およびそれらを使う `canManageAccounting`）はすべて定数を使う。`src/lib/utils/roles.ts` の `ACCOUNTING_MANAGER_GROUPS` の JSDoc に「`canViewLedger` と PC サイドバーの『会計』の表示にも使う」を追記した
- **PC サイドバーの表示条件をメニューに揃えた**（`src/app/(main)/layout.tsx`、ADR-0058）: `SIDEBAR_ITEMS` の型に `visible?: (permission: ReturnType<typeof usePermission>) => boolean` を追加し、`MainLayout` で `usePermission` を呼んで、`requiredPermissions`（`hasPermission` で判定）と `visible` の両方を評価する（両方を指定した項目は両方を満たすときだけ表示）。`requiredPermissions` の判定を `hasPermission` に変えたのは、メニュー（`canManageInterTeam` など）とまったく同じ関数で判定するため（`team_members.permission_group` は NOT NULL のため、従来の直接の判定と結果は同じ）
  - サイドバー（`SIDEBAR_ITEMS`）とメニュー（`src/app/(main)/menu/page.tsx` の `MENU_ITEMS`）の共通項目を突き合わせた結果、食い違いは次の2件で、いずれもメニュー側の条件に揃えた
    - 会計（`/accounting`）: サイドバーは条件なし（全員に表示）→ `requiredPermissions: ACCOUNTING_MANAGER_GROUPS`（メニューは `canViewLedger() || canManageFees()` で、どちらも同じ5ロール）
    - チーム設定（`/settings`）: サイドバーは条件なし（全員に表示）→ `visible: (p) => p.canManageSettings() || p.canManageMembersPage()`（メニューと同じ関数。権限グループの一覧では表せないため `visible` で判定）
  - チーム検索（`/teams/search`）はサイドバーの `requiredPermissions: INTER_TEAM_PERMISSION_GROUPS` とメニューの `canManageInterTeam()` で一致、ほかの9項目（メンバー / 試合 / キッズ / アルバム / ランキング / ショップ / バグ報告 / 対戦成績 / マイページ）はどちらも条件なしで一致していたため変更していない
  - 片方にしかない項目は追加・削除していない（サイドバーのみ: ホーム / カレンダー / 連絡〔モバイルでは下部タブにある〕、メニューのみ: チーム間メッセージ / 練習試合）
- **CLAUDE.md のセキュリティ要件**: 「会計データは会計・会長・監督ロールのみ書き込み可」を、要件定義書 5.1 と同じ内容（会計データの書き込みと管理用の閲覧は在籍中のサイト管理者・監督・会長・副会長・会計のみ）に改めた（`409ee65`。ユーザーの未コミットの変更とは別の箇所だけをコミット）

### Security

- **会費設定のチーム全員向け SELECT に在籍条件を追加**（F-ACC-001、`supabase/migrations/20260923000007_fee_settings_select_active_member.sql`、ADR-0058）: `fee_settings_select_team` を `DROP POLICY IF EXISTS` → `CREATE POLICY` で作り直し、`FOR SELECT TO authenticated`、`team_id IN (SELECT team_members.team_id FROM team_members WHERE team_members.user_id = auth.uid() AND team_members.is_active = true)` にした。ロール条件は付けない（在籍中のチームメンバー全員向けのまま）。変更前は在籍条件なし・`roles = {public}` で、退団済み・承認待ち（`is_active = false`）の行しか持たないユーザーもそのチームの会費設定を閲覧できた
  - `fee_settings` 自身にも `is_active` 列（会費設定の有効・無効）があるため、読み違えを防ぐようサブクエリの列を `team_members.` で修飾した（無効な会費設定の行も、在籍中のメンバーには従来どおり見える）
  - 会費設定を読むのは請求作成（`invoices/create`）と会費設定（`fees`）の画面だけで、どちらも会計の5ロール向けの画面のため、変化は退団済み・承認待ちのメンバーが会費設定を閲覧できなくなることだけ。会計担当の登録・更新（`.select().single()` で結果を受け取る）もこのポリシーで通る
  - anon は `auth.uid()` が NULL で元々どの行にも一致しないため、`TO authenticated` による実質的な変化はない

### 検証

- ローカルの使い捨て PostgreSQL 16（`20260923000006` まで適用した本番相当の状態）に `20260923000007` を2回適用し、冪等であることを確認した。適用後、会費設定が見えるのは在籍中の保護者・コーチ・部長・会計の5ロール（2件中2件）で、退団済みの会長・副会長・他チームのユーザー・anon は0件（適用前は退団済みの2人にも2件見えていた）。会計担当の登録（`RETURNING` 付き）は適用後も成功し、`fee_settings` のポリシーは3本のまま
- 本番では下記「本番適用」のとおり確認した

### 本番適用（2026-09-23 実施済み）

- [x] `20260923000007_fee_settings_select_active_member.sql` — Claude Code が Supabase MCP の `apply_migration` で適用済み（`20260923000006` の後）。`pg_policies` で `fee_settings` のポリシーは3本（`fee_settings_select_team` / `fee_settings_insert` / `fee_settings_update`）のみで、`fee_settings_select_team` は `{authenticated}`・`team_members.is_active = true`・ロール条件なしであることを確認。本番で在籍中の保護者には会費設定が2件中2件見え、anon は0件であることを確認した（確認後に例外で取り消し）

### 備考（reviewer の Info）

- サイドバーの「会計」は `requiredPermissions`（`ACCOUNTING_MANAGER_GROUPS`）で判定し、メニューの「会計」と `/accounting` のガードは `canManageAccounting` 相当（`canViewLedger() || canManageFees()`）で判定している。現在はどちらも同じ集合（5ロール）だが、将来 `canViewLedger` だけを変えるとサイドバーとメニュー・ガードの表示条件がずれる

### 既知の課題（本コミット群のスコープ外）

- 要件定義書 3.9 の見出し「F-ACC-001: 会費設定・請求作成」は機能名のため引き続き据え置き（2.2 のマトリクスの行名は「会費設定・請求の作成・編集・キャンセル」）
- 第3弾の既知の課題のうち、請求の取得・更新・キャンセルが `invoiceId` だけで対象を決めている点、`formatJstDateSlash` が `null` / `undefined` を受け取れない点、カレンダーの `getEventAttendanceCounts` の件数上限は引き続き未対応

---

## [Unreleased] - 2026-09-23 第4弾（会費設定・請求・入金記録・収支台帳の権限を5ロールに統一）

> `main` 直接コミット（CLAUDE.md の現行フロー）。コミット `a0d8b47`（UI・RLS・要件定義書）と本ドキュメント更新。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。第3弾の「既知の課題」の1件目（請求の編集・キャンセル権限の食い違い）を、ユーザーの決定により解消した（同セクションに注記）。

### Changed

- **会計を操作できるロールを5ロールに統一**（F-ACC-001 / F-ACC-002 / F-ACC-003、ADR-0057）: ユーザーの決定により、会費設定・請求の作成・編集・キャンセル・入金記録・収支台帳の記録を、サイト管理者（is_admin）・監督（director）・会長（president）・副会長（vice_president）・会計（treasurer）の5ロールに揃えた。入金記録は収支台帳（`ledger_entries`）へ自動計上するため、収支台帳も同じ5ロールにした（ユーザー確認済み）。変更前は、要件定義書・画面・RLS でロールが食い違っていた（第3弾の「既知の課題」を参照）
- **画面の権限判定を1つの定数に集約**: `src/lib/utils/roles.ts` に `ACCOUNTING_MANAGER_GROUPS`（director / president / vice_president / treasurer。is_admin は `hasPermission` 側で常に許可）を追加し、`usePermission` の `canManageFees`（旧: president / vice_president / treasurer）と `canRecordPayments`（旧: president / treasurer）をこの定数で判定するようにした。会計画面で個別に書いていた `hasPermission([...])` を次のように置き換え、`src/app/(main)/accounting` 配下に `hasPermission(` の直書きは残っていない
  - 請求詳細（`invoices/[invoiceId]/page.tsx`）の編集・キャンセルボタン: president / vice_president / treasurer → `canManageFees()`
  - 請求編集（`invoices/[invoiceId]/edit/page.tsx`）のアクセス判定: president / vice_president / treasurer → `canManageFees()`
  - 請求作成（`invoices/create/page.tsx`）: director / treasurer → `canManageFees()`
  - 会費設定（`fees/page.tsx`）: director / treasurer → `canManageFees()`
  - 入金記録（`payments/page.tsx`）: director / treasurer → `canRecordPayments()`
  - `canViewLedger`（収支台帳・メニューの表示）と `canManageAccounting`（会計トップ・請求一覧・支払い状況）は元から同じ5ロールになるため変更していない
- **要件定義書**（`docs/少年野球チーム管理アプリ_要件定義書_v3_0.md`）: 2.2 の権限マトリクスの「会費設定・請求作成」行を「会費設定・請求の作成・編集・キャンセル」に改め、「入金記録・消込」行とともにサイト管理者・監督・会長・副会長・会計を ○ にした（「収支台帳の閲覧」行は元から同じ5ロール）。5.1 の会計データの行を「会計データ（fee_settings, invoices, invoice_items, payments, ledger_entries）の書き込みと管理用の閲覧は、在籍中のサイト管理者・監督・会長・副会長・会計のみ」に改め、2.2 と一致させた。3.9 の見出し「F-ACC-001: 会費設定・請求作成」は機能名のため変更していない
- `docs/agents-guide.md` の「会計データは会計・会長・監督ロールのみ書き込み可」も同じ5ロールの記述に改めた

### Security

- **会計の管理用ポリシー14本のロールを5ロールに統一**（`supabase/migrations/20260923000006_accounting_manager_roles.sql`、ADR-0057）: 次の14本を `DROP POLICY IF EXISTS` → `CREATE POLICY` で作り直し、条件を「在籍中（`team_members.is_active = true`）かつ `permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true`（`team_id` 一致）」、`TO authenticated` に揃えた
  - `fee_settings_insert` / `fee_settings_update`
  - `invoices_select_admin_treasurer` / `invoices_insert` / `invoices_update`
  - `invoice_items_select_admin_treasurer` / `invoice_items_insert` / `invoice_items_delete`
  - `payments_select_admin_treasurer` / `payments_insert` / `payments_update`
  - `ledger_entries_select_admin_treasurer` / `ledger_entries_insert` / `ledger_entries_update`
- `fee_settings` / `ledger_entries` の5本は、変更前は在籍条件なし・`roles = {public}` だった。ほかの会計テーブルに揃えて、在籍条件と `TO authenticated` を新たに付けた（退団済み・承認待ちの行しか持たないユーザーは、その行が会計担当でも会費設定の作成・更新と収支台帳の閲覧・記録ができなくなった）。`fee_settings` にも `is_active` 列（会費設定の有効・無効）があるが、サブクエリ内の `is_active` は `team_members` の列に解決される（無効な会費設定の行も5ロールなら更新できることを確認済み）
- UPDATE の4本は従来どおり WITH CHECK を付けない。ポリシー名は変えない（`*_select_admin_treasurer` は名前と中身がずれるが、過去の冪等ファイル〔`20260330100001` など〕が同じ名前で DROP / CREATE しており、改名するとそれらを再実行したときに旧条件のポリシーが並存し、OR 合成で権限が広がるため。ADR-0057）
- 対象外（変更なし）: `fee_settings_select_team`（チームメンバー全員向けの SELECT）、保護者本人向けの `invoices_select_own` / `invoice_items_select_own` / `payments_select_own`。DELETE ポリシーは新設しない（`invoice_items_delete` のみ既存）
- `update_invoice_with_items`（`20260923000005`）は SECURITY INVOKER のため変更していない。本マイグレーションの適用で、会長・副会長も請求を編集できるようになった

### 検証

- ローカルの使い捨て PostgreSQL 16 に、本番の変更前と同じ18本のポリシー（`20260403000001` の定義と `20260923000003`〜`000005`）を再現してから `20260923000006` を2回適用し、冪等であることを確認した。会計・会長・副会長・監督・サイト管理者（保護者ロール）は、5テーブルの閲覧・`update_invoice_with_items`・請求の status 更新・各テーブルへの INSERT・明細の DELETE・UPDATE がすべて通り（適用前は会長・副会長がすべて拒否）、退団済みの会長・副会長・コーチ・部長・保護者（請求先本人は自分宛ての閲覧のみ）・他チームの会長・anon は拒否されることを確認した
- 本番では下記「本番適用」のとおり確認した

### 本番適用（2026-09-23 実施済み）

- [x] `20260923000006_accounting_manager_roles.sql` — Claude Code が Supabase MCP の `apply_migration` で適用済み（`20260923000005` の後）。適用前に、在籍条件の追加で権限を失う人（退団済みの director / president / vice_president / treasurer / is_admin）が 0 人であることを確認。適用後、`pg_policies` で5テーブル計18本のうち対象の14本すべてが `{authenticated}`・`team_members.is_active = true`・5ロールになり、`_own` の3本と `fee_settings_select_team` は変わっていないことを確認。実在の会長・副会長（在籍中・非管理者）として、請求の閲覧（2件）・`update_invoice_with_items`・`payments` の INSERT・`ledger_entries` の INSERT・請求の status 更新がすべて成功し、コーチは閲覧 0 件・RPC は「請求が見つかりません」・`payments` の INSERT は 42501 で拒否されることを確認した。確認後に例外で強制的にロールバックした（テストデータの残存なし、請求の status・`updated_at` の変化なし）

### 既知の課題（本コミットのスコープ外）

> **2026-09-23 第5弾で更新: 以下の1〜4件目（`fee_settings_select_team` の在籍条件、PC サイドバーの「会計」リンクの常時表示、`canViewLedger` の直書き、`CLAUDE.md` の会計データの記述）は解消済み。** 5件目（要件定義書 3.9 の見出し）は据え置き、6件目は引き続き未対応。詳細は [Unreleased] - 2026-09-23 第5弾セクションおよび ADR-0058 を参照。

- `fee_settings_select_team`（チームメンバー全員向けの SELECT）に在籍条件がなく（`roles = {public}`）、退団済み・承認待ちのメンバーも会費設定を閲覧できる
- PC のサイドバー（`src/app/(main)/layout.tsx` の「会計」リンク）は権限に関係なく常に表示される（遷移先の会計ページは `canManageAccounting` で判定し、権限がなければトップへ戻すため、閲覧はできない）
- `usePermission.canViewLedger` は `ACCOUNTING_MANAGER_GROUPS` を使わず、同じ4ロール（director / president / vice_president / treasurer）を直書きしている（結果は同じだが、ロールを変えるときに2か所の修正が必要）
- `CLAUDE.md` のセキュリティ要件「会計データは会計・会長・監督ロールのみ書き込み可」が古いまま（ユーザーの未コミットの変更があるため、今回は修正していない）
- 要件定義書 3.9 の見出し「F-ACC-001: 会費設定・請求作成」は機能名のため据え置いた（2.2 のマトリクスの行名は「会費設定・請求の作成・編集・キャンセル」）
- 第3弾の既知の課題のうち、請求の取得・更新・キャンセルが `invoiceId` だけで対象を決めている点、`formatJstDateSlash` が `null` / `undefined` を受け取れない点、カレンダーの `getEventAttendanceCounts` の件数上限は引き続き未対応

---

## [Unreleased] - 2026-09-23 第3弾（請求編集のエラー表示・請求まわりの RLS の在籍条件・請求更新のトランザクション化・日付入力の初期値の JST 化）

> `main` 直接コミット（CLAUDE.md の現行フロー）。コミット `e4216b1`（請求編集のエラー表示）/ `28c0508`（請求まわりの RLS の在籍条件）/ `416a023`（請求更新の1トランザクション化）/ `f265ada`（日付入力の初期値の JST 化）と本ドキュメント更新。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。前セクション（第2弾）の「既知の課題」のうち4件を解消した（同セクションに注記）。

### Changed

- **請求更新を DB 関数（RPC）で1トランザクションにした**（F-ACC-001、`supabase/migrations/20260923000005_update_invoice_with_items.sql`、ADR-0056）: `updateInvoice`（`src/lib/supabase/queries/accounting.ts`）は、従来の「`invoices` の update → `invoice_items` の既存件数の取得 → delete → insert」を別々のリクエストで行う処理をやめ、`supabase.rpc("update_invoice_with_items", …)` を1回呼ぶだけにした。関数 `public.update_invoice_with_items(p_invoice_id, p_title, p_total_amount, p_due_date, p_notes, p_items)` は次の順に処理し、途中で例外が起きると全体がロールバックされる
  1. 対象の請求を `SELECT … FOR UPDATE` で行ロックし、`status` と `team_id` を取得する（RLS で見えない・更新できない請求は「見つからない」扱い）
  2. 支払済み（`status = 'paid'`）なら拒否する（編集画面でも弾いているが、RPC を直接呼ばれた場合の歯止め）
  3. `invoices` の件名・金額・期限・備考を更新する（`updated_at` はトリガ `set_updated_at_invoices` が付ける。更新が 0 行なら例外）
  4. `p_items` が配列なら既存明細を全削除し（削除件数が既存件数と一致しなければ例外。従来 TS 側にあった ADR-0054 の検証を関数側に移した）、`jsonb_to_recordset` で新しい明細を insert する。`p_items` が NULL（JSON の null を含む）なら明細は変更しない
- **`updateInvoice` の引数**: `title` / `total_amount` / `due_date` / `notes` を必須にした（呼び出し元は請求編集ページの1か所のみで、常に全項目を渡している）。`items` は省略可能で、省略時は `p_items: null`（明細を変更しない）
- **DB 関数の業務エラーの伝え方**（ADR-0056）: 関数が意図的に投げるエラーは `ERRCODE = 'P0001'`（raise_exception）とし、MESSAGE を画面にそのまま出せる日本語にした（「請求が見つかりません（権限がない可能性があります）」「支払済みの請求は編集できません」「請求を更新できませんでした（権限がない可能性があります）」「既存の明細を削除できませんでした（権限がない可能性があります）」「明細の形式が正しくありません」）。`updateInvoice` はエラーの `code` が `P0001` のときだけ `new Error(error.message)` にして投げ、画面は `getErrorMessage` でそのメッセージを表示する。P0001 以外（RLS の 42501、NOT NULL 違反など）は従来どおり supabase-js のエラーをそのまま投げ、`handleSupabaseError` のコード分類で汎用メッセージになる

### Fixed

- **請求編集で更新に失敗すると入力内容が消え、失敗の理由も分からなかった問題**（F-ACC-001、`src/app/(main)/accounting/invoices/[invoiceId]/edit/page.tsx`）: 送信時の catch がエラーを捨てて「請求の更新に失敗しました」をページ全体のエラー表示（`ErrorDisplay`）として出していたため、フォームが消えて入力をやり直す必要があった。送信エラー用の `submitError` を読み込みエラー（`error`）と分け、フォームを残したまま「請求を更新」ボタンの直上に `getErrorMessage(err)` の内容を表示する（`role="alert"`、`text-sm text-red-600`。投稿編集ページと同じ表示）。送信を始めるたびに前回のエラーは消す
- **請求の更新が途中で失敗すると本体と明細が食い違っていた問題**（F-ACC-001）: 上記の RPC 化により、本体の更新・明細の削除・明細の作成のどこで失敗しても何も変更されない（例: 明細の insert が失敗して明細が消えたままになる、本体だけ更新されて明細は古いまま、が起きない）
- **日付入力の初期値が UTC の今日になっていた問題**（F-ACC-002 / F-ACC-003 / F-KIDS-004 / F-KIDS-007 / F-KIDS-009）: `new Date().toISOString().split("T")[0]`（または `.slice(0, 10)`）は UTC の日付のため、JST の 0:00〜9:00 には前日になっていた。既存の `formatJstDateInput(new Date())`（`src/lib/utils/datetime.ts`）に置き換えた。対象は次の7か所
  - 入金記録（`src/app/(main)/accounting/payments/page.tsx`）の入金日: 初期値と送信後のリセット
  - 収支台帳（`src/app/(main)/accounting/ledger/page.tsx`）の日付: 初期値と送信後のリセット
  - 表彰の作成（`src/app/(main)/kids/awards/create/page.tsx`）の `awarded_at`
  - チームチャレンジの作成（`src/app/(main)/kids/team-challenge/page.tsx`）の `start_date`
  - ベストプレーの手動追加（`src/app/(main)/kids/best-plays/page.tsx`）で試合を選ばなかったときの日付
  - 対象外（変更なし）: 週間ランキングの cron（`src/app/api/cron/weekly-ranking/route.ts`。集計期間の計算で、実行時刻〔月曜 09:00 UTC = 18:00 JST〕では UTC と JST の日付が一致する）、`src/lib/utils/recurrence.ts`（JST の壁時計の Date から ID を作る処理）、`src/lib/supabase/milestones.ts`（記念日の計算で「今日」ではない）

### Security

- **請求まわりの会計担当向けポリシーに在籍条件を追加**（F-ACC-001 / F-ACC-002、`supabase/migrations/20260923000004_accounting_rls_active_member.sql`、ADR-0055）: `invoices_select_admin_treasurer` / `invoices_insert` / `invoices_update` / `invoice_items_select_admin_treasurer` / `invoice_items_insert` / `payments_select_admin_treasurer` / `payments_insert` / `payments_update` の8本の `team_members` サブクエリに `AND is_active = true` を追加し、`TO authenticated` を付けた。ロール条件（`permission_group IN ('director', 'treasurer') OR is_admin = true`、`team_id` 一致）は変えていない。これで、退団済み・承認待ち（`is_active = false`）の行しか持たないユーザーは、その行が会計担当でも請求・明細・入金を閲覧・作成・更新できない。ADR-0054 で残っていた「`invoice_items_delete` だけ在籍条件があるため、退団済みの監督・会計が編集すると本体の変更だけが残ってエラーになる」状態も解消した（本体・明細の条件が揃い、RPC 化で部分更新も起きない）
  - 変更前の本番の定義は `20260403000001` と同じで、すべて `roles = {public}` だった。anon は `auth.uid()` が NULL でサブクエリが一致しないため、`TO authenticated` による実質的な挙動の変化はない
  - UPDATE の2本（`invoices_update` / `payments_update`）は従来どおり WITH CHECK を付けない（USING が更新後の行のチェックにも使われる挙動を維持）
  - 対象外（変更なし）: 保護者本人向けの `invoices_select_own` / `invoice_items_select_own` / `payments_select_own`、`invoice_items_delete`（`20260923000003` で在籍条件あり）、`fee_settings` / `ledger_entries` のポリシー
- **`update_invoice_with_items` の権限**（ADR-0056）: `SECURITY INVOKER` で呼び出したユーザーの RLS（`invoices_update` / `invoice_items_delete` / `invoice_items_insert` など）をそのまま効かせ、関数内で権限判定を重複実装しない。`SET search_path = pg_catalog, public` で search_path を固定。EXECUTE は `authenticated` のみ（Supabase の既定の権限で付与される `anon` と PUBLIC から明示的に剥がした）

### 検証

- ローカルの使い捨て PostgreSQL 16 に、本番の変更前と同じポリシー（`20260403000001` の定義と `20260923000003`）を再現してから `20260923000004` → `20260923000005` を2回ずつ適用し、冪等であることを確認した。退団済みの会計・退団済みのサイト管理者・保護者本人・他チームの会計・anon の拒否、支払済みの拒否、`p_items` が NULL / 配列 / 空配列 / 配列以外のときの動作、明細の insert 失敗時と削除件数の不一致時に本体の更新ごとロールバックされることを確認した
- 本番では下記「本番適用」のとおり確認した

### 本番適用（2026-09-23 実施済み）

- [x] `20260923000004_accounting_rls_active_member.sql` — Claude Code が Supabase MCP の `apply_migration` で適用済み。`pg_policies` で対象の8本すべてに `is_active = true` と `{authenticated}` が入り、保護者本人向けの `_own` 3本は変わっていないことを確認。適用前に、在籍条件の追加で権限を失う人（退団済みの director / treasurer / is_admin）が 0 人であることを確認
- [x] `20260923000005_update_invoice_with_items.sql` — 同じく `apply_migration` で適用済み（`20260923000004` の後）。関数本文の md5 がリポジトリのファイルと一致すること、`SECURITY INVOKER` であること、anon が EXECUTE できないことを確認。本番で「在籍中の会計が同じ内容で更新 → 明細 1 件 → 1 件」と「支払済みの請求は P0001 で拒否」を確認し、確認後に例外で強制的にロールバックした（データの変化なし）
- 適用後に `main` へ push する（`update_invoice_with_items` が無い環境では PostgREST が関数を見つけられず〔PGRST202〕、請求の更新がすべて失敗するため、関数の適用が先）

### 既知の課題（本コミット群のスコープ外）

> **2026-09-23 第4弾で更新: 以下の1件目（請求の編集・キャンセル権限の食い違い）は解消済み。** ユーザーの決定により、会費設定・請求の作成・編集・キャンセル・入金記録・収支台帳をサイト管理者・監督・会長・副会長・会計の5ロールに統一した（画面・RLS・要件定義書）。詳細は [Unreleased] - 2026-09-23 第4弾セクションおよび ADR-0057 を参照。

- **請求の編集・キャンセル権限の食い違い（ユーザーの判断待ち）**: 要件定義書・画面・RLS の三者で、請求を操作できるロールが一致していない。どれに揃えるかの結論が出ていないため、要件定義書・コード・RLS のいずれも変更していない
  - 要件定義書 §2.2 の権限マトリクス「会費設定・請求作成」: サイト管理者 / 会長 / 副会長 / 会計（監督は「-」）
  - 要件定義書 §5.1: 「会計データ（invoices, payments, ledger_entries）は会計・会長・監督ロールのみ書き込み可」（§2.2 のマトリクスと食い違う）
  - 画面: 請求詳細（`src/app/(main)/accounting/invoices/[invoiceId]/page.tsx`）の編集・キャンセルボタンと請求編集ページの `canEdit`、およびメニューの「会計」の表示に使う `usePermission.canManageFees` は president / vice_president / treasurer（+ is_admin）。一方、請求作成（`invoices/create`）・会費設定（`fees`）・入金記録（`payments`）の各ページは director / treasurer（+ is_admin）
  - RLS（`invoices_*` / `invoice_items_*` / `payments_*`）: 在籍中の director / treasurer / is_admin
  - 結果として、会長・副会長は編集・キャンセルボタンが出るが、保存すると「請求が見つかりません（権限がない可能性があります）」（今回のエラー表示の改善で理由は画面に出るようになった）、キャンセルは RLS で失敗する。監督は RLS 上は更新できるのに、請求詳細に編集・キャンセルボタンが出ない
- `fee_settings_*` / `ledger_entries_*` のポリシーは今回の対象外で、リポジトリの定義（`20260403000001`）では在籍条件がない（本番の定義はこの作業では確認していない）
- 第2弾の既知の課題のうち、請求の取得・更新・キャンセルが `invoiceId` だけで対象を決めている点（`update_invoice_with_items` も同じ。他チームの請求は RLS で遮断される）、`formatJstDateSlash` が `null` / `undefined` を受け取れない点、カレンダーの `getEventAttendanceCounts` の件数上限は引き続き未対応

---

## [Unreleased] - 2026-09-23 第2弾（請求の日付書式・`invoice_items` の DELETE ポリシー・カレンダーのフィルタ表記と父の人数の切替の移動）

> `main` 直接コミット（CLAUDE.md の現行フロー）。コミット `3b5473d`（請求の日付書式）/ `52c1e13`（`invoice_items` の DELETE ポリシー）/ `20a7901`（カレンダーのフィルタ表記・父の人数の移動）と本ドキュメント更新。reviewer のレビューは1回（#1 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。機能IDの追加なし。

### Changed

- **カレンダー表示フィルタの表記**（F-CAL-002、`src/app/(main)/calendar/page.tsx`）: ピルのラベルを「自分のみ」→「自分」、「子供のみ」→「子供」に変更（絞り込みの意味は変更なし。ADR-0051）
- **父の人数の切替をイベント詳細からカレンダーへ移動**（F-CAL-002 / F-CAL-004、ADR-0053）:
  - イベント詳細（`src/app/(main)/calendar/[eventId]/page.tsx`）: 出欠状況の「👨 父の人数」トグルと state を削除し、保護者行の「（うち父 N人）」を常に表示（0人も表示）
  - カレンダー: 表示フィルタのピルと同じ行の右端（`ml-auto`）に「👨 父の人数」の切替を追加（`aria-pressed`、ピルと同じ高さ 36px、ページ内 state で既定 OFF）。ON のとき、リスト表示の「部員N 保護者N」の横と、月表示の各予定の人数の下に「父N」を表示する（0人のときは部員・保護者と同じく非表示）。行は `flex-wrap` にし、幅が足りない場合は切替だけが次の行に右寄せで折り返す（幅 320px では1行に収まることを headless Chrome の実測で確認）
- **父の判定を共通関数に集約**（`src/lib/supabase/queries/events.ts`、ADR-0053）: `classifyAttendanceRow`（選手 / 監督・コーチ / 保護者の区分）・`getAttendingParentUserId`（保護者区分の「参加」回答者）・`countFathersByEvent`（`user_children.relationship = '父'` を全イベント分まとめて1回で照合）を切り出し、`getEventAttendanceSummary` の `fatherCount` とカレンダーの `fathers` で同じ処理を使う。同じイベントの父の人数はイベント詳細とカレンダーで一致する
- **`getEventAttendanceCounts` のシグネチャ変更**: `getEventAttendanceCounts(eventIds)` → `getEventAttendanceCounts(teamId, eventIds)`。戻り値を `Record<string, EventAttendanceCounts>`（`players` / `parents` / `fathers`）にした。監督・コーチの判定用に在籍中の director・coach を `team_members` から取得するため、カレンダー1回の読み込みのクエリは 3 回（並列 2 + `user_children` 1）。`parents`（「保護者N」）は従来どおり監督・コーチも含み、`fathers` はイベント詳細と同じく監督・コーチを含めない（型コメントに明記）
- 追加: `formatJstDateSlash`（`src/lib/utils/datetime.ts`）、型 `EventAttendanceCounts`（`events.ts`）

### Fixed

- **請求の日付が生の ISO 文字列・UTC の日付で表示されていた問題**（F-ACC-001 / F-ACC-002 / F-ACC-004）: 請求詳細の発行日（`issued_at`）と入金履歴の入金日（`payments.paid_at`）は ISO 文字列のまま、支払日（`invoices.paid_at`）は `split("T")[0]` で UTC の日付（JST とずれうる）で表示されていた。`formatJstDateSlash` を追加し、YYYY/MM/DD（JST）で表示する。TIMESTAMPTZ は JST に変換し、DATE 型の `due_date` は暦日をそのまま使う。同じ列を表示する請求一覧（期限）・入金管理（入金日）・マイ支払い（期限・支払日・入金日）・請求作成時の通知本文（期限）も同じ関数で揃えた
- **請求を編集するたびに明細が重複していた問題**（F-ACC-001、`supabase/migrations/20260923000003_invoice_items_delete_policy.sql`、ADR-0054）: `updateInvoice` は既存明細を delete してから insert し直すが、`invoice_items` に DELETE ポリシーが無く、delete が RLS で 0 行（エラーなし）になって insert だけが成功していた。`invoice_items_delete` を追加し、`updateInvoice` は削除件数が既存件数に満たない場合は insert せずにエラーにする（本番の `invoice_items` は 2026-09-23 時点で2請求×各1行、同じ `invoice_id` の重複なし）

### Security

- `invoice_items_delete`（DELETE・`TO authenticated`）: ロール条件は `invoice_items_insert` と同じ director / treasurer / is_admin（`team_id` 一致）で、在籍中（`is_active = true`）の条件を追加。UPDATE ポリシーは追加しない。既存の `invoices_*` / `invoice_items_*` ポリシーは変更していない（在籍条件がないのは下記「既知の課題」）
- 削除件数の検証により、DELETE ポリシーの無い環境や権限のないユーザーでも明細が黙って重複せず、エラーとして表面化する（fail-loud。ADR-0038 と同じ方針）

### 本番適用（2026-09-23 実施済み）

- [x] `20260923000003_invoice_items_delete_policy.sql` — Claude Code が Supabase MCP の `apply_migration` で適用済み（`schema_migrations` の version は `20260923014813`）。適用前の本番の `invoice_items` ポリシーは `invoice_items_insert` / `invoice_items_select_admin_treasurer` / `invoice_items_select_own` のみ（UPDATE / DELETE なし）であることを確認済み
- [x] 前セクションの `20260923000001_bug_reports.sql` / `20260923000002_product_requests.sql` — 適用済み（2026-09-23。前セクションのチェックリストも更新）
- [x] 2026-09-21 セクションの `20260921000001_practice_game_umpire_roles.sql` — 適用済み（2026-09-21 適用。2026-09-23 に Claude Code が読み取り専用で `supabase_migrations.schema_migrations` の version `20260921112543`〔name `practice_game_umpire_roles`〕と `event_attendances.can_plate_umpire` / `can_base_umpire` の存在を確認。2026-09-21 セクションと前セクションのチェックリストも更新）

### 既知の課題（本PRのスコープ外）

> **2026-09-23 第3弾で更新: 以下のうち、請求編集ページのエラー表示（1件目）、`invoices_*` ほかの在籍条件（4件目）、`updateInvoice` のトランザクション化（5件目）、入金記録・収支台帳の日付の初期値（8件目）は解消済み。** 請求の編集ボタンの表示条件と RLS の食い違い（2件目）はユーザーの判断待ち。詳細は [Unreleased] - 2026-09-23 第3弾セクションおよび ADR-0055 / ADR-0056 を参照。

- 請求編集ページ（`src/app/(main)/accounting/invoices/[invoiceId]/edit/page.tsx`）の catch はエラー内容を捨てて「請求の更新に失敗しました」をページ全体のエラーとして出すため、`updateInvoice` の削除件数の検証で失敗した理由（「既存の明細を削除できませんでした」）が画面に出ず、フォームにも戻れない
- 請求詳細・編集ページの `canEdit`（president / vice_president / treasurer + is_admin）と RLS（`invoices_update` は director / treasurer / is_admin）が一致しない。会長・副会長は編集・キャンセルボタンが出るのに更新が失敗し、監督は RLS 上は更新できるのにボタンが出ない
- 請求の取得・更新・キャンセル（`getInvoice` / `updateInvoice` / `cancelInvoice`）は `invoiceId` だけで対象を決め、現在のチームの `team_id` との一致をクエリ側で確認していない（他チームの請求は RLS で遮断される）
- `invoices_*` ポリシー（および `invoice_items_insert` / `invoice_items_select_admin_treasurer`）に在籍（`is_active`）の条件がなく、退団済みの監督・会計も RLS 上は請求を読み書きできる。`invoice_items_delete` だけ在籍条件があるため、退団済みの監督・会計が請求を編集すると本体の変更だけが残ってエラーになる（ADR-0054）
- `updateInvoice` は本体の update → 明細の件数確認 → delete → insert が別リクエストで、トランザクションではない。途中で失敗すると本体と明細が食い違う。一括で行うには DB 関数（RPC）化が必要
- `formatJstDateSlash` は `null` / `undefined` を受け取れない（呼び出し側で `&&` や三項演算子で分岐している）
- カレンダーの `getEventAttendanceCounts` はチームの全イベント（全期間）の出欠を1回で取得するため、PostgREST の件数上限（既定 1000 行）を超えると参加人数が欠ける（今回追加した父の人数も同様）。表示月の範囲に絞るなどの対応が必要
- 入金記録（`src/app/(main)/accounting/payments/page.tsx`）の入金日と収支台帳（`src/app/(main)/accounting/ledger/page.tsx`）の日付の初期値が `new Date().toISOString().split("T")[0]`（UTC の日付）のため、JST の 0〜9 時に開くと前日の日付になる

---

## [Unreleased] - 2026-09-23（バグ報告・商品追加リクエスト・カレンダー表示フィルタ・父の参加人数表示）

> ブランチ `feature/bug-reports-product-requests-calendar-filters`（分岐元 `6752155`）。コミット `dd7b3f9`（バグ報告）/ `457bf0b`（商品追加リクエスト）/ `92d2a4e`（カレンダー表示フィルタ）/ `8907226`（父の参加人数）/ `69a3d8c`（レビュー指摘対応）と本ドキュメント更新。reviewer のレビューを2回反復（#1 APPROVE_WITH_WARNINGS〔Warning 2件〕→ #2 純粋 APPROVE〔Blocker / Critical / Warning すべて0件〕）。

### Added

- **バグ報告**（`src/app/(main)/bugs/page.tsx`、`src/lib/supabase/queries/bug-reports.ts`、`supabase/migrations/20260923000001_bug_reports.sql`。機能IDなし・FEATURE_MAPPING「仕様書外の追加実装」）: メンバーがアプリの不具合を報告できるページを追加。不具合の内容（最大2000文字、文字数カウンタ付き）を「報告する」で送信し、自分の報告一覧（日時・内容・ステータス〔未対応=赤 / 修正済み=緑〕）を表示する。サイト管理者（`is_admin`）にはチーム全体の報告一覧（報告者名付き）と「修正済みにする」ボタンを追加表示する。メニュー（ショップの下）と PC のサイドバーに「バグ報告」を追加
- **ショップ商品追加リクエスト**（F-SHOP-007、`src/app/(main)/shop/page.tsx`、`src/app/(main)/admin/shop/page.tsx`、`src/lib/supabase/queries/product-requests.ts`、`supabase/migrations/20260923000002_product_requests.sql`）: ショップ見出し横の「＋ 商品リクエスト」からインラインフォームを開き、商品名（最大200文字）と商品URL（`https://` のみ）を送信できるようにした（成功時はトースト「リクエストを送信しました」）。商品管理ページに3つ目のタブ「リクエスト」を追加し、リクエスト者名・商品名・URL・日時・ステータスの一覧と「承認」「却下」ボタン（未対応件数のバッジ付き）を表示する。承認後の商品登録は管理者が「商品」タブから手動で行う
- **カレンダー表示フィルタ**（F-CAL-002、`src/app/(main)/calendar/page.tsx`、ADR-0051）: 「すべて / 自分のみ / 子供のみ」のピルを追加し、月表示とリスト表示の両方に同じ絞り込みを適用する。「自分のみ」は自分自身が「参加」と回答した予定、「子供のみ」は自分の子供が「参加」の予定。繰り返しイベントは親イベントの ID で照合する。該当0件・子供未登録のときは空状態メッセージを表示
- **父の参加人数表示**（F-CAL-004、`src/app/(main)/calendar/[eventId]/page.tsx`、`src/app/(main)/calendar/[eventId]/members/page.tsx`、ADR-0050）: イベント詳細の出欠状況に「👨 父の人数」トグルを追加し、ON のとき保護者の参加人数に「（うち父 N人）」を添える（`EventAttendanceSummary.fatherCount`。保護者区分の参加者を `user_children.relationship = '父'` で照合）。参加者一覧では保護者セクションの見出しに「うち父 N人」、各保護者の行に続柄バッジ（父 / 母 など）を表示する
- `src/lib/utils/attendance-status.ts`（`ATTENDING_DB_STATUSES` / `isAttendingStatus`）、`src/lib/utils/url.ts`（`isHttpsUrl`）、`events.ts` のクエリ関数 `getMyAttendingEventIds` / `getChildrenAttendingEventIds` / `getParentRelationships`、型 `BugReport` / `BugReportStatus` / `ProductRequest` / `ProductRequestStatus`（`src/types/index.ts`）

### Changed

- **出欠の「参加」判定を `attendance-status.ts` に集約**（ADR-0049）: `present`（現行の書き込み値）に加えて旧データの `attend` / `attending` も「参加」として扱う判定を、イベント詳細の集計（`getEventAttendanceSummary`）・カレンダーの部員 / 保護者の人数（`getEventAttendanceCounts`）・表示フィルタ・参加者一覧・出欠回答画面の既存回答の復元で共有するようにした。書き込み値（`present`）と既存データは変更していない
- 商品管理ページのデータ取得に `currentTeam` を依存として追加し、リクエスト一覧の取得失敗は商品・カテゴリタブを巻き込まずリクエストタブ内のエラー表示（再読み込みボタン付き）にとどめるようにした

### Fixed

- **`attending` で保存された出欠が「未定」として扱われていた問題**: 本番 DB には旧データの `attending` 行が混在している（2026-09-23 時点で11件）が、イベント詳細の集計と参加者一覧では「未定」、カレンダーの参加人数では対象外、出欠回答画面では「未定」として復元されていた。上記の判定集約で「参加」として扱うようにした（既存イベントの集計値・カレンダーの人数が正しい値に変わる）

### Security

- `bug_reports` / `product_requests` の RLS: SELECT・INSERT は在籍チームメンバー（INSERT は報告者列を `auth.uid()` に限定）、UPDATE は在籍中のサイト管理者のみで USING と同条件の WITH CHECK を明示、DELETE ポリシーなし。`bug_reports` の UPDATE は `fixed_by` を NULL か本人に限定（管理者が他人を「修正した人」として記録できない）
- `product_requests.product_url` は DB の CHECK（`LIKE 'https://%'`）と UI の `isHttpsUrl`（小文字の `https://` 接頭辞 + `new URL` 検証）を同じ基準にし、商品管理ページでも https の URL だけをリンク化する（`javascript:` 等のスキーム混入を防止。ADR-0052）

### レビュー指摘対応（#1 → #2）

- イベント詳細の「父の人数」トグルのタップ領域が高さ約22pxしかなかったため、カレンダー表示フィルタのピルと同じ大きさ（高さ36px）に揃えた（Warning）
- `isHttpsUrl` が `new URL` の正規化で `HTTPS://...` を通していた一方、DB の CHECK は大文字小文字を区別するため INSERT が 23514 で失敗していた。UI 側を DB と同じ基準にした（Warning）
- `bug_reports` の UPDATE ポリシーに `fixed_by` の制約を追加、商品リクエストの取得失敗を他タブから分離（Suggestion の採用分）

### 本番適用（マージ前に必須）

- [x] `20260923000001_bug_reports.sql` — **適用済み（2026-09-23）**。`bug_reports` テーブル・インデックス・RLS を作成（冪等、`BEGIN` / `COMMIT`）。未適用のままデプロイするとバグ報告ページが「サーバーの設定が最新ではありません」（PGRST205）になる
- [x] `20260923000002_product_requests.sql` — **適用済み（2026-09-23）**。`product_requests` テーブル・インデックス・RLS を作成（冪等、`BEGIN` / `COMMIT`）。未適用のままデプロイすると商品リクエストの送信が失敗し、商品管理ページのリクエストタブがエラー表示になる（商品・カテゴリタブは利用可能）
- [x] 前セクションの `20260921000001_practice_game_umpire_roles.sql` — **本番適用済み（2026-09-21 適用、2026-09-23 確認）**。未適用の環境ではイベント詳細の出欠集計が 400 になり、本ブランチの父の人数表示も出ない

---

## [Unreleased] - 2026-09-21（練習試合の出欠回答に球審・塁審の役割チェックを追加）

> ブランチ `feature/practice-game-umpire-roles`（分岐元 `763045e`）。4レビュワー（code-reviewer / ui-reviewer / security-auditor / migration-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）。child-safety-reviewer は担当領域（`players` / `user_children` / キッズ・アルバム）に変更がないため対象外。

### Added

- **練習試合の審判役割チェック（⚖️球審 / 🏁塁審）**（`supabase/migrations/20260921000001_practice_game_umpire_roles.sql`、F-CAL-004）: 練習試合は審判をチーム内の保護者が務めるため、出欠回答で「参加」を選んだときに球審・塁審の担当可否をチェックできるようにした。`event_attendances.can_plate_umpire` / `can_base_umpire`（BOOLEAN DEFAULT false）を追加し、イベント詳細の出欠集計（⚖️球審 n人 / 🏁塁審 n人）と参加者一覧のバッジに表示する（球審は `text-teal-700`、塁審は `text-indigo-600`）
- **イベント種別ごとの役割の出し分け**（`src/lib/utils/event-types.ts`、ADR-0047）: `isRoleEvent`（練習試合・公式戦）/ `usesUmpireRoles`（練習試合）/ `usesSupportRoles`（公式戦）の3述語を新設し、出欠回答画面・イベント詳細・参加者一覧の分岐をすべてこれに寄せた。練習試合 = 🙋準備、荷物の運搬可能 / 📋スコアラー / ⚖️球審 / 🏁塁審、公式戦 = 🙋準備、荷物の運搬可能 / 📋スコアラー / 🏥救護係 / 🔢投球数カウント

### Changed

- 出欠回答の保存時に、「参加」以外の回答に加えて**そのイベント種別で表示していない役割**も必ず `false` で上書きするようにした（`canSetRoles && showUmpireRoles` / `canSetRoles && showSupportRoles`）。集計との不整合を防ぐとともに、種別変更で取り残された古いフラグが再回答で解消される（ADR-0048）
- `upsertUserAttendance` / `EventAttendanceSummary` / `getEventAttendanceSummary`（`src/lib/supabase/queries/events.ts`）と `EventAttendance` 型（`src/types/index.ts`）に `can_plate_umpire` / `can_base_umpire`（集計側は `canPlateUmpire` / `canBaseUmpire`）を追加

### Fixed

- **🏥救護係・🔢投球数カウントが練習試合でも表示されていた問題**: イベント詳細の集計・参加者一覧のバッジは種別を問わず表示していたため、公式戦として回答したあとに種別を練習試合へ変更すると、その種別では使わない役割が残って見えていた。6種類の役割すべてを種別でゲートするようにした（参加者一覧は `ParentRow` に `eventType` を渡して判定）。既存行のフラグは **backfill しない**（表示ゲートで隠れ、再回答時に `false` で上書きされて自己修復する。ADR-0048）

### 本番適用（デプロイ前に必須）

- [x] `20260921000001_practice_game_umpire_roles.sql` — **本番適用済み（2026-09-21 適用、2026-09-23 確認）**（`schema_migrations` の version `20260921112543`、`can_plate_umpire` / `can_base_umpire` の列が本番にあることを確認）。`getEventAttendanceSummary` の `select` が新カラムを明示列挙しているため、**本マイグレーションを本番へ適用してからデプロイすること**。未適用のままデプロイするとすべてのイベント詳細で出欠集計が 400（PGRST204）になる。列追加のみ・RLS 変更なし・冪等（`ADD COLUMN IF NOT EXISTS`）

### ドキュメント補記

- 本ブランチの前（`d2e3948..763045e`、約70コミット）は doc-updater を通していないため CHANGELOG に未記録。うち**マイグレーション7本**（`20260910000001` イベント添付 / `20260910000002` 相手打席フラグ / `20260912000001` 大会名・試合別背番号 / `20260912000002` 出欠の重複防止と役割チェック / `20260912000003` イベント・連絡の権限拡大 / `20260912000004` Web Push 購読 / `20260913000001` ポジション交換）は、本番適用順序を辿れる唯一の一覧である `docs/ARCHITECTURE.md` 5章にバックフィルした。あわせて DB テーブル一覧（`event_attachments` / `push_subscriptions` / `event_attendances` の役割フラグ）と Storage バケット一覧（`event-attachments` の追加、`post-images` の INSERT 権限拡大）も更新している。CHANGELOG の日付セクションはブランチ・レビュー結果の出所情報を持つため、当該範囲の追記は行っていない

---

## [Unreleased] - 2026-09-07（ライブ入力のイニング復元の修正・試合削除機能）

> `main` への直接コミット（緊急修正指示書に基づく。レビュワー・doc-updater は起動していない）。コミット範囲 `d2e3948..`（`c315f62` / `021c663` / `75d60f2` と本ドキュメント更新）。

### Added

- **試合の削除（2段階確認付き）**（`75d60f2`、`021c663`、`supabase/migrations/20260907000002_fix_games_delete_policy.sql`）: 試合詳細画面のアクションボタンの下に「この試合を削除」を追加（編集権限 director / coach / is_admin のみ表示）。第1確認「試合データ（スコア・成績・プレー記録）がすべて削除されます」→ 第2確認「この操作は取り消せません」→ 赤背景の「完全に削除する」で `deleteGame()` を実行し試合一覧へ戻る。どの段階でもキャンセルで初期状態に戻り、削除中は全ボタンを無効化、失敗時は削除セクション内にメッセージを表示。関連データは `game_lineups` / `game_scorebook_images` / `player_game_stats` / `game_play_by_play` / `game_substitutions` が ON DELETE CASCADE、`best_plays` / `head_to_head_records` は ON DELETE SET NULL（本番の `pg_constraint` でリポジトリ定義どおりであることを確認）

### Fixed

- **相手の攻撃終了直後にリロードすると「相手の攻撃中」として復元される問題**（`c315f62`、`supabase/migrations/20260907000001_games_live_position.sql`、ADR-0043 追記）: `rebuildStateFromPlays` は最後のプレーの半イニングを復元するだけで、3アウト後に UI 側で呼ぶ `advanceInning` の結果（React の状態のみ）が DB に無かった。(1) 最後のプレーが3アウトなら試合終了条件でない限り次の半イニングへ進めて復元し（試合終了条件なら3アウトのまま復元し、メニューの「試合終了」で確定し直せる）、(2) 相手の攻撃の終了はプレー記録に残らないため、ライブ入力中の現在位置を `games.live_inning` / `live_half` に都度保存（得点欄と同じタイミング。開始時に1回表、終了時に NULL）し、再開時はプレー記録から求めた位置より進んでいる場合にその位置を採用する（保存漏れ時はプレー記録側にフォールバック）。先攻・後攻・試合終了条件・3アウト未満の各ケースをゲームエンジンの簡易テストで確認

### Security

- **`games` の DELETE ポリシーを現行ロール名 + `is_admin` に修正**（`021c663`）: 本番の `games_delete` は「director OR is_admin」（在籍条件なし・roles=public）で、UI の編集権限（director / coach / is_admin）と一致していなかった。`games_insert` / `games_update` と同じ `is_active AND (director / coach OR is_admin)`、`TO authenticated` に統一。旧マイグレーション4本（`20260330000003` / `20260330100001` / `20260402000001` / `20260403000001`）の `games_delete` 定義は削除して注記化（ADR-0045）

### 本番適用（2026-09-07 実施済み・Supabase MCP で直接適用）

- [x] `20260907000001_games_live_position.sql` — `games.live_inning` / `live_half` と CHECK 制約を追加。`information_schema.columns` で確認
- [x] `20260907000002_fix_games_delete_policy.sql` — ロールバック付きトライアルで「parent + is_admin による自チームの試合削除 1行（連鎖削除成功）」「他チームの試合 0行」「一般 parent 0行」を確認してから適用。`pg_policies` で roles = `{authenticated}`・`is_active`・`director / coach OR is_admin` を確認

---

## [Unreleased] - 2026-09-06（試合開始時間・ライブスコアの後攻対応とプレー登録エラー修正・ダッシュボードの試合表示）

> ブランチ `feature/games-start-time-live-fix-dashboard`、コミット範囲 `f4b35aa..c08e7dc`（10コミット）。レビュー反復5回で対象4レビュワー（code-reviewer / ui-reviewer / security-auditor / migration-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。反復経過: 1回目 code REQUEST_CHANGES / ui APPROVE_WITH_WARNINGS / security REQUEST_CHANGES / migration REQUEST_CHANGES → 2回目 code REQUEST_CHANGES / ui APPROVE_WITH_WARNINGS / security APPROVE_WITH_WARNINGS / migration APPROVE → 3回目 code REQUEST_CHANGES / ui REQUEST_CHANGES / security APPROVE_WITH_WARNINGS / migration APPROVE_WITH_WARNINGS → 4回目 code APPROVE_WITH_WARNINGS / ui APPROVE_WITH_WARNINGS / security APPROVE / migration APPROVE → 5回目 code APPROVE / ui APPROVE。child-safety-reviewer は担当領域（`players` / `user_children` / キッズ・アルバム）に変更がないため対象外。

### Added

- **試合開始時間**（`supabase/migrations/20260906000001_games_start_time.sql`）: `games.start_time`（TIME・NULL 許容）を追加し、試合作成・編集画面に `<input type="time">` の「試合開始時間」を新設。試合詳細・ダッシュボードで試合日に添えて表示する。表示・入力値の整形は `formatTimeHm()`（`src/lib/utils/datetime.ts`）で `"HH:MM"` に揃え、編集画面で空にすると `null` 保存でクリアできる
- **ダッシュボードに「試合中」カード**（`getInProgressGames`）: `status = 'in_progress'` の試合を点滅インジケータ付きで表示（チーム名 vs 相手・スコア）。該当があるときだけグリッド全幅で最上部に出す。スコアブック管理権限があれば「試合を続ける」（`/games/{id}/live`）、なければ「試合詳細を見る」（`/games/{id}`）へ遷移する
- **ダッシュボードに「最新の試合結果」カード**（`getRecentCompletedGames(teamId, 3)`）: `status = 'completed'` を `game_date` 降順・同日は `created_at` 降順で3件表示。各行は `/games/{id}` への `Link`（hover 背景・最小タップ高さ 44px・シェブロン付き）
- **ライブスコア入力の相手得点入力と攻守交代**（F-SCR-004）: 相手チームの攻撃中は打席入力の代わりに得点の +／− と「攻守交代」ボタンを表示。最終回で試合が決まる場合は「試合終了（結果を確定）」になり、確認ダイアログ（`AlertDialog`）を挟む
- **ライブ入力の開始前ガード**: 終了済み・中止・スタメン未登録の試合では案内パネル（`BlockedPanel`）を表示して開始しない。得点が登録済みの `scheduled` 試合は「得点欄を初期化して開始する」確認を経てからのみ開始する（初期ロードには権限ゲート・1回実行ガード・失敗時の再試行導線を追加）

### Changed

- **試合の種別・勝敗ラベルを `src/lib/constants/game-labels.ts` に集約**: `GAME_TYPE_LABEL` / `GAME_TYPE_VARIANT` / `GAME_RESULT_CONFIG` と、未知の値をそのまま返すフォールバック付きの `getGameTypeLabel()` / `getGameTypeVariant()` を新設し、試合一覧・試合詳細・ホーム・公開ページ2本（`/public/games/[gameId]`・`/public/teams/[teamId]`）のローカル定義を置き換えた（勝敗は一覧向けの1文字 `label` と詳細向けの `longLabel` を併存）
- ダッシュボード用に `GameSummary` 型と取得列 `GAME_SUMMARY_COLUMNS` を対で定義し、必要な列だけを取得するようにした（`src/lib/supabase/queries/games.ts`）
- `updateGame` に `start_time`（`null` でクリア可）と `status` を追加。使われていなくなった `updateGameStatus`（`scorebook-live.ts`）は削除
- `supabase/migrations/20260502000005_scorebook_live_tables.sql` の `CREATE TABLE` 2本を本番の実スキーマに合わせて書き換えた（ADR-0044）。あわせて後続で置換済みの定義（書き込み系 → `20260906000002`、公開 SELECT 系 → `20260502000006`、`games_update` の再作成）を削除し「最新定義の所在」を示す注記に置き換え。同じ理由で `20260330000003` / `20260330100001` / `20260402000001` / `20260403000001` の `games_insert` / `games_update` 定義も削除して注記化した（単独で再適用しても `is_admin` / `is_active` / WITH CHECK が巻き戻らないようにするため。ADR-0045）

### Fixed

- **後攻（`is_home = true`）を選んだ試合でイニングの入力順が逆になる不具合を修正**（ADR-0043）: 自チームの攻撃かどうかを `isTeamBatting(half, isHome)`（先攻=表・後攻=裏）で判定するようにし、相手の攻撃中は打席入力を出さないようにした。イニング別得点表は累積スナップショットの差分から作る `toInningScoreTable()` に統一し、先攻・後攻に依存しない生成に変更。相手チームの得点はプレー記録に残らないため `games.inning_scores` / `score_team` / `score_opponent` を都度保存し、再開時は `rebuildStateFromPlays` がプレー記録＋得点表から復元する（3アウトで終わった半イニングは次へ進めて復元）
- **試合終了判定の修正**: `isGameOver` が先攻の試合で最終回表の終了時に「後攻（相手）がリードしていれば終了」を判定していなかった（`isHome` の分岐が自チーム基準になっていた）。延長時の同点継続判定もイニング数の条件から独立させた
- **Undo（直前のプレーの取り消し）が半イニングをまたげない不具合を修正**: 3アウト目を取り消すと攻守交代前の半イニング・打者・走者・アウトに戻るようにした（取り消しによって相手得点も消える場合は確認ダイアログを表示）。盗塁・盗塁死は打席継続中として打者を戻さない
- **試合を終わらせた最後のプレーが成績集計から欠落する不具合を修正**（レビュー2回目の指摘）: 終了処理が `useCallback` のクロージャ時点の `allPlays` を参照しており、決勝打などの最終プレーが `player_game_stats` に反映されていなかった。保存直後のプレーを含む配列を明示的に渡すようにした
- 保存失敗時のメッセージにエラーコードのみを日本語説明へ写像して添えるようにした（`describeSaveError()`。テーブル名を含む生のエラーメッセージは画面に出さない）

### Security

- **ライブ入力のプレー登録が「保存に失敗しました」になる不具合を修正**（`supabase/migrations/20260906000002_fix_pbp_write_policies_admin.sql`、ADR-0046）: 本番の `game_play_by_play` / `game_substitutions` の書き込み RLS が `permission_group IN ('director','coach')` のみで、UI の `canManageScorebook()` と `games` の書き込みポリシーが許可している `is_admin` を含んでいなかったため、`permission_group = 'parent'` + `is_admin` のユーザーは 42501（PostgREST では 403）で失敗していた。INSERT / UPDATE / DELETE を `is_active AND (director / coach OR is_admin)` に統一
- **他チームの試合へのプレー行注入を遮断**（同上、既存の穴の修正）: 子テーブルの書き込みは行の `team_id` しか見ておらず、外部キーは RLS を通らないため、他チームの director / coach が自チームの `team_id` のまま他チームの試合（公開試合なら anon にも見える）へプレー行を INSERT できた。`EXISTS (games.id = game_id AND games.team_id = 行の team_id)` を INSERT / UPDATE / DELETE すべてに要求するようにした
- UPDATE ポリシーは USING と同一条件の WITH CHECK を明示（`team_id` の付け替えによる越境 UPDATE を防止）。全ポリシーに `TO authenticated` を付与。`games_insert` / `games_update` も同じ主体条件で作り直し、リポジトリと本番の定義を一致させた（`games_delete` は本番と一致しているため変更なし）
- `games.start_time` は RLS が列単位の制御をできないため、公開試合では `games_select_public` / `games_select_public_live` 経由で anon にも露出する。開始時刻は個人を特定する情報ではなく公開ページに表示して差し支えないと判断した（マイグレーション冒頭にも明記）

### 本番適用（2026-09-06 実施済み）

- [x] `20260906000001_games_start_time.sql` — 適用済み
- [x] `20260906000002_fix_pbp_write_policies_admin.sql` — ロールバック付きトライアルで検証したうえで適用済み（本番に存在した旧名ポリシー `pbp_insert` / `pbp_update` / `pbp_delete` / `subs_*` も DROP 対象に含めて作り直し）

### 既知の課題（本PRのスコープ外）

- 相手チームの攻撃が終わった直後（次の自チームのプレーがまだ無い状態）にライブ入力を再開すると、「相手の攻撃中」として復元される。「攻守交代」を押し直せば続行できるが、押し忘れるとイニングがずれる（ADR-0043）→ **2026-09-07 に `games.live_inning` / `live_half` の保存で解消**
- 相手チームのアウトカウント・走者は保持しないため、相手の攻撃**途中**での中断は得点までしか復元できない
- `game_play_by_play` / `game_substitutions` の UPDATE ポリシーはアプリから使用していない（追記と Undo の DELETE のみ）。本番に存在するため同条件で作り直したが、将来 DROP して改竄面を狭める候補
- `game_play_by_play` / `game_substitutions` の列名は本番の実スキーマが正で、TypeScript 型と一致しない。整合点は `scorebook-live.ts` の Row マッピング1箇所のみで、更新漏れは実行時の 42703 でしか検出できない（ADR-0044）
- 本プロジェクトは `schema_migrations` が空の手動適用運用で `supabase db reset` が通らない。旧定義（`inning_half` / `play_result` 等）で作成済みの開発環境には列名の移行パスがなく、作り直しが必要

### ドキュメント補記

- `20260901000005`〜`20260901000008`（`games.result` / `games.game_type` の正規化と CHECK 制約、`player_fitness_records` の一意制約、`event_attendances.can_help_setup`）は、doc-updater を通さず `main` に入った 7 コミット（`357b710..f4b35aa`）に含まれており、本セクション作成時点では CHANGELOG に未記録だった（ARCHITECTURE 5章にのみバックフィル）。**2026-09-07 に「[Unreleased] - 2026-09-01（未記録コミットの追記）」セクションとして追記済み**

---

## [Unreleased] - 2026-09-01（未記録コミットの追記: LINEログイン修正・試合データの正規化・体力測定の一括入力・カレンダー改善）

> **過去の未記録コミットを 2026-09-07 に追記したセクション。** `main` に直接入った 7 コミット（`357b710..f4b35aa`、いずれも 2026-09-01）で、doc-updater を通していないため当時の CHANGELOG に記録がなかった。ブランチ名・レビュー結果の記録はなく、内容は各コミットメッセージから起こしている。関連マイグレーション `20260901000005`〜`20260901000008` は ARCHITECTURE 5章に記載済み。

### Added

- **F-KIDS 体力測定の一括入力**（`965e926`、`supabase/migrations/20260901000007_player_fitness_records_unique.sql`）: キッズメニューに「体力測定」（`/kids/fitness`）を追加。トップページは測定日×種目ごとの入力済み人数一覧（タップで編集へ）、一括入力画面（`/kids/fitness/bulk-entry`）は日付・種目を選んでチーム全選手の記録をまとめて入力（学年ごとのセクション表示〔高学年順→フリガナ順〕、既存記録のプリフィル、空欄はスキップ、テンキー入力対応）。`POST /api/players/fitness/bulk` を新設し、Bearer 認証 + 在籍/権限チェック（director / coach / is_admin）+ 選手の所属チーム検証のうえ service_role で一括 UPSERT（同日・同選手は該当種目カラムのみ上書き）。UPSERT 用に `(player_id, measured_at)` の UNIQUE 制約を追加。種目定義（ラベル・単位・step）を `src/lib/utils/fitness-fields.ts` に共通化
- **F-CAL 準備手伝いトグルと参加人数表示**（`6e45b13`、`supabase/migrations/20260901000008_event_attendances_can_help_setup.sql`）: `event_attendances.can_help_setup`（デフォルト false）を追加。出欠回答画面では練習試合・公式戦のみ「準備・積込みを手伝えます」トグルを表示（出欠が「参加」のときのみ操作可）。参加者リストに手伝い可能な保護者のバッジ、イベント詳細に参加/不参加/未定/未回答の人数・回答率・準備OK人数を表示

### Changed

- **F-CAL 出欠状況の選手・保護者別表示**（`546416c`）: イベント詳細の出欠状況カードを選手/保護者の2行に分割（参加者リストの部員/保護者セクションと数字が対応するように）。ラベルを「準備・積込みを手伝えます」→「準備、荷物の運搬可能」、バッジを「🙋準備OK」→「🙋準備、運搬OK」に変更
- **F-CAL 車出し項目の削除**（`f4b35aa`）: 出欠回答画面の「車出し可能」チェックボックスと乗車人数入力、参加者リストの「🚗車出し」バッジを削除（`event_attendances.can_drive` / `car_capacity` カラムは DB に残置）

### Fixed

- **LINE ログイン後「準備中...」で止まる問題**（`1437206`）: LINE アプリ内ブラウザで認証 Cookie 設定後にクライアント処理が応答せず止まる（開き直すとログイン済み）事象への対策。supabase-js の `detectSessionInUrl` を無効化（LIFF コールバック URL のトークン片を初期化時にロックを握ったまま誤処理する経路を遮断。本アプリは URL からのセッション検出を使用していない）、`setSession` を4秒で見切って遷移を優先、`/api/auth/line` への fetch に15秒タイムアウト、ログイン画面に20秒のウォッチドッグ（応答がない場合はフォーム表示に落として再試行可能に）
- **勝敗集計に反映されない不正な `games.result` 値**（`0fa9b53`、`supabase/migrations/20260901000005_games_result_normalize_and_check.sql`）: SQL で直接登録された試合の `result = 'loss'`（アプリの正値は `'lose'`）が勝敗サマリーに集計されず「0勝 0敗 0引分」と表示されていた。`'loss'` を `'lose'` に正規化し、再発防止の CHECK 制約（NULL / win / lose / draw のみ許可）を追加
- **練習試合のバッジ表示とフィルタ**（`f195857`、`supabase/migrations/20260901000006_games_game_type_normalize_and_check.sql`）: SQL で直接登録された `game_type = 'practice_game'`（正値は `'practice'`）が種別バッジのマップと「練習試合」フィルタのいずれにも一致せず、バッジ空白・絞り込み不可になっていた。`'practice_game'` → `'practice'`、`'official'` → `'tournament'` に正規化して CHECK 制約を追加し、一覧のバッジに型定義外の値でも空にならないフォールバックを追加
- **選手の出欠の保護者間共有**（`f4b35aa`）: 選手の出欠に「回答済み」バッジを表示（別の保護者の回答もプリフィル済みと分かるように）。出欠 upsert の存在チェックエラーを握りつぶさないよう修正（失敗時に UNIQUE 違反の INSERT へ進むのを防止）。調査結果: 選手の出欠は `(event_id, player_id)` の部分 UNIQUE インデックスで選手1人=1行が DB レベルで保証されており、重複行・重複カウントは無い

### 本番適用（2026-09-01 実施済み）

- [x] `20260901000005_games_result_normalize_and_check.sql`
- [x] `20260901000006_games_game_type_normalize_and_check.sql`
- [x] `20260901000007_player_fitness_records_unique.sql`
- [x] `20260901000008_event_attendances_can_help_setup.sql`

---

## [Unreleased] - 2026-09-01（スコアブックの不具合修正・チームカラー設定・画像入力とズームの改善）

> ブランチ `feature/scorebook-fixes-and-team-color`、コミット範囲 `c0aadd6..357b710`。レビュー反復2回で5レビュワー（security-auditor / code-reviewer / ui-reviewer / migration-reviewer / child-safety-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。反復経過: 1回目 security-auditor / code-reviewer / ui-reviewer / migration-reviewer が APPROVE_WITH_WARNINGS（計8件）、child-safety-reviewer は APPROVE → `357b710` で Warning 8件を全件修正 → 2回目 5レビュワー全員 APPROVE。

### Added

- **F-AUTH-010 チームカラー設定とテーマ連動**（ADR-0040、`supabase/migrations/20260901000004_teams_team_color.sql`）: `teams.team_color`（TEXT NOT NULL DEFAULT `#16a34a`、6桁 HEX の CHECK 制約付き）を追加し、設定画面からプリセット10色 + カスタムカラーピッカーで変更できるようにした
  - `TeamTheme`（`src/components/team-theme.tsx`）が `<html>` の CSS カスタムプロパティ（`--team-color` / `--team-color-light` / `--team-color-dark` / `--team-color-foreground` と `--primary` / `--primary-foreground` / `--ring`）を設定。保存直後はリロードなしで反映
  - 連動する箇所: Button（default / link）、共通フォーム部品（input / textarea / select）のフォーカスリング、ローディングスピナー、サイドバー・モバイルヘッダーのグラデーション（バナー未設定時）、ボトムナビ／サイドバーのアクティブ色、カレンダーの日付セルのホバー・フォーカス
  - **連動しない箇所（意味色として固定）**: エラー赤・成功緑・警告黄・削除の赤・イベント種別の色分け・LINE ブランド緑（`#06C755`）
  - 暗い色・淡い色を選んでも読めるよう、チームカラー上の文字色は WCAG 2.1 の相対輝度から算出（白文字が 3:1 未満なら暗色へ切替、`src/lib/utils/team-color.ts`）。白背景で読みづらい色を選んだ場合は設定画面で警告を表示（保存はブロックしない）
  - UI ガードは director / is_admin（`teams` の UPDATE RLS の実効権限は vice_president も含むが、チーム全体の見た目を変える設定のため UI を狭める）
- **画像ライトボックスのズーム対応**（ADR-0042、`src/components/ui/image-lightbox.tsx`）: ピンチ（2本指・中点基準）／ホイール（カーソル基準）／ダブルタップ・ダブルクリック（1x ↔ 2.5x トグル）でのズーム、拡大時のドラッグパン、1x〜5x のクランプ、画像切替時のリセット、キーボード操作（`+` / `-` / `0`）に対応。外部ライブラリは追加せず CSS `transform` ベースで自前実装。表示領域に `touch-action: none` を指定し、ページスクロールとの競合を回避
- **F-SCR-001 スコアブック画像のライトボックス表示**: サムネイルのタップ／Enter で `ImageLightbox` を開く（従来は独自の拡大モーダルでズーム不可）。署名URLの解決が遅れても別の画像を指さないよう、位置ではなく画像IDを保持して都度インデックスを引く方式にした
- **F-SCR-004 スコアシートの空状態表示**: プレー記録・打撃成績・投手成績のいずれも無い試合で、イニングスコアボードだけが表示される状態に案内文（「この試合のプレー記録・成績はまだ登録されていません」）を追加

### Changed

- **画像入力を `accept="image/*"` に統一**（ADR-0039）: MIME を列挙していた `<input type="file">`（選手写真・参加申請の選手写真・アルバム・スコアブック・チームロゴ/バナー・商品画像）を `accept="image/*"` に変更し、OS のファイル選択シートで「カメラで撮影」を選べるようにした（`capture` は付けずカメラ／ライブラリの選択は OS に委ねる）。`accept` は防御にならないため、各 `onChange` ハンドラに MIME allowlist 検証と、除外時のエラーメッセージ表示（無言で消えない）を追加
- Button の `default` / `link` バリアントと共通フォーム部品のフォーカスリングを `green-*` 固定からデザイントークン（`bg-primary` / `text-primary` / `ring-primary`）参照に変更（チームカラー連動のため）

### Fixed

- **スコアブック画像のアップロードが 400 で失敗する不具合を修正**（`supabase/migrations/20260901000002_fix_scorebooks_insert_admin.sql`）: `scorebooks` の INSERT ポリシーが `permission_group IN ('director','coach')` のみで `is_admin` を含んでいなかったため、UI の `canManageScorebook`（`is_admin` を常に許可）と権限がずれ、`permission_group = 'parent'` のサイト管理者は**アップロードボタンは操作できるのに Storage への POST が 42501／400 で失敗**していた。既存 EXISTS 内に `OR is_admin = TRUE` を追加する形とし、パス1階層目の teamId 一致・在籍（`is_active`）によるテナント分離は維持
- **スコアシート画面が「d.map is not a function」で表示できない不具合を修正**（ADR-0041）: 旧バージョンのライブスコア機能が書き込んだオブジェクト形式の `games.inning_scores`（`{"team":[...],"opponent":[...]}`）に対して `.map()` を呼び、該当試合の画面全体が落ちていた。`normalizeInningScores()`（`src/lib/utils/inning-scores.ts`）を取得境界（`src/lib/supabase/queries/games.ts` の `getGames` / `getGame` / `createGame` / `updateGame`、公開ページ `/public/games/[gameId]` と同 `/live`）に適用し、以降のコンポーネントが常に `InningScore[]` を受け取るようにした（`InningScoreBoard` にも防御的な正規化を残している）。DB 上の表記ゆれも `supabase/migrations/20260901000003_normalize_inning_scores_data.sql`（`jsonb_typeof = 'object'` の行のみを対象とする冪等な UPDATE）で解消する
- バナー未設定時のサイドバー・モバイルヘッダーで、淡いチームカラーを選んだ場合にチーム名が読めなくなる問題に対応（グラデーション背景のときのみ `--team-color-foreground` を使い、バナー画像上は従来どおり白文字）

### Security

- （security-auditor / code-reviewer 指摘）**チームロゴ・バナーは HEIC/HEIF を受け付けないようにした**（ADR-0039）: 従来は「HEIC はブラウザの `<img>` で描画できずクロップ不可」という理由でクロッパーを迂回し、生ファイルをそのまま **public な `team-assets` バケット**へアップロードしていた。クロップは canvas 再描画による再エンコード = EXIF（位置情報）除去も兼ねているため、迂回するとチームロゴ・バナーから撮影場所が漏れうる状態だった。許可形式を JPEG / PNG / WebP に限定し、全経路をクロッパー経由に統一。private バケット行き（`avatars` / `albums` / `scorebooks`）は既存の保護があるため HEIC 許可を維持する非対称な設計とした
- `teams.team_color` は CSS カスタムプロパティとして DOM に流し込むため、DB の CHECK 制約（`teams_team_color_format`）とアプリ側 `isValidTeamColor()` の二層で 6桁 HEX 以外を弾く（CSS インジェクション対策）。保存前・適用前の双方で正規化し、不正値は既定色にフォールバックする
- ライトボックスの画像は `unoptimized` で表示し、private バケットの署名URLを Next.js の画像最適化エンドポイントに渡さない。ズームは CSS 変形のみで高解像度の再取得を行わないため、露出範囲は従来と変わらない

### 本番適用（2026-09-01 実施済み）

- [x] `20260901000002_fix_scorebooks_insert_admin.sql` — Management API で適用済み。ロールバック付きトライアルで「`parent` + `is_admin` の INSERT...RETURNING 許可」「一般 `parent` の 42501 拒否」を本番 RLS シミュレーションで確認してから本適用
- [x] `20260901000003_normalize_inning_scores_data.sql` — 適用前に変換前データを控えたうえで適用済み（対象は game `cb764125` の1行、旧値 `{"team":[0,0,0,0,0],"opponent":[1,0,0,0,8]}`）。適用後 `jsonb_typeof = 'object'` の行は 0 件
- [x] `20260901000004_teams_team_color.sql` — 適用済み。全4チームに既定色 `#16a34a` が入り、CHECK 制約が不正値を拒否することをトライアルで確認

### 既知の課題（本PRのスコープ外）

- チームカラーの UI ガード（director / is_admin）と `teams` の UPDATE RLS の実効権限（director / vice_president / is_admin）が一致していない。vice_president は画面に設定欄が出ないが、API・DB 経由では更新できる（ADR-0040）
- アルバム詳細（F-ALB-002）は独自のライトボックス実装のままで、共通の `ImageLightbox`（ズーム対応）に統合されていない
- HEIC/HEIF のサーバーサイド変換は未実装のため、public バケット行きの画像では iPhone 標準形式をそのまま使えない（ユーザーは JPEG などに変換して選び直す必要がある）
- `games.inning_scores` に「配列形式のみ」を強制する CHECK 制約は未設定（既存行の移行完了後の検討事項。ADR-0041）
- 旧オブジェクト形式には先攻・後攻の情報がないため、変換後は `team` / `opponent` をそのまま自チーム / 相手チームのスコアとして扱う（旧データの並びが実際の攻撃順と食い違っていた場合、それは検出できない）

---

## [Unreleased] - 2026-08-31（カレンダー・連絡・通知の改善5件）

> コミット範囲 `d85456d..bc2d7d0`（`main`）。レビュー反復の結果、対象2レビュワーが純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。反復経過: security-auditor 1回目 REQUEST_CHANGES（投稿画像の EXIF 未除去〔C-1〕・Storage ポリシーの絞り込み）→ 2回目 APPROVE。code-reviewer 1回目 APPROVE_WITH_WARNINGS → 2回目 APPROVE_WITH_WARNINGS → 3回目 APPROVE。

### Added

- **F-CAL-001 イベントの複製**（ADR-0037）: イベント詳細に「複製」ボタンを追加（イベント作成権限者のみ表示）。タイトル・種別・場所・時間・集合情報・持ち物・メモをプリセットし、日付は複製元の**翌週同曜日**を既定にする。**繰り返し設定と出欠締切は引き継がない**（繰り返し系列の二重生成と、開催日より前になる締切の混入を防ぐため）。作成後は新しい予定の月のカレンダーへ遷移
- **F-COM-001 投稿（連絡）の編集・削除**（ADR-0038）: 投稿詳細のボタンと投稿一覧の「…」メニューから編集・削除が可能（削除は確認ダイアログ付き）。権限は投稿者本人 または director / サイト管理者（`src/lib/utils/roles.ts` の `canManagePostRole` に集約し、RLS の `posts_update` / `posts_delete` と一致）
- `deletePost`（`src/lib/supabase/queries/posts.ts`）: 削除行数を検証し0行なら例外（RLS 拒否時の無音成功を防止）。コメント・リアクション・既読は `ON DELETE CASCADE` で削除され、添付画像は行削除の成功後にベストエフォートで `post-images` から削除する（画像削除の失敗では投稿削除を失敗扱いにしない）
- `src/lib/utils/roles.ts` に `canPostRole`（投稿作成）/ `canManagePostRole`（投稿の編集・削除）を追加し、UI・RLS の権限条件を単一ソース化

### Changed

- **F-CAL-002 カレンダーの表示月を URL クエリ（`?year=&month=`）に保持**（ADR-0036）: 月切替時に `router.replace`（履歴を積まない）で同期し、初期表示時にクエリから復元（不正値・範囲外は今月にフォールバック）。イベント詳細の「カレンダーに戻る」リンク・削除後の遷移・複製後の遷移は、いずれも対象イベントの日付（JST）由来の年月を付与する。従来は詳細を開いて戻ると常に今月に戻り、翌月以降の予定を続けて確認できなかった。`useSearchParams` 使用のためカレンダーページを `Suspense` 境界で分割（`CalendarPage` / `CalendarPageInner`）
- **F-NOTIF-003 新規予定の通知リンクをイベント詳細へ変更**: `/calendar`（常に今月表示）から `/calendar/{eventId}` に変更。詳細の戻り先がその予定の月を指すため、来月以降の予定の通知からでも該当月のカレンダーに到達できる（予定変更通知は従来から詳細へリンク）
- **投稿作成権限のUIを RLS（`posts_insert`）と一致させた**: 従来の UI 判定は「保護者以外全員」だったが、RLS は director / vice_president / coach / publicity / is_admin のみを許可しており、president（会長）/ captain（部長）/ treasurer（会計）は**投稿ボタンが見えるのに送信すると RLS エラー**になっていた。`canPostRole` に統一し、これらのロールには投稿ボタンを表示しない（仕様書との差異は下記「既知の課題」を参照）
- 投稿の編集権限の判定を「投稿者本人 or サイト管理者」から「投稿者本人 or director or サイト管理者」に修正（RLS の `posts_update` と一致。従来は director に編集ボタンが出なかった）
- `CreateEventModal` を `src/app/(main)/calendar/page.tsx` 内のローカルコンポーネントから `src/components/features/calendar/create-event-modal.tsx` に抽出し、カレンダーページとイベント詳細（複製）で共用

### Fixed

- **連絡の画像添付が常に RLS エラー（`new row violates row-level security policy`）で失敗する不具合を修正**（`supabase/migrations/20260831000002_post_images_storage_policies.sql`、ADR-0035）: `post-images` バケットに `storage.objects` のポリシーが**1本も存在しなかった**（`20260330000005b_storage_buckets.sql` は `albums` / `avatars` / `scorebooks` のみを定義し、`post-images` はバケット作成もポリシーも一度も定義されず本番で手動作成されていた）

### Security

- `post-images` に SELECT / INSERT / DELETE ポリシーを新設（ADR-0035）。INSERT は在籍中（`is_active = TRUE`）かつ `posts_insert` と同一ロール集合に限定し、投稿機能を持たないロールが public バケットの公開URL領域に任意ファイルを設置できないようにした。SELECT は在籍中のチームメンバー（公開URL閲覧は public バケットのため RLS 対象外）、DELETE は owner または在籍中の director / is_admin（`posts_delete` と整合）。teamId は `posts/{teamId}/...` の**第2セグメント**を text 比較で照合（`::uuid` キャストは想定外のパス形式が同居した場合にクエリ全体を失敗させるため不採用）
- （security-auditor 指摘 C-1）投稿画像のアップロード（作成・編集の両経路）に `stripExif` を適用し、EXIF/GPS を除去してから保存するようにした。`post-images` は public バケットのため、生ファイルの位置情報が第三者に露出しうる状態だった

### 本番適用手順（未実施）

- [ ] `20260831000002_post_images_storage_policies.sql` を Supabase SQL Editor / Management API で適用（**未適用の間は連絡の画像添付が RLS エラーで失敗し続ける**）
- [ ] `20260831000001_players_name_kana.sql`（選手のフリガナ列。本セクションの範囲外の先行コミット `a53ab46` で追加）の適用状況を確認する

### 既知の課題（本PRのスコープ外）

- **仕様書 2.2 の権限マトリクスと RLS の乖離**: 仕様書は「連絡投稿」を president（会長）/ captain（部長）/ treasurer（会計）にも ○ としているが、RLS の `posts_insert` は director / vice_president / coach / publicity / is_admin のみ。本変更で UI を RLS 側に合わせたため、これらのロールは投稿できなくなった。RLS を仕様に合わせて広げるか、仕様書を実装に合わせて改訂するかの判断が必要（ADR-0038）
- `posts` の `posts_insert` / `posts_update` / `posts_delete` に `is_active = true` 条件がない（退団済みメンバーでも投稿ロールを持っていれば投稿行を作成できる）。一方 `post-images` の INSERT ポリシーは在籍を必須にしているため、退団済みユーザーは「テキスト投稿はできるが画像は添付できない」という不整合が残る
- `posts_update` に `WITH CHECK` がない（ADR-0020 の RLS 記述規約では UPDATE は `USING` + `WITH CHECK` の両方を明示する）。`team_id` / `author_id` の付け替えを RLS では防げていない
- `post-images` は public バケットのままで、URL を知る第三者は添付画像を閲覧できる（private 化 + 署名URL方式への移行は未着手。ADR-0021 / ADR-0025 と同じ段階適用が必要）
- 投稿削除時の画像削除はベストエフォートのため、Storage 側に孤児ファイルが残りうる（掃除バッチは未整備）。削除対象パスは Storage のパス列ではなく `posts.image_urls` に保存された公開URL文字列から逆算している
- 複製で作成した予定は繰り返し設定を引き継がないため、繰り返しの予定を複製した場合は手動で再設定が必要（ADR-0037）

---

## [Unreleased] - 2026-08-30（メンバー管理画面での保護者-選手紐づけ双方向管理）

> ブランチ `feature/member-guardian-links`。レビュー反復6回で対象4レビュワー（code-reviewer / ui-reviewer / security-auditor / child-safety-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達（migration-reviewer はマイグレーション変更なしのため対象外）。反復経過: 1回目 code-reviewer / security-auditor / child-safety-reviewer が APPROVE_WITH_WARNINGS、ui-reviewer REQUEST_CHANGES → 2回目 code / security / child-safety 継続 WARNINGS、ui 継続 REQUEST_CHANGES → 3回目 security APPROVE、code / ui / child-safety WARNINGS → 4回目 security APPROVE 維持、code / ui WARNINGS、child-safety REQUEST_CHANGES（承認待ち選手の誤分類）→ 5回目 code / child-safety APPROVE、ui WARNINGS → 6回目 ui APPROVE で全員純粋 APPROVE に到達。

### Added

- **F-AUTH-005 / F-AUTH-009 保護者-選手紐づけの双方向管理**（`src/components/features/members/guardian-links.tsx`）: 設定→メンバー管理画面から director / is_admin が保護者と選手の紐づけを双方向に管理できるようにした
  - 選手編集フォーム `PlayerGuardianLinks`: 紐づけ済み保護者の一覧（名前・続柄セレクトの即時変更・楽観更新）、2段階確認付き解除、「+ 保護者を紐づける」（候補選択→確認→確定の3段階）。1選手に複数保護者可
  - メンバー編集フォーム `MemberChildLinks`: そのメンバーに紐づく選手の一覧（名前・背番号・学年・続柄）、続柄変更、解除、「+ 選手を紐づける」
  - メンバー一覧（非編集表示、director / is_admin のみ）に紐づく選手名・続柄・退団状態（例: `選手: 太郎（父）、次郎（母・退団済み）` / `選手: 未紐づけ`）を表示
  - 選手一覧カード下に「退団済み選手に残っている保護者の紐づけ」サブセクションを追加（読み取り専用の `PlayerGuardianLinks readOnly`、解除のみ可）。選手の退団はソフト削除で `user_children` が残り、その行が `/api/users/children` PUT・avatars 書き込み・出欠登録の権限を与え続けるため、残存アクセス権を可視化・失効できるようにした
- 新設 `PATCH /api/teams/players/guardians`（`src/app/api/teams/players/guardians/route.ts`）: 既存紐づけの続柄のみ更新（ADR-0033）
- 新設 `src/lib/supabase/api-client.ts` の `callApi()`: Bearer 付き内部API fetch の共通ヘルパー。`/api/` 以外のパスへの呼び出しは拒否（アクセストークンの外部送信防止）

### Changed

- `POST /api/teams/players/guardians` を upsert から **insert 専用**に変更（続柄変更は PATCH に分離、ADR-0033）。一意制約違反（23505）は 409「この保護者は既に紐づけられています」、退団済み選手を指定した場合も 409「退団した選手には保護者を紐づけられません」
- `DELETE /api/teams/players/guardians` は退団済み選手の紐づけも解除対象に拡張（`findPlayerInTeam` / `assertPlayerInTeam({ requireActive })` を在籍要否で分離。付与は絞り、更新・解除は絞らない非対称設計）
- `getPlayersWithGuardians`（`src/lib/supabase/queries/players.ts`）の `is_active` フィルタを撤廃し、在籍・退団を問わず選手を返すよう変更。呼び出し側（メンバー管理ページ）で `activePlayers` / `retiredWithLinks` に分けて表示
- `players.is_active = false` の二義性（退団済み／承認待ち）を `getPlayerLinkState`（active/pending/retired の三値、`src/components/features/members/guardian-links.tsx`）で解消。承認待ちの選手は紐づけ操作を不可にし、「承認待ち」バッジと「上部の承認待ちから承認/拒否してください」という案内を表示（ADR-0034）。保護者側も `GuardianLinkState`（active/pending/left）で同様に区別
- メンバー管理ページのチーム・権限判定を `useCurrentTeam().currentMembership` に一本化（従来は独自の `team_members` クエリで `limit(1)` していたため、複数チーム所属時に表示ゲートと取得チームが分裂しうる問題を解消）
- `approveMember` / `rejectMember` / `updateStaffProfile`（`src/lib/supabase/queries/members.ts`）、選手 CRUD（`page.tsx`）、保護者紐づけ操作（`linkPlayerGuardian` / `unlinkPlayerGuardian` / `updateGuardianRelationship`）を `callApi()` に集約し、6箇所に重複していた Bearer 付き fetch を統合
- 紐づけ解除の確認文言をアクセス権の実態に合わせて具体化（紐づけで変わるのは「マイページでの表示・選手情報の編集・顔写真差し替え・出欠登録」であり、チームメンバーとしての閲覧は紐づけと無関係である旨を明記）。退会済み保護者／退団済み選手／最後の保護者かで文言を分岐。「退会を確定」「退団を確定」に確認ボタン文言を統一

### Fixed

- （child-safety-reviewer 指摘、REQUEST_CHANGES）承認待ちの参加申請で新規作成された選手が「退団済み」に誤分類され、承認待ちのまま紐づけ解除ができてしまう不具合を修正。誤って解除すると承認API（`/api/teams/members/approve` が `user_children` 起点で選手を有効化）が対象を見失い孤児データ化する経路があった（`getPlayerLinkState` 導入、ADR-0034）

### Security

- 保護者紐づけの新規追加（POST）は在籍中（`is_active = true`）の選手のみに限定（退団済み選手への新規アクセス権付与を防止）
- 続柄更新（PATCH）を新規作成不可の update-only エンドポイントに分離し、他の管理者が直前に解除した紐づけを続柄変更の裏で復活させない設計にした（ADR-0033）

### 既知の課題（本PRのスコープ外）

- 退会・退団時に `user_children` を自動削除しないため、残存紐づけの失効は本UIからの手動操作に依存（自動失効、または avatars ポリシーの `user_children` 枝への在籍相関追加は別タスク）
- avatars の INSERT/UPDATE ポリシーは在籍メンバーなら紐づけ無しでも書き込めるため、「顔写真の差し替えができなくなる」は UI 上の制限であり RLS 上は在籍中なら可能
- `user_children` に監査列（誰がいつ紐づけ/解除したか）がない
- 本UIの保護者名表示・承認待ち判定は下セクション（2026-08-30 の別ブランチ）で追加された `20260830000001`（team_members SELECT RLS）／`20260830000002`（left_at）に依存するため、デプロイ前提条件として本番適用が必要（本番適用状況は当該セクション参照）
- `mypage` / `invite` / `inter-team` に残る手書き Bearer fetch は `callApi` 未集約
- `players.is_active = false` の二義性の根治（`players` への `left_at` 相当列の追加）は未着手（ADR-0034 関連セクション参照）

---

## [Unreleased] - 2026-08-30（メンバー一覧の自己参照RLSバグ修正・承認/拒否/退会の再設計）

> ブランチ `fix/team-members-select-rls`。レビュー反復6回で全5レビュワー（migration-reviewer / security-auditor / child-safety-reviewer / code-reviewer / ui-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。反復経過: 1回目 migration-reviewer / security-auditor が APPROVE_WITH_WARNINGS → 2回目 migration APPROVE、security 継続 WARNINGS、code-reviewer WARNINGS、child-safety-reviewer REQUEST_CHANGES → 3回目 security / child-safety が REQUEST_CHANGES、code / ui が WARNINGS → 4〜6回目で migration・security が REQUEST_CHANGES から APPROVE へ、child-safety・code・ui が WARNINGS から APPROVE へ順次収束。

### Fixed

- **メンバー管理画面で在籍メンバーが1人しか表示されない不具合を修正**（ADR-0031）: `team_members` の同チーム閲覧 RLS（`team_members_select_same_team`）が自テーブルへの自己参照サブクエリのため Postgres が無限再帰（42P17 `infinite recursion detected in policy`）と判定し、本番に一度も適用できていなかった。結果として `team_members_select_own`（自分の行のみ）しか有効な SELECT ポリシーがなく、メンバー一覧・承認待ち一覧・`countAdmins`・同チームの `users` 参照が在籍人数に関わらず「自分自身」しか返さない状態だった。SECURITY DEFINER 関数 `get_my_team_ids()`（`uuid[]` 戻り、`= ANY (...)` で比較し SubLink を含めない）経由の非再帰版に置換して解消（`supabase/migrations/20260830000001_fix_team_members_select_rls.sql`）
- **`rejectMember` の権限不整合による孤児行を解消**（2026-08-12 の既知の課題を解消。詳細は ADR-0032）: 承認・拒否・退会・プロフィール更新をクライアント直接書き込みから service_role API（`/api/teams/members/approve`・`/reject`・`/profile`）に一本化し、権限検証・削除件数の検証・共有保護者/記録ありの選手の温存判定をサーバー側に集約した

### Added

- `team_members.left_at`（退団日時）列とその正規化トリガー（`supabase/migrations/20260830000002_team_members_left_at.sql`）: 承認待ち（`is_active = false AND left_at IS NULL`）と退団済み（`left_at` あり）を区別できるようにした。区別がないと退団済みメンバーが承認待ち一覧に混入し、「拒否」操作で退団児童のデータを誤って物理削除しかねなかった
- `public.get_my_team_ids()`（SECURITY DEFINER、`authenticated`/`service_role` のみ実行可）・`public.player_has_records(uuid)`（service_role 専用。`players` を参照する全 FK テーブルを `pg_constraint` から動的列挙し、記録の有無を判定）
- 新 API `POST /api/teams/members/approve` — 承認と同時に、申請時に `is_active = false` のまま新規作成された選手を有効化（`/api/teams/join` が承認制チームで選手を非アクティブのまま作成する既存動作の後始末が欠けていたバグを修正）
- 新 API `POST /api/teams/members/reject` — claim-first（先に申請行を削除して確保）で申請者本人の `user_children` 紐づけのみ削除し、その申請で新規作成された選手のみを対象に `player_has_records()` で記録の有無を確認したうえで物理削除。既存選手・他の保護者に紐づく選手・記録のある選手は温存し、選手を物理削除した場合のみ顔写真（`avatars`）も削除する。`keptPlayers`/`failedPlayers`/`orphanedPlayers`/`cleanupFailed` 等の件数をレスポンスで返す
- 新 API `PUT /api/teams/members/profile` — スタッフ本人の経歴・意気込み更新（500文字上限、`src/lib/utils/member-profile.ts` の `PROFILE_FIELD_MAX_LENGTH` で API・フォームを単一ソース化）
- `src/lib/utils/roles.ts` に `canManageMembersRole`（director/president/vice_president/is_admin）を追加し、`usePermission.canManageMembersPage` / API の `requireMemberManager` / RLS の判定条件を一致させた

### Changed

- **メンバー管理の権限を仕様書の権限マトリクスに一致させた**: RLS の `team_members` 更新・削除ポリシーが director（監督）のみを対象にしており、仕様書 2.2「メンバー招待・ロール変更 = サイト管理者 / 監督 / 会長 / 副会長」に反して president（会長）を欠いていた（UI・APIは許可するが RLS だけ拒否し、president 実行時に0件更新の無音失敗になっていた）。RLS をサイト管理者用・管理職（director/president/vice_president）用の2ポリシーに分割し、president を追加。管理職ポリシーは対象行が `is_admin = false` であることを USING/WITH CHECK 双方で強制し、非サイト管理者の管理職による自己昇格・サイト管理者行の変更を防止
- `updateMemberRole` / `updateMemberAdmin` / `deactivateMember`: 更新行数を検証し、RLS 拒否時に0件更新のまま「保存しました」と表示されないよう fail-loud にした
- 設定→メンバー管理画面（`src/app/(main)/settings/members/page.tsx`）: 拒否操作を二段階確認に変更（確認文言・`aria-describedby`・フォーカス移動と復帰、確認中は承認ボタンを無効化、二重送信防止）。結果メッセージを成功/エラーで分離表示（`role="status"`/`role="alert"`、エラーは自動消去せず手動クローズ）
- `team_members.users` / `user_children.users` の埋め込み select を全列取得から `id, display_name, avatar_url` に限定（メンバー一覧・スタッフ詳細で `email`/`phone`/`line_id` 等が不要に取得・表示されていたのを解消）
- 未使用の `addTeamMember`（`src/lib/supabase/queries/teams.ts`）を削除
- `.gitignore` に `backup_*.sql` / `backup_storage/` / `backup_storage.sh` を追加（本番ダンプ・児童写真のコミット防止）

### Security

- **チーム退会API（`/api/teams/leave`）のなりすまし脆弱性を修正**: 旧実装は body の `userId` を無認証で信用しており、無認証または他人のトークンで任意のユーザーを退会させることができた。Authorization ヘッダから解決した本人のみを対象にするよう修正（body の `userId` は本人と不一致なら拒否）
- **`team_members` への INSERT ポリシーと DELETE の自己枝を撤去**: 旧 INSERT ポリシーの自己枝（`OR user_id = auth.uid()`）は `permission_group`/`is_admin`/`team_id` を一切制限しておらず、自己 DELETE と組み合わせると任意の認証ユーザーが自分の行を削除し、任意チームに director/is_admin として再登録できる権限昇格経路になっていた。`team_members` への INSERT/DELETE は service_role API 経由のみに限定
- `team_members.is_admin` を NOT NULL 化（`is_admin = false` を前提とする RLS 述語を全域化）

### 本番適用手順（未実施）

- [ ] `20260830000001_fix_team_members_select_rls.sql` を Supabase SQL Editor / Management API で適用
- [ ] 上記の後に `20260830000002_team_members_left_at.sql` を適用（`left_at` 列がない状態でコードをデプロイすると `getPendingMembers` が失敗して fail-closed になるため、必ずマイグレーション適用 → コードデプロイの順で行う）

### 既知の課題（本PRのスコープ外）

- `/api/users/profile` PUT の IDOR（body の `userId` を無認証で信用）— 既存の欠陥、未着手
- `/api/teams/create` POST が無認証 — 既存の欠陥、未着手
  - **2026-12-09 第42弾で解消**: Authorization ヘッダのトークンで作成者を検証するようにした（Issue #117、ADR-0118）
- `users_select_team_members` RLS が同チームメンバーに `users` の全列（email/phone/line_id/line_user_id/notification_settings）を開放（本PRで UI 経由の取得は絞り込み済みだが、PostgREST 直叩きでの露出は残る。恒久対応にはビュー化または自己プロフィール API 化が必要）
- `players` / `user_children` の SELECT ポリシーに `is_active` 条件がなく、承認待ち・退団済み本人が PostgREST 直叩きで自チームの選手行を読める
- 退団済み（`left_at` あり）ユーザーの再入団が `UNIQUE(team_id, user_id)` 制約で500エラーになる（`/api/teams/join` 側の対応が別途必要）
  - **2026-09-26 第6弾で解消**: `/api/teams/join` が退団済みの行を DB 関数 `rejoin_team_member` で再利用するようにした（`20260926000001`、ADR-0067）
- 最後のサイト管理者ガードはクライアント側のみで、TOCTOU や PostgREST 直叩きでは0人にできてしまう
- 拒否後に温存された `is_active = false` の選手を運営 UI から回収する導線がない
- リポジトリ直下の `backup_*.sql` / `backup_storage/`（本番ダンプ・児童写真）はローカルに残存（`.gitignore` 済みだがリポジトリ外への移動を推奨）

---

## [Unreleased] - 2026-08-12（管理者による選手登録）

> ブランチ `feature/admin-player-registration`（コミット範囲 e794895..b7538f3）。レビュー反復の結果、全4レビュワー（security-auditor / child-safety-reviewer / code-reviewer / migration-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。

### Added
- **F-AUTH-009 管理者による選手登録・管理**（ADR-0030）: 監督（director）とサイト管理者が、設定→メンバー管理画面から選手（子供）を直接登録・編集・退団させ、保護者を紐づけられる機能。従来は保護者がマイページから登録する経路しかなく、保護者未登録の選手を作れなかった
  - 設定→メンバー管理に「選手一覧」カードと「+ 選手を追加」を追加（`src/app/(main)/settings/members/page.tsx`）— 登録項目: 名前（必須・50文字以内）/ 背番号（0〜99）/ 学年（1〜6）/ ポジション / 保護者（任意・在籍メンバーから選択、続柄も指定可）。一覧に紐づけ済み保護者を表示、編集フォームから保護者の追加・解除が可能
  - 新 API `POST/PUT/DELETE /api/teams/players` — 管理者による選手 CRUD（service_role 経由。チーム整合性・在籍状態・入力値をサーバー側で検証）。退団は `is_active = false` のソフト削除（成績・記録データは保持）
  - 新 API `POST/DELETE /api/teams/players/guardians` — 保護者紐づけの追加・解除（選手が同チーム・保護者が同チームの在籍メンバーであることを検証）
  - 権限: director または is_admin のみ（`usePermission.canManagePlayers` / `src/lib/utils/roles.ts` の `canManagePlayersRole`。API 側は `requireTeamAdmin` と条件を一致）
  - 認可ヘルパー `src/lib/supabase/api-auth.ts` — `requireTeamAdmin` / `resolveRequester` / `isActiveTeamMember` / `findTeamByValidInviteCode`（招待コードのコード一致 + 有効期限検証を1箇所に集約）。認可根拠は Authorization ヘッダのトークンのみで、body の userId は信用しない
  - 選手入力の共通選択肢 `src/lib/utils/player-options.ts` — ポジション・投打・続柄・学年・背番号の選択肢と許可値、`normalizePosition()`（マイページ・メンバー管理・API バリデーションで共用）

### Changed
- **ポジション表記の統一**: `players.position` の選択肢が登録経路ごとに分裂していた問題（マイページ = 漢字表記、招待参加フロー / 選手ダッシュボード = カタカナ表記）を解消。全画面の選択肢を漢字表記（投手・捕手…）に統一し、`players.position` を書く全経路（`/api/teams/join`、`/api/users/children`、`/api/teams/players`）でサーバー側の `normalizePosition()` 正規化を実施。`supabase/seed.sql` の表記も修正

### Fixed
- カタカナ表記で登録された選手が、管理者の編集 API のホワイトリスト検証により名前を変えるだけでも保存できなかった問題を修正（書き込み時正規化 + 既存データの正規化マイグレーション `20260812000002`）

### Security
- **`players` / `user_children` RLS 強化**（`supabase/migrations/20260812000001_harden_players_user_children_rls.sql`）: PostgREST 直叩きに対する RLS 側の防御の欠落を解消（正規経路は service_role API で検証済みのため機能影響なし。API と RLS の二層防御）
  - `players` UPDATE に WITH CHECK を明示。保護者枝に `player_id` 相関の `team_id` 条件を追加し、保護者が自分の子の `team_id` を任意チームへ付け替えられる越境データ混入を遮断
  - `players` の INSERT / UPDATE / DELETE と `user_children` の INSERT / DELETE の実行者枝に `is_active = true` を追加（退団済みメンバーによる旧チームの子供情報の操作を遮断）
  - `user_children` INSERT に選手・保護者のチーム整合性チェックを追加（チームを跨いだ保護者-選手紐づけの遮断。紐づけが成立すると `avatars` 書き込み・`player_measurements` 閲覧が越境するため）
- **既存選手一覧 API（`GET /api/teams/players`）の認可必須化**: 在籍メンバーの Bearer トークン、または有効な招待コード（コード一致 + `invite_expires_at` の有効期限検証）を認可根拠とする。失効済み招待コードでの選手一覧の列挙を遮断
- **招待経路への情報露出の最小化**: 保護者の実名は在籍メンバーにのみ返し、招待コード提示者（未ログインの招待参加フロー）には続柄のみ返す

### 残作業（本番適用・未実施）

> **2026-08-30 更新**: 本セクション作成時に前提としていた「本番 Supabase は INACTIVE」は旧プロジェクト `youth-baseball-db` の話だった。現行本番 `youth-baseball`（`zmzllmpqurgzrqcqybqs`、2026-08-10 作成）は稼働中のため、以下2本の本番適用状況は `pg_policies` 等を直接確認して要否を判断すること（本チェックリストは未確認のまま残す）。

- [ ] `20260812000001_harden_players_user_children_rls.sql` を本番に適用（適用状況要確認）
- [ ] `20260812000002_normalize_player_positions.sql` を本番に適用（適用状況要確認）

### 既知の課題（本PRのスコープ外・別タスクでの対応が必要）

> security-auditor と child-safety-reviewer の両方から申し送られた**既存の欠陥**（本PRで導入されたものではない）。優先度: **高（承認制チームの運用開始前に必須）**。

> **2026-08-30 更新: 以下の `rejectMember` の課題は解消済み。** 詳細は [Unreleased] - 2026-08-30 セクションおよび ADR-0032 を参照。

- **`rejectMember`（`src/lib/supabase/queries/members.ts`）の権限不整合による孤児行**
  - 承認拒否 UI は director / president / vice_president（+ is_admin）に開放されているが、RLS の `players` / `user_children` DELETE は director / is_admin のみ
  - vice_president が実行すると `team_members` だけ削除され、`players` と `user_children` が孤児化。残った `user_children` 行は拒否済みユーザーに「自分の子」由来の権限（`players` UPDATE の保護者枝、`avatars` の書き込み、`player_measurements` の閲覧）を旧チームに対して残し続ける
  - president が実行すると3テーブルすべて0行の no-op だが、UI は「拒否しました」と表示する（無音の失敗）
  - `.in("player_id", playerIds)` が共有保護者機能で他家庭と共有中の選手も削除対象にする
  - 推奨修正: `rejectMember` の service_role API 化（認可検証 + 削除件数検証 + 共有保護者の考慮）、`team_members_delete_admin` / `_vp` への `is_active` 追加、既存孤児行の検出・クリーンアップ、president 実行時の無音 no-op 解消

---

## [Unreleased] - 2026-08-11（ログアウトセッション修正）

> ブランチ `fix/logout-session`（コミット範囲 972595e..20b7328）。レビュー反復3回で全2レビュワー（security-auditor / code-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。

### Fixed
- **ログアウト後に自動でホーム画面へ戻ってしまう問題を修正**: 原因は (1) httpOnly の認証Cookie（`sb-access-token` / `sb-refresh-token`）を `document.cookie` で削除しようとして無言で失敗し、サーバーセッションが残存していたこと、(2) ログイン画面が LIFF セッション残存時に無条件で自動再ログインしていたことの複合
  - 新規 `POST /api/auth/logout`（`src/app/api/auth/logout/route.ts`）: httpOnly 認証Cookie をサーバーサイドで削除（設定時と同一属性で削除）+ `admin.signOut` による refresh token 失効（best-effort。失敗しても Cookie 削除と 200 応答は必ず行う）+ CSRF 対策として Origin / Host の一致検証（Cookie なしでも副作用を持つ API のため、sameSite=lax に加えた多層防御）
  - ログアウト処理を `src/lib/line/liff.ts` の `logout()` に一本化（サイドバー `src/app/(main)/layout.tsx`・メニュー `src/app/(main)/menu/page.tsx` の各自実装を置換。画面遷移は呼び出し側の責務）
  - `just_logged_out` フラグ（sessionStorage・読み取り1回きりで消費）によりログイン画面の自動再ログインを抑止。ユーザーが明示的に「LINEでログイン」をタップすれば従来どおりログイン可能
  - `supabase.auth.signOut()` の silent fail を解消（戻り値 `{ error }` を検知してログ出力。失敗時もサーバー側失効で補完）

---

## [Unreleased] - 2026-08-11（メールアドレス・パスワード後設定）

> ブランチ `feature/auth-email-password`（コミット範囲 31d4393..4e0fa5b）。レビュー反復3回で全3レビュワー（security-auditor / ui-reviewer / code-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。

### Added
- **F-AUTH-008 ログイン設定（メールアドレス・パスワードの後設定）**（ADR-0026）: LINEログインユーザー（ダミーメール `line_*@line.youth-baseball.local` + 本人が知らない決定的パスワード）が実メール・パスワードを後から設定し、LINE が使えない環境（PC 等）からもメール/パスワードでログインできるようにする機能
  - マイページに「ログイン設定」セクション（`src/app/(main)/mypage/page.tsx`）— メールアドレスの設定/変更・パスワードの設定/変更。設定状態に応じた文言・ボタンラベルの切り替え、現在パスワード欄の条件表示、片方のみ設定済みの場合は「両方でログインできる」と誤案内しない成功メッセージ
  - 新 API `PUT /api/auth/update-credentials` — Bearer 認証（userId はセッション由来に一本化）、email / password の片方のみの更新も可。SMTP 未設定のため確認メールなしの admin API 即時変更（`email_confirm: true`）
  - 認証まわりの共有ユーティリティ `src/lib/utils/auth.ts` — `hasOwnPassword()` / `isLineDummyEmail()` / `buildLineDummyEmail()`（API とマイページ表示の判定を一本化）

### Changed
- **LINE 認証のセッション確立方式を変更**（`/api/auth/line`、ADR-0027）: 決定的パスワードでの `signInWithPassword` を廃止し、`users.line_id` 逆引き → auth 側の現在メール取得 → `admin.generateLink(magiclink)` + `verifyOtp`（メール送信なし・SMTP 不要）に統一。メール/パスワード変更後も LINE ログインが動作する
- `/api/auth/email`: メール自己登録ユーザーのログイン時に `password_set_at` を `app_metadata` へ刻印（`hasOwnPassword()` 判定の明示化。刻印失敗時も推論で同一判定になるため続行）

### Security
- **LINE 認証の方式3（lineUserId 直送）を完全撤去**（`/api/auth/line`・`src/lib/line/liff.ts`）: LINE userId は公開され得る「識別子」であり本人性を証明する「資格情報」ではないため、無検証で受理すると任意の userId を指定したアカウント乗っ取りが可能だった（旧実装から存在した脆弱性の修正）。受理する認証データを LINE API で検証可能な accessToken / idToken に限定
- **クレデンシャル更新のレート制限**: ユーザー単位・直近15分で5回まで（`app_metadata.credential_attempts` 方式。サーバーレスで機能しないインメモリカウンタは不使用）。試行は currentPassword 検証前に記録してブルートフォースを抑止し、更新成功時にクリア
- **既知パスワード保有者への currentPassword 検証**: `hasOwnPassword()` = true のユーザーの変更には現在パスワードの提示を必須化（セッション奪取だけでのメール/パスワード変更＝アカウント固定化を防止）
- **セキュリティ判定フラグを `app_metadata` に保存**（ADR-0028）: `user_metadata` は本人が書き換え可能で currentPassword 要求・レート制限をバイパスできるため、admin API でのみ書き込める `app_metadata`（`password_set_at` / `email_set_at` / `credential_attempts`）に保存
- **`public.users.email` へ実メールを同期しない**（ADR-0029）: `users_select_team_members` RLS（行レベル・全カラム公開）により保護者の個人メールがチームメンバー全員に閲覧可能になるため、auth 側のみを正とする

---

## [Unreleased] - 2026-08-10（Storage セキュリティ修正・署名URL化）

> ブランチ `fix/storage-signed-urls`（コミット範囲 3dea40e..5ef59d3）。レビュー反復5回で全4レビュワー（security-auditor / child-safety-reviewer / code-reviewer / migration-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。

### Security
- **Storage バケットの private 化と署名URL方式への切り替え**（ADR-0021 / ADR-0025）: 本番の `albums` / `scorebooks` / `team-assets` バケットが public 設定で、URL を知っていれば未認証で子供の写真・スコアブック画像を取得できた問題への対応。対象3バケット（`albums` / `avatars` / `scorebooks`）の画像表示を署名URL方式（有効期限3600秒・失効前0.9×期限で自動再署名・タブ復帰時にも経過確認して再解決）に切り替え（`src/lib/supabase/storage.ts` / `src/hooks/useSignedImageUrl.ts`）。DB の URL カラムは public URL 形式文字列を「バケット+パスの識別子」として維持し表示時に解決（DB 移行不要）。対象外バケット（`post-images` / `team-assets`）・外部URLはパススルー
- **旧 broad Storage ポリシーの削除とチームスコープ RLS の適用**（`supabase/migrations/20260810000005_storage_security_fix.sql`）: 本番に残存していた「認証済みなら誰でも閲覧・アップロード可」の旧ポリシーを削除し、`albums` / `avatars` / `scorebooks` にパス1階層目の teamId によるチームスコープ SELECT / INSERT / UPDATE ポリシーを適用。SELECT には `is_active = TRUE` 条件（退団済みメンバーの閲覧・署名解決を遮断）、`avatars` の INSERT / UPDATE は「在籍メンバー OR 自分の子（`user_children`）のパス」（承認待ちメンバーの招待フローと退団者遮断の両立、ADR-0023）。`avatars` バケット（private・選手顔写真の新規保存先）もここで作成
- **選手顔写真を private の `avatars` バケットへ移行**（ADR-0022）: 新規アップロード先を public 恒久の `team-assets/{teamId}/players/*` から `avatars/{teamId}/{playerId}.{ext}` に変更（`uploadPlayerPhoto`）。既存写真はワンオフスクリプト `scripts/migrate-player-photos.mjs`（service_role 実行・冪等。`--delete` は移行フェーズ全件成功時のみ削除実行する安全ガード付き）で移設
- **`user_children` 自己紐づけ INSERT の遮断**（`supabase/migrations/20260810000007_fix_user_children_insert_rls.sql`）: `user_children_insert` ポリシーの無条件自己紐づけ枝（`user_id = auth.uid()`）を削除。この枝により退団済みメンバーが PostgREST 直叩きで旧チームの任意の子への自己紐づけを作成でき、`avatars` 書き込みポリシーの迂回（子供写真の改ざん）と `player_measurements` の越境読取が可能だった。正規の `user_children` INSERT は service_role API（`/api/teams/join`、`/api/users/children`）のみ（ADR-0023）
- **子供紐づけ系 API の認可強化**（`/api/teams/join`・`/api/users/children`、ADR-0024）: Bearer 認証（Supabase JWT）を必須化し、`userId` をセッション由来に一本化（従来は body の `userId` / `teamId` を無検証で信用しており、なりすまし・任意チーム参加が可能だった）。`/api/teams/join` はチームを招待コードからサーバーサイドで解決し期限（`invite_expires_at`）を検証（招待コード = 参加権限の信頼アンカー）。`/api/users/children` POST に対象チームの在籍（`is_active = TRUE`）検証を追加（`existingPlayerId` 経由の他チームの子供への自己リンクを遮断）

### Changed
- `next.config.ts`: 画像最適化の remotePatterns に署名URLパス（`/storage/v1/object/sign/**`）を追加
- 画像表示箇所（アルバム一覧・詳細・アップロード・報告一覧・スコアブック・キッズ選手カード・ベストプレー集・メンバー一覧・マイページ・選手アバター）を `useSignedImageUrl` / `useSignedImageUrls` フック経由の解決に切り替え
- デッドコード削除: `linkParentToPlayer`（`src/lib/supabase/queries/players.ts`。クライアント直接 INSERT の唯一の呼び出し候補）、`addChild` / `updateChild`（`src/lib/supabase/queries/users.ts`。認証ヘッダを持たない旧 API 契約のヘルパー）

### 残作業（本番運用手順・未実施）

> 適用順序の根拠と完全手順は `20260810000006` 冒頭コメントおよび ADR-0025 を参照。

- [ ] 署名URL対応コードの本番デプロイ後に `20260810000005` を適用
- [ ] `scripts/migrate-player-photos.mjs` で既存選手写真を移設（表示確認・スキップ0件確認後に `--delete`）。**実施までの間、既存の選手顔写真は未認証で取得可能な状態が継続する**
- [ ] `20260810000006`（バケット private 化）を Supabase SQL Editor で**手動適用**（自動適用しない。コードデプロイ前に適用すると全画像が表示不能）
- [ ] `20260810000007`（`user_children` INSERT ポリシー修正）を適用
- [ ] 検証クエリの実行（旧ポリシーの残存なし・3バケットの `public = false`）
- `post-images` バケット（連絡投稿の画像。子供が写る可能性がある）の private 化は別途検討（TODO、`src/lib/supabase/storage.ts` に明記）

---

## [Unreleased] - 2026-08-10（部分実装機能の完成・レビュー修正）

> コミット範囲 6fcdb62..44bf5ab。レビュー反復3回で全5レビュワー（code-reviewer / ui-reviewer / security-auditor / migration-reviewer / child-safety-reviewer）が純粋 APPROVE（Blocker / Critical / Warning すべて0件）に到達。

### Added
- **F-RANK-002 週次ランキング通知（通知ON/OFF付き）**
  - `src/app/api/cron/weekly-ranking/route.ts` — 直近7日間の試合成績からチームごとに指標別上位3名を算出し、LINEグループ + アプリ内通知（`notification_type: 'ranking'`）で配信。集計はランキングページと同じ計算式・足切り（規定打席10）を `baseball.ts` 共通関数で実施し、`ranking_config.hidden_metrics` の非表示指標を除外。チーム単位の try-catch で失敗を分離
  - `vercel.json` — Vercel Cron を新規登録（週次ランキング: 毎週月曜 9:00 UTC、月次ふりかえり: 毎月1日 9:00 UTC）。週1・月1実行のため Hobby プランの「1日1回まで」制限内
  - `notification_settings` に `ranking` キーを追加（既存ユーザーの JSONB に無い場合はデフォルトONで補完）。マイページに「ランキング通知」トグルを追加し、配信時フィルタの対応表に `ranking` を登録
  - `monthly-review` に GET エクスポートを追加（Vercel Cron は GET で起動するため）
- **F-ALB-003 不適切写真の報告フロー**
  - `supabase/migrations/20260810000002_photo_reports.sql` — `photo_reports` テーブル（pending / resolved_deleted / resolved_dismissed）。RLS: 報告はチームのアクティブメンバー本人のみ、閲覧は報告者本人と director / is_admin、対応（更新）は director / is_admin のみ
  - `reportPhoto` / `getPhotoReports` / `resolvePhotoReport` / `getPendingReportCount`（`src/lib/supabase/queries/albums.ts`）— 写真の所属チーム検証つき、分割クエリパターン
  - アルバム詳細のライトボックスに報告ボタン＋理由選択モーダル（不適切な内容 / 個人情報 / 無関係 / その他（詳細必須））＋完了トースト
  - 管理者向け報告一覧ページ `/albums/reports` — 未対応一覧（サムネイル・報告者・理由・日時）、写真の削除 / 却下、対応済み履歴の折りたたみ表示
  - アルバム一覧に報告一覧リンク（未対応件数の赤バッジ付き、director / is_admin のみ）
  - 報告作成時に管理者へアプリ内個別通知（`photo_report` はプライバシー保護のためグループLINEに送信しない）
- **F-INTER-004 練習試合承認時のカレンダー自動登録**
  - `src/app/api/inter-team/calendar/route.ts` — 承認済みリクエストの確定日程で両チームに `practice_game` イベントを作成（相手チーム分は service_role で作成、承認側メンバーであることを検証）
  - `updateMatchRequestStatus` が承認（accepted）時に上記APIを呼び出し。失敗しても承認処理は成立（フェイルセーフ）
- **F-NOTIF-002 個人の通知ON/OFF設定の配信時反映**
  - `src/app/api/notifications/line/route.ts` — 通知タイプ→設定キー（post/schedule/accounting）の対応表を定義し、`users.notification_settings` が false のユーザーを通知レコード作成対象から除外。対応キーのない通知タイプは全員に通知（安全側）
- **F-KIDS-009 ベストプレー自動ピックアップ＋手動追加導線**
  - `autoDetectBestPlays`（`src/lib/supabase/queries/kids.ts`）— 猛打賞（3打数3安打）・決勝打（勝利試合で得点差以内の打点）・無失点投球（4回以上自責点0）・複数盗塁（2盗塁以上）を成績保存時に自動検出し `is_auto: true` で登録。同一試合・選手・タイトルはスキップ（重複防止）
  - 成績入力ページの保存処理後に自動検出を実行（失敗しても保存に影響なし）
  - ベストプレー集ページに手動追加フォーム（選手・試合・タイトル・内容）を追加（director / coach / is_admin のみ）
- **F-RANK-002 監督によるランキング指標の非表示設定**
  - `supabase/migrations/20260810000001_teams_ranking_config.sql` — `teams.ranking_config` (JSONB) を追加（`{"hidden_metrics": [...]}`）。RLSは既存の teams_update_admin（director / is_admin）で担保
  - 設定画面に「ランキング表示設定」セクション（チェックボックスで指標の表示/非表示を切替、楽観的更新）
  - ランキングページで非表示指標を除外。選択中指標が非表示になった場合は先頭の表示可能指標へフォールバック
- **F-ALB-003 ストレージ使用量表示**
  - `getStorageUsage`（`src/lib/supabase/queries/albums.ts`）— albums バケットの `{teamId}/` 配下をページネーションで全件集計（アルバムサブフォルダ含む）
  - アルバム一覧ページ上部に使用量（MB / 1GB）・ファイル数・プログレスバーを表示（director / is_admin のみ）。80%超で黄・90%超で赤の警告表示

### Changed
- **F-STAT-003/004 成績計算ロジックの共通化**
  - `src/lib/utils/baseball.ts` に打率・出塁率・長打率・OPS・防御率（7回制）・WHIP・守備率の計算関数、通算集計 `aggregatePlayerStats`、表示フォーマッタ `formatRate3` / `formatRate2` を集約（分母0は null → "---" 表示）
  - 選手詳細・ランキング・試合詳細・公開試合ページの重複計算を共通関数に差し替え（既存の計算結果・表示は維持）
  - `AggregatedStats` 型を `src/types/index.ts` に追加
- `METRIC_CONFIG` を `src/lib/utils/ranking-metrics.ts` に移動（ランキングページ・設定画面で共用）
- FEATURE_MAPPING: F-AUTH-001c / F-AUTH-005 / F-KIDS-003 を検証のうえ実装済に更新
- FEATURE_MAPPING: F-STAT-003（AI自動集計が将来対応のため機能単位）と F-SHOP-006（EC機能への拡張準備）をスコープ外として進捗率の母数から除外（対象56機能すべて実装済・進捗率100%）

### Fixed
- `getBestPlays` / `getAwards` ほか `src/lib/supabase/queries/kids.ts` の PostgREST 結合エイリアスの残存誤りを修正（ベストプレー・表彰一覧で選手名が取得できない問題）
- ベストプレー手動追加フォームを共通コンポーネント化（`src/app/(main)/kids/best-plays/page.tsx` の重複フォーム排除）
- ランキング: 全指標が非表示の場合は計算・描画をスキップし「ランキングは現在公開されていません」の縮退表示に変更（監督のモチベーション配慮設定が黙って無効化される問題の修正）。選択指標のフォールバックを `useEffect` からレンダー時導出（`effectiveMetric`）に変更し、非表示指標が1フレーム描画される問題を解消。設定画面に全指標解除時の注意文言を追加
- 練習試合カレンダー自動登録: 冪等性ガードを追加（同一チーム・同一日・同一タイトルの `practice_game` 既存イベントがあればスキップして成功レスポンス。承認二度押し・リトライで重複イベントを作らない）。呼び出し側 `fetch` の HTTP エラーを `res.ok` で検知してログ記録（失敗しても承認は成立する設計は維持）
- アルバム写真削除: `storage.remove()` の削除件数検証＋実在確認を追加。RLS 拒否等で実在するのに削除できない場合はエラー（fail-closed）、実ファイルが既に無い孤児DBレコードは成功扱いにして DB 削除に進む。一括削除は部分成功を永続化（成功分の DB レコードを先に削除し再試行不能を防止）
- アクセシビリティ: 写真報告モーダルのフォームラベル関連付け・`aria-required`、ライトボックス操作ボタン（削除・いいね・報告）のタップ領域 44px 確保、マイページ通知トグルに `aria-checked` / `aria-label`、ランキングの期間・指標切替ボタンに `min-h-[44px]` を付与
- `20260810000001_teams_ranking_config.sql` と `src/lib/supabase/queries/teams.ts` の RLS 記載コメントを実態（director / vice_president / is_admin）に合わせて修正

### Security
- **Storage DELETE ポリシー修正**（`supabase/migrations/20260810000003_fix_storage_delete_policies.sql`）: `albums` / `avatars` / `scorebooks` バケットの DELETE ポリシーに廃止済みロール名 `team_admin` が残存し、管理者による Storage 上の実ファイル削除が常に RLS で拒否されていた問題を修正（`storage.remove()` は RLS 拒否をエラーなしでスキップするため、DB レコードだけ消えて実ファイルが残存するバグの原因だった）。各バケットの権限を対応するテーブル側 RLS と整合させ、対照表をマイグレーションに明記（albums: director / publicity / is_admin、avatars: director / coach / vice_president / is_admin、scorebooks: director / coach / is_admin。いずれも owner は削除可）
- **`photo_reports` RLS 強化**（`supabase/migrations/20260810000004_fix_photo_reports_rls.sql`、本体 `20260810000002` にも同内容を反映・双方冪等）: INSERT ポリシーに `photo_id` と `team_id` の整合性検証を追加（他チームの写真UUIDで `team_id` を偽った報告の防止）、UPDATE ポリシーに USING と同一条件の WITH CHECK を明示、`reason` に500文字の CHECK 制約を追加
- **CRON 認証の fail-closed 化**: `weekly-ranking` / `monthly-review` で `CRON_SECRET` 未設定時はリクエストを拒否（401）
- **練習試合カレンダーAPI の権限検証**: 認可条件を RLS（match_requests_update）と同一（director / vice_president / coach または is_admin）に統一し、parent ロールによる権限昇格を防止
- **`photo_report` 通知の個人設定非連動化**: 管理者宛のモデレーション通知は `users.notification_settings` に連動させず常時通知（通知OFF設定による報告の見逃しを防止）。グループLINEには送信しない

---

## [Unreleased] - 2026-05-03（早稲田式スコアシート表示）

### Added
- 早稲田式スコアシート表示（DiamondCell, ScoresheetGrid, PitcherStatsPanel, InningScoreBoard）
  - `src/components/scorebook/DiamondCell.tsx` — 塁線・結果テキスト・打点・カウントを描画するSVGコンポーネント（塁線色分け: 安打=赤/四死球=青/エラー=緑）
  - `src/components/scorebook/ScoresheetGrid.tsx` — 打順（行）× イニング（列）のグリッド表示。各打席セルに `aria-label`（日本語）を付与
  - `src/components/scorebook/PitcherStatsPanel.tsx` — 投手成績パネル（投球回・投球数・被安打・自責点・四球・奪三振・防御率）
  - `src/components/scorebook/InningScoreBoard.tsx` — イニングスコアボード（R/H/E形式）
  - `src/lib/utils/baseball.ts` — `formatInningsPitched`（投球回の分数表記変換）を共通ユーティリティとして実装
- スコアシートページ（`/games/[gameId]/scoresheet`）の早稲田式ダイヤモンド表示
  - `game_play_by_play` データがある場合は早稲田式グリッド、ない場合は従来の打撃成績テーブルにフォールバック
  - 印刷ボタン追加
- 公開スコアシートページ（`/public/games/[gameId]`）への早稲田式表示反映
  - `show_player_names` 設定に従い選手名/番号を表示制御
- 印刷対応CSS（横向きA4想定）を `src/app/globals.css` に追加

### Changed
- `DiamondCell.tsx`: `stolenBases` Dead prop を削除（表示に使用しない冗長な prop を排除）
- `ScoresheetGrid.tsx`: `showPlayerNames` prop を削除し、呼び出し元でマスキング済みの名前を渡す方式に一本化（責務の整理）
- `ScoresheetGrid.tsx`: `style.minWidth` インラインスタイルを Tailwind `min-w-[56px]` クラスに変更
- `ScoresheetGrid.tsx`: `thead th` に `sticky top-0 bg-white z-10` を追加（スクロール時のヘッダー固定）
- `PitcherStatsPanel.tsx`・`public/games/[gameId]/page.tsx`: `formatInningsPitched` の重複定義を削除し `src/lib/utils/baseball.ts` からインポートに変更（DRY化）
- `DiamondCell.tsx`: 不要な `"use client"` ディレクティブを削除（サーバーコンポーネントとして利用可能に）
- 印刷ボタン絵文字に `aria-hidden="true"` を付与（スクリーンリーダー向けアクセシビリティ改善）

---

## [Unreleased] - 2026-05-02（F-SCR-004/005 スコアブック入力・試合共有）

### Added
- **F-SCR-004 リアルタイムスコアブック入力**
  - 投球カウント（B/S/F）記録、打席結果ボタン（安打/アウト/四死球/その他）
  - 走者進塁確認モーダル・守備経過入力モーダル
  - 盗塁・選手交代・Undo（取消）対応
  - ゲームエンジン（`src/lib/scorebook/game-engine.ts`）: React非依存の純粋関数で状態管理（テスト容易性・保守性重視）
  - 統計計算（`src/lib/scorebook/stats-calculator.ts`）: 打撃・投手・守備成績の集計
  - 試合中断・再開対応（`game_play_by_play` テーブルからプレーバイプレーを再生して状態を復元）
  - 試合終了時の成績自動集計（`player_game_stats` テーブルへ保存）
  - スコアシート表示画面（イニングスコア・打撃成績・投手成績・プレーバイプレー詳細）
  - ライブ入力画面のスマホ縦画面最適化
- **F-SCR-005 試合速報・結果共有**
  - 試合速報ページ（`/public/games/[gameId]/live`）— 30秒ポーリング自動更新・OGP対応
  - 試合結果公開ページ（`/public/games/[gameId]`）— LINE共有・OGP対応
  - チーム公開ページ（`/public/teams/[teamId]`）— 試合一覧・チーム戦績
  - `show_player_names` 設定による選手名の表示/非表示制御（個人情報保護）
  - チーム設定から公開ページ設定（有効/無効・選手名・成績表示）を管理
  - `src/app/public/` ディレクトリ追加（認証不要の公開ページ。middleware の `PUBLIC_PATHS` に `/public/` を追加）
  - 公開API `src/app/api/public/` 追加（anon key + `is_public=true` による認証不要アクセス制御）

### Infrastructure
- `game_play_by_play` / `game_substitutions` テーブル追加（RLS設定済み）（`20260502000005_scorebook_live_tables.sql`）
- `games` テーブルに `status` / `total_innings` / `is_home` / `is_public` / `share_token` カラム追加
- `teams` テーブルに `public_page_enabled` / `show_player_names` / `show_player_stats` カラム追加
- 公開RLS子テーブルに `status` 制限追加（`20260502000006_fix_public_rls_status_check.sql`）
- 試合新規作成画面に先攻/後攻・`total_innings` フィールド追加

---

## [Unreleased]

### Added
- {F-ALB-001}: アルバム写真アップロード時の EXIF メタデータ自動除去を追加（Canvas 再描画方式、位置情報漏洩防止）
- {F-ALB-001}: アップロード時の権限チェック（`canManageAlbums`）を追加
- {F-ALB-001}: ObjectURL のメモリリーク対策（コンポーネントアンマウント時の cleanup）を実装
- {F-ALB-002}: アルバム一覧・写真グリッド表示を正式有効化（`ALBUM_ENABLED` フィーチャーフラグ削除）
- {F-ALB-002}: ライトボックスに ARIA 属性（`role="button"`, `aria-label`）を追加（アクセシビリティ対応）
- {F-ALB-003}: 写真削除権限を `canDeleteAnyPhoto()` フック経由に統一（権限チェックロジックの集約）
- {F-INTER-003}: チーム間メッセージへのナビゲーションをメニュー画面・サイドバーに追加
- {F-INTER-004}: 練習試合申し込みへのナビゲーションをメニュー画面・サイドバーに追加
- {F-INTER-005}: 対戦成績へのナビゲーションをメニュー画面・サイドバーに追加
- `usePermission.ts`: `INTER_TEAM_PERMISSION_GROUPS` 定数（`director`, `president`, `vice_president`）をエクスポート
- `usePermission.ts`: `MANAGEMENT_TIER_GROUPS` 定数をエクスポートし重複配列リテラルを集約（DRY化）
- `usePermission.ts`: `canDeleteAnyPhoto()` 関数を追加（写真削除権限チェックの一元管理）
- {F-NOTIF-001}: LINEグループ通知連携（投稿・イベント・請求作成・入金確認・表彰作成時に自動通知）
- {F-NOTIF-002}: 個別LINE通知（`target_user_ids` パラメータで特定ユーザーへの通知送信。入金確認時の対象保護者への通知対応）
- {F-NOTIF-003}: アプリ内通知（通知一覧 `src/app/(main)/notifications/page.tsx`・未読バッジ・既読処理・全既読・遷移リンク対応）
- {F-NOTIF-001}: LINE連携設定画面（`src/app/(main)/settings/line/page.tsx`）— `is_active` トグル・通知項目別ON/OFF（投稿/イベント/会計/ショップ）
- {F-NOTIF-001}: LINE Webhook でBotグループ参加時の `group_id` 自動保存（`src/app/api/webhooks/line/route.ts`）
- {F-NOTIF-001}: 通知送信ヘルパー `src/lib/notifications/send.ts` 新規作成（Authorization Bearerトークン付きAPI呼び出し）
- {F-SHOP-004}: おすすめ商品のお知らせ表示（ダッシュボードにピン留め商品セクション追加・最新3件）
- {F-SHOP-004}: ピン留め時のLINE通知（`shop` タイプ通知）送信対応
- {F-SHOP-005}: `is_team_supply BOOLEAN NOT NULL DEFAULT false` カラムを `shop_products` テーブルに追加（`supabase/migrations/20260502000003_shop_team_supply.sql`）
- {F-SHOP-005}: 商品管理画面にチーム備品トグルUI追加
- {F-SHOP-005}: 商品一覧・詳細画面にチーム備品バッジ表示追加
- {F-SCR-002}: スコアブックAI解析機能を実装（Google Gemini API gemini-2.5-flash 使用）
- {F-SCR-002}: スコアブック画像のAI解析UI（解析ボタン・プログレス表示・結果プレビュー・手動修正・確定フロー）
- {F-SCR-002}: `POST /api/scorebook/analyze` エンドポイント追加（director/coach限定、Bearer認証、レート制限10回/時間）
- {F-SCR-002}: SSRF対策（Supabaseホスト名検証 + scorebooksバケット限定 + teamId検証）
- {F-SCR-002}: 選手名自動マッチング（完全一致→姓一致→部分一致の優先順位）と打席集計
- {F-SCR-002}: `src/lib/gemini/client.ts` 新規作成（callGemini・fetchImageAsBase64）
- {F-SCR-002}: `src/lib/gemini/scorebook-prompt.ts` 新規作成（解析プロンプト・responseSchema定義）
- {F-SCR-002}: `src/lib/utils/player-matching.ts` 新規作成（選手名マッチング・打席集計ユーティリティ）
- {F-SCR-002}: `src/lib/utils/image-resize.ts` 新規作成（EXIF削除ユーティリティ、Canvas再描画方式）
- {F-SCR-002}: `src/types/scorebook-analysis.ts` 新規作成（AI解析結果・選手マッチング・打席結果の型定義）
- {F-CAL-001}: イベント登録に集合情報（集合時刻・集合場所・持ち物・出欠締切）フィールドを追加
- {F-CAL-001}: イベント登録に繰り返し設定（毎週/隔週/毎月・曜日指定・繰り返し回数/終了日）を追加（`rrule` ライブラリ使用）
- {F-CAL-001}: カレンダー表示で繰り返しイベントを展開表示（↺アイコン）
- {F-CAL-001}: イベント詳細画面・ホーム画面の直近イベントカードに集合情報を表示
- {F-SCR-003}: 試合編集画面のスタメン入力UI改善（守備位置セレクト・選手重複防止・守備位置重複警告）
- {F-SCR-003}: 控え選手の追加・削除UI
- {F-SCR-003}: イニングスコア入力UIをスコアボード風に改善
- {F-SCR-003}: 試合新規作成画面でのスタメン登録対応
- {F-SCR-003}: 試合詳細画面のスタメン・控え選手表示改善
- `src/lib/constants/baseball.ts` 新規作成（POSITIONS定数・POSITION_LABEL_MAP・POSITION_SHORT_MAP）
- `src/hooks/useLineupEditor.ts` 新規作成（スタメン管理共有フック）
- `src/lib/utils/recurrence.ts` 新規作成（expandRecurringEvents・buildRRule・parseRRule・WEEKDAY_LABELS）
- Claude Code サブエージェント開発体制（`CLAUDE.md`、`.claude/agents/` 8体、`docs/agents-guide.md`）
- プロジェクトドキュメント初期作成（`docs/FEATURE_MAPPING.md`、`docs/ARCHITECTURE.md`、`docs/DECISIONS.md`、`docs/CHANGELOG.md`）

### Changed
- 収支台帳カテゴリフィルタを横スクロールボタン群から `<Select>` ドロップダウンに変更（`aria-label` 付き、アクセシビリティ改善）
- Recharts の `BarChart`・`LineChart`・`RadarChart` 使用箇所5箇所を dynamic import（`ssr: false`）に変更（初期バンドルサイズ削減）
- `ranking` ページの config・chartData を `useMemo` でメモ化（不要な再計算を抑止）
- 通知クエリの `select("*")` を必要カラムのみの select に変更（データ転送量削減）
- 静的アセット（`/app-icon.png`）を `next/image` の `<Image>` コンポーネントに変換（login・register 画面）
- Supabase Storage の動的画像に `loading="lazy"` を追加（初期読み込み高速化）
- ESLint 設定の `core-web-vitals` を正しいパスに修正
- `@typescript-eslint/no-explicit-any` ルールを `warn` から `error` に戻す
- `posts.ts`・`shop.ts` の `any` 型を具体的な型（`PostRow`・`ProductRow` 等）に変更
- `api/auth/line/route.ts`・`api/users/children/route.ts`・`api/teams/join/route.ts` の `supabaseAdmin: any` を `SupabaseClient` 型に変更
- README の権限グループ名を v3.0 ロール名（`director`/`president`/`vice_president`/`captain`/`coach`/`treasurer`/`publicity`/`parent`）に更新
- {F-INTER-001〜005}: サイドバー・メニューのチーム間連携ナビゲーションに `INTER_TEAM_PERMISSION_GROUPS` 権限フィルタリングを適用（`director`/`president`/`vice_president` のみ表示）
- `useCurrentUserDisplay` を `currentMembership` 引数で受け取る形に変更し、内部の重複する `useCurrentTeam()` 呼び出しを削除
- `useCurrentTeam` の重複クエリを解消し、`MainLayout` から `currentMembership` を一元管理する形に統一

### Fixed
- `api/auth/line/route.ts`: エラーメッセージ漏洩を固定文言に置換（内部情報が外部に露出しないよう改善）
- `api/users/children/route.ts`: エラーメッセージ漏洩を固定文言に置換（2箇所）
- `api/teams/join/route.ts`: エラーメッセージ漏洩を固定文言に置換（1箇所）
- `onboarding`・`api/teams/create`・`useCurrentTeam`・`api/auth/line`・`lib/line/liff` の `console.log` を全削除
- 各ファイルの未使用 import（`CardHeader`/`CardTitle`/`CardContent` 等）を削除
- `admin/shop/page.tsx` の未使用 `useState` を削除
- フォーム内プレビュー画像の `loading="lazy"` を削除（ファーストビューに近い位置のため不適切）
- Recharts ローディングプレースホルダーの高さをチャート実高さに合わせて修正
- `axios`・`follow-redirects` の脆弱性を `npm audit fix` で修正
- {F-SCR-002}: `supabase/migrations/20260502000001_fix_scorebooks_storage_policy.sql` — scorebooks Storageポリシーを director/coach 限定に修正、team_id_from_path 検証を追加
- `usePermission.ts`: `canCreateEvents` に `vice_president` を追加（フロントエンド権限とRLSポリシーの不一致を解消）
- LINE Webhook 署名検証を必須化（`src/app/api/webhooks/line/route.ts`）
- `events` テーブルの INSERT/UPDATE/DELETE RLS ポリシーを `captain` + `vice_president` に統一、UPDATE に WITH CHECK 追加（`supabase/migrations/20260501000001_fix_events_rls.sql`）
- `event_attendances` テーブルの INSERT/UPDATE RLS ポリシーに `captain` 追加・WITH CHECK 追加・`is_active = true` 条件を統一（`supabase/migrations/20260501000002_fix_event_attendances_rls.sql`）

### Security
- `api/auth/line/route.ts`・`api/users/children/route.ts`・`api/teams/join/route.ts`: エラーメッセージの固定文言化によるサーバー内部情報の漏洩防止
- `axios`・`follow-redirects` の既知脆弱性を修正（npm audit fix）
- 通知APIに認証チェックを追加（JWT検証 + team membership確認）（`src/app/api/notifications/line/route.ts`）
- `shop_products` UPDATE RLSポリシーに `WITH CHECK` を追加（`supabase/migrations/20260502000004_fix_shop_products_update_policy.sql`）
- `canPinProduct` 権限グループを `["director", "coach"]` に修正（`src/hooks/usePermission.ts`）— RLSポリシーとの整合性確保
- `notifications/page.tsx`: `isSafeLink()` 検証関数を追加し、通知リンク href に `javascript:` プロトコルおよびプロトコル相対URL（`//evil.com` 形式）によるオープンリダイレクト攻撃を防止（相対パスまたは `https?://` のみ許可、不正値は `/home` にフォールバック）

---

## [Unreleased] - 2026-05-02（XSS対策・セキュリティ強化）

### Fixed
- `shop/[productId]/page.tsx`・`admin/shop/page.tsx`: `dangerouslySetInnerHTML` に `DOMPurify.sanitize()` を適用（アフィリエイトHTMLのXSSリスクを排除）
- `shop/[productId]/page.tsx`: 購入リンク href に `https?://` スキームチェックを追加（`javascript:` プロトコルインジェクション防止）

### Security
- `shop/[productId]/page.tsx`・`admin/shop/page.tsx`: DOMPurify（v3.4.2）によるHTMLサニタイズを適用し、管理者入力HTMLが全ユーザーのブラウザで任意スクリプトを実行できるXSS脆弱性を修正
- `shop/[productId]/page.tsx`: `javascript:` URLスキームのインジェクション防止（`https?://` 以外のhrefを無効化）

---

## [Unreleased] - 2026-05-02（全体レビュー品質改善）

### Added
- `docs/DEPLOY_CHECKLIST.md` 新規作成（Vercel / Supabase / LINE 環境変数・デプロイ設定チェックリスト）

### Changed
- `CLAUDE.md` の技術スタック AI/LLM 欄を `Anthropic Claude API` → `Google Gemini API`（gemini-2.5-flash）に修正
- `CLAUDE.md` に `rrule` ライブラリを技術スタックへ追記

### Fixed
- 全 API Route（`api/users/profile`・`api/teams/players`・`api/teams/leave`・`api/auth/email`・`api/teams/create`）のエラーメッセージ漏洩を固定文言に置換（`err.message` 露出を防止）
- ESLint 警告 59 件を全解消:
  - 未使用 import・変数の削除（19 ファイル）
  - `<img>` タグを Next.js `<Image />` コンポーネントに変換（20 ファイル）
  - `react-hooks/exhaustive-deps` 違反を修正
  - `prefer-const` 違反を修正
- blob URL を `<Image>` に渡す箇所へ `unoptimized` prop を追加（Next.js 警告解消）
- サムネイル画像の `width`/`height` prop を統一
- 記事画像に `max-w-full` クラスを追加（レイアウト崩れ防止）

### Security
- `api/users/profile`・`api/teams/players`・`api/teams/leave`・`api/auth/email`・`api/teams/create`: `catch` 節の `err.message` を固定メッセージに置換し、サーバー内部情報の漏洩を防止

---

## [0.4.0] - 2026-05-01（Claude Code 移行以降のバグ修正群）

### Fixed
- ログイン画面のテキスト・レイアウト修正（`c86e369`, `8184cc9`）
- チームプロフィール画面でロゴ画像が表示されない問題を修正（`1c290a9`）
- チームプロフィール画面のチーム名表示と編集機能を修正（`5507839`）
- チーム間メッセージ・練習試合申し込みの宛先チーム自動セット（`25bf4f5`）
- 練習試合管理・メッセージ画面の戻るボタンループを修正（`a3bd4cb`）
- チーム間連携画面のレイアウト修正（`e686d6d`）
- チーム検索のボタン色調整・分割クエリ・都道府県フィルタ・自チーム除外修正
- 買い物・商品管理ページのスマホ横はみ出しを修正
- 商品管理画面: フォーム表示中は商品一覧を非表示にする
- 招待コードのデフォルトを「期限なし」に変更

### Added
- チーム検索にお気に入り機能・自チーム表示を追加

---

## [0.3.0] - 2026-04-03（RLSポリシー修正）

### Fixed
- RLSポリシーの is_admin フラグ対応修正（`20260403000001_fix_rls_is_admin.sql`）
- `shop_product_links` 削除ポリシー追加（`20260403000002_add_shop_product_links_delete_policy.sql`）

---

## [0.2.0] - 2026-04-01〜02（ロール設計見直し・スキーマ修正）

### Changed
- ロール設計全面見直し: `system_admin`/`team_admin`/`manager` 廃止 → 8役割 + `is_admin` フラグに統一（ADR-0002）
- `inning_scores` カラム追加（`20260402000002_add_inning_scores_column.sql`）

### Fixed
- RLSポリシーのロール名修正（`20260402000001_fix_rls_role_names.sql`）

---

## [0.1.0] - 2026-03-30〜31（初期実装）

### Added

#### 認証・チーム管理
- LINEログイン（LINE LIFF SDK）
- メール/パスワード認証（Supabase Auth）
- 新規登録画面
- チーム新規作成（オンボーディング）
- 招待リンク・QRコードによるメンバー招待
- 保護者の参加フロー（子供情報登録・既存選手との紐づけ）
- ロール管理（8役割 + is_admin）
- チーム退会機能

#### カレンダー・出欠管理
- イベント登録・編集・削除
- 月表示・週表示・リスト表示切り替えカレンダー
- 選手の出欠登録（保護者による代理）
- 保護者自身の出欠登録（車出し可否対応）
- 出欠一覧表示

#### 連絡・コミュニケーション
- 連絡投稿（テキスト + 画像、重要度フラグ、カテゴリタグ）
- いいね・コメント機能
- 既読管理（管理者向け既読者一覧）

#### スコアブック・試合記録
- 試合記録（スコア・対戦情報）
- スコアブック画像アップロード（1試合20枚まで）
- 選手の試合成績手動入力
- スタメン・打順管理

#### 選手成績・成長記録
- 身体測定記録（身長・体重推移グラフ）
- 体力測定記録（ベースラン・遠投等推移グラフ）
- 打撃成績集計・表示
- 成長ダッシュボード（レーダーチャート）

#### ランキング
- チーム内ランキング（打率・本塁打・打点・盗塁・OPS・遠投・ベースラン）

#### キッズ機能
- マイ選手カード（プロ野球カード風デザイン・カードランク）
- 成長タイムライン（マイルストーン・お祝いコメント）
- 今月のふりかえり（月次自動生成CRON・ポジティブメッセージ）
- 今週のMVP・がんばったで賞（表彰作成・アーカイブ）
- バッジ・称号システム（プリセットバッジ・カスタムバッジ・バッジ図鑑）
- マイ目標チャレンジ（目標設定・進捗追跡・応援コメント）
- チームチャレンジ（チーム共通目標・進捗バー）
- チームメンバー図鑑
- ベストプレー集

#### アルバム
- 写真アップロード（一括・自動リサイズ）
- アルバム表示（グリッド・ライトボックス・いいね）
- 写真管理（削除）

#### 会計管理
- 会費設定・請求作成（明細対応）
- 入金記録・消込
- 収支台帳（月別サマリー・残高計算）
- 支払い状況一覧（月別マトリクス）
- 保護者自身の支払い状況確認画面

#### チーム間連携
- チーム公開プロフィール（公開/非公開切り替え）
- チーム検索（地域・リーグ・キーワード）
- チーム間メッセージ（スレッド形式・既読管理）
- 練習試合申し込み（ワークフロー管理）
- 対戦成績記録・表示

#### 通知・LINE連携
- LINE Messaging API グループ通知連携
- LINE Webhook 受信（グループ参加時のgroupId自動取得）
- アプリ内通知（未読バッジ・通知一覧・既読管理）
- LINE通知設定（チーム設定画面）

#### ショップ（アフィリエイト）
- 商品管理（登録・編集・削除・画像・購入リンク）
- 商品一覧・詳細表示（カテゴリフィルタ）
- チームおすすめ（ピン留め・コメント）

#### DBマイグレーション（全8フェーズ）
- Phase 1: 認証・チーム基盤
- Phase 2: カレンダー・連絡
- Phase 3: 試合・成績
- Phase 4: キッズ機能
- Phase 5: アルバム
- Phase 6: 会計
- Phase 7: ショップ
- Phase 8: チーム間連携・通知
- 全テーブルのRLSポリシー設定

#### インフラ・基盤
- Next.js 15 (App Router) + TypeScript strict mode
- Supabase（PostgreSQL + Auth + Storage）
- LINE LIFF SDK 認証
- Tailwind CSS + shadcn/ui
- Recharts（グラフ表示）
- Vercel ホスティング・自動デプロイ（GitHub Flow）
- PWA 対応

---

## [0.0.1] - 2026-03-30（プロジェクト初期化）

### Added
- `CLAUDE.md` プロジェクト指示書
- 要件定義書 (`docs/少年野球チーム管理アプリ_要件定義書_v3_0.md`)
- Next.js プロジェクト初期化
