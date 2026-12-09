/**
 * 招待コードの生成と既定の有効期限
 *
 * 招待コードは「所持＝参加資格」という認可の根拠（findTeamByValidInviteCode で検証）なので、
 * 推測できない乱数で作り、既定で失効するようにする。生成箇所ごとに実装が分かれると
 * 片方だけ弱い乱数・無期限のまま残る事故が起きるため、チーム作成 API と設定画面の再発行は
 * 必ず本ファイルの関数を通すこと。
 */

/** 招待コードに使う文字（紛らわしい 0・1・I・O・i・l・o を除いた英数字） */
export const INVITE_CODE_CHARS =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

/** 招待コードの桁数（既存チームのコードと同じ形式を保つ） */
export const INVITE_CODE_LENGTH = 10;

/**
 * 招待リンクの既定の有効期限（日数）
 *
 * 入団の案内から保護者が登録を終えるまで（体験〜入団の手続きでおおむね数週間）は使え、
 * かつリンクが漏れても半永久的には使えない長さとして 30 日にしている。
 * 期限が切れたら設定画面の再発行で新しいリンクを作る。
 */
export const INVITE_EXPIRY_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 暗号学的に安全な乱数（Web Crypto）で招待コードを生成する
 *
 * 1 バイト（0〜255）を文字数で割った余りをそのまま使うと先頭側の文字が出やすくなるため、
 * 文字数の倍数に収まらない値は捨てて引き直す（棄却サンプリング）。
 */
export function createInviteCode(): string {
  const charCount = INVITE_CODE_CHARS.length;
  // 256 未満で charCount の最大の倍数。これ以上の値は偏りの原因になるので使わない
  const limit = 256 - (256 % charCount);
  let code = "";
  while (code.length < INVITE_CODE_LENGTH) {
    const bytes = new Uint8Array(INVITE_CODE_LENGTH * 2);
    globalThis.crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= limit) continue;
      code += INVITE_CODE_CHARS.charAt(byte % charCount);
      if (code.length === INVITE_CODE_LENGTH) break;
    }
  }
  return code;
}

/** 招待リンクの既定の有効期限（発行時刻から INVITE_EXPIRY_DAYS 日後）を ISO 文字列で返す */
export function getDefaultInviteExpiry(now: Date = new Date()): string {
  return new Date(now.getTime() + INVITE_EXPIRY_DAYS * DAY_MS).toISOString();
}
