import { supabase } from "@/lib/supabase/client";
import { hasErrorCode } from "@/lib/utils/measurement-errors";
import {
  countOpenTasksByPlayer,
  type PlayerTaskCountRow,
} from "@/lib/utils/player-task-status";
import type {
  PermissionGroup,
  PlayerTask,
  PlayerTaskComment,
  UserSummary,
} from "@/types";

/**
 * 選手の課題（player_tasks / player_task_comments）のクエリ。
 *
 * 権限は RLS（20261004000001_player_tasks.sql・20261004000002_player_tasks_edit_delete_admin.sql）で制限される:
 * - 登録・コメント追加・クリア: 在籍中の監督・コーチ・サイト管理者（チーム管理者 is_admin だけでは不可）
 * - 本文の編集（未クリアのみ）・削除（クリア済みも可）: 上の条件を満たす登録者本人のみ
 * - 閲覧: 在籍中の監督・コーチ・サイト管理者と、その選手に紐づく在籍中の保護者
 */

/** 課題・コメントの最大文字数（DB の CHECK 制約と同じ値。UI の入力上限とカウンタにも使う） */
export const PLAYER_TASK_MAX_LENGTH = 1000;

/** 登録者・クリア者を取得できなかったときの表示名 */
export const PLAYER_TASK_UNKNOWN_USER_LABEL = "退会したメンバー";

/** 役割ラベルの引き当てに使う役割の一覧（型ガード用） */
const PERMISSION_GROUP_VALUES: ReadonlySet<string> = new Set<PermissionGroup>([
  "director",
  "president",
  "vice_president",
  "captain",
  "coach",
  "treasurer",
  "publicity",
  "parent",
]);

function isPermissionGroup(value: unknown): value is PermissionGroup {
  return typeof value === "string" && PERMISSION_GROUP_VALUES.has(value);
}

/**
 * 登録者・クリア者の埋め込み。
 * player_tasks は created_by / cleared_by の 2 本の FK が users を指すため、
 * 制約名を指定して曖昧さ（PGRST201）を避ける。
 */
const USER_SUMMARY_COLUMNS = "id, display_name, avatar_url";
const TASK_COLUMNS =
  "id, team_id, player_id, content, created_by, created_at, updated_at, cleared_by, cleared_at";
const TASK_USERS_SELECT =
  `creator:users!player_tasks_created_by_fkey(${USER_SUMMARY_COLUMNS}), ` +
  `clearer:users!player_tasks_cleared_by_fkey(${USER_SUMMARY_COLUMNS})`;
const COMMENT_COLUMNS = "id, team_id, task_id, content, created_by, created_at";
const COMMENT_SELECT =
  `${COMMENT_COLUMNS}, creator:users!player_task_comments_created_by_fkey(${USER_SUMMARY_COLUMNS})`;

type TaskRow = Omit<PlayerTask, "creator_role" | "clearer_role" | "comments" | "comment_count"> & {
  creator: UserSummary | null;
  clearer: UserSummary | null;
};

type CommentRow = Omit<PlayerTaskComment, "creator_role"> & {
  creator: UserSummary | null;
};

type TaskRowWithComments = TaskRow & { comments: CommentRow[] | null };

type TaskRowWithCommentCount = TaskRow & {
  comment_counts: { count: number }[] | null;
};

/** ログイン中のユーザー ID（未ログインはエラー） */
async function requireUserId(): Promise<string> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("ログインが必要です");
  return user.id;
}

/**
 * チームの在籍中メンバーの役割を user_id で引き当てる表を作る。
 * 退団済み・見つからない人は表に入れない（表示では役割を出さない）。
 */
async function getActiveRoleMap(
  teamId: string,
  userIds: string[]
): Promise<Map<string, PermissionGroup>> {
  const map = new Map<string, PermissionGroup>();
  const ids = Array.from(new Set(userIds));
  if (ids.length === 0) return map;
  const { data, error } = await supabase
    .from("team_members")
    .select("user_id, permission_group")
    .eq("team_id", teamId)
    .eq("is_active", true)
    .in("user_id", ids);
  if (error) throw error;
  for (const row of (data ?? []) as { user_id: string; permission_group: unknown }[]) {
    if (isPermissionGroup(row.permission_group)) {
      map.set(row.user_id, row.permission_group);
    }
  }
  return map;
}

function toTask(row: TaskRow, roles: Map<string, PermissionGroup>): PlayerTask {
  return {
    id: row.id,
    team_id: row.team_id,
    player_id: row.player_id,
    content: row.content,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at ?? null,
    cleared_by: row.cleared_by,
    cleared_at: row.cleared_at,
    creator: row.creator ?? null,
    creator_role: roles.get(row.created_by) ?? null,
    clearer: row.clearer ?? null,
    clearer_role: row.cleared_by ? roles.get(row.cleared_by) ?? null : null,
  };
}

function toComment(row: CommentRow, roles: Map<string, PermissionGroup>): PlayerTaskComment {
  return {
    id: row.id,
    team_id: row.team_id,
    task_id: row.task_id,
    content: row.content,
    created_by: row.created_by,
    created_at: row.created_at,
    creator: row.creator ?? null,
    creator_role: roles.get(row.created_by) ?? null,
  };
}

/**
 * 選手の課題をすべて取得する（課題画面用）。
 * 課題は登録日時の新しい順、コメントは古い順。登録者・クリア者・コメント投稿者の名前と役割を付ける。
 */
export async function getPlayerTasks(playerId: string): Promise<PlayerTask[]> {
  const { data, error } = await supabase
    .from("player_tasks")
    .select(`${TASK_COLUMNS}, ${TASK_USERS_SELECT}, comments:player_task_comments(${COMMENT_SELECT})`)
    .eq("player_id", playerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as unknown as TaskRowWithComments[];
  if (rows.length === 0) return [];

  const userIds: string[] = [];
  for (const row of rows) {
    userIds.push(row.created_by);
    if (row.cleared_by) userIds.push(row.cleared_by);
    for (const c of row.comments ?? []) userIds.push(c.created_by);
  }
  const roles = await getActiveRoleMap(rows[0].team_id, userIds);

  return rows.map((row) => ({
    ...toTask(row, roles),
    comments: [...(row.comments ?? [])]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => toComment(c, roles)),
  }));
}

/**
 * 選手の未クリアの課題を取得する（選手ダッシュボードの「取り組み中の課題」用）。
 * 登録日時の新しい順。コメントは件数のみ。
 * 取り組み中の条件は isOpenPlayerTask（cleared_at IS NULL）と同じ。
 */
export async function getOpenPlayerTasks(playerId: string): Promise<PlayerTask[]> {
  const { data, error } = await supabase
    .from("player_tasks")
    .select(`${TASK_COLUMNS}, ${TASK_USERS_SELECT}, comment_counts:player_task_comments(count)`)
    .eq("player_id", playerId)
    .is("cleared_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as unknown as TaskRowWithCommentCount[];
  if (rows.length === 0) return [];

  const roles = await getActiveRoleMap(
    rows[0].team_id,
    rows.map((row) => row.created_by)
  );
  return rows.map((row) => ({
    ...toTask(row, roles),
    comment_count: row.comment_counts?.[0]?.count ?? 0,
  }));
}

/** getOpenTaskCountsByTeam の 1 回あたりの取得件数（PostgREST の既定の上限 1000 行に合わせる） */
const OPEN_TASK_COUNT_PAGE_SIZE = 1000;

/**
 * チームの選手ごとの取り組み中（未クリア）の課題の件数を取得する（メンバー画面の選手カード用）。
 * 選手ごとに問い合わせず、チーム分を 1 回のクエリでまとめて取得して数える
 * （1000 件を超える場合のみ続きをページングで取得する）。
 * 取り組み中の条件は isOpenPlayerTask（cleared_at IS NULL）と同じ。
 *
 * RLS（player_tasks_select）で全選手分を読めるのは在籍中の監督・コーチ・サイト管理者だけ。
 * それ以外の人が呼ぶと自分の子供の分しか返らず件数が誤って 0 に見えるため、
 * 呼び出し側で canManagePlayerTasksRole が true の人に限って呼ぶこと。
 */
export async function getOpenTaskCountsByTeam(teamId: string): Promise<Map<string, number>> {
  const rows: PlayerTaskCountRow[] = [];
  for (let from = 0; ; from += OPEN_TASK_COUNT_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("player_tasks")
      .select("player_id, cleared_at")
      .eq("team_id", teamId)
      .is("cleared_at", null)
      .order("id", { ascending: true })
      .range(from, from + OPEN_TASK_COUNT_PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as PlayerTaskCountRow[];
    rows.push(...page);
    if (page.length < OPEN_TASK_COUNT_PAGE_SIZE) break;
  }
  return countOpenTasksByPlayer(rows);
}

/** 課題を登録する（登録者はログイン中のユーザー） */
export async function createPlayerTask(input: {
  team_id: string;
  player_id: string;
  content: string;
}): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase.from("player_tasks").insert({
    team_id: input.team_id,
    player_id: input.player_id,
    content: input.content.trim(),
    created_by: userId,
  });
  if (error) throw error;
}

/** 0 行更新・0 行削除になった操作の種類 */
export type PlayerTaskNotUpdatedAction = "clear" | "edit" | "delete";

const NOT_UPDATED_MESSAGES: Record<PlayerTaskNotUpdatedAction, string> = {
  clear: "課題をクリアにできませんでした",
  edit: "課題を編集できませんでした",
  delete: "課題を削除できませんでした",
};

/**
 * 課題がすでにクリア済み・削除済み・見えない・権限がないため、更新・削除が 0 行になったときのエラー
 */
export class PlayerTaskNotUpdatedError extends Error {
  readonly action: PlayerTaskNotUpdatedAction;

  constructor(action: PlayerTaskNotUpdatedAction) {
    super(NOT_UPDATED_MESSAGES[action]);
    this.name = "PlayerTaskNotUpdatedError";
    this.action = action;
  }
}

/**
 * 課題をクリアにする（クリア者はログイン中のユーザー。cleared_at は DB のトリガで now() に上書きされる）。
 * 既にクリア済み・権限なしで 0 行更新になった場合は PlayerTaskNotUpdatedError を投げる。
 */
export async function clearPlayerTask(taskId: string): Promise<void> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from("player_tasks")
    .update({ cleared_by: userId, cleared_at: new Date().toISOString() })
    .eq("id", taskId)
    .is("cleared_at", null)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new PlayerTaskNotUpdatedError("clear");
}

/**
 * 課題の本文を編集する（登録者本人・未クリアの課題のみ RLS とトリガで許可。updated_at は DB のトリガで now() になる）。
 * クリア済み・削除済み・権限なしで 0 行更新になった場合は PlayerTaskNotUpdatedError を投げる。
 */
export async function updatePlayerTask(taskId: string, content: string): Promise<void> {
  const { data, error } = await supabase
    .from("player_tasks")
    .update({ content: content.trim() })
    .eq("id", taskId)
    .is("cleared_at", null)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new PlayerTaskNotUpdatedError("edit");
}

/**
 * 課題を削除する（登録者本人のみ RLS で許可。クリア済みも可。コメントは ON DELETE CASCADE で一緒に削除される）。
 * 削除済み・権限なしで 0 行削除になった場合は PlayerTaskNotUpdatedError を投げる。
 */
export async function deletePlayerTask(taskId: string): Promise<void> {
  const { data, error } = await supabase
    .from("player_tasks")
    .delete()
    .eq("id", taskId)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new PlayerTaskNotUpdatedError("delete");
}

/** 課題にコメントを追加する（投稿者はログイン中のユーザー。未クリアの課題のみ RLS で許可） */
export async function addPlayerTaskComment(input: {
  team_id: string;
  task_id: string;
  content: string;
}): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase.from("player_task_comments").insert({
    team_id: input.team_id,
    task_id: input.task_id,
    content: input.content.trim(),
    created_by: userId,
  });
  if (error) throw error;
}

/** 選手の課題に対するログイン中のユーザーの権限 */
export interface PlayerTaskAccess {
  /** 選手のチームでの役割（在籍中でなければ null） */
  permissionGroup: PermissionGroup | null;
  isAdmin: boolean;
  /** この選手に user_children で紐づく、在籍中の保護者か */
  isGuardian: boolean;
}

/**
 * 選手のチームでのログイン中ユーザーの役割と、保護者としての紐づけを取得する。
 * 判定条件は RLS の player_tasks_select と同じ（在籍中 = is_active）。
 */
export async function getMyPlayerTaskAccess(
  userId: string,
  playerId: string,
  teamId: string
): Promise<PlayerTaskAccess> {
  const [memberRes, childRes] = await Promise.all([
    supabase
      .from("team_members")
      .select("permission_group, is_admin")
      .eq("user_id", userId)
      .eq("team_id", teamId)
      .eq("is_active", true)
      .maybeSingle(),
    supabase
      .from("user_children")
      .select("id")
      .eq("user_id", userId)
      .eq("player_id", playerId)
      .eq("team_id", teamId)
      .limit(1),
  ]);
  if (memberRes.error) throw memberRes.error;
  if (childRes.error) throw childRes.error;

  const member = memberRes.data as { permission_group: unknown; is_admin: boolean | null } | null;
  if (!member) return { permissionGroup: null, isAdmin: false, isGuardian: false };
  return {
    permissionGroup: isPermissionGroup(member.permission_group) ? member.permission_group : null,
    isAdmin: member.is_admin === true,
    isGuardian: (childRes.data ?? []).length > 0,
  };
}

/** 課題の操作の失敗をユーザー向けのメッセージにする */
export function toPlayerTaskErrorMessage(
  err: unknown,
  action: "create" | "comment" | "clear" | "edit" | "delete"
): string {
  if (err instanceof PlayerTaskNotUpdatedError) {
    if (err.action === "edit") {
      return "この課題はクリア済みか削除されたため、編集できませんでした。画面を読み込み直してください。";
    }
    if (err.action === "delete") {
      return "この課題はすでに削除されたか、削除する権限がありません。画面を読み込み直してください。";
    }
    return "この課題はすでにクリア済みか、クリアにする権限がありません。画面を読み込み直してください。";
  }
  // RLS 違反（権限なし・クリア済みの課題へのコメント）、トリガでの拒否（登録者本人以外による本文の編集）
  if (hasErrorCode(err, "42501")) {
    if (action === "comment") {
      return "コメントを追加できませんでした。この課題はすでにクリア済みか、追加する権限がありません。";
    }
    if (action === "edit") {
      return "この課題を編集する権限がありません。課題を編集できるのは登録した本人だけです。";
    }
    return "この操作を行う権限がありません。";
  }
  // CHECK 制約違反・トリガでの拒否（check_violation）
  if (hasErrorCode(err, "23514")) {
    // クリア・削除では入力がないため、文字数ではなく状態の変化（別の人が先にクリアした等）として案内する
    if (action === "clear") {
      return "この課題はクリアにできませんでした。画面を読み込み直してください。";
    }
    if (action === "delete") {
      return "この課題は削除できませんでした。画面を読み込み直してください。";
    }
    // 登録・コメント・編集: 空文字・文字数超過
    return `1〜${PLAYER_TASK_MAX_LENGTH}文字で入力してください。`;
  }
  if (action === "create") return "課題の登録に失敗しました。時間をおいて再度お試しください。";
  if (action === "comment") return "コメントの追加に失敗しました。時間をおいて再度お試しください。";
  if (action === "edit") return "課題の編集に失敗しました。時間をおいて再度お試しください。";
  if (action === "delete") return "課題の削除に失敗しました。時間をおいて再度お試しください。";
  return "クリアにできませんでした。時間をおいて再度お試しください。";
}
