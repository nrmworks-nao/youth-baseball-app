import { supabase } from "@/lib/supabase/client";
import type {
  KidsBadge,
  PlayerBadge,
  Award,
  Milestone,
  MilestoneComment,
  MonthlyReview,
  PlayerGoal,
  GoalComment,
  BestPlay,
  TeamChallenge,
  PlayerGameStats,
} from "@/types";

// === バッジ ===

export async function getBadges(teamId: string) {
  const { data, error } = await supabase
    .from("badge_definitions")
    .select("*")
    .or(`team_id.eq.${teamId},is_preset.eq.true`)
    .order("category", { ascending: true });
  if (error) throw error;
  return data as KidsBadge[];
}

export async function getPlayerBadges(playerId: string) {
  const { data, error } = await supabase
    .from("player_badges")
    .select("*, badge_definitions!badge_id(*)")
    .eq("player_id", playerId)
    .order("awarded_at", { ascending: false });
  if (error) throw error;
  return (data as unknown as (PlayerBadge & { badge_definitions: KidsBadge })[]).map(
    (d) => ({ ...d, badge: d.badge_definitions })
  );
}

export async function createCustomBadge(data: {
  team_id: string;
  name: string;
  description: string;
  category: string;
  icon_color: string;
}) {
  const { data: badge, error } = await supabase
    .from("badge_definitions")
    .insert({ ...data, is_preset: false })
    .select()
    .single();
  if (error) throw error;
  return badge as KidsBadge;
}

export async function updateBadge(
  badgeId: string,
  updates: Partial<KidsBadge>
) {
  const { data, error } = await supabase
    .from("badge_definitions")
    .update(updates)
    .eq("id", badgeId)
    .select()
    .single();
  if (error) throw error;
  return data as KidsBadge;
}

export async function awardBadge(data: {
  team_id: string;
  player_id: string;
  badge_id: string;
  awarded_by?: string;
  reason?: string;
}) {
  const { data: pb, error } = await supabase
    .from("player_badges")
    .insert({ ...data, awarded_at: new Date().toISOString() })
    .select()
    .single();
  if (error) throw error;
  return pb as PlayerBadge;
}

// === 表彰 ===

export async function getAwards(teamId: string) {
  const { data, error } = await supabase
    .from("weekly_awards")
    .select("*, players!player_id(id, name, number, card_photo_url)")
    .eq("team_id", teamId)
    .order("awarded_at", { ascending: false });
  if (error) throw error;
  return data as Award[];
}

export async function createAward(data: {
  team_id: string;
  player_id: string;
  category: string;
  comment?: string;
  awarded_at: string;
  created_by: string;
}) {
  const { data: award, error } = await supabase
    .from("weekly_awards")
    .insert(data)
    .select("*, players!player_id(id, name, number)")
    .single();
  if (error) throw error;
  return award as Award;
}

// === マイルストーン ===

export async function getMilestones(playerId: string) {
  const { data, error } = await supabase
    .from("player_milestones")
    .select("*")
    .eq("player_id", playerId)
    .order("milestone_date", { ascending: false });
  if (error) throw error;
  return data as Milestone[];
}

export async function createMilestone(data: {
  player_id: string;
  team_id: string;
  milestone_type: string;
  title: string;
  description?: string;
  milestone_date: string;
  is_auto: boolean;
}) {
  const { data: milestone, error } = await supabase
    .from("player_milestones")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return milestone as Milestone;
}

export async function getMilestoneComments(milestoneId: string) {
  const { data, error } = await supabase
    .from("milestone_comments")
    .select("*, users!user_id(display_name, picture_url)")
    .eq("milestone_id", milestoneId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as MilestoneComment[];
}

export async function addMilestoneComment(data: {
  milestone_id: string;
  user_id: string;
  body: string;
}) {
  const { data: comment, error } = await supabase
    .from("milestone_comments")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return comment as MilestoneComment;
}

// === 月間ふりかえり ===

export async function getMonthlyReviews(playerId: string) {
  const { data, error } = await supabase
    .from("monthly_reviews")
    .select("*")
    .eq("player_id", playerId)
    .order("year", { ascending: false })
    .order("month", { ascending: false });
  if (error) throw error;
  return data as MonthlyReview[];
}

export async function getMonthlyReview(
  playerId: string,
  year: number,
  month: number
) {
  const { data, error } = await supabase
    .from("monthly_reviews")
    .select("*")
    .eq("player_id", playerId)
    .eq("year", year)
    .eq("month", month)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return data as MonthlyReview | null;
}

// === マイ目標 ===

export async function getPlayerGoals(playerId: string) {
  const { data, error } = await supabase
    .from("player_goals")
    .select("*")
    .eq("player_id", playerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as PlayerGoal[];
}

// ホーム画面のマイチャレンジ用：自分の子供の進行中目標 + 選手情報
export interface MyChildGoal extends PlayerGoal {
  player: { id: string; name: string; number: number } | null;
}

export async function getMyChildrenActiveGoals(
  userId: string,
  teamId: string,
  limit = 3
): Promise<MyChildGoal[]> {
  const { data: links, error: linkError } = await supabase
    .from("user_children")
    .select("player_id")
    .eq("user_id", userId)
    .eq("team_id", teamId);
  if (linkError) throw linkError;
  const playerIds = (links ?? [])
    .map((l: { player_id: string }) => l.player_id)
    .filter(Boolean);
  if (playerIds.length === 0) return [];

  const { data, error } = await supabase
    .from("player_goals")
    .select("*, player:players!player_id(id, name, number)")
    .in("player_id", playerIds)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as MyChildGoal[];
}

export async function createPlayerGoal(data: {
  player_id: string;
  team_id: string;
  title: string;
  target_metric?: string;
  target_value: number;
  current_value?: number;
  deadline?: string;
}) {
  const { data: goal, error } = await supabase
    .from("player_goals")
    .insert({ ...data, status: "active", current_value: data.current_value ?? 0 })
    .select()
    .single();
  if (error) throw error;
  return goal as PlayerGoal;
}

export async function updatePlayerGoal(
  goalId: string,
  updates: Partial<PlayerGoal>
) {
  const { data, error } = await supabase
    .from("player_goals")
    .update(updates)
    .eq("id", goalId)
    .select()
    .single();
  if (error) throw error;
  return data as PlayerGoal;
}

export async function deletePlayerGoal(goalId: string) {
  const { error } = await supabase
    .from("player_goals")
    .delete()
    .eq("id", goalId);
  if (error) throw error;
}

// 自分が保護者として紐づいている子供の player_id 一覧（チーム指定）
export async function getMyChildPlayerIds(
  userId: string,
  teamId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from("user_children")
    .select("player_id")
    .eq("user_id", userId)
    .eq("team_id", teamId);
  if (error) throw error;
  return (data ?? [])
    .map((l: { player_id: string }) => l.player_id)
    .filter(Boolean);
}

export async function getGoalComments(goalId: string) {
  const { data, error } = await supabase
    .from("goal_comments")
    .select("*, users!user_id(display_name, picture_url)")
    .eq("goal_id", goalId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as GoalComment[];
}

// === チームチャレンジ ===

export async function getTeamChallenges(teamId: string) {
  const { data, error } = await supabase
    .from("team_challenges")
    .select("*")
    .eq("team_id", teamId)
    .order("start_date", { ascending: false });
  if (error) throw error;
  return data as TeamChallenge[];
}

export async function createTeamChallenge(data: {
  team_id: string;
  title: string;
  description?: string;
  target_value: number;
  start_date: string;
  end_date: string;
  created_by: string;
}) {
  const { data: challenge, error } = await supabase
    .from("team_challenges")
    .insert({ ...data, current_value: 0 })
    .select()
    .single();
  if (error) throw error;
  return challenge as TeamChallenge;
}

export async function updateTeamChallenge(
  challengeId: string,
  updates: Partial<TeamChallenge>
) {
  const { data, error } = await supabase
    .from("team_challenges")
    .update(updates)
    .eq("id", challengeId)
    .select()
    .single();
  if (error) throw error;
  return data as TeamChallenge;
}

export async function deleteTeamChallenge(challengeId: string) {
  const { error } = await supabase
    .from("team_challenges")
    .delete()
    .eq("id", challengeId);
  if (error) throw error;
}

// === ベストプレー ===

export async function getBestPlays(teamId: string) {
  const { data, error } = await supabase
    .from("best_plays")
    .select("*, player:players!player_id(id, name, number, card_photo_url), game:games!game_id(game_date, opponent_name)")
    .eq("team_id", teamId)
    .order("play_date", { ascending: false });
  if (error) throw error;
  return data as BestPlay[];
}

export async function createBestPlay(data: {
  team_id: string;
  game_id?: string;
  player_id: string;
  title: string;
  description?: string;
  photo_url?: string;
  is_auto: boolean;
  play_date: string;
  created_by?: string;
}) {
  const { data: play, error } = await supabase
    .from("best_plays")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return play as BestPlay;
}

/**
 * 試合成績からベストプレーを自動検出して登録する（F-KIDS-009）
 *
 * 検出条件:
 * 1. 猛打賞: 3打数3安打以上
 * 2. 決勝打: 勝利試合で打点があり、得点差が打点以内
 * 3. 無失点投球: 4イニング以上を自責点0
 * 4. 複数盗塁: 1試合2盗塁以上
 *
 * 同一試合・同一選手・同一タイトルの自動登録済みプレーはスキップする
 * （成績の再保存時に重複しないようにするため）
 */
export async function autoDetectBestPlays(gameId: string, teamId: string) {
  // 試合情報を取得
  const { data: game, error: gameError } = await supabase
    .from("games")
    .select("id, game_date, score_team, score_opponent")
    .eq("id", gameId)
    .single();
  if (gameError || !game) return;

  // 該当試合の全選手成績を取得
  const { data: stats, error: statsError } = await supabase
    .from("player_game_stats")
    .select("*")
    .eq("game_id", gameId);
  if (statsError || !stats || stats.length === 0) return;

  // 既存の自動登録済みプレーを取得（重複防止）
  const { data: existing } = await supabase
    .from("best_plays")
    .select("player_id, title")
    .eq("game_id", gameId)
    .eq("is_auto", true);
  const existingKeys = new Set(
    ((existing ?? []) as { player_id: string; title: string }[]).map(
      (e) => `${e.player_id}:${e.title}`
    )
  );

  const scoreTeam = game.score_team ?? 0;
  const scoreOpponent = game.score_opponent ?? 0;
  const teamWon = scoreTeam > scoreOpponent;
  const scoreDiff = scoreTeam - scoreOpponent;

  const candidates: { player_id: string; title: string; description: string }[] = [];

  for (const s of stats as PlayerGameStats[]) {
    // 猛打賞: 3打数3安打以上
    if (s.at_bats >= 3 && s.hits >= 3) {
      candidates.push({
        player_id: s.player_id,
        title: "猛打賞",
        description: `${s.at_bats}打数${s.hits}安打の大活躍！すごいバッティングだったね！`,
      });
    }
    // 決勝打: 勝利試合で打点があり、得点差が打点以内
    if (teamWon && s.rbis > 0 && scoreDiff <= s.rbis) {
      candidates.push({
        player_id: s.player_id,
        title: "決勝打",
        description: `${s.rbis}打点でチームの勝利に貢献！ここぞの場面で打てるのはすごい！`,
      });
    }
    // 無失点投球: 4イニング以上を自責点0
    if (s.innings_pitched >= 4 && s.earned_runs === 0) {
      candidates.push({
        player_id: s.player_id,
        title: "無失点の好投",
        description: `${s.innings_pitched}回を投げて自責点0のナイスピッチング！`,
      });
    }
    // 複数盗塁: 1試合2盗塁以上
    if (s.stolen_bases >= 2) {
      candidates.push({
        player_id: s.player_id,
        title: "スピードスター",
        description: `1試合で${s.stolen_bases}盗塁の快足！走塁センスが光ったね！`,
      });
    }
  }

  for (const c of candidates) {
    if (existingKeys.has(`${c.player_id}:${c.title}`)) continue;
    await createBestPlay({
      team_id: teamId,
      game_id: gameId,
      player_id: c.player_id,
      title: c.title,
      description: c.description,
      is_auto: true,
      play_date: game.game_date,
    });
  }
}
