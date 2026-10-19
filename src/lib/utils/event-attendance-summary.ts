import { isAttendingStatus } from "@/lib/utils/attendance-status";

/**
 * 予定詳細の出欠集計（選手 / 監督・コーチ / 保護者別）と父の人数を、取得済みの行から求める純粋関数群。
 *
 * 予定詳細・参加者リスト・出欠回答は get_event_detail（1 回の取得）の結果から、
 * カレンダーは event_attendances と user_children の取得結果から、同じ関数で数える。
 */

/** responded_at を比較用のミリ秒に変換する（未設定・不正値は 0） */
function respondedAtMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * 同じ選手（player_id）の回答行が複数ある場合、最新の行（responded_at が最も新しいもの）だけを残す。
 *
 * 選手1人につき1行が原則だが、保護者が2人以上いる選手で回答が別行になった場合に
 * 参加人数が二重にカウントされないよう、集計・一覧の直前で必ず通す。
 * 保護者自身の行（player_id なし）はそのまま残す。
 */
export function dedupePlayerRows<T extends { player_id: string | null; responded_at?: string | null }>(
  rows: readonly T[]
): T[] {
  const latestByPlayer = new Map<string, T>();
  for (const row of rows) {
    if (row.player_id === null) continue;
    const prev = latestByPlayer.get(row.player_id);
    if (!prev || respondedAtMs(row.responded_at) > respondedAtMs(prev.responded_at)) {
      latestByPlayer.set(row.player_id, row);
    }
  }
  return rows.filter(
    (row) => row.player_id === null || latestByPlayer.get(row.player_id) === row
  );
}

/** 父の人数の集計に使う出欠行（event_attendances の列の一部） */
export interface FatherCountAttendanceRow {
  event_id: string;
  player_id: string | null;
  user_id: string | null;
  status: string;
}

/**
 * 保護者自身が「参加」と回答した人の user_id を、イベント別に重複なしで集める（父の人数の集計対象）
 *
 * 対象 = player_id なし・user_id あり・「参加」（isAttendingStatus）の行。
 * ロール（permission_group）や在籍状態では絞らないため、監督・コーチも含む。
 * 同じ人の行が同じイベントに複数あっても 1 人とする。
 */
export function collectAttendingParentUserIdsByEvent(
  rows: readonly FatherCountAttendanceRow[]
): Map<string, Set<string>> {
  const userIdsByEvent = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.player_id !== null || row.user_id === null) continue;
    if (!isAttendingStatus(row.status)) continue;
    const userIds = userIdsByEvent.get(row.event_id) ?? new Set<string>();
    userIds.add(row.user_id);
    userIdsByEvent.set(row.event_id, userIds);
  }
  return userIdsByEvent;
}

/**
 * イベントごとの「父」の人数（collectAttendingParentUserIdsByEvent の人のうち fatherUserIds に含まれる人数）。
 * 戻り値は「参加」した保護者が 1 人以上いるイベントだけをキーに持つ（キーがないイベントは 0 人）。
 */
export function tallyFathersByEvent(
  parentUserIdsByEvent: ReadonlyMap<string, ReadonlySet<string>>,
  fatherUserIds: ReadonlySet<string>
): Map<string, number> {
  const fathersByEvent = new Map<string, number>();
  for (const [eventId, userIds] of parentUserIdsByEvent) {
    let fathers = 0;
    for (const userId of userIds) {
      if (fatherUserIds.has(userId)) fathers++;
    }
    fathersByEvent.set(eventId, fathers);
  }
  return fathersByEvent;
}

/** 出欠集計で「監督・コーチ」に分類する permission_group */
const COACH_PERMISSION_GROUPS: ReadonlySet<string> = new Set(["director", "coach"]);

/** 出欠行の区分（選手 / 監督・コーチ / 保護者） */
type AttendanceGroupKey = "players" | "coaches" | "parents";

/**
 * 出欠行を区分に振り分ける
 *
 * player_id ありは選手。player_id なしは回答者（user_id）が在籍中の監督・コーチ
 * （coachUserIds）なら監督・コーチ、それ以外は保護者（会長・会計等の役職者も含む）。
 */
function classifyAttendanceRow(
  row: { player_id: string | null; user_id: string | null },
  coachUserIds: ReadonlySet<string>
): AttendanceGroupKey {
  if (row.player_id !== null) return "players";
  if (row.user_id !== null && coachUserIds.has(row.user_id)) return "coaches";
  return "parents";
}

/** 出欠集計のグループ別（選手 / 監督・コーチ / 保護者）内訳 */
export interface AttendanceGroupCounts {
  attending: number;
  absent: number;
  undecided: number;
  noResponse: number;
  total: number;
}

/** イベント詳細画面用の出欠集計 */
export interface EventAttendanceSummary {
  players: AttendanceGroupCounts;
  /** 監督・コーチ（permission_group が director / coach のメンバー） */
  coaches: AttendanceGroupCounts;
  /** 保護者（監督・コーチ以外のメンバー。会長・会計等の役職者も含む） */
  parents: AttendanceGroupCounts;
  /**
   * 「参加」と回答した保護者（player_id なしの回答者）のうち「父」（user_children.relationship = '父'）の人数。
   * カレンダーの fathers・参加者一覧の「うち父」と同じ数え方（collectAttendingParentUserIdsByEvent）。
   * 監督・コーチ区分の父も数えるため、parents.attending より多くなることがある
   */
  fatherCount: number;
  canHelpSetup: number;
  /** 役割チェック（「参加」回答者のうち各役割を担当可能な人数） */
  canScore: number;
  canFirstAid: number;
  canPitchCount: number;
  /** 練習試合の審判役割（「参加」回答者のうち各役割を担当可能な人数） */
  canPlateUmpire: number;
  canBaseUmpire: number;
  responded: number;
  totalMembers: number;
  responseRate: number | null;
}

/** 集計に使う出欠行（重複排除済み） */
export interface SummaryAttendanceRow extends FatherCountAttendanceRow {
  can_help_setup: boolean | null;
  can_score: boolean | null;
  can_first_aid: boolean | null;
  can_pitch_count: boolean | null;
  can_plate_umpire: boolean | null;
  can_base_umpire: boolean | null;
}

/**
 * イベントの出欠集計（イベント詳細画面用）
 *
 * 選手（player_id あり）・監督・コーチ・保護者（player_id なし）を別々に集計する。
 * player_id なしの行は user_id で在籍中のメンバー（activeMembers）を引き、permission_group が
 * director / coach なら監督・コーチ、それ以外は保護者に分類する。
 * 母数は選手 = アクティブな players（activePlayerCount）、監督・コーチ / 保護者 = アクティブな
 * team_members を permission_group で振り分けた人数。
 * 未回答 = 各母数 - 各回答行数。準備OK・各役割は「参加」回答者のうち各フラグが true の人数。
 * 父の人数は上の区分によらず数える（監督・コーチ区分の父も含む）。
 *
 * includePlayers: false（仮予定）なら選手を数えない（選手の母数・回答とも 0 にし、回答率も監督・コーチと保護者だけで出す）。
 *
 * rows は dedupePlayerRows を通した行を渡すこと。
 */
export function summarizeEventAttendance(input: {
  eventId: string;
  rows: readonly SummaryAttendanceRow[];
  activePlayerCount: number;
  activeMembers: readonly { user_id: string; permission_group: string }[];
  /** そのチームで続柄が「父」の user_id */
  fatherUserIds: ReadonlySet<string>;
  /** 選手を集計に含めるか（省略時 true。仮予定は保護者の集計だけのため false） */
  includePlayers?: boolean;
}): EventAttendanceSummary {
  const { eventId, activeMembers, fatherUserIds, includePlayers = true } = input;
  const rows = includePlayers ? input.rows : input.rows.filter((row) => row.player_id === null);
  const activePlayerCount = includePlayers ? input.activePlayerCount : 0;

  // 監督・コーチの user_id 集合と、区分ごとのメンバー母数
  const coachUserIds = new Set<string>();
  let coachMemberCount = 0;
  let parentMemberCount = 0;
  for (const m of activeMembers) {
    if (COACH_PERMISSION_GROUPS.has(m.permission_group)) {
      coachUserIds.add(m.user_id);
      coachMemberCount++;
    } else {
      parentMemberCount++;
    }
  }

  const emptyCounts = (): AttendanceGroupCounts => ({
    attending: 0,
    absent: 0,
    undecided: 0,
    noResponse: 0,
    total: 0,
  });
  const players = emptyCounts();
  const coaches = emptyCounts();
  const parents = emptyCounts();
  let canHelpSetup = 0;
  let canScore = 0;
  let canFirstAid = 0;
  let canPitchCount = 0;
  let canPlateUmpire = 0;
  let canBaseUmpire = 0;
  const groups: Record<AttendanceGroupKey, AttendanceGroupCounts> = {
    players,
    coaches,
    parents,
  };

  for (const row of rows) {
    const group = groups[classifyAttendanceRow(row, coachUserIds)];
    // 参加判定は attendance-status.ts に集約（present / attend / attending）
    if (isAttendingStatus(row.status)) {
      group.attending++;
      if (row.can_help_setup) canHelpSetup++;
      if (row.can_score) canScore++;
      if (row.can_first_aid) canFirstAid++;
      if (row.can_pitch_count) canPitchCount++;
      if (row.can_plate_umpire) canPlateUmpire++;
      if (row.can_base_umpire) canBaseUmpire++;
    } else if (row.status === "absent") {
      group.absent++;
    } else {
      group.undecided++;
    }
  }

  // 父の人数（カレンダー・参加者一覧と同じ数え方。監督・コーチ区分の父も含む）
  const fatherCount =
    tallyFathersByEvent(collectAttendingParentUserIdsByEvent(rows), fatherUserIds).get(eventId) ?? 0;

  const playersResponded = players.attending + players.absent + players.undecided;
  const coachesResponded = coaches.attending + coaches.absent + coaches.undecided;
  const parentsResponded = parents.attending + parents.absent + parents.undecided;
  players.total = activePlayerCount;
  coaches.total = coachMemberCount;
  parents.total = parentMemberCount;
  players.noResponse = Math.max(0, players.total - playersResponded);
  coaches.noResponse = Math.max(0, coaches.total - coachesResponded);
  parents.noResponse = Math.max(0, parents.total - parentsResponded);

  // 回答率の分母は選手・監督・コーチ・保護者の3区分の合計
  const totalMembers = players.total + coaches.total + parents.total;
  const responded = rows.length;
  const responseRate =
    totalMembers > 0 ? Math.round((responded / totalMembers) * 100) : null;

  return {
    players,
    coaches,
    parents,
    fatherCount,
    canHelpSetup,
    canScore,
    canFirstAid,
    canPitchCount,
    canPlateUmpire,
    canBaseUmpire,
    responded,
    totalMembers,
    responseRate,
  };
}
