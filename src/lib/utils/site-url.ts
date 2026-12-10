/**
 * サイトの公開 URL（OGP 画像などの絶対 URL の基準）を返す。
 *
 * 優先順:
 *   1. NEXT_PUBLIC_APP_URL（設定されていれば最優先）
 *   2. Vercel の Preview では、そのデプロイの URL（VERCEL_URL）
 *   3. Vercel の本番ドメイン（VERCEL_PROJECT_PRODUCTION_URL）
 *   4. VERCEL_URL
 *   5. http://localhost:3000（ローカル）
 * VERCEL_* は Vercel が自動で設定する値で、スキーム（https://）が付いていない。
 */
type SiteUrlEnv = Partial<
  Record<
    | "NEXT_PUBLIC_APP_URL"
    | "VERCEL_ENV"
    | "VERCEL_URL"
    | "VERCEL_PROJECT_PRODUCTION_URL",
    string | undefined
  >
>;

const LOCAL_SITE_URL = "http://localhost:3000";

function withScheme(host: string): string {
  return /^https?:\/\//.test(host) ? host : `https://${host}`;
}

/** 実行環境の値（process.env のキーは 1 つずつ名前で読む。NEXT_PUBLIC_* はビルド時に埋め込まれるため） */
function readSiteUrlEnv(): SiteUrlEnv {
  return {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  };
}

export function getSiteUrl(env: SiteUrlEnv = readSiteUrlEnv()): string {
  const candidates = [
    env.NEXT_PUBLIC_APP_URL,
    env.VERCEL_ENV === "preview" ? env.VERCEL_URL : undefined,
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_URL,
  ];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (!value) continue;
    try {
      return new URL(withScheme(value)).origin;
    } catch {
      // URL として解釈できない値は使わず、次の候補へ
    }
  }
  return LOCAL_SITE_URL;
}
