import type { JwtPayload } from "@supabase/supabase-js";

/**
 * アクセストークン（JWT）の中身から取り出したログイン中のユーザー。
 *
 * supabase.auth.getUser() は呼ぶたびに Supabase Auth（/auth/v1/user）へ問い合わせるため、
 * ユーザー ID などを知りたいだけの箇所では getClaims() を使う。このプロジェクトの JWT は ES256
 * （非対称鍵）で署名されており、getClaims() は公開鍵（JWKS。10 分キャッシュ）で署名と有効期限を
 * ローカルで検証する（認証サーバーへは問い合わせない）。
 * getSession() の値をそのまま信用するのとは違い、改ざんされたトークンは検証で弾かれる。
 */
export interface AuthClaimsUser {
  id: string;
  /** トークン発行時点のメールアドレス（最新の値が必要な箇所は getUser() を使う） */
  email: string | null;
  /** トークン発行時点の user_metadata.display_name */
  displayName: string | null;
}

/** getClaims() の結果からユーザーを取り出す（ログインしたユーザーのトークンでなければ null） */
export function claimsToUser(claims: JwtPayload | null | undefined): AuthClaimsUser | null {
  if (!claims || typeof claims.sub !== "string" || claims.sub === "") return null;
  // anon キーなど、ログインしたユーザー以外のトークンは受け付けない
  if (claims.role !== "authenticated") return null;
  const displayName = claims.user_metadata?.display_name;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" && claims.email !== "" ? claims.email : null,
    displayName: typeof displayName === "string" ? displayName : null,
  };
}

/** getClaims を持つ supabase.auth（テストで差し替えられるよう最小限） */
export interface ClaimsSource {
  getClaims(jwt?: string): Promise<{ data: { claims: JwtPayload } | null; error: unknown }>;
}

/**
 * ログイン中のユーザーを返す関数を作る。同時に呼ばれた分（1 回の画面表示で複数の部品が呼ぶ）は
 * 1 回の getClaims() にまとめる。未ログイン・検証失敗は null。
 */
export function createAuthUserReader(getSource: () => ClaimsSource): () => Promise<AuthClaimsUser | null> {
  let inflight: Promise<AuthClaimsUser | null> | null = null;
  return () => {
    if (!inflight) {
      inflight = getSource()
        .getClaims()
        .then(({ data, error }) => (error || !data ? null : claimsToUser(data.claims)))
        .catch(() => null)
        .finally(() => {
          inflight = null;
        });
    }
    return inflight;
  };
}
