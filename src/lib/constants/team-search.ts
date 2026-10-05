/**
 * チーム検索・チーム間連携（他チームの基本情報）の上限値
 */

/** チーム検索 API（/api/teams/search）が1回に返すチーム数。続きは「もっと見る」で取得する */
export const TEAM_SEARCH_PAGE_SIZE = 50;

/** チーム検索のキーワードの最大文字数 */
export const TEAM_SEARCH_KEYWORD_MAX_LENGTH = 100;

/** チーム検索の地域・リーグの最大文字数（選択肢の値より十分長い値） */
export const TEAM_SEARCH_FILTER_MAX_LENGTH = 50;

/** チーム検索の取得開始位置（offset）の上限（ページ送りの悪用で重いクエリを投げられないようにする） */
export const TEAM_SEARCH_MAX_OFFSET = 10000;

/**
 * /api/teams/basic-info に1回で渡せるチーム ID の上限。
 * これを超える場合、呼び出し側（src/lib/supabase/queries/inter-team.ts）はこの件数ごとに分けて問い合わせる
 */
export const TEAM_BASIC_INFO_MAX_IDS = 200;

/** 相手チーム名が取れなかったときの表示（メッセージ一覧・練習試合一覧） */
export const TEAM_NAME_UNAVAILABLE_LABEL = "チーム名を取得できませんでした";
