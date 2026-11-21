/**
 * 期の会費の請求を組み立てる処理。
 * 会費は選手ごと（学年別）に決まり、請求は選手ごとに選んだ保護者 1 人あてに作る。
 * 同じ保護者にあてた選手（兄弟）は 1 通にまとめ、明細に選手ごとの会費を並べる。
 */

/** 学年別の金額 */
export interface GradeAmount {
  grade: number;
  amount: number;
}

/** 請求先の候補になる保護者（linkedAt は選手との紐づけを登録した日時） */
export interface BillingGuardian {
  userId: string;
  displayName: string;
  linkedAt: string;
}

/** 請求の対象になる選手 */
export interface BillingPlayer {
  id: string;
  name: string;
  grade: number | null;
  guardians: BillingGuardian[];
}

/** 請求する選手 1 人分の指定 */
export interface PeriodBillingSelection {
  player: BillingPlayer;
  /** 請求先の保護者 */
  guardianUserId: string;
  /** この選手の会費 */
  amount: number;
}

/** 作成する請求 1 通（保護者 1 人あて） */
export interface PeriodInvoiceDraft {
  targetUserId: string;
  items: { playerId: string; description: string; amount: number }[];
  total: number;
}

/** 選手の会費を求める（学年別の金額があればその金額、なければ基本の金額） */
export function getFeeAmountForGrade(
  baseAmount: number,
  gradeAmounts: GradeAmount[],
  grade: number | null | undefined
): number {
  if (grade === null || grade === undefined) return baseAmount;
  return gradeAmounts.find((row) => row.grade === grade)?.amount ?? baseAmount;
}

/** 学年の表示（学年が未設定なら空文字） */
export function formatGrade(grade: number | null | undefined): string {
  return grade === null || grade === undefined ? "" : `${grade}年`;
}

/**
 * 選手ごとの請求先の初期値を決める。
 * 兄弟が同じ請求にまとまるように、その選手の保護者のうち、担当する選手が最も多い人を選ぶ。
 * 同じ人数なら、紐づけを先に登録した人を選ぶ。保護者がいない選手は null
 */
export function chooseDefaultGuardians(
  players: BillingPlayer[]
): Record<string, string | null> {
  const childCounts = new Map<string, number>();
  const firstLinkedAt = new Map<string, string>();
  for (const player of players) {
    for (const guardian of player.guardians) {
      childCounts.set(
        guardian.userId,
        (childCounts.get(guardian.userId) ?? 0) + 1
      );
      const current = firstLinkedAt.get(guardian.userId);
      if (current === undefined || guardian.linkedAt < current)
        firstLinkedAt.set(guardian.userId, guardian.linkedAt);
    }
  }

  const result: Record<string, string | null> = {};
  for (const player of players) {
    const sorted = [...player.guardians].sort(
      (a, b) =>
        (childCounts.get(b.userId) ?? 0) - (childCounts.get(a.userId) ?? 0) ||
        // 兄弟で同じ人を選ぶため、その保護者がチームで最初に紐づけを登録した日時で比べる
        (firstLinkedAt.get(a.userId) ?? "").localeCompare(
          firstLinkedAt.get(b.userId) ?? ""
        ) ||
        a.userId.localeCompare(b.userId)
    );
    result[player.id] = sorted[0]?.userId ?? null;
  }
  return result;
}

/** 明細の名前（例: 会費（4年 山田太郎）） */
export function buildPeriodItemDescription(
  feeName: string,
  player: Pick<BillingPlayer, "name" | "grade">
): string {
  const grade = formatGrade(player.grade);
  return `${feeName}（${grade ? `${grade} ` : ""}${player.name}）`;
}

/**
 * 選手ごとの指定から、保護者ごとの請求を組み立てる。
 * 同じ保護者あての選手は 1 通にまとめる。請求の順番・明細の順番は、指定の順番のまま
 */
export function buildPeriodInvoices(
  selections: PeriodBillingSelection[],
  feeName: string
): PeriodInvoiceDraft[] {
  const drafts = new Map<string, PeriodInvoiceDraft>();
  for (const selection of selections) {
    let draft = drafts.get(selection.guardianUserId);
    if (!draft) {
      draft = { targetUserId: selection.guardianUserId, items: [], total: 0 };
      drafts.set(selection.guardianUserId, draft);
    }
    draft.items.push({
      playerId: selection.player.id,
      description: buildPeriodItemDescription(feeName, selection.player),
      amount: selection.amount,
    });
    draft.total += selection.amount;
  }
  return [...drafts.values()];
}

/** 入力中の学年別の金額（金額は文字列のまま持つ。空欄は「基本の金額を使う」） */
export type GradeAmountInputs = Record<number, string>;

/**
 * 入力中の学年別の金額を登録用の値に変換する。空欄の学年は含めない。
 * 入力に誤りがあれば error にメッセージを入れて返す
 */
export function buildGradeAmounts(
  inputs: GradeAmountInputs,
  grades: number[]
): { amounts: GradeAmount[]; error: null } | { amounts: null; error: string } {
  const amounts: GradeAmount[] = [];
  for (const grade of grades) {
    const text = (inputs[grade] ?? "")
      .normalize("NFKC")
      .replace(/[,\s¥円]/g, "");
    if (text === "") continue;
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) {
      return {
        amounts: null,
        error: `${grade}年の金額を 0 以上の整数で入力してください`,
      };
    }
    amounts.push({ grade, amount: Number(text) });
  }
  return { amounts, error: null };
}
