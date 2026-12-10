-- ========================================
-- Youth Baseball Team Hub 開発用テストデータ
-- ========================================
-- 対象: 開発用 Supabase プロジェクト（youth-baseball-dev）とローカルの検証用 DB。
--       本番プロジェクトには流さないこと（docs/OPERATIONS.md 6章「本番にテストチーム・テストアカウントを作らない」）。
--
-- 前提: auth.users に、下の 5 つの ID のユーザーが作成済みであること（public.users.id は auth.users.id への外部キー）。
--       作成は scripts/db-bootstrap/create-dev-auth-users.mjs で行う（メール＋パスワードでログインできるアカウント）。
--       未作成のまま流した場合は、何も書き込まずに例外で止まる。本番には該当 ID のユーザーがいないため、
--       誤って本番に流しても、この確認で止まる。
--
-- 使用方法: Supabase の SQL Editor に本ファイルの内容を貼り付けて実行する（手順は docs/OPERATIONS.md 6.3）。
--           何度流しても同じ結果になる（既にある行は追加・上書きしない）。
--
-- 2026-12-10（Issue #135）: 現行スキーマに合わせて全面的に更新した。主な変更点
--   - teams / games / fee_settings の created_by（NOT NULL）を指定
--   - team_members の役割を新体系へ（team_admin → director、manager → coach）
--   - parent_player_relation → user_children（team_id 付き）
--   - games: our_score / opponent_score / innings → score_team / score_opponent / total_innings
--   - player_game_stats: 打順・守備位置・犠飛の列を廃止、犠打と投手成績の列名を現行へ、team_id を追加
--   - badge_definitions: icon_emoji を廃止、condition_value は jsonb
--   - player_badges: badge_definition_id → badge_id、team_id を追加
--   - shop_categories.slug を追加、shop_products.price → price_min / price_max
--   - 開発用管理者を platform_admins（サイト管理者）に登録
--   - 一意制約のないテーブル（badge_definitions / player_badges / shop_product_links）は
--     NOT EXISTS で重複を防ぐ（ON CONFLICT DO NOTHING では 2 回目の実行で行が増えるため）

DO $$
DECLARE
  v_team_id uuid := 'a0000000-0000-0000-0000-000000000001';
  v_admin_user_id uuid := 'b0000000-0000-0000-0000-000000000001';
  v_coach_user_id uuid := 'b0000000-0000-0000-0000-000000000002';
  v_parent1_user_id uuid := 'b0000000-0000-0000-0000-000000000003';
  v_parent2_user_id uuid := 'b0000000-0000-0000-0000-000000000004';
  v_parent3_user_id uuid := 'b0000000-0000-0000-0000-000000000005';
  v_player1_id uuid := 'c0000000-0000-0000-0000-000000000001';
  v_player2_id uuid := 'c0000000-0000-0000-0000-000000000002';
  v_player3_id uuid := 'c0000000-0000-0000-0000-000000000003';
  v_player4_id uuid := 'c0000000-0000-0000-0000-000000000004';
  v_player5_id uuid := 'c0000000-0000-0000-0000-000000000005';
  v_event1_id uuid := 'd0000000-0000-0000-0000-000000000001';
  v_event2_id uuid := 'd0000000-0000-0000-0000-000000000002';
  v_event3_id uuid := 'd0000000-0000-0000-0000-000000000003';
  v_post1_id uuid := 'e0000000-0000-0000-0000-000000000001';
  v_post2_id uuid := 'e0000000-0000-0000-0000-000000000002';
  v_game1_id uuid := 'f0000000-0000-0000-0000-000000000001';
  v_fee_setting_id uuid := 'f1000000-0000-0000-0000-000000000001';
  v_product1_id uuid := 'f2000000-0000-0000-0000-000000000001';
  v_product2_id uuid := 'f2000000-0000-0000-0000-000000000002';
  v_product3_id uuid := 'f2000000-0000-0000-0000-000000000003';
  v_category_id uuid := 'f3000000-0000-0000-0000-000000000001';
  v_auth_count integer;
BEGIN

-- ========================================
-- 0. 前提の確認（auth.users に seed 用の 5 ユーザーがいること）
-- ========================================
SELECT count(*) INTO v_auth_count
FROM auth.users
WHERE id IN (v_admin_user_id, v_coach_user_id, v_parent1_user_id, v_parent2_user_id, v_parent3_user_id);

IF v_auth_count <> 5 THEN
  RAISE EXCEPTION 'seed 用の auth ユーザーが % / 5 件しかありません。先に scripts/db-bootstrap/create-dev-auth-users.mjs で開発用アカウントを作成してください（本番プロジェクトには流さないこと）', v_auth_count;
END IF;

-- ========================================
-- 1. テスト用ユーザー
-- ========================================
INSERT INTO users (id, display_name, avatar_url, line_user_id) VALUES
  (v_admin_user_id, '山田太郎（管理者）', NULL, 'U_test_admin'),
  (v_coach_user_id, '佐藤花子（コーチ）', NULL, 'U_test_coach'),
  (v_parent1_user_id, '鈴木一郎（保護者1）', NULL, 'U_test_parent1'),
  (v_parent2_user_id, '田中美咲（保護者2）', NULL, 'U_test_parent2'),
  (v_parent3_user_id, '高橋健太（保護者3）', NULL, 'U_test_parent3')
ON CONFLICT (id) DO NOTHING;

-- ========================================
-- 2. テスト用チーム
-- ========================================
INSERT INTO teams (id, name, region, description, created_by) VALUES
  (v_team_id, 'テスト少年野球クラブ', '東京都 世田谷区', '世田谷区で活動する少年野球チームです。毎週土日に練習しています。', v_admin_user_id)
ON CONFLICT (id) DO NOTHING;

-- ========================================
-- 3. チームメンバー
--    役割は現行の 8 種（director / president / vice_president / captain / coach / treasurer / publicity / parent）。
--    監督（director）は役員のため、トリガ（20260928000001）でチーム管理者（is_admin）が自動で付く。
-- ========================================
INSERT INTO team_members (team_id, user_id, permission_group, display_title) VALUES
  (v_team_id, v_admin_user_id, 'director', '監督'),
  (v_team_id, v_coach_user_id, 'coach', 'コーチ'),
  (v_team_id, v_parent1_user_id, 'parent', '保護者'),
  (v_team_id, v_parent2_user_id, 'parent', '保護者'),
  (v_team_id, v_parent3_user_id, 'parent', '保護者')
ON CONFLICT (team_id, user_id) DO NOTHING;

-- ========================================
-- 4. テスト用選手（5名、各学年）
-- ========================================
INSERT INTO players (id, team_id, name, number, position, grade, birth_date) VALUES
  (v_player1_id, v_team_id, '鈴木大翔', 1,  '投手',   6, '2014-04-15'),
  (v_player2_id, v_team_id, '田中陽太', 6,  '遊撃手', 5, '2015-08-22'),
  (v_player3_id, v_team_id, '高橋蓮',   3,  '一塁手', 4, '2016-01-10'),
  (v_player4_id, v_team_id, '伊藤悠真', 8,  '中堅手', 3, '2017-06-30'),
  (v_player5_id, v_team_id, '渡辺結月', 10, '二塁手', 2, '2018-11-05')
ON CONFLICT (id) DO NOTHING;

-- 保護者と選手の紐付け
INSERT INTO user_children (user_id, player_id, team_id) VALUES
  (v_parent1_user_id, v_player1_id, v_team_id),
  (v_parent2_user_id, v_player2_id, v_team_id),
  (v_parent3_user_id, v_player3_id, v_team_id)
ON CONFLICT (user_id, player_id) DO NOTHING;

-- ========================================
-- 5. テスト用イベント（3件）
-- ========================================
INSERT INTO events (id, team_id, title, event_type, start_at, end_at, location, description, created_by) VALUES
  (v_event1_id, v_team_id, '通常練習', 'practice',
    '2026-04-05 09:00:00+09', '2026-04-05 12:00:00+09',
    '世田谷公園グラウンド', '基礎練習とバッティング練習', v_admin_user_id),
  (v_event2_id, v_team_id, '練習試合 vs 杉並ジュニア', 'game',
    '2026-04-12 13:00:00+09', '2026-04-12 16:00:00+09',
    '杉並区立グラウンド', '練習試合です。ユニフォーム持参。', v_admin_user_id),
  (v_event3_id, v_team_id, '春季大会 1回戦', 'game',
    '2026-04-19 10:00:00+09', '2026-04-19 14:00:00+09',
    '駒沢オリンピック公園野球場', '世田谷区春季大会の1回戦です。', v_admin_user_id)
ON CONFLICT (id) DO NOTHING;

-- ========================================
-- 6. テスト用連絡投稿（2件）
--    本文の改行は E'...' の \n で入れる（通常の文字列リテラルでは \n が文字のまま入るため）
-- ========================================
INSERT INTO posts (id, team_id, author_id, title, body, category, priority) VALUES
  (v_post1_id, v_team_id, v_admin_user_id,
    '春季大会のお知らせ',
    E'4月19日（日）に世田谷区春季大会が開催されます。\n\n■ 集合時間: 8:30\n■ 集合場所: 駒沢オリンピック公園野球場\n■ 持ち物: ユニフォーム、水筒、お弁当\n\n出欠の回答をお願いします。',
    'schedule', 'important'),
  (v_post2_id, v_team_id, v_coach_user_id,
    '先週の練習について',
    E'先週の練習お疲れさまでした。\n\nバッティングフォームの改善が見られた選手が多く、良い傾向です。\n引き続き基礎練習を大切にしていきましょう。\n\n次回の練習でもフォームチェックを行います。',
    'report', 'normal')
ON CONFLICT (id) DO NOTHING;

-- ========================================
-- 7. テスト用試合結果（1試合分・試合終了）
-- ========================================
INSERT INTO games (id, team_id, event_id, game_type, opponent_name, is_home, score_team, score_opponent, result, total_innings, status, game_date, notes, created_by) VALUES
  (v_game1_id, v_team_id, v_event2_id, 'practice', '杉並ジュニア', false, 5, 3, 'win', 6, 'completed', '2026-04-12', '投打がかみ合った好ゲーム', v_admin_user_id)
ON CONFLICT (id) DO NOTHING;

-- 打撃成績
INSERT INTO player_game_stats (game_id, team_id, player_id, at_bats, hits, doubles, triples, home_runs, rbis, walks, strikeouts, stolen_bases, sacrifice_hits) VALUES
  (v_game1_id, v_team_id, v_player1_id, 3, 2, 1, 0, 0, 1, 1, 0, 1, 0),
  (v_game1_id, v_team_id, v_player2_id, 3, 1, 0, 0, 0, 2, 0, 1, 0, 1),
  (v_game1_id, v_team_id, v_player3_id, 3, 2, 0, 0, 1, 2, 0, 0, 0, 0),
  (v_game1_id, v_team_id, v_player4_id, 3, 1, 0, 1, 0, 0, 0, 1, 1, 0),
  (v_game1_id, v_team_id, v_player5_id, 2, 0, 0, 0, 0, 0, 1, 1, 0, 0)
ON CONFLICT (game_id, player_id) DO NOTHING;

-- 投手成績（鈴木大翔がフル登板・勝利投手）
UPDATE player_game_stats
SET innings_pitched = 6.0,
    hits_allowed = 4,
    earned_runs = 2,
    walks_allowed = 2,
    strikeouts_pitched = 8,
    pitches_thrown = 78,
    is_winning_pitcher = true
WHERE game_id = v_game1_id AND player_id = v_player1_id;

-- ========================================
-- 8. テスト用バッジ定義（チーム独自のバッジ 12 種）
--    全チーム共通のプリセット（team_id が NULL）は 20260331000006 で登録済み。
--    badge_definitions には (team_id, name) の一意制約がないため、NOT EXISTS で重複を防ぐ。
-- ========================================
INSERT INTO badge_definitions (team_id, name, description, category, condition_type, condition_value)
SELECT v_team_id, v.name, v.description, v.category, v.condition_type, to_jsonb(v.condition_value)
FROM (VALUES
  ('ファーストヒット',     '初めてのヒットを打った',           'batting',  'first_hit', 1),
  ('ファースト打点',       '初めての打点を記録した',           'batting',  'first_rbi', 1),
  ('ファーストホームラン', '初めてのホームランを打った',       'batting',  'first_homerun', 1),
  ('3割バッター',          '通算打率が3割を超えた',            'batting',  'batting_avg_over', 300),
  ('盗塁王',               '10盗塁を達成した',                 'running',  'stolen_bases_total', 10),
  ('ファースト奪三振',     '初めての奪三振を記録した',         'pitching', 'first_strikeout_pitched', 1),
  ('完投賞',               '初めての完投を達成した',           'pitching', 'first_complete_game', 1),
  ('初勝利',               '投手として初めての勝利を記録した', 'pitching', 'first_win', 1),
  ('無失策10試合',         '10試合連続無失策を達成した',       'fielding', 'errorless_games', 10),
  ('皆勤賞',               '練習を1ヶ月間欠席なし',            'effort',   'perfect_attendance', 1),
  ('チームプレイヤー',     '仲間を助けるプレーが評価された',   'special',  'manual', 0),
  ('ナイスガッツ',         '最後まで諦めないプレーを見せた',   'effort',   'manual', 0)
) AS v(name, description, category, condition_type, condition_value)
WHERE NOT EXISTS (
  SELECT 1 FROM badge_definitions bd
  WHERE bd.team_id = v_team_id AND bd.name = v.name
);

-- 選手にバッジを付与（テスト）
INSERT INTO player_badges (team_id, player_id, badge_id, awarded_at, awarded_by)
SELECT v_team_id, v_player1_id, bd.id, NOW(), v_admin_user_id
FROM badge_definitions bd
WHERE bd.team_id = v_team_id AND bd.name IN ('ファーストヒット', '初勝利', 'ファースト奪三振')
  AND NOT EXISTS (
    SELECT 1 FROM player_badges pb
    WHERE pb.player_id = v_player1_id AND pb.badge_id = bd.id
  );

INSERT INTO player_badges (team_id, player_id, badge_id, awarded_at, awarded_by)
SELECT v_team_id, v_player3_id, bd.id, NOW(), v_admin_user_id
FROM badge_definitions bd
WHERE bd.team_id = v_team_id AND bd.name IN ('ファーストヒット', 'ファーストホームラン', 'ファースト打点')
  AND NOT EXISTS (
    SELECT 1 FROM player_badges pb
    WHERE pb.player_id = v_player3_id AND pb.badge_id = bd.id
  );

-- ========================================
-- 9. テスト用商品（3商品）
-- ========================================
INSERT INTO shop_categories (id, name, slug, sort_order) VALUES
  (v_category_id, '野球用品', 'baseball-goods', 1)
ON CONFLICT DO NOTHING;

INSERT INTO shop_products (id, category_id, name, description, price_min, price_max, is_active) VALUES
  (v_product1_id, v_category_id, 'ミズノ 少年軟式グローブ', '少年野球向けオールラウンド用グローブ。柔らかい革で扱いやすい。', 8800, 8800, true),
  (v_product2_id, v_category_id, 'SSK 少年軟式バット', '軽量で振りやすいカーボン製バット。76cm/540g。', 12000, 12000, true),
  (v_product3_id, v_category_id, 'アシックス スタッドスパイク', '足に優しいジュニア用スパイク。マジックテープ式。', 5500, 5500, true)
ON CONFLICT (id) DO NOTHING;

-- ECサイトリンク（一意制約がないため NOT EXISTS で重複を防ぐ）
INSERT INTO shop_product_links (product_id, store_name, url)
SELECT v.product_id, v.store_name, v.url
FROM (VALUES
  (v_product1_id, 'Amazon', 'https://www.amazon.co.jp/dp/example1'),
  (v_product1_id, '楽天市場', 'https://item.rakuten.co.jp/example1'),
  (v_product2_id, 'Amazon', 'https://www.amazon.co.jp/dp/example2'),
  (v_product2_id, 'Yahoo!ショッピング', 'https://store.shopping.yahoo.co.jp/example2'),
  (v_product3_id, 'Amazon', 'https://www.amazon.co.jp/dp/example3'),
  (v_product3_id, '楽天市場', 'https://item.rakuten.co.jp/example3')
) AS v(product_id, store_name, url)
WHERE NOT EXISTS (
  SELECT 1 FROM shop_product_links l
  WHERE l.product_id = v.product_id AND l.store_name = v.store_name
);

-- チームおすすめ商品
INSERT INTO team_pinned_products (team_id, product_id, pinned_by) VALUES
  (v_team_id, v_product1_id, v_admin_user_id),
  (v_team_id, v_product2_id, v_admin_user_id)
ON CONFLICT (team_id, product_id) DO NOTHING;

-- ========================================
-- 10. テスト用会費設定（月会費3000円）
-- ========================================
INSERT INTO fee_settings (id, team_id, name, amount, frequency, description, is_active, created_by) VALUES
  (v_fee_setting_id, v_team_id, '月会費', 3000, 'monthly', '毎月の活動費（グラウンド使用料、道具メンテナンス費含む）', true, v_admin_user_id)
ON CONFLICT (id) DO NOTHING;

-- ========================================
-- 11. サイト管理者（開発用管理者をショップの編集者として登録）
--     本番のサイト管理者は 20260928000003 で登録している。開発用プロジェクトには本番のユーザーが
--     いないため、開発用管理者を登録する。
-- ========================================
INSERT INTO platform_admins (user_id) VALUES
  (v_admin_user_id)
ON CONFLICT (user_id) DO NOTHING;

END $$;
