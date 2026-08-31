-- scorebooks Storage ポリシーを修正
-- 1. アップロードポリシー: director/coach に制限 + パス1階層目の teamId でテナント分離
-- 2. 読み取りポリシー: is_active = TRUE を追加（退団済みメンバーのアクセスを遮断）

-- ----------------------------------------------------------
-- upload ポリシー（director/coach に制限 + パス1階層目の teamId によるテナント分離）
-- 旧ポリシー（全メンバーアップロード可）を削除し、再作成
--
-- ※ このポリシーの最新定義は 20260901000002_fix_scorebooks_insert_admin.sql
--    （is_admin を追加）。本ファイルを単独で再適用しないこと
--    （適用すると is_admin が落ちた古い定義に巻き戻る）。
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "scorebooks: team members can upload" ON storage.objects;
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
              AND team_members.permission_group IN ('director', 'coach')
        )
    );

-- ----------------------------------------------------------
-- read ポリシー: is_active = TRUE を追加（退団済みメンバーがスコアブック画像を閲覧できないよう強化）
-- 旧ポリシーはテナント分離済みだが is_active がなかったため再作成
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "scorebooks: team members can read" ON storage.objects;

CREATE POLICY "scorebooks: team members can read"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'scorebooks'
        AND EXISTS (
            SELECT 1 FROM public.team_members
            WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
              AND team_members.user_id = auth.uid()
              AND team_members.is_active = TRUE
        )
    );
