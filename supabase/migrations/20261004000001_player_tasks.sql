-- =====================================================================================
-- 選手ごとの課題（player_tasks / player_task_comments）の追加（2026-10-04）
--
-- 目的:
--   監督・コーチが選手ごとに課題を登録し、途中経過のコメントを追加し、達成したらクリアにできるようにする。
--   クリア済みの課題とそのコメントも閲覧できる。既存の team_challenges（チーム全体の目標）・
--   player_goals（キッズ向けの個人目標）とは別の機能のため、別テーブルとする。
--
-- 権限（RLS）:
--   - 登録・コメント追加・クリア: 対象チームに在籍中（is_active = true）の director / coach のみ。
--     チーム管理者（is_admin）だけでは不可（permission_group のみで判定。usePermission.canManagePlayerTasks と一致）。
--     コメントは未クリアの課題にのみ追加できる。クリアは登録者本人でなくてもよい。
--   - 閲覧: 在籍中の director / coach、およびその選手に user_children で紐づく、同じチームに在籍中の保護者。
--   - 削除・本文の編集: 不可（DELETE ポリシーなし。UPDATE はクリア専用で、トリガで他の列の変更を拒否する）。
--   - 登録日時（created_at）・クリア日時（cleared_at）はトリガで DB の now() に固定する（クライアント指定は無視）。
--
-- created_by / cleared_by の外部キー方針:
--   アプリには users 行を削除する経路がない（退会は team_members.is_active = false・left_at の論理削除、
--   承認拒否は team_members 行の削除のみ。アカウント削除機能は未実装）。そのため既存テーブル
--   （events.created_by・albums.created_by など）と同じく NOT NULL REFERENCES users(id)（ON DELETE NO ACTION）とし、
--   CASCADE は付けない（ユーザーの削除で課題・コメントの記録が消えないようにする）。
--   表示側は登録者が取得できない場合「退会したメンバー」と表示する。
--
-- 適用手順（本番）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   ただし 20261004000002（課題の編集・削除とサイト管理者の権限）の適用後は再実行しないこと
--   （ポリシーとトリガ関数 player_tasks_guard_update・登録時のトリガが旧版に戻り、編集・サイト管理者の権限が失われる）。
--   アプリは本テーブルを参照するが、未適用でも選手ダッシュボードは課題セクションだけがエラー表示になり、
--   他の表示は壊れない。適用後に information_schema / pg_policies でテーブル・ポリシーを確認すること。
-- =====================================================================================

-- ============================================================
-- 1. テーブル
-- ============================================================
CREATE TABLE IF NOT EXISTS player_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 1000),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cleared_by UUID REFERENCES users(id),
  cleared_at TIMESTAMPTZ,
  CHECK ((cleared_at IS NULL) = (cleared_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_player_tasks_player ON player_tasks (player_id, cleared_at, created_at DESC);

COMMENT ON TABLE player_tasks IS
  '選手ごとの課題。監督・コーチが登録し、クリア（cleared_at / cleared_by）にできる。削除・本文の編集は不可';

CREATE TABLE IF NOT EXISTS player_task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES player_tasks(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 1000),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_player_task_comments_task ON player_task_comments (task_id, created_at);

COMMENT ON TABLE player_task_comments IS
  '選手の課題への途中経過コメント。監督・コーチが未クリアの課題にのみ追加できる。編集・削除は不可';

-- ============================================================
-- 2. RLS: player_tasks
-- ============================================================
ALTER TABLE player_tasks ENABLE ROW LEVEL SECURITY;

-- 閲覧: 在籍中の監督・コーチ、またはこの選手に紐づく在籍中の保護者
DROP POLICY IF EXISTS "player_tasks_select" ON player_tasks;
CREATE POLICY "player_tasks_select" ON player_tasks
  FOR SELECT
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'coach')
    )
    OR (
      player_id IN (
        SELECT player_id FROM user_children
        WHERE user_id = auth.uid()
          AND team_id = player_tasks.team_id
      )
      AND team_id IN (
        SELECT team_id FROM team_members
        WHERE user_id = auth.uid()
          AND is_active = true
      )
    )
  );

-- 登録: 在籍中の監督・コーチが、自分を登録者として、同じチームの選手に未クリアの状態で登録する
DROP POLICY IF EXISTS "player_tasks_insert" ON player_tasks;
CREATE POLICY "player_tasks_insert" ON player_tasks
  FOR INSERT
  WITH CHECK (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'coach')
    )
    AND player_id IN (
      SELECT id FROM players WHERE team_id = player_tasks.team_id
    )
    AND cleared_at IS NULL
    AND cleared_by IS NULL
  );

-- 更新（クリア専用）: 在籍中の監督・コーチが未クリアの課題を、自分をクリア者としてクリアにする。
-- クリア以外の列の変更はトリガ（player_tasks_guard_update）で拒否する。
DROP POLICY IF EXISTS "player_tasks_update_clear" ON player_tasks;
CREATE POLICY "player_tasks_update_clear" ON player_tasks
  FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'coach')
    )
    AND cleared_at IS NULL
  )
  WITH CHECK (
    cleared_by = auth.uid()
    AND cleared_at IS NOT NULL
  );

-- DELETE ポリシーは作らない（削除不可）

-- ============================================================
-- 3. RLS: player_task_comments
-- ============================================================
ALTER TABLE player_task_comments ENABLE ROW LEVEL SECURITY;

-- 閲覧: 親の課題が見える人（player_tasks の RLS に委ねる）
DROP POLICY IF EXISTS "player_task_comments_select" ON player_task_comments;
CREATE POLICY "player_task_comments_select" ON player_task_comments
  FOR SELECT
  USING (
    task_id IN (SELECT id FROM player_tasks)
  );

-- 追加: 在籍中の監督・コーチが、自分を投稿者として、同じチームの未クリアの課題に追加する
DROP POLICY IF EXISTS "player_task_comments_insert" ON player_task_comments;
CREATE POLICY "player_task_comments_insert" ON player_task_comments
  FOR INSERT
  WITH CHECK (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group IN ('director', 'coach')
    )
    AND task_id IN (
      SELECT id FROM player_tasks
      WHERE team_id = player_task_comments.team_id
        AND cleared_at IS NULL
    )
  );

-- UPDATE / DELETE ポリシーは作らない（編集・削除不可）

-- ============================================================
-- 4. トリガ: player_tasks の UPDATE はクリアのみ
-- ============================================================
-- RLS をバイパスする service_role を含め、課題の本文・選手・チーム・登録者・登録日時の変更と、
-- クリア済みの課題の再更新（クリアの取り消し・クリア者の付け替え）を拒否する。
-- cleared_at はクライアントの時刻を信用せず、DB の now() で上書きする。
CREATE OR REPLACE FUNCTION public.player_tasks_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.content IS DISTINCT FROM OLD.content
     OR NEW.player_id IS DISTINCT FROM OLD.player_id
     OR NEW.team_id IS DISTINCT FROM OLD.team_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'player_tasks: クリア以外の変更はできません'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'player_tasks: クリア済みの課題は変更できません'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.cleared_at IS NOT NULL THEN
    NEW.cleared_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_tasks_guard_update ON player_tasks;
CREATE TRIGGER player_tasks_guard_update
  BEFORE UPDATE ON player_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.player_tasks_guard_update();

-- ============================================================
-- 5. トリガ: 登録日時は DB の now() に固定する
-- ============================================================
-- created_at はクライアントの指定を信用せず、INSERT 時に常に DB の now() で上書きする
-- （課題・コメントの「いつ」の表示を偽装できないようにする）。両テーブル共通の関数。
CREATE OR REPLACE FUNCTION public.player_tasks_set_created_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_tasks_set_created_at ON player_tasks;
CREATE TRIGGER player_tasks_set_created_at
  BEFORE INSERT ON player_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.player_tasks_set_created_at();

DROP TRIGGER IF EXISTS player_task_comments_set_created_at ON player_task_comments;
CREATE TRIGGER player_task_comments_set_created_at
  BEFORE INSERT ON player_task_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.player_tasks_set_created_at();
