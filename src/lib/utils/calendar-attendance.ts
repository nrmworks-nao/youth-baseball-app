import { isAttendingStatus } from "@/lib/utils/attendance-status";

/** カレンダーの集計に使う出欠の行（「参加」の行だけを取得したもの） */
export interface CalendarAttendanceRow {
  event_id: string;
  player_id: string | null;
  user_id: string | null;
  status: string;
}

export interface CalendarAttendanceSummary {
  /** イベントごとの「参加」の選手数（同じ選手の行が複数あっても 1 人）と、選手以外の回答行数 */
  counts: Record<string, { players: number; parents: number }>;
  /** 表示フィルタ「自分」: 自分自身（player_id なし）が「参加」のイベント ID */
  myEventIds: Set<string>;
  /** 表示フィルタ「子供」: 自分の子供（選手）が「参加」のイベント ID */
  childrenEventIds: Set<string>;
}

/**
 * カレンダー用に、チームのイベントの「参加」の出欠行（1 回の取得）から、参加人数と表示フィルタ用の
 * イベント ID をまとめて作る。
 *
 * 以前は参加人数・自分の参加・子供の参加を別々に問い合わせていたが（3 回）、自分・子供の行は
 * 参加人数用に取得した行（同じチームの全イベント・「参加」）に含まれるため、1 回の取得から求める。
 * 出欠は繰り返しイベントでも元イベント（親）の ID で保存されるため、返す ID は親イベントの ID。
 */
export function summarizeCalendarAttendance(
  rows: readonly CalendarAttendanceRow[],
  userId: string,
  childPlayerIds: readonly string[]
): CalendarAttendanceSummary {
  const counts: CalendarAttendanceSummary["counts"] = {};
  const myEventIds = new Set<string>();
  const childrenEventIds = new Set<string>();
  const children = new Set(childPlayerIds);
  // 同じ選手の回答行が複数あっても1人として数える（保護者が2人以上いる選手の二重カウント防止）
  const seenPlayers = new Set<string>();

  for (const row of rows) {
    if (!isAttendingStatus(row.status)) continue;
    if (!counts[row.event_id]) counts[row.event_id] = { players: 0, parents: 0 };
    if (row.player_id) {
      const key = `${row.event_id}:${row.player_id}`;
      if (!seenPlayers.has(key)) {
        seenPlayers.add(key);
        counts[row.event_id].players++;
      }
      if (children.has(row.player_id)) childrenEventIds.add(row.event_id);
    } else {
      counts[row.event_id].parents++;
      // 保護者自身の回答行だけを「自分」とする（子供の代理で回答した行〔player_id あり〕は含めない）
      if (row.user_id === userId) myEventIds.add(row.event_id);
    }
  }

  return { counts, myEventIds, childrenEventIds };
}
