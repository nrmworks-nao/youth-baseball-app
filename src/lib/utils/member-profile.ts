/**
 * スタッフプロフィール（経歴・意気込み）の最大文字数。
 * API（/api/teams/members/profile）とフォーム（スタッフ詳細ページ）の両方で使用し、
 * サーバー側の検証値とクライアント側の入力制限（maxLength）を単一ソース化する。
 */
export const PROFILE_FIELD_MAX_LENGTH = 500;

/**
 * メンバー表示名（users.display_name）の最大文字数。
 * API（/api/teams/members/display-name）とメンバー管理フォームの両方で使用する。
 */
export const DISPLAY_NAME_MAX_LENGTH = 50;
