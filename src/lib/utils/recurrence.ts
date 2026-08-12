import { RRule } from "rrule";
import { toJstWallClock, fromJstWallClock, WEEKDAY_LABELS } from "./datetime";
import type { Event } from "@/types";

// 曜日ラベルの実体は datetime.ts に集約（既存の import 経路を保つため再エクスポート）
export { WEEKDAY_LABELS };

/** Date を RRULE の日時表記（YYYYMMDDTHHMMSSZ）にする */
function toRRuleDateTime(d: Date): string {
  return `${d.toISOString().replace(/[-:]/g, "").split(".")[0]}Z`;
}

// 繰り返し種別
export type RecurrenceType = "none" | "weekly" | "biweekly" | "monthly";

// 繰り返し終了種別
export type RecurrenceEndType = "count" | "until";

/**
 * RRULE 文字列を構築する
 *
 * 繰り返しの曜日・日付は JST の壁時計基準で解釈する（expandRecurringEvents と同基準）。
 * UTC 基準で展開すると、JST 09:00 より前の予定は UTC では前日になり、
 * 「毎週土曜 8:00」が日曜にずれてしまうため。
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
    // 展開時と同じ JST 壁時計基準で UNTIL を組み立てる（終了日の 23:59:59 JST まで）
    parts.push(`UNTIL=${recurrenceUntil.replace(/-/g, "")}T235959Z`);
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
      // rrule は UTC 基準で日付・曜日を判定するため、JST の壁時計を UTC フィールドに
      // 載せ替えた Date で展開し、得られた発生日時を UTC の絶対時刻へ戻す
      const rule = RRule.fromString(
        `DTSTART:${toRRuleDateTime(toJstWallClock(event.start_at))}\nRRULE:${event.recurrence_rule}`
      );
      const wallOccurrences = rule.between(
        toJstWallClock(rangeStart),
        toJstWallClock(rangeEnd),
        true
      );
      const originalStart = new Date(event.start_at);
      const duration = event.end_at
        ? new Date(event.end_at).getTime() - originalStart.getTime()
        : 0;

      for (const wallOccurrence of wallOccurrences) {
        const occurrence = fromJstWallClock(wallOccurrence);
        const diff = occurrence.getTime() - originalStart.getTime();
        result.push({
          ...event,
          // ID には JST の日付を使う（UTC 日付だと 09:00 前の予定が前日扱いになる）
          id: `${event.id}_${wallOccurrence.toISOString().split("T")[0]}`,
          start_at: occurrence.toISOString(),
          // duration が 0（練習なしなどの終日イベント）でも発生日時側に合わせる
          end_at: event.end_at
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
