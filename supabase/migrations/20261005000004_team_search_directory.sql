-- チーム検索用のビュー（プロフィールを公開しているチームの、検索に使う列だけ）
--
-- 以前のチーム検索は、公開プロフィールの全チームの ID をまとめて /api/teams/basic-info に渡していたため、
-- 公開チームが API の上限（200件）を超えると 400 になり、検索が動かなくなっていた。
-- 検索条件（チーム名・紹介文・ホームグラウンドのキーワード、地域、リーグ）での絞り込みと件数の制限を
-- DB 側で行うため、team_profiles と teams を結合したビューを用意する。
-- （PostgREST の or() は結合先テーブルの列をまたげないため、キーワードの「チーム名 または 紹介文 または
--   ホームグラウンド」をビューの1つの行で判定する）
--
-- - 読むのはサーバー側の検索 API（/api/teams/search、service role）だけ。anon / authenticated からは
--   読めないよう権限を外す（ビューには RLS が付かないため）
-- - security_invoker = true: 呼び出し側の権限で team_profiles / teams の RLS が評価される
--   （仮に権限が付いても、所属チーム以外の teams は読めない）
-- - 返す列はチーム検索の結果カードに使うものだけ（招待コード・連絡先メールなどは含めない）

BEGIN;

CREATE OR REPLACE VIEW team_search_directory
WITH (security_invoker = true) AS
SELECT
  tp.id,
  tp.team_id,
  tp.introduction,
  tp.home_ground,
  tp.practice_schedule,
  tp.member_count,
  t.name,
  t.region,
  t.league,
  t.logo_url
FROM team_profiles tp
JOIN teams t ON t.id = tp.team_id
WHERE tp.is_public = true;

REVOKE ALL ON team_search_directory FROM PUBLIC;
REVOKE ALL ON team_search_directory FROM anon, authenticated;
GRANT SELECT ON team_search_directory TO service_role;

COMMENT ON VIEW team_search_directory IS
  'チーム検索用（公開プロフィールのチーム）。/api/teams/search が service role で読む。anon / authenticated には権限なし';

COMMIT;
