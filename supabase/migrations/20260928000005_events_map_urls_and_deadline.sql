-- =====================================================================================
-- 予定（events）: 場所・集合場所の地図リンク列の追加と、出欠締切（rsvp_deadline）の廃止（2026-09-28）
--
-- 背景:
--   1. 予定の「場所」「集合場所」はテキストのみで、詳細画面は場所名で Google マップを
--      自動検索するリンクしか出せない。同名の施設が複数ある・正確なピン位置を示したい、
--      という要望に応えるため、それぞれに任意の地図リンク（Google マップの URL）を持たせる。
--   2. 出欠締切（events.rsvp_deadline）は機能ごと廃止する。締切を過ぎた予定に回答できない
--      （出欠回答画面で「締め切りました」になる）ことが運用の妨げになっているため。
--   3. 終了時間に「未定」を追加する（end_at を NULL で保存する）。
--
-- 方針:
--   1. events に location_map_url / meeting_place_map_url（TEXT、NULL 可）を追加する。
--      受け付けるのは https の Google マップのリンクだけ:
--        maps.app.goo.gl/… / goo.gl/maps… / (www.)google.com/maps… / (www.)google.co.jp/maps… /
--        maps.google.com… / maps.google.co.jp…
--      アプリ側の検証（保存時にエラー表示）が主で、DB の CHECK 制約は二重の防御として入れる
--      （product_requests.product_url の https CHECK・teams.team_color の正規表現 CHECK と同じ考え方）。
--        - 長さ: 2000 文字以下（product_requests.product_url と同じ上限）
--        - 形式: 先頭が「https://」+ 許可ホスト。ホストの直後は / ? # か文字列の終わりに限り、
--                「https://maps.google.com.example.com」「https://google.com/mapsx」のような
--                なりすましを通さない。ポート・ユーザー情報（user@host）付きも通さない。
--                ホスト名の大文字小文字は区別しない（~*）。
--        - 空白・制御文字を含まない（改行等の混入を防ぐ）
--        - 空文字は形式チェックで弾かれる（未入力はアプリ側で NULL にして保存する前提）
--      表示時は、地図リンクがあればそれを開き、なければ場所名で自動検索する（アプリ側）。
--   2. rsvp_deadline は列を残したまま（削除しない）既存の値を NULL にし、COMMENT で廃止を明記する。
--      リポジトリのマイグレーションでは、rsvp_deadline を参照する RLS・トリガ・関数・ビューはない
--      （列を追加した 20260331000004 のみ）。event_attendances の INSERT / UPDATE ポリシー
--      （最新は 20260501000002）にも締切の条件はなく、締切で回答を拒否していたのは
--      アプリの出欠回答画面だけ。よって DB 側で外す制御はない。
--      ※ この判断はリポジトリの定義を前提にしている。本番の定義（pg_policies・pg_trigger・
--        pg_proc・ビュー）に rsvp_deadline の参照がないことは別途確認すること。
--      「rsvp_deadline IS NULL」の CHECK 制約は入れない。本ファイルの適用からアプリの push までの間は
--      旧アプリが締切を書き込めるため、CHECK を入れるとその間の予定の作成・編集が失敗する。
--      その間に入った値は新アプリでは参照されないが、気になる場合は push 後に下の UPDATE だけを
--      再実行すればよい（冪等）。
--   3. end_at について DB 側の対応は不要。events.end_at は作成時（20260330000002）から NULL 可で、
--      CHECK 制約・end_at を参照するトリガ・関数もない（トリガは set_updated_at_events のみ）。
--      未定で保存できない原因はアプリ側（型・フォームが必ず終了時刻を組み立てる）にある。
--
-- 補足:
--   rsvp_deadline の UPDATE は set_updated_at_events トリガにより該当行の updated_at を更新する
--   （本番で対象は 1 件）。updated_at は画面に表示していないため影響はない。
--   列の追加のみで権限境界は変わらないため、RLS ポリシーの追加・変更はない
--   （events の既存ポリシーがそのまま新しい列にも適用される）。
--
-- 適用手順（本番）: Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等）。
--   アプリ側（地図リンクの入力・表示、出欠締切の削除、終了時間「未定」）の push より先に適用すること。
-- =====================================================================================

BEGIN;

-- ----------------------------------------------------------
-- 1) 地図リンク列の追加
-- ----------------------------------------------------------
ALTER TABLE events ADD COLUMN IF NOT EXISTS location_map_url TEXT;
ALTER TABLE events ADD COLUMN IF NOT EXISTS meeting_place_map_url TEXT;

-- CHECK 制約（冪等: 既存なら張り直す）
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_location_map_url_format;
ALTER TABLE events
  ADD CONSTRAINT events_location_map_url_format
  CHECK (
    location_map_url IS NULL
    OR (
      char_length(location_map_url) <= 2000
      AND location_map_url !~ '[[:space:][:cntrl:]]'
      AND location_map_url ~* '^https://(maps\.app\.goo\.gl/|goo\.gl/maps([/?#]|$)|(www\.)?google\.(com|co\.jp)/maps([/?#]|$)|maps\.google\.(com|co\.jp)([/?#]|$))'
    )
  );

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_meeting_place_map_url_format;
ALTER TABLE events
  ADD CONSTRAINT events_meeting_place_map_url_format
  CHECK (
    meeting_place_map_url IS NULL
    OR (
      char_length(meeting_place_map_url) <= 2000
      AND meeting_place_map_url !~ '[[:space:][:cntrl:]]'
      AND meeting_place_map_url ~* '^https://(maps\.app\.goo\.gl/|goo\.gl/maps([/?#]|$)|(www\.)?google\.(com|co\.jp)/maps([/?#]|$)|maps\.google\.(com|co\.jp)([/?#]|$))'
    )
  );

COMMENT ON COLUMN events.location_map_url IS
  '場所の地図リンク（任意）。https の Google マップの URL のみ（maps.app.goo.gl / goo.gl/maps / google.com/maps / google.co.jp/maps / maps.google.com / maps.google.co.jp）。最大2000文字。NULL のときは場所名で地図を自動検索する';
COMMENT ON COLUMN events.meeting_place_map_url IS
  '集合場所の地図リンク（任意）。形式は location_map_url と同じ。NULL のときは集合場所名で地図を自動検索する';

-- ----------------------------------------------------------
-- 2) 出欠締切の廃止（列は残し、既存の値を NULL にする）
-- ----------------------------------------------------------
UPDATE events
SET rsvp_deadline = NULL
WHERE rsvp_deadline IS NOT NULL;

COMMENT ON COLUMN events.rsvp_deadline IS
  '廃止（未使用）。出欠締切は 2026-09-28 に機能ごと廃止した。アプリは読み書きしない。既存の値は 20260928000005 で NULL にした';

-- ----------------------------------------------------------
-- 3) end_at（終了時間「未定」）: DB 側の対応は不要（冒頭の方針 3 を参照）
-- ----------------------------------------------------------
COMMENT ON COLUMN events.end_at IS
  '終了日時。NULL = 終了時間「未定」（終日・練習なしは start_at と同じ 00:00 JST を入れる）';

COMMIT;
