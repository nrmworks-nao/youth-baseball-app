-- scorebooks Storage ポリシーを修正
-- 1. アップロードポリシー: director/coach に制限 + team_id_from_path でテナント分離
-- 2. 読み取りポリシー: is_active = TRUE を追加（退団済みメンバーのアクセスを遮断）

-- ----------------------------------------------------------
-- upload ポリシー（director/coach に制限 + team_id_from_path によるテナント分離）
-- 旧ポリシー（全メンバーアップロード可）を削除し、再作成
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
            WHERE team_members.team_id = storage.team_id_from_path(name)
              AND team_members.user_id = auth.uid()
              AND team_members.is_active = TRUE
              AND team_members.permission_group IN ('director', 'coach')
        )
    );

-- ----------------------------------------------------------
-- read ポリシー: is_active = TRUE を追加（退団済みメンバーがスコアブック画像を閲覧できないよう強化）
-- 旧ポリシーは team_id_from_path を使用しているが is_active がなかったため再作成
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "scorebooks: team members can read" ON storage.objects;

CREATE POLICY "scorebooks: team members can read"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'scorebooks'
        AND EXISTS (
            SELECT 1 FROM public.team_members
            WHERE team_members.team_id = storage.team_id_from_path(name)
              AND team_members.user_id = auth.uid()
              AND team_members.is_active = TRUE
        )
    );
