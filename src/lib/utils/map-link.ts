/**
 * 予定の「場所」「集合場所」の地図リンク（Google マップ）
 *
 * 入力の検証（保存前）と、表示時のリンク先の決定を行う純粋関数。
 * DB の CHECK 制約（events_location_map_url_format / events_meeting_place_map_url_format、
 * マイグレーション 20260928000005）と同じ基準にする。
 */

/** 地図リンクの最大文字数（DB の CHECK 制約 char_length <= 2000 と同じ） */
export const MAP_URL_MAX_LENGTH = 2000;

/**
 * 受け付ける Google マップの URL（DB の CHECK 制約と同じ正規表現。大文字小文字は区別しない）
 *
 * maps.app.goo.gl/… / goo.gl/maps… / (www.)google.com/maps… / (www.)google.co.jp/maps… /
 * maps.google.com… / maps.google.co.jp…
 * ホストの直後は / ? # か文字列の終わりに限り、「maps.google.com.example.com」
 * 「google.com/mapsx」のようななりすまし・ポート・ユーザー情報付きを通さない。
 */
const MAP_URL_PATTERN =
  /^https:\/\/(maps\.app\.goo\.gl\/|goo\.gl\/maps([/?#]|$)|(www\.)?google\.(com|co\.jp)\/maps([/?#]|$)|maps\.google\.(com|co\.jp)([/?#]|$))/i;

/**
 * 空白・制御文字を含むか（DB の [[:space:][:cntrl:]] に相当。
 * JS の \s は全角空白も含むため DB より厳しい側に倒れる）
 */
function hasWhitespaceOrControl(value: string): boolean {
  if (/\s/.test(value)) return true;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    // C0 制御文字（0x00〜0x1F）・DEL（0x7F）・C1 制御文字（0x80〜0x9F）
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export const MAP_URL_ERROR_MESSAGES = {
  tooLong: `地図リンクは${MAP_URL_MAX_LENGTH}文字以内で入力してください`,
  invalid:
    "地図リンクは Google マップの共有リンク（https://maps.app.goo.gl/… など）を貼り付けてください",
} as const;

export type MapUrlValidationResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

/**
 * 地図リンクの入力を検証し、保存する値にする
 *
 * 前後の空白は取り除き、空欄は null（未設定）にする。
 * 不正な値は ok: false と日本語のエラーメッセージを返す。
 */
export function normalizeMapUrl(input: string): MapUrlValidationResult {
  const value = input.trim();
  if (value === "") return { ok: true, value: null };
  // DB の char_length（コードポイント数）と同じ数え方にする
  if (Array.from(value).length > MAP_URL_MAX_LENGTH) {
    return { ok: false, error: MAP_URL_ERROR_MESSAGES.tooLong };
  }
  if (!isValidMapUrl(value)) {
    return { ok: false, error: MAP_URL_ERROR_MESSAGES.invalid };
  }
  return { ok: true, value };
}

/** ホストだけで Google マップと判断できるもの（共有用の短縮リンク。パスは問わない） */
const MAP_ONLY_HOSTS = new Set(["maps.app.goo.gl"]);

/**
 * パスが /（パスなし・/?q=…）か /maps（または /maps/…）のときだけ Google マップと判断できるもの
 * （/url などのリダイレクト経路を通さない）
 */
const MAPS_ROOT_OR_PATH_HOSTS = new Set(["maps.google.com", "maps.google.co.jp"]);

/** パスが /maps（または /maps/…）のときだけ Google マップと判断できるもの */
const MAPS_PATH_HOSTS = new Set([
  "goo.gl",
  "google.com",
  "www.google.com",
  "google.co.jp",
  "www.google.co.jp",
]);

/**
 * ブラウザと同じ正規化（WHATWG URL）をしたあとも Google マップを指すか
 *
 * 正規表現は文字列の見た目で判定するため、「https://goo.gl/maps/../abcd」
 * 「https://goo.gl/maps/%2e%2e/abcd」「https://google.com/maps/../url?q=…」のように
 * パスに .. を含むと検証を通ってしまい、ブラウザで開くと https://goo.gl/abcd（汎用の短縮 URL）や
 * Google のリダイレクトページになる。正規化後の hostname と pathname で再判定して弾く。
 */
function pointsToGoogleMaps(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") {
    return false;
  }
  const host = url.hostname;
  const isMapsPath = url.pathname === "/maps" || url.pathname.startsWith("/maps/");
  if (MAP_ONLY_HOSTS.has(host)) return true;
  if (MAPS_ROOT_OR_PATH_HOSTS.has(host)) return url.pathname === "/" || isMapsPath;
  if (MAPS_PATH_HOSTS.has(host)) return isMapsPath;
  return false;
}

/**
 * 保存できる地図リンクかどうか（前後の空白は許さない。表示前の再確認にも使う）
 *
 * DB の CHECK 制約と同じ正規表現に加えて、正規化後の URL でも Google マップを指すかを確認する
 * （アプリ側は DB より厳しく検証する）。
 */
export function isValidMapUrl(value: string): boolean {
  if (Array.from(value).length > MAP_URL_MAX_LENGTH) return false;
  if (hasWhitespaceOrControl(value)) return false;
  if (!MAP_URL_PATTERN.test(value)) return false;
  return pointsToGoogleMaps(value);
}

/**
 * 表示時に開く地図の URL
 *
 * 地図リンクがあり、形式が正しければそれを開く。なければ名前で Google マップを検索する。
 */
export function buildMapHref(name: string, mapUrl?: string | null): string {
  if (mapUrl && isValidMapUrl(mapUrl)) return mapUrl;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`;
}

/** 地図リンクだけ入れて名前が空のときのエラー（名前がないと地図リンクを表示する場所がないため） */
export const MAP_URL_WITHOUT_NAME_MESSAGES = {
  location: "地図リンクを入れる場合は、場所も入力してください",
  meetingPlace: "地図リンクを入れる場合は、集合場所も入力してください",
} as const;

export type EventMapUrlsValidationResult =
  | { ok: true; locationMapUrl: string | null; meetingPlaceMapUrl: string | null }
  | { ok: false; locationMapUrlError: string | null; meetingPlaceMapUrlError: string | null };

/**
 * 予定の作成・編集フォームの地図リンク2つ（場所・集合場所）を検証し、保存する値にする
 *
 * - 空欄は null（未設定）
 * - 形式・長さが不正ならエラー
 * - 地図リンクがあるのに対応する名前（場所・集合場所）が空ならエラー
 * - includeMeetingPlace = false（練習なし）のときは集合場所の地図リンクを検証せず null にする
 */
export function validateEventMapUrls(input: {
  location: string;
  locationMapUrl: string;
  meetingPlace: string;
  meetingPlaceMapUrl: string;
  includeMeetingPlace: boolean;
}): EventMapUrlsValidationResult {
  const location = normalizeMapUrl(input.locationMapUrl);
  const meetingPlace: MapUrlValidationResult = input.includeMeetingPlace
    ? normalizeMapUrl(input.meetingPlaceMapUrl)
    : { ok: true, value: null };

  const locationMapUrlError = !location.ok
    ? location.error
    : location.value && !input.location.trim()
      ? MAP_URL_WITHOUT_NAME_MESSAGES.location
      : null;
  const meetingPlaceMapUrlError = !meetingPlace.ok
    ? meetingPlace.error
    : meetingPlace.value && !input.meetingPlace.trim()
      ? MAP_URL_WITHOUT_NAME_MESSAGES.meetingPlace
      : null;

  if (!location.ok || !meetingPlace.ok || locationMapUrlError || meetingPlaceMapUrlError) {
    return { ok: false, locationMapUrlError, meetingPlaceMapUrlError };
  }
  return { ok: true, locationMapUrl: location.value, meetingPlaceMapUrl: meetingPlace.value };
}
