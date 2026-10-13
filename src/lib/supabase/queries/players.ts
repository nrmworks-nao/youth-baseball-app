import { supabase } from "@/lib/supabase/client";
import { callApi } from "@/lib/supabase/api-client";
import { getMyChildLinksInTeam, invalidateMyChildren } from "@/lib/supabase/my-data";
import type {
  Player,
  PlayerMeasurement,
  PlayerStatsWithGame,
  PlayerFitnessRecord,
  FitnessRecordValues,
  ParentPlayerRelation,
  RankingFitnessRecord,
  RankingGameStats,
} from "@/types";
import {
  FITNESS_DUPLICATE_DATE_MESSAGE,
  RECORD_NOT_CHANGED_MESSAGE,
  hasErrorCode,
} from "@/lib/utils/measurement-errors";
import { byGameDateTimeDesc, compareStringDesc } from "@/lib/utils/game-order";

/** アクティブな選手一覧取得 */
export async function getPlayers(teamId: string) {
  const { data, error } = await supabase
    .from("players")
    .select("*")
    .eq("team_id", teamId)
    .eq("is_active", true)
    .order("number", { ascending: true });
  if (error) throw error;
  return data as Player[];
}

/** 選手に紐づく保護者情報 */
export type PlayerGuardian = {
  id: string;
  user_id: string;
  relationship: string | null;
  users: { display_name: string | null } | null;
};

/** 保護者紐づけ付きの選手 */
export type PlayerWithGuardians = Player & {
  user_children: PlayerGuardian[];
};

/**
 * 選手一覧を保護者紐づけ付きで取得する（メンバー管理画面の選手一覧用）
 *
 * 保護者が未紐づけの選手も含む（管理者が登録した直後は紐づけなしで存在しうる）。
 * 在籍・退団を問わず取得する（is_active でフィルタしない）。退団済み選手も
 * user_children の紐づけ（＝写真等へのアクセス権）が残り続けるため、一覧表示側
 * （メンバー管理画面）で is_active により在籍/退団を振り分けて表示する。
 */
export async function getPlayersWithGuardians(teamId: string) {
  const { data, error } = await supabase
    .from("players")
    .select(
      "*, user_children(id, user_id, relationship, users:user_id(display_name))"
    )
    .eq("team_id", teamId)
    .order("number", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });
  if (error) throw error;
  return data as unknown as PlayerWithGuardians[];
}

/** 選手詳細取得 */
export async function getPlayer(playerId: string) {
  const { data, error } = await supabase
    .from("players")
    .select("*")
    .eq("id", playerId)
    .single();
  if (error) throw error;
  return data as Player;
}

/**
 * 選手の所属チーム ID を取得する（見えない選手・存在しない選手は null）。
 * 測定画面で「現在のチームの選手か」を確かめ、他チームの選手に記録ボタンを出さないために使う。
 */
export async function getPlayerTeamId(playerId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("players")
    .select("team_id")
    .eq("id", playerId)
    .maybeSingle();
  if (error) throw error;
  return data?.team_id ?? null;
}

/** 同じ日時の試合の成績は登録日時の新しい順に並べる */
const comparePlayerStatsByGameDateTimeDesc = byGameDateTimeDesc<PlayerStatsWithGame>(
  (s) => s.games,
  (a, b) => compareStringDesc(a.created_at, b.created_at)
);

/**
 * 選手の全試合成績取得
 * 並び順: 紐づく試合の試合日の降順 → 同日内は開始時間の降順（開始時間なしは同日の末尾）→ 登録日時の降順。
 * 埋め込み（games）の列での order は親行（player_game_stats）を並べないため、取得後に並べ替える
 * （件数の上限は掛けていないので、並べ替え前に行が切られることはない）。
 */
export async function getPlayerAllStats(playerId: string): Promise<PlayerStatsWithGame[]> {
  const { data, error } = await supabase
    .from("player_game_stats")
    .select("*, games!game_id(game_date, start_time, opponent_name, game_type)")
    .eq("player_id", playerId);
  if (error) throw error;
  return [...(data as PlayerStatsWithGame[])].sort(comparePlayerStatsByGameDateTimeDesc);
}

/** 身体測定一覧取得 */
export async function getPlayerMeasurements(playerId: string) {
  const { data, error } = await supabase
    .from("player_measurements")
    .select("*")
    .eq("player_id", playerId)
    // 同じ測定日の行の順番も決まるよう、登録日時 → id の順に並べる（compareRecordsChronologically と同じ）
    .order("measured_at", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw error;
  return data as PlayerMeasurement[];
}

/** 身体測定登録 */
export async function createPlayerMeasurement(data: {
  team_id: string;
  player_id: string;
  measured_at: string;
  height_cm?: number;
  weight_kg?: number;
  notes?: string;
  recorded_by: string;
}) {
  const { data: measurement, error } = await supabase
    .from("player_measurements")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return measurement as PlayerMeasurement;
}

/** 身体測定の修正（空にした項目は null を渡す） */
export async function updatePlayerMeasurement(
  id: string,
  data: {
    measured_at: string;
    height_cm: number | null;
    weight_kg: number | null;
  }
) {
  const { data: rows, error } = await supabase
    .from("player_measurements")
    .update(data)
    .eq("id", id)
    .select();
  if (error) throw error;
  if (!rows || rows.length === 0) throw new Error(RECORD_NOT_CHANGED_MESSAGE);
  return rows[0] as PlayerMeasurement;
}

/** 身体測定の削除 */
export async function deletePlayerMeasurement(id: string) {
  const { data: rows, error } = await supabase
    .from("player_measurements")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw error;
  if (!rows || rows.length === 0) throw new Error(RECORD_NOT_CHANGED_MESSAGE);
}

/** 体力測定一覧取得 */
export async function getPlayerFitnessRecords(playerId: string) {
  const { data, error } = await supabase
    .from("player_fitness_records")
    .select("*")
    .eq("player_id", playerId)
    .order("measured_at", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw error;
  return data as PlayerFitnessRecord[];
}

/** 体力測定登録 */
export async function createPlayerFitnessRecord(data: {
  team_id: string;
  player_id: string;
  measured_at: string;
  sprint_50m?: number;
  throw_distance?: number;
  softball_throw?: number;
  standing_jump?: number;
  sit_ups?: number;
  shuttle_run?: number;
  flexibility?: number;
  grip_strength?: number;
  notes?: string;
  recorded_by: string;
}) {
  const { data: record, error } = await supabase
    .from("player_fitness_records")
    .insert(data)
    .select()
    .single();
  if (error) {
    if (hasErrorCode(error, "23505")) throw new Error(FITNESS_DUPLICATE_DATE_MESSAGE);
    throw error;
  }
  return record as PlayerFitnessRecord;
}

/**
 * 体力測定の修正（空にした項目は null を渡す）。
 * 同じ選手・同じ測定日の記録が既にあると一意制約違反（23505）になる。
 */
export async function updatePlayerFitnessRecord(
  id: string,
  data: FitnessRecordValues & { measured_at: string }
) {
  const { data: rows, error } = await supabase
    .from("player_fitness_records")
    .update(data)
    .eq("id", id)
    .select();
  if (error) {
    if (hasErrorCode(error, "23505")) throw new Error(FITNESS_DUPLICATE_DATE_MESSAGE);
    throw error;
  }
  if (!rows || rows.length === 0) throw new Error(RECORD_NOT_CHANGED_MESSAGE);
  return rows[0] as PlayerFitnessRecord;
}

/** 体力測定の削除 */
export async function deletePlayerFitnessRecord(id: string) {
  const { data: rows, error } = await supabase
    .from("player_fitness_records")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw error;
  if (!rows || rows.length === 0) throw new Error(RECORD_NOT_CHANGED_MESSAGE);
}

/** 指定日のチーム体力測定記録を取得（一括入力のプリフィル用） */
export async function getTeamFitnessRecordsByDate(
  teamId: string,
  measuredAt: string
) {
  const { data, error } = await supabase
    .from("player_fitness_records")
    .select("*")
    .eq("team_id", teamId)
    .eq("measured_at", measuredAt);
  if (error) throw error;
  return data as PlayerFitnessRecord[];
}

/**
 * チーム全選手の全試合成績取得（ランキング用）
 * 期間・試合種別の絞り込みと内訳表示のため、試合日・開始時間・種別・対戦相手・大会名を結合する
 * （開始時間は内訳を試合の日時順に並べるために使う）
 */
export async function getTeamAllPlayerStats(teamId: string) {
  const { data, error } = await supabase
    .from("player_game_stats")
    .select(
      "*, players!player_id(id, name, number, grade, card_photo_url), games!game_id(game_date, start_time, game_type, opponent_name, tournament_name)"
    )
    .eq("team_id", teamId);
  if (error) throw error;
  return data as RankingGameStats[];
}

/** チーム全選手の体力測定取得（ランキング用） */
export async function getTeamFitnessRecords(teamId: string) {
  const { data, error } = await supabase
    .from("player_fitness_records")
    .select("*, players!player_id(id, name, number, grade, card_photo_url)")
    .eq("team_id", teamId)
    .order("measured_at", { ascending: false });
  if (error) throw error;
  return data as RankingFitnessRecord[];
}

/** 選手情報更新 */
export async function updatePlayer(
  playerId: string,
  data: Partial<
    Pick<
      Player,
      "name" | "name_kana" | "number" | "grade" | "position" | "throwing_hand" | "batting_hand" | "card_photo_url"
    >
  >
) {
  const { error } = await supabase
    .from("players")
    .update(data)
    .eq("id", playerId);
  if (error) throw error;
  // 自分の子供の選手情報（名前・背番号など）を共有キャッシュから捨てる
  invalidateMyChildren();
}

// 保護者-選手紐づけ（linkParentToPlayer）は削除済み。
// user_children への INSERT は service_role API（/api/teams/join、/api/users/children、
// /api/teams/players/guardians）経由でのみ行う（20260810000007 で RLS の
// クライアント直接 INSERT 枝を遮断）。

/**
 * 保護者-選手の紐づけを新規に追加する（既存の紐づけがある場合は 409 エラー）。
 *
 * クライアントから user_children へ直接書き込まず、認可・在籍チェックを行う
 * service_role API（/api/teams/players/guardians の POST）経由で行う。続柄の
 * 更新は updateGuardianRelationship（PATCH）を使う。在籍中の選手のみ対象。
 */
export async function linkPlayerGuardian(params: {
  teamId: string;
  playerId: string;
  guardianUserId: string;
  relationship: string | null;
}): Promise<void> {
  await callApi(
    "/api/teams/players/guardians",
    "POST",
    {
      teamId: params.teamId,
      playerId: params.playerId,
      guardianUserId: params.guardianUserId,
      relationship: params.relationship,
    },
    "保護者の紐づけに失敗しました"
  );
}

/**
 * 保護者-選手の紐づけの続柄のみを更新する（既存の紐づけが無い場合は404エラー）
 *
 * 続柄変更に POST を流用すると、他の管理者が直前に解除した紐づけを
 * 続柄変更の裏で復活させてしまう（＝子供データへのアクセス権の意図しない
 * 再付与）ため、既存行がある場合のみ更新する PATCH 専用エンドポイントを使う。
 * 退団済み選手の紐づけも更新対象。
 */
export async function updateGuardianRelationship(params: {
  teamId: string;
  playerId: string;
  guardianUserId: string;
  relationship: string | null;
}): Promise<void> {
  await callApi(
    "/api/teams/players/guardians",
    "PATCH",
    {
      teamId: params.teamId,
      playerId: params.playerId,
      guardianUserId: params.guardianUserId,
      relationship: params.relationship,
    },
    "続柄の変更に失敗しました"
  );
}

/**
 * 保護者-選手の紐づけを解除
 *
 * クライアントから user_children へ直接 delete せず、認可・在籍チェックを行う
 * service_role API（/api/teams/players/guardians）経由で行う。退団済み選手の
 * 紐づけも解除対象。
 */
export async function unlinkPlayerGuardian(params: {
  teamId: string;
  playerId: string;
  guardianUserId: string;
}): Promise<void> {
  await callApi(
    "/api/teams/players/guardians",
    "DELETE",
    {
      teamId: params.teamId,
      playerId: params.playerId,
      guardianUserId: params.guardianUserId,
    },
    "保護者の紐づけ解除に失敗しました"
  );
}

/** 選手の保護者情報取得 */
export async function getPlayerParents(playerId: string) {
  const { data, error } = await supabase
    .from("user_children")
    .select("*, users(id, display_name, avatar_url)")
    .eq("player_id", playerId);
  if (error) throw error;
  return data as ParentPlayerRelation[];
}

/** 自分の子供一覧取得 */
export async function getMyChildren(userId: string, teamId: string): Promise<ParentPlayerRelation[]> {
  // 自分の子供は画面をまたいで共有する（my-data.ts。取得済みなら問い合わせない）
  const links = await getMyChildLinksInTeam(userId, teamId);
  return links.map((link) => ({
    id: link.id,
    user_id: link.user_id,
    player_id: link.player_id,
    team_id: link.team_id,
    relationship: link.relationship ?? undefined,
    created_at: link.created_at,
    players: link.players ?? undefined,
  }));
}

/** 背番号重複チェック */
export async function checkDuplicateNumber(
  teamId: string,
  number: number,
  excludePlayerId?: string
): Promise<boolean> {
  // 有無だけ分かればよいので、行は取得せず件数だけ数える
  let query = supabase
    .from("players")
    .select("id", { count: "exact", head: true })
    .eq("team_id", teamId)
    .eq("number", number)
    .eq("is_active", true);
  if (excludePlayerId) {
    query = query.neq("id", excludePlayerId);
  }
  const { count, error } = await query;
  if (error) throw error;
  return (count ?? 0) > 0;
}
