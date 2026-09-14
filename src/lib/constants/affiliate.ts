/**
 * ショップのアフィリエイト広告表示に関する定数
 *
 * アフィリエイト収益の還元先はチームによって異なる。
 * 還元先の判定は teams テーブルにフラグを持たせず、最もシンプルに team_id の定数で行う。
 */

/** アフィリエイト収益がチームの活動資金に還元されるチームの team_id（現状は亀山クラブのみ） */
export const TEAM_FUND_AFFILIATE_TEAM_IDS: readonly string[] = [
  "c336d97a-8f70-4f5d-b0ac-3db9f10c27d5", // 亀山クラブ
];

/** アフィリエイト収益がチームの活動資金に還元されるチームか */
export function isTeamFundAffiliateTeam(teamId: string | null | undefined): boolean {
  return teamId != null && TEAM_FUND_AFFILIATE_TEAM_IDS.includes(teamId);
}

/** 還元先ごとの説明文（long: 商品一覧のバナー用、short: 商品詳細の購入リンク上の注記用） */
const AFFILIATE_DESCRIPTIONS = {
  teamFund: {
    long: "こちらのリンクから商品を購入すると、価格の1〜5%がチームの活動資金に還元されます。皆さまのお買い物がチームの支援につながります。",
    short: "購入金額の1〜5%がチームの活動資金に還元されます。",
  },
  siteFund: {
    long: "こちらのリンクから商品を購入すると、価格の1〜5%がサイトの運営費で使われます。ご協力よろしくお願いします。",
    short: "購入金額の1〜5%がサイトの運営費に使われます。",
  },
} as const;

/** チームに応じたアフィリエイトの説明文を返す（チーム未選択時はサイト運営費の文言） */
export function getAffiliateDescription(
  teamId: string | null | undefined,
  variant: "long" | "short"
): string {
  return (isTeamFundAffiliateTeam(teamId) ? AFFILIATE_DESCRIPTIONS.teamFund : AFFILIATE_DESCRIPTIONS.siteFund)[variant];
}
