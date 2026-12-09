/**
 * 1ユーザー1チーム制限（要件定義書 F-AUTH-007）の案内文
 *
 * 当面は制限を維持する（オーナー決定 2026-12-09、Issue #121、ADR-0122）。複数チームへの所属は
 * 許可しないため、移籍・きょうだいが別チームのケースで詰まらないよう、招待ページと参加 API の
 * エラーで手順を案内する。画面と API で文面がずれないよう、ここに集約する
 */

/** 移籍するときの手順（先に退会してから申し込む） */
export const ONE_TEAM_LIMIT_TRANSFER_NOTE =
  "別のチームに所属している間は参加できません。移籍する場合は、先に現在のチームを退会してから、もう一度招待リンクを開いてお申し込みください。";

/** きょうだいが別々のチームに所属している場合の案内（アカウントを分ける） */
export const ONE_TEAM_LIMIT_SIBLING_NOTE =
  "お子さまが別々のチームに所属している場合は、保護者の方ごとに別のアカウントでご登録ください。";

/** 参加 API（/api/teams/join）が別チーム在籍中の人に返すエラー文 */
export const ONE_TEAM_LIMIT_ERROR_MESSAGE = `${ONE_TEAM_LIMIT_TRANSFER_NOTE}${ONE_TEAM_LIMIT_SIBLING_NOTE}`;
