/**
 * プレー結果コードの分類（打席結果か、打席の途中の走者のプレーか）
 *
 * 成績集計・スコアシート・ライブ入力の復元・速報表示で同じ分類を使うため、ここに集約する。
 * 公開 API の行（result が文字列のまま）でも使えるよう、判定は string で受ける。
 * React・Supabase に依存しない。
 */

/**
 * 投球（暴投・捕逸）による走者の進塁
 * アウトにならず、生還しても打点は付かない。盗塁にも数えない。
 * wild_pitch_advance は 2026-10-05 以前に記録した旧形式の暴投（読み取りは wild_pitch と同じ扱い）
 */
export const PITCH_ADVANCE_RESULTS: ReadonlySet<string> = new Set([
  "wild_pitch",
  "passed_ball",
  "wild_pitch_advance",
]);

/**
 * 盗塁以外での走者の進塁（暴投・捕逸・牽制悪送球）
 * 走者ごとに進塁先を選んで記録する。アウトにならず、生還しても打点は付かない。盗塁にも数えない
 */
export const RUNNER_ADVANCE_RESULTS: ReadonlySet<string> = new Set([
  ...PITCH_ADVANCE_RESULTS,
  "pickoff_error",
]);

/**
 * 走者のプレー（打席の途中のプレー。自チームの攻撃中は batter_id に走者が入る）
 * 打席結果ではないため、打数・打席・安打などの打撃成績には含めない
 */
export const RUNNER_PLAY_RESULTS: ReadonlySet<string> = new Set([
  "stolen_base",
  "caught_stealing",
  "picked_off",
  ...RUNNER_ADVANCE_RESULTS,
]);

/**
 * 打席が継続するプレー（打者が変わらない）
 * 走者のプレーと、打席途中の特殊プレー（相手投手交代）。現在の打者の判定・打順の復元に使わない
 */
export const AT_BAT_CONTINUING_RESULTS: ReadonlySet<string> = new Set([
  ...RUNNER_PLAY_RESULTS,
  "opponent_pitcher_change",
]);

/** 投球（暴投・捕逸）による走者の進塁か（旧形式の wild_pitch_advance を含む） */
export function isPitchAdvanceResult(result: string): boolean {
  return PITCH_ADVANCE_RESULTS.has(result);
}

/** 盗塁以外での走者の進塁（暴投・捕逸・牽制悪送球。旧形式の wild_pitch_advance を含む）か */
export function isRunnerAdvanceResult(result: string): boolean {
  return RUNNER_ADVANCE_RESULTS.has(result);
}

/** 暴投か（旧形式の wild_pitch_advance を含む） */
export function isWildPitchResult(result: string): boolean {
  return result === "wild_pitch" || result === "wild_pitch_advance";
}

/** 走者のプレー（盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球）か */
export function isRunnerPlayResult(result: string): boolean {
  return RUNNER_PLAY_RESULTS.has(result);
}

/** 打席が継続するプレー（走者のプレー・相手投手交代）か */
export function isAtBatContinuingResult(result: string): boolean {
  return AT_BAT_CONTINUING_RESULTS.has(result);
}
