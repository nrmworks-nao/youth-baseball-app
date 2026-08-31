-- scorebooks の INSERT ポリシーに is_admin を追加（スコアブック画像アップロード 400 エラーの修正）
--
-- 背景:
--   UI 側のスコアブック管理権限 canManageScorebook()（src/hooks/usePermission.ts）は
--   hasPermission(["director", "coach"]) で判定しており、hasPermission は
--   is_admin = TRUE のユーザーを常に許可する（サイト管理者は permission_group と独立）。
--   一方 20260502000001 で作成した INSERT ポリシーは
--   permission_group IN ('director', 'coach') のみを許可し is_admin を含んでいなかった。
--   そのため「permission_group = 'parent' かつ is_admin = TRUE」のユーザーは
--   UI 上はアップロードボタンを操作できるのに、Storage への POST が
--   42501（storage API では 400）で失敗していた（本番で発生を確認）。
--
-- 方針:
--   INSERT ポリシーの主体条件のみを UI の canManageScorebook と一致させる。
--     (permission_group IN ('director', 'coach') OR is_admin = TRUE)
--   is_admin 枝も既存の枝と同じ EXISTS 内に置き、パス1階層目の teamId に
--   在籍中（is_active = TRUE）であることを引き続き要求する（テナント分離を維持）。
--   bucket_id・パス1階層目の teamId 一致・user_id・is_active の各条件は 20260502000001 のまま。
--
-- 備考:
--   - SELECT ポリシー「scorebooks: team members can read」は在籍中の全メンバーを許可済みで、
--     INSERT ... RETURNING の返却行も通過するため変更不要（team-assets の 400 とは原因が異なる）。
--   - DELETE ポリシー（20260810000003）と game_scorebook_images の INSERT ポリシーは
--     いずれも既に is_admin を含むため変更不要。
--   - アップロードは upsert を使わないため UPDATE ポリシーは不要。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

-- ----------------------------------------------------------
-- upload ポリシー（director / coach / is_admin + パス1階層目の teamId によるテナント分離）
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "scorebooks: director or coach can upload" ON storage.objects;

CREATE POLICY "scorebooks: director or coach can upload"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'scorebooks'
        AND EXISTS (
            SELECT 1 FROM public.team_members
            WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
              AND team_members.user_id = auth.uid()
              AND team_members.is_active = TRUE
              AND (
                team_members.permission_group IN ('director', 'coach')
                OR team_members.is_admin = TRUE
              )
        )
    );
