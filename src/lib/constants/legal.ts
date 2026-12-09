/**
 * 利用規約・プライバシーポリシーの共通設定
 *
 * 文面（/terms・/privacy）は叩き台で、運営者（オーナー）の最終確認が済むまで
 * LEGAL_IS_DRAFT を true にしておく（ページ上部に「準備中の案」である旨を出す）。
 * 確認が済んだら false にし、内容を変えたときは LEGAL_VERSION（改定日）を更新する。
 */

/** 文面が運営者の最終確認前の案かどうか（true の間はページ上部に案内を出す） */
export const LEGAL_IS_DRAFT = true;

/**
 * 規約・ポリシーの版（最終改定日）。新規登録時に同意した版として記録する
 * （Supabase Auth の user_metadata.terms_version）
 */
export const LEGAL_VERSION = "2026-12-09";

/** ページに表示する制定日・最終改定日 */
export const LEGAL_UPDATED_LABEL = "2026年12月9日";

/** サービス名 */
export const LEGAL_SERVICE_NAME = "Youth Baseball Team Hub";

/** 運営者の表記（個人開発。正式な表記はオーナーが確定する） */
export const LEGAL_OPERATOR_NAME = "NRMWORKS（個人による開発・運営）";

/**
 * 問い合わせ窓口の案内（メールアドレス等の専用窓口はオーナーが確定する。
 * 確定するまではアプリ内の「バグ報告」とチーム管理者経由を案内する）
 */
export const LEGAL_CONTACT_TEXT =
  "ログイン後のメニュー「バグ報告」からご連絡ください。ログインできない場合は、所属チームの管理者を通じてご連絡ください。";

export const TERMS_PATH = "/terms";
export const PRIVACY_PATH = "/privacy";

/**
 * 連絡に添付する画像の公開範囲の注意書き（連絡の作成・編集画面に表示する）
 *
 * 連絡の添付画像は public バケット（post-images）に保存され、URL を知っていればチーム外からも
 * 見られる。アルバム（private バケット）とは公開範囲が違うため、プライバシーポリシー
 * （/privacy の「写真・画像の扱い」）と同じ内容を画面でも案内する。片方だけ変えないこと
 */
export const POST_IMAGE_VISIBILITY_NOTE =
  "添付した画像は、URLを知っていればチームの外の人でも見られる場所に保存されます。お子さまの顔がはっきり写った写真など、チームの外に出したくない画像は、アルバムに登録してください（アルバムの写真はチームのメンバーだけが見られます）。";
