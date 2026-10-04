/**
 * 日時ユーティリティ（JST 固定）
 *
 * DB の events.start_at / end_at などは TIMESTAMPTZ（UTC の絶対時刻）で保存される。
 * オフセットなしの文字列（例: "2026-08-11T08:00:00"）を渡すと DB のタイムゾーン設定
 * （Supabase は UTC）で解釈され、JST 表示時に +9 時間ずれるため、
 * 保存時は必ず JST オフセット付きの文字列を組み立てること。
 *
 * 本アプリは日本の少年野球チーム向けのため、表示側もデバイスのタイムゾーンに
 * 依存させず JST (Asia/Tokyo) 固定で扱う。日本は夏時間を採用していないので、
 * 固定オフセット +09:00 で厳密に計算できる。
 */

/** 曜日ラベル（共通定数。0=日曜） */
export const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** JST の UTC オフセット（ISO 8601 表記） */
export const JST_OFFSET = "+09:00";

/** JST の UTC オフセット（ミリ秒） */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 日付（YYYY-MM-DD）と時刻（HH:mm）を JST として解釈した TIMESTAMPTZ 文字列にする
 *
 * 例: buildJstTimestamp("2026-08-11", "08:00") => "2026-08-11T08:00:00+09:00"
 */
export function buildJstTimestamp(date: string, time: string): string {
  return `${date}T${time}:00${JST_OFFSET}`;
}

/**
 * UTC の絶対時刻を「JST の壁時計を UTC フィールドに載せた Date」に変換する
 *
 * rrule のように UTC 基準で日付計算を行うライブラリを JST 基準で動かすために使う。
 * 変換後の Date は getUTCFullYear() などで JST の年月日時分を読み出せる。
 */
export function toJstWallClock(value: string | Date): Date {
  const d = typeof value === "string" ? new Date(value) : value;
  return new Date(d.getTime() + JST_OFFSET_MS);
}

/** toJstWallClock の逆変換（JST 壁時計 Date → UTC の絶対時刻） */
export function fromJstWallClock(wallClock: Date): Date {
  return new Date(wallClock.getTime() - JST_OFFSET_MS);
}

/**
 * JST の「今日 00:00」を UTC の絶対時刻（Date）で返す
 *
 * サーバー・端末のタイムゾーンに依存せず、JST 基準で「今日以降」のフィルタを行うために使う。
 * 例: 2026-09-12 10:00 JST に呼ぶと 2026-09-11T15:00:00.000Z（= 2026-09-12 00:00 JST）
 */
export function getJstStartOfToday(now: Date = new Date()): Date {
  const w = toJstWallClock(now);
  w.setUTCHours(0, 0, 0, 0);
  return fromJstWallClock(w);
}

/** UTC の絶対時刻を JST の壁時計成分に分解する（month は 1 始まり、weekday は 0=日） */
export function getJstParts(value: string | Date): {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  weekday: number;
} {
  const w = toJstWallClock(value);
  return {
    year: w.getUTCFullYear(),
    month: w.getUTCMonth() + 1,
    day: w.getUTCDate(),
    hours: w.getUTCHours(),
    minutes: w.getUTCMinutes(),
    weekday: w.getUTCDay(),
  };
}

/** <input type="date"> の value 形式（YYYY-MM-DD）を年月日から組み立てる（monthIndex は 0 始まり） */
export function formatDateInput(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** JST の日付を <input type="date"> の value 形式（YYYY-MM-DD）にする */
export function formatJstDateInput(value: string | Date): string {
  const { year, month, day } = getJstParts(value);
  return formatDateInput(year, month - 1, day);
}

/** JST の時刻を HH:mm 形式にする（<input type="time"> の value 形式と共通） */
export function formatJstTime(value: string | Date): string {
  const { hours, minutes } = getJstParts(value);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * DB の TIME 型文字列（"HH:MM:SS" または "HH:MM"）を "HH:MM" にする
 * （games.start_time の表示・<input type="time"> の value 用）
 */
export function formatTimeHm(value: string | null | undefined): string {
  if (!value) return "";
  return value.slice(0, 5);
}

/** JST の日付を "M/D（曜）" 形式にする */
export function formatJstDateShort(value: string | Date): string {
  const { month, day, weekday } = getJstParts(value);
  return `${month}/${day}（${WEEKDAY_LABELS[weekday]}）`;
}

/** JST の日付を "YYYY年M月D日（曜）" 形式にする */
export function formatJstDateLong(value: string | Date): string {
  const { year, month, day, weekday } = getJstParts(value);
  return `${year}年${month}月${day}日（${WEEKDAY_LABELS[weekday]}）`;
}

/** DB の DATE 型文字列（"YYYY-MM-DD"。タイムゾーンなし） */
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * 日付を "YYYY/MM/DD" 形式にする（請求の発行日・支払日・支払期限、入金日などの表示用）
 *
 * - TIMESTAMPTZ の ISO 文字列 / Date: JST に変換した日付
 *   （例: "2026-09-22T16:00:00+00:00" => "2026/09/23"）
 * - DATE 型の "YYYY-MM-DD": タイムゾーンを持たない暦日のため、変換せず日付部分をそのまま使う
 *   （例: "2026-09-30" => "2026/09/30"）
 *
 * 日時として解釈できない値は空文字を返す。
 */
export function formatJstDateSlash(value: string | Date): string {
  if (typeof value === "string") {
    const dateOnly = DATE_ONLY_PATTERN.exec(value);
    if (dateOnly) return `${dateOnly[1]}/${dateOnly[2]}/${dateOnly[3]}`;
  }
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day } = getJstParts(d);
  return `${year}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

/**
 * 日時を JST の "YYYY/M/D H:mm" 形式にする（選手の課題・コメントの登録日時などの表示用）
 *
 * 例: "2026-10-04T01:05:00Z" => "2026/10/4 10:05"。日時として解釈できない値は空文字を返す。
 */
export function formatJstDateTimeCompact(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day, hours, minutes } = getJstParts(d);
  return `${year}/${month}/${day} ${hours}:${String(minutes).padStart(2, "0")}`;
}

/** 日付を JST の "YYYY/M/D" 形式にする。日時として解釈できない値は空文字を返す */
export function formatJstDateCompact(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day } = getJstParts(d);
  return `${year}/${month}/${day}`;
}
