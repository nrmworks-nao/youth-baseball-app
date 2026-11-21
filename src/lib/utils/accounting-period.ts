/**
 * 会計期間（期）の計算。
 * チームは「期の名前」と「始まりの月」を登録する（例: 前期 = 4 月、後期 = 10 月）。
 * 期は始まりの月から次の期の始まりの前月末までで、最初の期の始まりが年度の始まりになる。
 */

/** チームが登録した期の定義（sort_order の小さい順が年度内の順番。0 番目が年度の始まり） */
export interface AccountingPeriodDef {
  name: string;
  start_month: number;
  sort_order: number;
}

/** ある年度の 1 つの期（日付は YYYY-MM-DD） */
export interface AccountingPeriodInstance {
  /** 期を区別するキー（`${年度}-${年度内の順番}`） */
  key: string;
  /** 期の名前（例: 前期） */
  name: string;
  /** 年度（最初の期が始まる年） */
  fiscalYear: number;
  /** 年度内の順番（0 始まり） */
  index: number;
  /** 表示名（例: 2026年度 前期） */
  label: string;
  /** 期の最初の日 */
  startDate: string;
  /** 期の最後の日 */
  endDate: string;
  /** 次の期の最初の日（範囲の絞り込みに使う。この日は含まない） */
  endExclusive: string;
  /** 期の月数 */
  months: number;
}

/** 設定画面で入力中の期（月は文字列のまま持つ） */
export interface AccountingPeriodInput {
  name: string;
  startMonth: string;
}

/** 登録できる期の数の上限（1 年は 12 か月） */
export const ACCOUNTING_PERIOD_MAX_COUNT = 12;
/** 期の名前の最大文字数（DB の制約に合わせる） */
export const ACCOUNTING_PERIOD_NAME_MAX_LENGTH = 20;

const pad2 = (value: number) => String(value).padStart(2, "0");

/** 年月の通し番号（0 年 1 月 = 0）から、その月の 1 日を YYYY-MM-DD で返す */
function monthIndexToDate(monthIndex: number): string {
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return `${year}-${pad2(month)}-01`;
}

/** 年月の通し番号から、その前の月の最後の日を YYYY-MM-DD で返す */
function lastDayBeforeMonthIndex(monthIndex: number): string {
  const prev = monthIndex - 1;
  const year = Math.floor(prev / 12);
  const month = (prev % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad2(month)}-${pad2(lastDay)}`;
}

/** 期の定義を年度内の順番に並べる */
export function orderPeriodDefs<T extends AccountingPeriodDef>(defs: T[]): T[] {
  return [...defs].sort(
    (a, b) => a.sort_order - b.sort_order || a.start_month - b.start_month
  );
}

/** 年度の始まりから数えて、各期が何か月目に始まるか（0 始まり） */
function getPeriodOffsets(ordered: AccountingPeriodDef[]): number[] {
  const first = ordered[0].start_month;
  return ordered.map((def) => (def.start_month - first + 12) % 12);
}

/** 指定した年度・順番の期を求める（定義がない・順番が範囲外なら null） */
export function getPeriodInstance(
  defs: AccountingPeriodDef[],
  fiscalYear: number,
  index: number
): AccountingPeriodInstance | null {
  if (defs.length === 0 || index < 0 || index >= defs.length) return null;
  const ordered = orderPeriodDefs(defs);
  const offsets = getPeriodOffsets(ordered);
  const fiscalStart = fiscalYear * 12 + (ordered[0].start_month - 1);
  const start = fiscalStart + offsets[index];
  const end =
    fiscalStart + (index + 1 < ordered.length ? offsets[index + 1] : 12);
  return {
    key: `${fiscalYear}-${index}`,
    name: ordered[index].name,
    fiscalYear,
    index,
    label: `${fiscalYear}年度 ${ordered[index].name}`,
    startDate: monthIndexToDate(start),
    endDate: lastDayBeforeMonthIndex(end),
    endExclusive: monthIndexToDate(end),
    months: end - start,
  };
}

/** 指定した日（YYYY-MM-DD）が含まれる期を求める（定義がない・日付が読めなければ null） */
export function findPeriodInstance(
  defs: AccountingPeriodDef[],
  date: string
): AccountingPeriodInstance | null {
  if (defs.length === 0) return null;
  const match = /^(\d{4})-(\d{2})/.exec(date);
  if (!match) return null;
  const ordered = orderPeriodDefs(defs);
  const offsets = getPeriodOffsets(ordered);
  const monthIndex = Number(match[1]) * 12 + (Number(match[2]) - 1);
  const sinceFirst = monthIndex - (ordered[0].start_month - 1);
  const fiscalYear = Math.floor(sinceFirst / 12);
  const offset = sinceFirst - fiscalYear * 12;
  let index = 0;
  for (let i = 0; i < offsets.length; i++) {
    if (offsets[i] <= offset) index = i;
  }
  return getPeriodInstance(ordered, fiscalYear, index);
}

/** 期を前後にずらす（delta = -1 で 1 つ前の期、+1 で次の期） */
export function shiftPeriodInstance(
  defs: AccountingPeriodDef[],
  instance: AccountingPeriodInstance,
  delta: number
): AccountingPeriodInstance | null {
  if (defs.length === 0) return null;
  const position = instance.fiscalYear * defs.length + instance.index + delta;
  const fiscalYear = Math.floor(position / defs.length);
  return getPeriodInstance(
    defs,
    fiscalYear,
    position - fiscalYear * defs.length
  );
}

/**
 * 選択肢に出す期の一覧（新しい順）。
 * 指定した日を含む期を中心に、未来 future 個・過去 past 個を返す
 */
export function listPeriodInstances(
  defs: AccountingPeriodDef[],
  date: string,
  options: { past: number; future: number }
): AccountingPeriodInstance[] {
  const current = findPeriodInstance(defs, date);
  if (!current) return [];
  const list: AccountingPeriodInstance[] = [];
  for (let delta = options.future; delta >= -options.past; delta--) {
    const instance = shiftPeriodInstance(defs, current, delta);
    if (instance) list.push(instance);
  }
  return list;
}

/** 期の範囲の表示（例: 2026/4/1〜2026/9/30） */
export function formatPeriodRange(instance: AccountingPeriodInstance): string {
  const format = (date: string) => {
    const [year, month, day] = date.split("-").map(Number);
    return `${year}/${month}/${day}`;
  };
  return `${format(instance.startDate)}〜${format(instance.endDate)}`;
}

/**
 * 設定画面の入力を、登録用の定義に変換する。
 * 1 行目を年度の始まりとし、残りは始まりの月が早い順（年度の始まりから数えて）に並べ替える。
 * 入力に誤りがあれば error にメッセージを入れて返す
 */
export function buildPeriodDefs(
  inputs: AccountingPeriodInput[]
):
  | { defs: AccountingPeriodDef[]; error: null }
  | { defs: null; error: string } {
  if (inputs.length === 0) return { defs: [], error: null };
  if (inputs.length > ACCOUNTING_PERIOD_MAX_COUNT) {
    return {
      defs: null,
      error: `期は ${ACCOUNTING_PERIOD_MAX_COUNT} 個までです`,
    };
  }

  const rows: { name: string; month: number }[] = [];
  for (let i = 0; i < inputs.length; i++) {
    const name = inputs[i].name.trim();
    const month = Number(inputs[i].startMonth);
    if (name === "")
      return { defs: null, error: `${i + 1} 行目の期の名前を入力してください` };
    if (name.length > ACCOUNTING_PERIOD_NAME_MAX_LENGTH) {
      return {
        defs: null,
        error: `${i + 1} 行目の期の名前は ${ACCOUNTING_PERIOD_NAME_MAX_LENGTH} 文字以内で入力してください`,
      };
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return { defs: null, error: `${i + 1} 行目の始まりの月を選んでください` };
    }
    if (rows.some((row) => row.month === month)) {
      return {
        defs: null,
        error: `始まりの月が同じ期があります（${month}月）`,
      };
    }
    if (rows.some((row) => row.name === name)) {
      return { defs: null, error: `同じ名前の期があります（${name}）` };
    }
    rows.push({ name, month });
  }

  const first = rows[0].month;
  const defs = rows
    .map((row) => ({
      name: row.name,
      start_month: row.month,
      offset: (row.month - first + 12) % 12,
    }))
    .sort((a, b) => a.offset - b.offset)
    .map((row, index) => ({
      name: row.name,
      start_month: row.start_month,
      sort_order: index,
    }));
  return { defs, error: null };
}
