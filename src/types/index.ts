import type { TiebreakMode } from "./scorebook";

// 権限グループ（役割）
export type PermissionGroup =
  | "director"
  | "president"
  | "vice_president"
  | "captain"
  | "coach"
  | "treasurer"
  | "publicity"
  | "parent";

// ユーザー
export interface User {
  id: string;
  line_id?: string | null;
  display_name: string;
  avatar_url?: string;
  picture_url?: string;
  phone?: string;
  email?: string;
  notification_settings?: NotificationSettings;
  created_at: string;
}

/** 結合表示用のユーザー要約（埋め込み select の列に対応） */
export type UserSummary = Pick<User, "id" | "display_name" | "avatar_url">;

// 通知設定
export interface NotificationSettings {
  schedule: boolean;
  post: boolean;
  accounting: boolean;
  ranking: boolean;
}

// チームとロール情報の複合型
export interface TeamWithRole {
  team: Team;
  permission_group: PermissionGroup;
  is_admin: boolean;
  member_id: string;
}

// 子供（選手）情報＋チーム名
export interface ChildWithTeam {
  player: Player;
  team_name: string;
  team_id: string;
  relationship?: string;
  user_child_id: string;
}

// チーム
export interface Team {
  id: string;
  name: string;
  region?: string;
  league?: string;
  logo_url?: string;
  banner_url?: string;
  /** チームカラー（#rrggbb の 6 桁 HEX）。UI のアクセント色に反映される */
  team_color?: string;
  invite_code?: string;
  invite_expires_at?: string | null;
  require_approval: boolean;
  public_page_enabled?: boolean;
  show_player_names?: boolean;
  show_player_stats?: boolean;
  ranking_config?: RankingConfig;
  created_at: string;
}

/**
 * 招待コードから検索したチーム（/api/teams/invite/[code] のレスポンス）
 * 未ログインでも開ける招待ページ向けのため、招待ページが使う列だけを返す
 */
export type InviteTeamInfo = Pick<Team, "id" | "name">;

/**
 * 他チームの基本情報（/api/teams/basic-info のレスポンス。チーム検索・チーム間連携の表示用）
 * 招待コード・公開設定などは含めない
 */
export type TeamBasicInfo = Pick<Team, "id" | "name" | "region" | "league" | "logo_url">;

// ランキング表示設定（F-RANK-002: teams.ranking_config JSONB）
export interface RankingConfig {
  hidden_metrics?: RankingMetric[];
}

// チームメンバー
export interface TeamMember {
  id: string;
  team_id: string;
  user_id: string;
  permission_group: PermissionGroup;
  /** チーム管理者の実効フラグ（DB トリガで自動計算: 在籍中 かつ (役員 or is_admin_manual)）。直接更新しない */
  is_admin: boolean;
  /** チーム管理者の個別付与フラグ（役員以外に付与する場合に true） */
  is_admin_manual: boolean;
  is_active: boolean;
  /** 退団日時。承認待ち（未承認の申請）は null、退会処理を経ると設定される */
  left_at?: string | null;
  experience?: string | null;
  motivation?: string | null;
  created_at: string;
  // 結合データ
  users?: UserSummary;
}

/**
 * チーム参加 API（/api/teams/join）が参照する本人の team_members 行。
 * 退団済みの行を再参加で再利用し、途中で失敗したときに元の状態へ戻すため、
 * 再参加で書き換える列（ロール・チーム管理者の個別付与・役職由来の情報・日時）を含める。
 * is_admin は DB トリガが自動計算するため含めず、巻き戻しでは is_admin_manual を書き戻す
 */
export interface TeamMemberRejoinSnapshot {
  id: string;
  team_id: string;
  is_active: boolean;
  left_at: string | null;
  permission_group: PermissionGroup;
  /** チーム管理者の個別付与フラグ（再参加でリセットされるため、巻き戻し用に保持する） */
  is_admin_manual: boolean;
  display_title: string | null;
  experience: string | null;
  motivation: string | null;
  joined_at: string;
  created_at: string;
}

/** rejoin_team_member（再参加）が返す team_members 行のうち、再参加後の判定・巻き戻しに使う列 */
export interface RejoinedTeamMember {
  id: string;
  is_active: boolean;
  left_at: string | null;
  created_at: string;
}

/**
 * 招待リンクを開いたログイン済みユーザーの、招待先チームに対する所属状況
 * - member: 招待先チームに在籍中（is_active = true）
 * - pending: 招待先チームに参加申請中（is_active = false かつ left_at IS NULL）
 * - other_team: 招待先以外のチームに在籍中（1ユーザー1チーム制限で参加不可）
 * - none: 未参加（招待先チームを退団済み = is_active = false かつ left_at ありの場合も含む）
 */
export type InviteMembershipStatus =
  | { kind: "member" }
  | { kind: "pending" }
  | { kind: "other_team"; teamId: string }
  | { kind: "none" };

// スタッフメンバー（team_member + user情報マージ済み）
export interface StaffMember {
  id: string;
  team_id: string;
  user_id: string;
  permission_group: PermissionGroup;
  is_admin: boolean;
  experience?: string | null;
  motivation?: string | null;
  display_name: string;
  avatar_url?: string;
}

// 選手の性別（players.sex の CHECK 制約と一致。新体力テスト得点表の男女別換算に使う）
export type PlayerSex = "male" | "female";

// 選手
export interface Player {
  id: string;
  team_id: string;
  name: string;
  name_kana?: string | null;
  /** 性別（任意入力。未登録は null） */
  sex?: PlayerSex | null;
  number?: number | null;
  position?: string;
  grade?: number;
  throwing_hand?: string;
  batting_hand?: string;
  is_active: boolean;
  // キッズ機能用プロフィール
  favorite_pro_player?: string;
  favorite_play?: string;
  dream?: string;
  // 選手カード
  card_rank: CardRank;
  /** アイコン画像（丸い顔写真。メンバー一覧・ランキング等） */
  card_photo_url?: string;
  /** マイ選手カード専用の縦長（2:3）写真（avatars バケットの {teamId}/{playerId}-card.jpg） */
  card_image_url?: string | null;
  created_at: string;
}

// 保護者-選手紐づけ
export interface ParentPlayerRelation {
  id: string;
  user_id: string;
  player_id: string;
  team_id: string;
  relationship?: string;
  created_at: string;
  // 結合データ
  users?: UserSummary;
  players?: Player;
}

// 招待
export interface Invitation {
  id: string;
  team_id: string;
  code: string;
  expires_at: string;
  created_by: string;
  created_at: string;
}

// イベント種別
// day_off = 練習なし（終日イベントとして 00:00 JST で登録される）
// tentative = 仮予定（保護者の参加可否だけを集める。後から練習・練習試合・大会〔game〕に確定する）
export type EventType =
  | "practice"
  | "practice_game"
  | "game"
  | "joint_practice"
  | "meeting"
  | "other"
  | "day_off"
  | "tentative";

// イベント
export interface Event {
  id: string;
  team_id: string;
  title: string;
  event_type: EventType;
  description?: string;
  location?: string;
  /** 場所の地図リンク（Google マップの URL。NULL なら場所名で検索する） */
  location_map_url?: string | null;
  start_at: string;
  /** 終了日時。NULL = 終了時間「未定」（終日・練習なしは start_at と同じ値） */
  end_at: string | null;
  is_all_day: boolean;
  recurrence_rule?: string;
  parent_event_id?: string;
  meeting_time?: string;
  meeting_place?: string;
  /** 集合場所の地図リンク（Google マップの URL。NULL なら集合場所名で検索する） */
  meeting_place_map_url?: string | null;
  items_to_bring?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/**
 * 予定の作成時に選んだ添付画像（予定の作成に成功してからアップロードする）
 * previewUrl は URL.createObjectURL で作ったプレビュー用の URL（不要になったら解放する）
 */
export interface PendingEventImage {
  id: string;
  file: File;
  previewUrl: string;
}

/** イベント添付画像（event_attachments テーブル） */
export interface EventAttachment {
  id: string;
  event_id: string;
  team_id: string;
  image_url: string;
  sort_order: number;
  uploaded_by: string;
  created_at: string;
}

// 出欠ステータス
export type AttendanceStatus = "attending" | "absent" | "undecided";

// 出欠
export interface EventAttendance {
  id: string;
  event_id: string;
  team_id: string;
  player_id?: string;
  user_id: string;
  status: AttendanceStatus;
  note?: string;
  can_drive?: boolean;
  car_capacity?: number;
  can_help_setup?: boolean;
  /** 保護者の役割チェック（参加回答時に担当可能な役割。20260912000002 で追加） */
  can_score?: boolean;
  can_first_aid?: boolean;
  can_pitch_count?: boolean;
  /** 練習試合の審判役割チェック（20260921000001 で追加） */
  can_plate_umpire?: boolean;
  can_base_umpire?: boolean;
  responded_by?: string;
  responded_at?: string;
  created_at: string;
  updated_at: string;
}

// 投稿の重要度
export type PostPriority = "normal" | "important" | "urgent";

// 投稿カテゴリ
export type PostCategory = "practice" | "game" | "admin" | "accounting" | "other" | "app";

// 投稿
export interface Post {
  id: string;
  team_id: string;
  author_id: string;
  title: string;
  body: string;
  priority: PostPriority;
  category: PostCategory;
  image_urls?: string[];
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
  // 結合データ
  author?: User;
  comment_count?: number;
  reaction_count?: number;
  is_read?: boolean;
}

// コメント
export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  body: string;
  created_at: string;
  // 結合データ
  users?: { display_name: string; avatar_url: string | null };
}

// リアクション
export interface PostReaction {
  id: string;
  post_id: string;
  user_id: string;
  reaction_type: string;
  created_at: string;
}

// 既読
export interface PostReadStatus {
  id: string;
  post_id: string;
  user_id: string;
  read_at: string;
}

// ホーム画面用の最新投稿（getHomeSummary の latestPosts）
export interface LatestPost {
  id: string;
  title: string;
  priority: PostPriority;
  category: string;
  created_at: string;
  users: { display_name: string; avatar_url: string | null } | null;
}

// チームチャレンジ
export interface TeamChallenge {
  id: string;
  team_id: string;
  title: string;
  description?: string;
  target_value: number;
  current_value: number;
  start_date: string;
  end_date: string;
}

// おすすめ商品
export interface ProductRecommendation {
  id: string;
  team_id: string;
  product_name: string;
  description?: string;
  image_url?: string;
  url?: string;
  comment: string;
  pinned: boolean;
  created_at: string;
}

// 通知
export interface Notification {
  id: string;
  user_id: string;
  team_id: string;
  title: string;
  body: string;
  link?: string;
  is_read: boolean;
  created_at: string;
}

// 試合種別
export type GameType = "practice" | "tournament" | "league";

// 試合結果
export type GameResult = "win" | "lose" | "draw";

// 試合
export interface Game {
  id: string;
  team_id: string;
  event_id?: string;
  opponent_name: string;
  game_date: string;
  /** 試合開始時間（任意）。DB の TIME 型を "HH:MM:SS" 文字列で受ける */
  start_time?: string;
  /** ライブスコア入力中の現在位置（進行中のみ。終了時は null） */
  live_inning?: number | null;
  live_half?: "top" | "bottom" | null;
  /** 進行中の打席のボール数・ストライク数（ライブ入力で投球ごとに更新。20261004000004 で追加） */
  live_balls?: number | null;
  live_strikes?: number | null;
  /** 延長のタイブレーク設定（null はタイブレークなし。延長を選んだときに保存する。20261101000001 で追加） */
  tiebreak_mode?: TiebreakMode | null;
  venue?: string;
  game_type: GameType;
  /** 大会名（game_type が tournament のときのみ入力。20260912000001 で追加） */
  tournament_name?: string | null;
  result?: GameResult;
  score_team?: number;
  score_opponent?: number;
  status?: "scheduled" | "in_progress" | "completed" | "cancelled";
  total_innings?: number;
  is_home?: boolean;
  is_public?: boolean;
  share_token?: string;
  notes?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  // イニングスコア（JSON or 別テーブル）
  inning_scores?: InningScore[];
}

// イニングごとの得点
export interface InningScore {
  inning: number;
  score_team: number;
  score_opponent: number;
}

// スコアブック画像
export interface ScorebookImage {
  id: string;
  game_id: string;
  team_id: string;
  image_url: string;
  sort_order: number;
  uploaded_by: string;
  created_at: string;
}

// 打順・守備位置
export interface GameLineup {
  id: string;
  game_id: string;
  team_id: string;
  player_id: string;
  batting_order?: number;
  position?: string;
  is_starter: boolean;
  /** この試合で着けた背番号（未設定なら players.number を使う。20260912000001 で追加） */
  game_number?: number | null;
  created_at: string;
  // 結合データ（Supabase join: players!player_id(...)）
  player?: Player;
  players?: { id: string; name: string; number: number; position: string } | null;
}

/**
 * 公開ページ（未ログイン）向けの選手情報（/api/public/games/[gameId] が返す）
 * チームが選手名を表示しない設定（teams.show_player_names = false）なら name は null で、名前はクライアントに送らない
 */
export interface PublicPlayer {
  id: string;
  name: string | null;
  number: number | null;
}

/**
 * 公開試合の試合情報（games の行のうち公開ページが使う列だけ。DB の列名のまま）
 * src/lib/supabase/public-game.ts がこの列だけに絞って返す
 */
export interface PublicGameRow {
  id: string;
  team_id: string;
  opponent_name: string;
  game_date: string;
  result: string | null;
  score_team: number | null;
  score_opponent: number | null;
  game_type: string;
  status: string | null;
  is_home: boolean | null;
  /** 旧形式（オブジェクト）が混在するため unknown。表示前に normalizeInningScores で正規化する */
  inning_scores: unknown;
  total_innings: number | null;
  /** 延長のタイブレーク設定（null はタイブレークなし。20261101000001 で追加） */
  tiebreak_mode: TiebreakMode | null;
}

export interface PublicTeamInfo {
  id: string;
  name: string;
  region: string | null;
  logo_url: string | null;
  show_player_names: boolean;
  show_player_stats: boolean;
}

/** 出場登録（game_lineups）の行。players はこの試合に出場登録された選手のみ */
export interface PublicLineupRow {
  player_id: string;
  batting_order: number | null;
  /** 選手名を表示しない設定なら name は null（名前を返さない） */
  players: PublicPlayer | null;
  /**
   * 守備位置の変遷（スタメンの守備位置〔inning は null〕と、守備位置の変更・途中出場の守備位置）。
   * 個人成績を表示する設定のときだけ返す（スコアシートの表示用）
   */
  position_history?: Array<{ position: string; inning: number | null }>;
}

/** 選手試合成績（player_game_stats）の行 */
export interface PublicStatRow {
  player_id: string;
  at_bats: number;
  hits: number;
  rbis: number;
  walks: number;
  strikeouts: number;
  innings_pitched: number;
  pitches_thrown: number;
  hits_allowed: number;
  earned_runs: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  is_winning_pitcher: boolean;
  is_losing_pitcher: boolean;
  /** 出場登録にいない選手は null */
  players: PublicPlayer | null;
}

/**
 * プレー記録（game_play_by_play）の行。本番の列名（half / result / rbi）のまま
 * （対応は src/lib/supabase/queries/scorebook-live.ts の rowToPlayByPlay と同じ）
 */
export interface PublicPlayRow {
  id?: string;
  inning: number;
  half: string;
  play_number: number;
  batter_id: string;
  result: string;
  rbi: number | null;
  batting_order: number;
  error_by: string | null;
  fielding_sequence: string | null;
  result_detail: string | null;
  balls: number | null;
  strikes: number | null;
  /** プレー後のアウト数（スコアシートで牽制死の何アウト目かを表示する。取得していない行では undefined） */
  outs_after?: number | null;
  /** 相手チームの打席（守備時の記録）。列が未適用の環境では undefined */
  is_opponent_play?: boolean | null;
  runners_before: { first: string | null; second: string | null; third: string | null } | null;
  runners_after: { first: string | null; second: string | null; third: string | null } | null;
}

/** スコアボードのチーム合計（個人成績を表示しない設定でも出す） */
export interface PublicGameSummary {
  /** 安打数 */
  hits: number;
  /** 失策数 */
  errors: number;
}

/**
 * 公開試合の成績表の並び順（選手 ID の並び。src/lib/utils/game-stat-order.ts で決める）
 * 並び順に出てこない選手は最後に stats の順番のまま並べる。個人成績を表示しない設定ではどちらも空
 */
export interface PublicStatOrder {
  /** 打撃成績の並び（打順の順。途中出場の選手は交代した打順の枠で元の選手の下） */
  batting: string[];
  /** 投手成績の並び（登板した順） */
  pitching: string[];
}

/**
 * 公開試合のデータ（/api/public/games/[gameId] のレスポンス。src/lib/supabase/public-game.ts が組み立てる）
 *
 * 個人成績を表示しない設定（team.show_player_stats = false）では、個人成績にあたるデータを返さない
 * - stats（打撃・投手成績）は空
 * - plays（打席ごとの結果）は、試合中はライブ速報の「現在の打者」「直近のプレー」に使う数件だけ、終了後は空
 * - lineups は返す plays に出てくる選手だけ
 * plays は自チームの攻撃のみ（相手打席＝守備時の記録は返さない）
 */
export interface PublicGamePayload {
  game: PublicGameRow;
  team: PublicTeamInfo;
  lineups: PublicLineupRow[];
  stats: PublicStatRow[];
  plays: PublicPlayRow[];
  summary: PublicGameSummary;
  /** 成績表の並び順（stats にいる選手だけ） */
  stat_order: PublicStatOrder;
}

/** チーム公開ページの試合（一般公開で終了した試合。src/lib/supabase/public-team.ts が組み立てる） */
export interface PublicTeamGame {
  id: string;
  game_date: string;
  opponent_name: string;
  result: string | null;
  score_team: number | null;
  score_opponent: number | null;
  game_type: string;
}

/**
 * チーム公開ページのデータ（/api/public/teams/[teamId] のレスポンス）
 * チームはチーム名・地域・ロゴのみ（招待コード・公開設定などは含めない）
 */
export interface PublicTeamPagePayload {
  team: Pick<PublicTeamInfo, "id" | "name" | "region" | "logo_url">;
  games: PublicTeamGame[];
}

// 選手試合成績
export interface PlayerGameStats {
  id: string;
  game_id: string;
  team_id: string;
  player_id: string;
  // 打撃
  at_bats: number;
  hits: number;
  doubles: number;
  triples: number;
  home_runs: number;
  rbis: number;
  walks: number;
  strikeouts: number;
  stolen_bases: number;
  sacrifice_hits: number;
  // 守備
  putouts: number;
  assists: number;
  errors: number;
  // 投手
  innings_pitched: number;
  pitches_thrown: number;
  earned_runs: number;
  hits_allowed: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  is_winning_pitcher: boolean;
  is_losing_pitcher: boolean;
  created_at: string;
  updated_at: string;
  // 結合データ（Supabase join: players!player_id(...)）
  player?: Player;
  players?: { id: string; name: string; number: number } | null;
}

// 通算集計成績（aggregatePlayerStats の戻り値、F-STAT-003/004）
// 計算済み指標はデータなし（分母0）の場合 null
export interface AggregatedStats {
  games: number;
  // 打撃合計
  at_bats: number;
  hits: number;
  doubles: number;
  triples: number;
  home_runs: number;
  rbis: number;
  walks: number;
  strikeouts: number;
  stolen_bases: number;
  sacrifice_hits: number;
  // 投手合計
  innings_pitched: number;
  earned_runs: number;
  hits_allowed: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  wins: number;
  losses: number;
  // 守備合計
  putouts: number;
  assists: number;
  errors: number;
  // 計算済み指標
  batting_average: number | null;
  on_base_percentage: number | null;
  slugging_percentage: number | null;
  ops: number | null;
  era: number | null;
  whip: number | null;
  fielding_percentage: number | null;
}

// 身体測定
export interface PlayerMeasurement {
  id: string;
  team_id: string;
  player_id: string;
  measured_at: string;
  height_cm?: number;
  weight_kg?: number;
  notes?: string;
  recorded_by: string;
  created_at: string;
  updated_at: string;
}

// 体力測定
export interface PlayerFitnessRecord {
  id: string;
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
  created_at: string;
  updated_at: string;
}

// 体力測定の種目の値（修正時に送る値。空にした種目は null）
export interface FitnessRecordValues {
  sprint_50m: number | null;
  throw_distance: number | null;
  softball_throw: number | null;
  standing_jump: number | null;
  sit_ups: number | null;
  shuttle_run: number | null;
  flexibility: number | null;
  grip_strength: number | null;
}

// 打撃集計
export interface BattingAggregation {
  player_id: string;
  player_name: string;
  player_number?: number;
  games: number;
  at_bats: number;
  hits: number;
  doubles: number;
  triples: number;
  home_runs: number;
  rbis: number;
  walks: number;
  strikeouts: number;
  stolen_bases: number;
  sacrifice_hits: number;
  hit_by_pitch: number;
  sacrifice_flies: number;
  // 計算値
  batting_avg: number;
  obp: number; // 出塁率
  slg: number; // 長打率
  ops: number;
  total_bases: number;
}

// 投手集計
export interface PitchingAggregation {
  player_id: string;
  player_name: string;
  innings_pitched: number;
  earned_runs: number;
  hits_allowed: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  wins: number;
  losses: number;
  era: number; // 防御率
  whip: number;
}

// 守備集計
export interface FieldingAggregation {
  player_id: string;
  player_name: string;
  putouts: number;
  assists: number;
  errors: number;
  fielding_pct: number; // 守備率
}

// ランキング項目
export type RankingMetric =
  | "batting_avg"
  | "home_runs"
  | "rbis"
  | "stolen_bases"
  | "ops"
  | "throw_distance"
  | "softball_throw"
  | "sprint_50m";

// ランキング期間
export type RankingPeriod = "all" | "month" | "season";

// ランキングの試合種別の絞り込み（大会 = tournament・league、練習試合 = practice）
export type RankingGameCategory = "all" | "tournament" | "practice";

// 体力測定の記録から算出するランキング指標
export type RankingFitnessMetric = "throw_distance" | "softball_throw" | "sprint_50m";

// 試合成績から算出するランキング指標
export type RankingGameMetric = Exclude<RankingMetric, RankingFitnessMetric>;

// ランキングで結合する選手情報（players!player_id）
export interface RankingPlayerInfo {
  id: string;
  name: string;
  number: number;
  grade?: number | null;
  card_photo_url?: string;
}

// 選手詳細の試合成績（getPlayerAllStats の戻り値。紐づく試合の試合日・開始時間・対戦相手・種別を結合）
export type PlayerStatsWithGame = PlayerGameStats & {
  games: Pick<Game, "game_date" | "start_time" | "opponent_name" | "game_type">;
};

// ランキングで結合する試合情報（games!game_id。start_time は内訳を試合の日時順に並べるために使う）
export type RankingGameInfo = Pick<
  Game,
  "game_date" | "start_time" | "game_type" | "opponent_name" | "tournament_name"
>;

// ランキング用の試合成績（getTeamAllPlayerStats の戻り値）
export type RankingGameStats = PlayerGameStats & {
  players: RankingPlayerInfo;
  /** game_id は NOT NULL の外部キーだが、RLS で試合が見えない場合の埋め込みは null になる */
  games: RankingGameInfo | null;
};

// 試合情報が取得できたランキング用の試合成績（期間・試合種別で絞り込んだ後の行）
export type RankingGameStatsWithGame = RankingGameStats & { games: RankingGameInfo };

// ランキング用の体力測定記録（getTeamFitnessRecords の戻り値）
export type RankingFitnessRecord = PlayerFitnessRecord & { players: RankingPlayerInfo };

// ランキングの1行
export interface RankingEntry {
  /** 選手ID（一覧の key。背番号は大会ごとにしか付かないため使わない） */
  id: string;
  name: string;
  /** 学年（未設定なら null） */
  grade?: number | null;
  value: number;
  at_bats?: number;
  card_photo_url?: string;
}

// 選手ごとの成績の内訳（ランキングの根拠となった試合の一覧）
export interface RankingBreakdown {
  /** 集計に使った試合（試合日の新しい順 → 同日内は開始時間の遅い順（開始時間なしは同日の末尾）→ 試合 ID 順） */
  rows: RankingGameStatsWithGame[];
  /** rows の合計（ランキングと同じ aggregatePlayerStats で集計） */
  totals: AggregatedStats;
  /** 合計から算出した指標値（ランキングの値と一致。打数 0 の打率・OPS は null） */
  value: number | null;
}

// === キッズ機能 ===

// カードランク
export type CardRank = "bronze" | "silver" | "gold" | "platinum";

// バッジカテゴリ
export type BadgeCategory =
  | "batting"
  | "pitching"
  | "fielding"
  | "running"
  | "effort"
  | "special"
  | "custom";

// バッジ
export interface KidsBadge {
  id: string;
  team_id?: string;
  name: string;
  description: string;
  category: BadgeCategory;
  icon_color: string;
  is_preset: boolean;
  is_active: boolean;
  condition_key?: string;
  created_at: string;
}

// 選手バッジ
export interface PlayerBadge {
  id: string;
  player_id: string;
  badge_id: string;
  awarded_at: string;
  // 結合データ
  badge?: KidsBadge;
}

// 表彰カテゴリ
export type AwardCategory = "mvp" | "effort" | "nice_play";

// 表彰
export interface Award {
  id: string;
  team_id: string;
  player_id: string;
  category: AwardCategory;
  comment?: string;
  awarded_at: string;
  created_by: string;
  created_at: string;
  // 結合データ
  player?: Player;
}

// マイルストーン種別
export type MilestoneType =
  | "first_hit"
  | "first_rbi"
  | "first_homerun"
  | "first_strikeout_pitched"
  | "first_complete_game"
  | "first_win"
  | "first_steal"
  | "personal_best"
  | "height_milestone"
  | "anniversary"
  | "badge_earned"
  | "award_received"
  | "manual";

// マイルストーン
export interface Milestone {
  id: string;
  player_id: string;
  team_id: string;
  milestone_type: MilestoneType;
  title: string;
  description?: string;
  milestone_date: string;
  is_auto: boolean;
  created_at: string;
}

// マイルストーンコメント
export interface MilestoneComment {
  id: string;
  milestone_id: string;
  user_id: string;
  body: string;
  created_at: string;
  // 結合データ
  user?: User;
}

// 月間ふりかえり
export interface MonthlyReview {
  id: string;
  player_id: string;
  team_id: string;
  year: number;
  month: number;
  practice_attendance_rate?: number;
  games_played?: number;
  batting_avg?: number;
  batting_avg_change?: number;
  height_cm?: number;
  height_change?: number;
  weight_kg?: number;
  weight_change?: number;
  badges_earned?: string[];
  best_play_summary?: string;
  positive_message: string;
  created_at: string;
}

// マイ目標
export type GoalStatus = "active" | "achieved" | "expired";

export interface PlayerGoal {
  id: string;
  player_id: string;
  team_id: string;
  title: string;
  target_metric?: string;
  target_value: number;
  current_value: number;
  deadline?: string;
  status: GoalStatus;
  created_at: string;
  updated_at: string;
}

// 目標への応援コメント
export interface GoalComment {
  id: string;
  goal_id: string;
  user_id: string;
  body: string;
  created_at: string;
  user?: User;
}

// 選手の課題（監督・コーチが登録。player_tasks）
// *_role は表示用に付与する、その人の現在の役割（チームに在籍中でなければ null）
export interface PlayerTask {
  id: string;
  team_id: string;
  player_id: string;
  content: string;
  created_by: string;
  created_at: string;
  /** 本文を最後に編集した日時（未編集は null）。クリアでは変わらない */
  updated_at: string | null;
  cleared_by: string | null;
  cleared_at: string | null;
  /** 登録者（取得できない場合は null） */
  creator?: UserSummary | null;
  creator_role?: PermissionGroup | null;
  /** クリアにした人（未クリア・取得できない場合は null） */
  clearer?: UserSummary | null;
  clearer_role?: PermissionGroup | null;
  /** コメント（古い順）。getPlayerTasks で付与 */
  comments?: PlayerTaskComment[];
  /** コメント件数。getOpenPlayerTasks で付与 */
  comment_count?: number;
}

// 選手の課題へのコメント（player_task_comments）
export interface PlayerTaskComment {
  id: string;
  team_id: string;
  task_id: string;
  content: string;
  created_by: string;
  created_at: string;
  /** 投稿者（取得できない場合は null） */
  creator?: UserSummary | null;
  creator_role?: PermissionGroup | null;
}

// ベストプレー
export interface BestPlay {
  id: string;
  team_id: string;
  game_id?: string;
  player_id: string;
  title: string;
  description?: string;
  photo_url?: string;
  is_auto: boolean;
  play_date: string;
  created_by?: string;
  created_at: string;
  // 結合データ
  player?: Player;
  game?: Game;
}

// === アルバム ===

// 写真の報告ステータス（F-ALB-003）
export type PhotoReportStatus =
  | "pending"
  | "resolved_deleted"
  | "resolved_dismissed";

// 不適切写真の報告（F-ALB-003）
export interface PhotoReport {
  id: string;
  photo_id: string;
  reported_by: string;
  team_id: string;
  reason: string;
  status: PhotoReportStatus;
  resolved_by?: string;
  resolved_at?: string;
  created_at: string;
  // 結合データ（分割クエリでマージ）
  photo?: { id: string; photo_url: string; album_id: string } | null;
  reporter_name?: string;
}

export interface Album {
  id: string;
  team_id: string;
  title: string;
  description?: string;
  cover_photo_url?: string;
  event_id?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  // 結合データ
  event?: Event;
  photo_count?: number;
}

export interface AlbumPhoto {
  id: string;
  album_id: string;
  team_id: string;
  photo_url: string;
  thumbnail_url?: string;
  caption?: string;
  taken_at?: string;
  uploaded_by: string;
  created_at: string;
  // 結合データ
  like_count?: number;
  is_liked?: boolean;
  uploader?: User;
}

export interface PhotoLike {
  id: string;
  photo_id: string;
  team_id: string;
  user_id: string;
  created_at: string;
}

// === 会計 ===

export type FeeFrequency = "monthly" | "yearly" | "one_time" | "per_period";

export interface FeeSetting {
  id: string;
  team_id: string;
  name: string;
  amount: number;
  frequency: FeeFrequency;
  is_active: boolean;
  description?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** 学年別の金額（行のない学年は amount を使う）。一覧取得時に一緒に取得する */
  fee_setting_grade_amounts?: FeeSettingGradeAmount[];
}

/** 会費設定の学年別の金額 */
export interface FeeSettingGradeAmount {
  grade: number;
  amount: number;
}

/** 会計期間（期）の定義。期は start_month から次の期の始まりの前月末まで */
export interface AccountingPeriod {
  id: string;
  team_id: string;
  name: string;
  start_month: number;
  /** 年度内の順番（0 が年度の始まり） */
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type InvoiceStatus = "pending" | "paid" | "partial" | "overdue" | "cancelled";

export interface Invoice {
  id: string;
  team_id: string;
  target_user_id: string;
  title: string;
  total_amount: number;
  status: InvoiceStatus;
  due_date?: string;
  issued_at: string;
  paid_at?: string;
  notes?: string;
  /** 期の会費の請求のとき、対象の期（表示名・最初の日・最後の日） */
  period_label?: string | null;
  period_start?: string | null;
  period_end?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  // 結合データ
  target_user?: User;
  items?: InvoiceItem[];
  payments?: Payment[];
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  team_id: string;
  fee_setting_id?: string | null;
  /** 選手ごとの会費の明細のとき、対象の選手 */
  player_id?: string | null;
  description: string;
  amount: number;
  quantity: number;
  created_at: string;
}

export type PaymentMethod = "cash" | "bank_transfer" | "other";

export interface Payment {
  id: string;
  team_id: string;
  invoice_id?: string;
  payer_user_id: string;
  amount: number;
  payment_method?: PaymentMethod;
  paid_at: string;
  confirmed_by?: string;
  confirmed_at?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
  // 結合データ
  payer?: User;
  invoice?: Invoice;
}

export type LedgerEntryType = "income" | "expense";

export interface LedgerEntry {
  id: string;
  team_id: string;
  entry_type: LedgerEntryType;
  category: string;
  description: string;
  amount: number;
  entry_date: string;
  payment_id?: string;
  receipt_url?: string;
  recorded_by: string;
  created_at: string;
  updated_at: string;
  /** 明細（レシートの品名・金額）。一覧取得時に一緒に取得する */
  ledger_entry_items?: LedgerEntryItem[];
}

/** 収支台帳の明細（値引きは負の金額） */
export interface LedgerEntryItem {
  id: string;
  ledger_entry_id: string;
  team_id: string;
  name: string;
  amount: number;
  sort_order: number;
  created_at: string;
}

// === ショップ ===

export interface ShopCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
  icon_url?: string;
  sort_order: number;
  parent_id?: string;
  created_at: string;
}

export interface ShopProduct {
  id: string;
  category_id?: string;
  name: string;
  description?: string;
  brand?: string;
  price_min?: number;
  price_max?: number;
  age_group?: string;
  is_active: boolean;
  is_team_supply: boolean;
  created_at: string;
  updated_at: string;
  // 結合データ
  category?: ShopCategory;
  shop_categories?: { name: string; slug: string };
  images?: ShopProductImage[];
  links?: ShopProductLink[];
  pinned?: TeamPinnedProduct;
}

export interface ShopProductImage {
  id: string;
  product_id: string;
  image_url: string;
  sort_order: number;
  created_at: string;
}

export interface ShopProductLink {
  id: string;
  product_id: string;
  store_name: string;
  url: string;
  price?: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface TeamPinnedProduct {
  id: string;
  team_id: string;
  product_id: string;
  comment?: string;
  pinned_by: string;
  sort_order: number;
  created_at: string;
  // 結合データ
  product?: ShopProduct;
  pinner?: { display_name: string };
}

/** おすすめ欄・ホームに表示できるピン留め（商品が取得でき、かつ公開中） */
export type VisibleTeamPinnedProduct = TeamPinnedProduct & { product: ShopProduct };

// === チーム間連携 ===

export interface TeamProfile {
  id: string;
  team_id: string;
  introduction?: string;
  home_ground?: string;
  practice_schedule?: string;
  member_count?: number;
  founded_year?: number;
  contact_email?: string;
  website_url?: string;
  photo_urls?: string[];
  is_public: boolean;
  created_at: string;
  updated_at: string;
  // 結合データ（チームの基本情報。/api/teams/basic-info で取得）
  team?: TeamBasicInfo;
}

/**
 * チーム検索の結果1件（/api/teams/search のレスポンス）
 * プロフィールのうち検索結果のカードに使う列と、チームの基本情報だけ（連絡先メールなどは含めない）
 */
export type TeamSearchResult = Pick<
  TeamProfile,
  "id" | "team_id" | "introduction" | "home_ground" | "practice_schedule" | "member_count"
> & {
  team: TeamBasicInfo;
};

/**
 * 相手チーム名を付けたメッセージ・練習試合の一覧
 * チーム名（/api/teams/basic-info）の取得に失敗しても一覧は返し、teamNamesFailed を true にする。
 * 名前が取れなかった行は from_team / to_team が undefined
 */
export interface WithTeamNames<T> {
  rows: T[];
  teamNamesFailed: boolean;
}

/** チーム検索の1回分の結果（/api/teams/search のレスポンス） */
export interface TeamSearchPage {
  teams: TeamSearchResult[];
  /** 検索条件に当てはまるチームの総数 */
  total: number;
  /** 続き（「もっと見る」）があるか */
  hasMore: boolean;
  /** 続きを取得するときの開始位置（続きがなければ null） */
  nextOffset: number | null;
}

export interface InterTeamMessage {
  id: string;
  from_team_id: string;
  to_team_id: string;
  sender_id: string;
  subject: string;
  body: string;
  is_read: boolean;
  read_at?: string;
  parent_message_id?: string;
  created_at: string;
  // 結合データ（チーム名のみ。相手チームの teams は RLS で読めないため /api/teams/basic-info で取得）
  from_team?: Pick<TeamBasicInfo, "name">;
  to_team?: Pick<TeamBasicInfo, "name">;
  sender?: User;
}

export type MatchRequestStatus = "pending" | "accepted" | "declined" | "cancelled";

export interface MatchRequest {
  id: string;
  from_team_id: string;
  to_team_id: string;
  requested_by: string;
  message?: string;
  preferred_venue?: string;
  status: MatchRequestStatus;
  responded_by?: string;
  responded_at?: string;
  confirmed_date?: string;
  created_at: string;
  updated_at: string;
  // 結合データ（チーム名のみ。相手チームの teams は RLS で読めないため /api/teams/basic-info で取得）
  from_team?: Pick<TeamBasicInfo, "name">;
  to_team?: Pick<TeamBasicInfo, "name">;
  dates?: MatchRequestDate[];
}

export interface MatchRequestDate {
  id: string;
  match_request_id: string;
  proposed_date: string;
  start_time?: string;
  end_time?: string;
  is_selected: boolean;
  created_at: string;
}

export interface HeadToHeadRecord {
  id: string;
  team_id: string;
  opponent_team_id?: string;
  opponent_name: string;
  game_id?: string;
  game_date: string;
  result: "win" | "lose" | "draw";
  score_team?: number;
  score_opponent?: number;
  notes?: string;
  created_at: string;
}

// === 通知 ===

export type NotificationType =
  | "event"
  | "post"
  | "attendance"
  | "payment"
  | "match_request"
  | "album"
  | "shop"
  | "general";

export interface AppNotification {
  id: string;
  team_id?: string;
  user_id: string;
  title: string;
  body?: string;
  notification_type: NotificationType;
  reference_type?: string;
  reference_id?: string;
  is_read: boolean;
  read_at?: string;
  link?: string;
  is_sent_line: boolean;
  created_at: string;
}

// === LINE連携設定 ===

export interface TeamLineConfig {
  id: string;
  team_id: string;
  line_channel_id?: string;
  line_channel_secret?: string;
  line_channel_access_token?: string;
  line_group_id?: string;
  liff_id?: string;
  is_active: boolean;
  notify_post: boolean;
  notify_event: boolean;
  notify_payment: boolean;
  notify_shop: boolean;
  batch_mode: boolean;
  created_at: string;
  updated_at: string;
}

// === バグ報告 ===

/** バグ報告のステータス（open = 未対応 / fixed = 修正済み） */
export type BugReportStatus = "open" | "fixed";

/** バグ報告（bug_reports テーブル） */
export interface BugReport {
  id: string;
  team_id: string;
  reported_by: string;
  description: string;
  status: BugReportStatus;
  fixed_by?: string | null;
  fixed_at?: string | null;
  created_at: string;
  // 結合データ（users!bug_reports_reported_by_fkey で埋め込み。読めない場合は null）
  users?: { display_name: string } | null;
}

// === ショップ商品追加リクエスト ===

/** 商品追加リクエストのステータス（pending = 未対応 / approved = 承認 / rejected = 却下） */
export type ProductRequestStatus = "pending" | "approved" | "rejected";

/**
 * 商品追加リクエスト（サイト管理者向け一覧。get_product_requests_for_site_admin() の戻り値）
 * product_requests の列に、チーム名とリクエスト者の表示名を加えたもの
 */
export interface ProductRequest {
  id: string;
  team_id: string;
  /** チーム名（teams を LEFT JOIN。取得できない場合は null） */
  team_name: string | null;
  requested_by: string;
  /** リクエスト者の表示名（users を LEFT JOIN。取得できない場合は null） */
  requester_name: string | null;
  product_name: string;
  product_url: string;
  status: ProductRequestStatus;
  created_at: string;
}
