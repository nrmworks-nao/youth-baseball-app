-- scorebooks Storage のアップロードポリシーを director/coach に制限
-- （DBのgame_scorebook_images RLS、UIの canManageScorebook と整合させる）
DROP POLICY IF EXISTS "scorebooks: team members can upload" ON storage.objects;

CREATE POLICY "scorebooks: director or coach can upload"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'scorebooks'
        AND (
            SELECT COUNT(*) FROM public.team_members
            WHERE user_id = auth.uid()
            AND is_active = TRUE
            AND permission_group IN ('director', 'coach')
        ) > 0
    );
