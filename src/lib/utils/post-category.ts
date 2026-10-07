import type { PostCategory } from "@/types";

/**
 * 連絡（posts）のカテゴリと、投稿者の表示
 *
 * - カテゴリの値・ラベル・色は、連絡一覧・ホームの「最新の連絡」・新規投稿・編集で共用する
 * - 「アプリ」（app）は、個人ではなくアプリからの連絡として表示するカテゴリ。
 *   選べるのはチーム管理者（team_members.is_admin）だけ。
 *   posts.author_id には実際に投稿した人を保存するが、画面・通知には出さず「アプリ」と表示する
 */

/** アプリからの連絡のカテゴリの値 */
export const APP_POST_CATEGORY = "app" satisfies PostCategory;

/** アプリからの連絡の投稿者の表示名 */
export const APP_AUTHOR_NAME = "アプリ";

/** アプリからの連絡の投稿者のアイコン（アプリのロゴ。個人のものではない） */
export const APP_AUTHOR_ICON_SRC = "/icons/icon-192x192.png";

/** カテゴリの表示順・ラベル・バッジの色（選択肢は「その他」の右に「アプリ」） */
export const POST_CATEGORIES: readonly {
  value: PostCategory;
  label: string;
  className: string;
}[] = [
  {
    value: "practice",
    label: "練習",
    className: "bg-green-100 text-green-700",
  },
  { value: "game", label: "試合", className: "bg-orange-100 text-orange-700" },
  { value: "admin", label: "事務連絡", className: "bg-blue-100 text-blue-700" },
  {
    value: "accounting",
    label: "会計",
    className: "bg-purple-100 text-purple-700",
  },
  { value: "other", label: "その他", className: "bg-gray-100 text-gray-700" },
  {
    value: APP_POST_CATEGORY,
    label: "アプリ",
    className: "bg-sky-100 text-sky-700",
  },
];

/** カテゴリの値 → ラベル・色（未知の値は undefined） */
export const POST_CATEGORY_CONFIG: Readonly<
  Record<string, { label: string; className: string }>
> = Object.fromEntries(
  POST_CATEGORIES.map((c) => [
    c.value,
    { label: c.label, className: c.className },
  ])
);

/** アプリからの連絡か */
export function isAppPost(category: string | null | undefined): boolean {
  return category === APP_POST_CATEGORY;
}

/**
 * 投稿・編集の画面で選べるカテゴリ。
 * 「アプリ」はチーム管理者だけに出す。編集中の投稿がすでに「アプリ」のときは、
 * チーム管理者以外（投稿者本人・監督）が編集しても今のカテゴリを保てるよう出す
 */
export function getSelectablePostCategories(params: {
  isTeamAdmin: boolean;
  currentCategory?: string | null;
}): { value: PostCategory; label: string }[] {
  return POST_CATEGORIES.filter(
    (c) =>
      c.value !== APP_POST_CATEGORY ||
      params.isTeamAdmin ||
      isAppPost(params.currentCategory)
  ).map(({ value, label }) => ({ value, label }));
}

/**
 * 画面・通知に出す投稿者名。アプリからの連絡は個人名の代わりに「アプリ」。
 * それ以外は表示名（なければ fallback）
 */
export function getPostAuthorName(
  category: string | null | undefined,
  displayName: string | null | undefined,
  fallback = "不明"
): string {
  if (isAppPost(category)) return APP_AUTHOR_NAME;
  return displayName || fallback;
}
