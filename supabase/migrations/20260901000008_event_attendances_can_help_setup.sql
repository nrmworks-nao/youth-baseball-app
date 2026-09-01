-- event_attendances に準備手伝いフラグを追加
-- 練習試合・公式戦で保護者が「準備・積込みを手伝えるか」を出欠回答と一緒に記録する。
-- 既存データはデフォルト false のまま影響なし。
-- RLS は既存の event_attendances の行レベルポリシー（本人 or 保護者 or 管理系ロール）で
-- カラム追加後もそのまま適用されるため、ポリシー変更は不要。

ALTER TABLE event_attendances ADD COLUMN IF NOT EXISTS can_help_setup BOOLEAN DEFAULT false;
