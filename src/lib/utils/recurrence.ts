import { RRule } from "rrule";
import type { Event } from "@/types";

// 曜日ラベル（共通定数）
export const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

// 繰り返し種別
export type RecurrenceType = "none" | "weekly" | "biweekly" | "monthly";

// 繰り返し終了種別
export type RecurrenceEndType = "count" | "until";

/**
 * RRULE 文字列を構築する
 *
 * 注意: DTSTART の UTC 変換はクライアントのローカルタイムゾーンに依存するため、
 * サーバーサイドで展開する場合は UTC 基準で日付を算出すること。
 */
export function buildRRule(params: {
  recurrenceType: RecurrenceType;
  recurrenceDays: number[];
  recurrenceEndType: RecurrenceEndType;
  recurrenceCount: number;
  recurrenceUntil: string;
}): string | undefined {
  const { recurrenceType, recurrenceDays, recurrenceEndType, recurrenceUntil } = params;
  // COUNT を 1〜52 にクリップ
  const safeCount = Math.min(Math.max(1, params.recurrenceCount), 52);

  if (recurrenceType === "none") return undefined;
  const parts: string[] = [];
  switch (recurrenceType) {
    case "weekly":
      parts.push("FREQ=WEEKLY;INTERVAL=1");
      break;
    case "biweekly":
      parts.push("FREQ=WEEKLY;INTERVAL=2");
      break;
    case "monthly":
      parts.push("FREQ=MONTHLY;INTERVAL=1");
      break;
  }
  if (recurrenceType !== "monthly" && recurrenceDays.length > 0) {
    const dayMap = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
    parts.push(`BYDAY=${recurrenceDays.map((d) => dayMap[d]).join(",")}`);
  }
  if (recurrenceEndType === "count") {
    parts.push(`COUNT=${safeCount}`);
  } else if (recurrenceUntil) {
    const untilDate = new Date(recurrenceUntil + "T23:59:59");
    parts.push(`UNTIL=${untilDate.toISOString().replace(/[-:]/g, "").split(".")[0]}Z`);
  }
  return parts.join(";");
}

export function expandRecurringEvents(
  events: Event[],
  rangeStart: Date,
  rangeEnd: Date
): Event[] {
  const result: Event[] = [];

  for (const event of events) {
    if (!event.recurrence_rule) {
      result.push(event);
      continue;
    }
    try {
      const rule = RRule.fromString(
        `DTSTART:${new Date(event.start_at).toISOString().replace(/[-:]/g, "").split(".")[0]}Z\nRRULE:${event.recurrence_rule}`
      );
      const occurrences = rule.between(rangeStart, rangeEnd, true);
      const originalStart = new Date(event.start_at);
      const duration = event.end_at
        ? new Date(event.end_at).getTime() - originalStart.getTime()
        : 0;

      for (const occurrence of occurrences) {
        const diff = occurrence.getTime() - originalStart.getTime();
        result.push({
          ...event,
          id: `${event.id}_${occurrence.toISOString().split("T")[0]}`,
          start_at: occurrence.toISOString(),
          end_at: duration
            ? new Date(occurrence.getTime() + duration).toISOString()
            : event.end_at,
          meeting_time: event.meeting_time
            ? new Date(new Date(event.meeting_time).getTime() + diff).toISOString()
            : undefined,
          parent_event_id: event.id,
        });
      }
    } catch {
      result.push(event);
    }
  }

  return result.sort(
    (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
  );
}

export function parseRRule(rruleStr: string): {
  type: "weekly" | "biweekly" | "monthly";
  days: number[];
  endType: "count" | "until";
  count?: number;
  until?: string;
} | null {
  if (!rruleStr) return null;
  const parts = rruleStr.split(";");
  const map = new Map(
    parts.map((p) => {
      const eqIndex = p.indexOf("=");
      return [p.slice(0, eqIndex), p.slice(eqIndex + 1)] as [string, string];
    })
  );
  const freq = map.get("FREQ");
  const interval = parseInt(map.get("INTERVAL") ?? "1");
  let type: "weekly" | "biweekly" | "monthly";
  if (freq === "MONTHLY") {
    type = "monthly";
  } else if (freq === "WEEKLY" && interval === 2) {
    type = "biweekly";
  } else {
    type = "weekly";
  }
  const dayMap: Record<string, number> = {
    SU: 0,
    MO: 1,
    TU: 2,
    WE: 3,
    TH: 4,
    FR: 5,
    SA: 6,
  };
  const byDay = map.get("BYDAY");
  const days = byDay ? byDay.split(",").map((d) => dayMap[d] ?? 0) : [];
  const count = map.get("COUNT");
  const until = map.get("UNTIL");
  return {
    type,
    days,
    endType: count ? "count" : "until",
    count: count ? parseInt(count) : undefined,
    until: until
      ? `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`
      : undefined,
  };
}
