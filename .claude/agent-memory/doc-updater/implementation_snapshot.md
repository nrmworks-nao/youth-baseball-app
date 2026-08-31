---
name: implementation-snapshot
description: 機能実装状況の推移。2026-08-10 に全機能実装完了（対象58機能・進捗率100%、スコープ外2機能を母数から除外）、以降は保守・改善フェーズの追記
metadata:
  type: project
---

## 2026-08-10時点の実装状況（コミット範囲 6fcdb62..44bf5ab レビュー完了後）

**全体進捗: 対象56機能すべて実装済（100%）。スコープ外2機能（F-STAT-003 / F-SHOP-006）を進捗母数から除外**

- スコープ外の扱い（ユーザー指示で確定した方針）:
  - F-STAT-003（打撃成績）: 手動入力・集計は実装済みだが、中核要件「スコアブック解析データからのAI自動集計」が将来対応のため**機能単位で母数から除外**
  - F-SHOP-006（EC機能への拡張準備）: 仕様書でも将来対応と明記
  - FEATURE_MAPPING に「➖ スコープ外」ステータスを新設し、進捗サマリーに「スコープ外」列＋脚注で表現

### 2026-08-10 に完成した機能（3回反復で全5レビュワー純粋 APPROVE）
- F-INTER-004: 練習試合承認時のカレンダー自動登録（`/api/inter-team/calendar`、権限は RLS match_requests_update と同一・冪等性ガード付き・フェイルセーフ）
- F-NOTIF-002: 個人通知ON/OFF配信反映（通知タイプ→設定キー対応表、ADR-0014。photo_report は意図的に非連動）
- F-KIDS-009: ベストプレー自動ピックアップ（猛打賞/決勝打/無失点の好投/スピードスター、ADR-0015）＋手動追加
- F-RANK-002: ランキング指標非表示設定（`teams.ranking_config`）＋週次ランキング通知CRON（毎週月曜）。全指標非表示時は縮退表示
- F-ALB-003: ストレージ使用量表示（ADR-0016）＋不適切写真の報告フロー（`photo_reports` テーブル）
- F-STAT-003/004 関連: 成績計算を `src/lib/utils/baseball.ts` に共通化

### レビューで確立した設計判断（ADR-0014〜0020）
- ADR-0014: 通知タイプ→個人設定キー対応表＋安全側デフォルト（photo_report 非連動）
- ADR-0015: ベストプレー自動検出（重複防止キー game_id+player_id+title、フェイルセーフ）
- ADR-0016: ストレージ使用量は storage.list() ページネーション集計
- ADR-0017: Storage ポリシーはテーブル RLS と権限整合（対照表をマイグレーションに明記）
- ADR-0018: CRON 認証は fail-closed（CRON_SECRET 未設定時は拒否）
- ADR-0019: storage.remove() は削除件数＋実在確認で検証（孤児レコードは成功扱い）
- ADR-0020: RLS マイグレーション記述規約（冪等スタイル・UPDATE は USING+WITH CHECK 両方明示・fix は別ファイル＋本体にも反映）

### マイグレーション（2026-08-10 追加分）
- 20260810000001: teams.ranking_config (JSONB)
- 20260810000002: photo_reports テーブル（RLS強化済み本体）
- 20260810000003: albums/avatars/scorebooks Storage DELETE ポリシー修正（旧ロール名 team_admin 残存解消）
- 20260810000004: photo_reports RLS 強化 fix（適用済み環境向け、本体と双方冪等）

## 2026-08-11 追記: F-AUTH-008（メール/パスワード後設定）を追加
- ブランチ `feature/auth-email-password`（3回反復で security-auditor / ui-reviewer / code-reviewer の3レビュワー純粋 APPROVE）。対象機能数は 57（進捗率100%維持）。
- プロジェクト採番ID（仕様書は F-AUTH-007 まで）。LINE 認証のセッション確立は magiclink 検証方式に変更（決定的パスワード signInWithPassword 廃止・lineUserId 直送撤去）。
- ADR-0026〜0029 を追加（確認メールなし即時変更 / magiclink セッション / app_metadata フラグ / users.email 非同期）。

## 2026-08-12 追記: F-AUTH-009（管理者による選手登録・管理）を追加
- ブランチ `feature/admin-player-registration`（e794895..b7538f3、security-auditor / child-safety-reviewer / code-reviewer / migration-reviewer の4レビュワー純粋 APPROVE）。対象機能数は 58（進捗率100%維持）。
- プロジェクト採番ID。ADR-0030（service_role API 経由 / 保護者未紐づけ許容 / ソフト削除）は programmer 側で追加済みだった（doc-updater は重複追加せず整合性確認のみ）。
- **未解決の残課題（埋もれ注意）**:
  - 退団時の個人情報匿名化が未実装（ADR-0030 デメリット欄・ARCHITECTURE 7.4・FEATURE_MAPPING 備考に記載）
  - `rejectMember` の権限不整合による孤児行（既存欠陥・優先度高。CHANGELOG 2026-08-12 セクションの「既知の課題」に詳細記録。承認制チームの運用開始前に service_role API 化が必要）
  - 本番 Supabase が INACTIVE のため `20260812000001` / `20260812000002` は本番未適用（CHANGELOG の残作業チェックリスト参照）

**Why:** 全機能実装完了時点のスナップショット。以降の変更は保守・改善フェーズになる見込み。

**How to apply:** 新たな機能追加・仕様変更時は FEATURE_MAPPING の進捗サマリー（スコープ外列・脚注を含む）とこのスナップショットを合わせて更新する。進捗率の母数は「対象合計」（スコープ外を除く56）で計算する。

## 2026-08-30 追記: team_members SELECT RLS 自己参照バグ修正・メンバー承認/拒否/退会の再設計（機能ID追加なし）

- ブランチ `fix/team-members-select-rls`。全5レビュワー（migration-reviewer / security-auditor / child-safety-reviewer / code-reviewer / ui-reviewer）純粋 APPROVE（反復6回）。新規機能IDは追加せず、既存の F-AUTH-003 / F-AUTH-006 / F-AUTH-007 の実装パス・備考を更新（対象機能数は58のまま、進捗率100%維持）。
- 発端: 本番 `team_members` の SELECT ポリシーが自己参照サブクエリで 42P17（infinite recursion）となり適用不能→`select_own`（自分の行のみ）しか効かず、メンバー一覧・承認待ち一覧が「自分自身」しか表示されない不具合。SECURITY DEFINER 関数 `get_my_team_ids()` で解決（ADR-0031）。
- `team_members.left_at` 追加で承認待ち（`is_active=false AND left_at IS NULL`）と退団済みを区別。`rejectMember`/`approveMember`/`deactivateMember`/`updateStaffProfile` を service_role API 化（`/api/teams/members/approve|reject|profile`）、`player_has_records()` で記録ありの選手を拒否時に温存（ADR-0032）。これは 2026-08-12 CHANGELOG の既知の課題「rejectMember の権限不整合による孤児行」を解消するもの（該当箇所に解消済み注記を追加）。
- RLS の管理職向け書き込みポリシーに仕様書2.2の権限マトリクスどおり president を追加（旧定義は director のみで president 実行時に無音 no-op）。`/api/teams/leave` の IDOR（body userId 無認証信用）も修正。
- **重要な訂正**: CHANGELOG（2026-08-12）・ARCHITECTURE の「本番 Supabase は現在 INACTIVE」という記述は、現行本番プロジェクト `youth-baseball`（`zmzllmpqurgzrqcqybqs`、2026-08-10 作成）とは別の旧プロジェクト `youth-baseball-db` の話だと判明。該当箇所（20260812000001/2 の適用状況）を「要確認」に修正した。今後 INACTIVE を理由に本番未適用と書く場合は、現行本番プロジェクトの実状態（`pg_policies` 等）を確認してから記載すること。
- ADR-0031（SECURITY DEFINER 関数による自己参照RLS回避パターン）、ADR-0032（承認/拒否のservice_role API化・left_at設計）を追加。

**Why:** 全機能実装完了後の保守フェーズでの重大バグ修正。今後も「機能追加なしのバグ修正・リファクタリング」セッションは同様に FEATURE_MAPPING の該当行の備考・実装パスのみ更新し、進捗サマリーの数値は変更しない。

**How to apply:** 本番環境の稼働状態（INACTIVE か否か）を CHANGELOG/ARCHITECTURE に書く際は、doc-updater 自身の推測ではなく、ユーザー/上位エージェントから明示された最新情報を優先する（stale な記述を機械的に踏襲しない）。

## 2026-08-30 追記（同日2件目）: メンバー管理画面での保護者-選手紐づけ双方向管理（機能ID追加なし）

- ブランチ `feature/member-guardian-links`。対象4レビュワー（code-reviewer / ui-reviewer / security-auditor / child-safety-reviewer、migration-reviewer はマイグレーション変更なしのため対象外）純粋 APPROVE（反復6回）。新規機能IDは追加せず、既存の F-AUTH-005 / F-AUTH-009 の実装パス・備考を更新（対象機能数は58のまま、進捗率100%維持）。同日の `fix/team-members-select-rls`（ADR-0031/0032・`left_at` 追加）の**後続ブランチ**で、`left_at` に依存する（承認待ち判定を利用）。
- 実装: `/api/teams/players/guardians` に PATCH 新設（続柄更新専用）、POST を upsert → insert 専用に変更（ADR-0033、続柄変更経由でのアクセス権無言復活を防止）。`src/components/features/members/guardian-links.tsx` に `PlayerGuardianLinks`（選手側）/ `MemberChildLinks`（保護者側）の双方向UIを実装。`src/lib/supabase/api-client.ts` の `callApi()` で Bearer 付き fetch を6箇所集約。
- `players.is_active = false` が「退団済み」と「承認制チームの承認待ちで新規作成された選手」の二義を持つ問題を `getPlayerLinkState`（active/pending/retired 三値、クライアント側のみでスキーマ変更なし）で解消（ADR-0034）。child-safety-reviewer が REQUEST_CHANGES で指摘（承認待ち選手の誤って「退団済み」表示・誤解除→承認APIの孤児データ化リスク）→この設計で収束。
- ADR-0033（POST=insert専用/PATCH=update専用の動詞分離）、ADR-0034（is_active二義性のクライアント側三値判定）を追加。DECISIONS.md 末尾（ADR-0032の直後）に追記する形で問題なかった。
- **残課題（埋もれ注意）**: 退団・退会時の `user_children` 自動失効は未実装（本UIでの手動解除が唯一の手段）。`players` への `left_at` 相当列の追加が根治策だが本PRのスコープ外（ADR-0034 参照）。`mypage`/`invite`/`inter-team` の手書き Bearer fetch は `callApi` 未集約のまま残存。

**Why:** 全機能実装完了後の保守・改善フェーズにおける、同日内の連続ブランチでの機能拡張。前段のバグ修正ブランチが解消した `left_at` を前提に構築された点が特徴的（ドキュメント更新時は前段ブランチの CHANGELOG セクションとの依存関係を明記する）。

**How to apply:** 同日に複数ブランチのレビューが完了した場合、CHANGELOG は新しいセクションを既存の同日セクションより**上**（ファイル冒頭寄り）に追加する（マージ順=新しい順）。後続ブランチが前段ブランチの DB 変更（列追加等）に依存する場合はその旨をスナップショットと CHANGELOG 双方に明記し、本番適用順序の前提が伝わるようにする。

## 2026-08-31 追記: カレンダー・連絡・通知の改善5件（機能ID追加なし）

- コミット範囲 `d85456d..bc2d7d0`（feature ブランチではなく `main` に直接コミットされていた）。対象2レビュワー（security-auditor / code-reviewer）純粋 APPROVE。既存の F-CAL-001 / F-CAL-002 / F-COM-001 / F-NOTIF-003 の実装パス・備考を更新（対象機能数58・進捗率100%は変更なし）。
- 内容: 連絡の画像添付 RLS 修正（`20260831000002` で `post-images` の Storage ポリシーを初めて定義。**本番未適用**）、カレンダー表示月の URL クエリ保持、新規予定通知のリンクをイベント詳細へ、イベント複製（`CreateEventModal` を `src/components/features/calendar/create-event-modal.tsx` に抽出）、投稿の編集・削除。
- ADR-0035（post-images ポリシー + public バケット前提の EXIF 除去・INSERT 絞り込み）、ADR-0036（表示月の URL クエリ単一ソース化）、ADR-0037（イベント複製で繰り返し設定・出欠締切を引き継がない）、ADR-0038（投稿権限述語の集約・削除の fail-loud / 画像削除ベストエフォート）を追加。
- **重要な発見（埋もれ注意）**: 仕様書 2.2 の権限マトリクスは「連絡投稿」を president / captain / treasurer にも ○ としているが、RLS `posts_insert` は director / vice_president / coach / publicity / is_admin のみ。UI を RLS に合わせたため**仕様書との差異が顕在化**（どちらに寄せるかは未決。CHANGELOG 2026-08-31 の既知の課題・ADR-0038 に記録）。
- その他の残課題: `posts_*` の RLS に `is_active` 条件がない（post-images ポリシーは在籍必須なので不整合）、`posts_update` に WITH CHECK がない、`post-images` は public のまま。
- **CHANGELOG 未記録の先行コミット**: `75fc80c..d85456d`（PC向けレイアウト改善5件・`players.name_kana` 追加・背番号なし対応）は CHANGELOG に未記載のまま。`20260831000001_players_name_kana.sql` は ARCHITECTURE のマイグレーション一覧にのみ追記済み。

**How to apply:** doc-updater の起動範囲外のコミットが CHANGELOG に溜まっていないか、起動時に `git log` と CHANGELOG 冒頭の日付を突合して確認する（勝手に書かず、未記録である旨を親エージェントに報告する）。
