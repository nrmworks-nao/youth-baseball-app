import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * LINE 認証 API（/api/auth/line）の、初期パスワードの鍵（LINE_CHANNEL_SECRET）に関するテスト
 *
 * - 鍵が未設定のとき、新規ユーザーを作らずに 500 で止まる（固定文字列で代用しない。Issue #130）
 * - 鍵が設定済みなら、新規ユーザーの作成は従来どおり（初期パスワードは鍵と LINE ユーザー ID の HMAC）
 * - 既存の LINE ユーザーのログインは、鍵の有無に関係なく従来どおり
 *
 * Supabase のクライアント（createClient）・users の逆引き（getLoginUserState）・LINE API（fetch）を差し替える
 */

const CHANNEL_SECRET = "test-channel-secret";
const LINE_USER_ID = "U1234567890abcdef";
const DUMMY_EMAIL = `line_${LINE_USER_ID}@line.youth-baseball.local`;
const EXISTING_AUTH_USER_ID = "auth-user-existing";
const NEW_AUTH_USER_ID = "auth-user-new";

type CreateUserArgs = {
  email: string;
  password: string;
  email_confirm: boolean;
  user_metadata: Record<string, unknown>;
};

type FakeState = {
  /** line_id の逆引きで返す本人の行（null = 未登録） */
  existingUser: Record<string, unknown> | null;
  /** 既存ユーザーの auth 側の現在のメール */
  existingAuthEmail: string;
  createUserCalls: CreateUserArgs[];
  generateLinkEmails: string[];
  getUserByIdCalls: string[];
  upserts: Record<string, unknown>[];
};

let state: FakeState;

function createFakeClient() {
  return {
    auth: {
      admin: {
        getUserById: async (id: string) => {
          state.getUserByIdCalls.push(id);
          return { data: { user: { id, email: state.existingAuthEmail } }, error: null };
        },
        createUser: async (args: CreateUserArgs) => {
          state.createUserCalls.push(args);
          return { data: { user: { id: NEW_AUTH_USER_ID } }, error: null };
        },
        generateLink: async ({ email }: { email: string }) => {
          state.generateLinkEmails.push(email);
          return { data: { properties: { hashed_token: `hash:${email}` } }, error: null };
        },
      },
      verifyOtp: async ({ token_hash }: { token_hash: string }) => {
        const email = token_hash.replace("hash:", "");
        const id = state.existingUser ? EXISTING_AUTH_USER_ID : NEW_AUTH_USER_ID;
        return {
          data: {
            session: {
              access_token: "access-token",
              refresh_token: "refresh-token",
              user: { id, email },
            },
          },
          error: null,
        };
      },
    },
    from: (table: string) => {
      if (table !== "users") throw new Error(`unexpected table: ${table}`);
      return {
        upsert: async (row: Record<string, unknown>) => {
          state.upserts.push(row);
          return { error: null };
        },
      };
    },
  };
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => createFakeClient(),
}));

vi.mock("@/lib/supabase/login-destination", () => ({
  getLoginUserState: async () => ({
    ok: true,
    user: state.existingUser,
    memberships: state.existingUser ? [{ is_active: true, left_at: null }] : [],
  }),
  getLoginDestination: async () => "/onboarding",
}));

const { POST } = await import("./route");

function buildRequest() {
  return new Request("http://localhost/api/auth/line", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken: "liff-access-token" }),
  });
}

function hmac(secret: string) {
  return crypto.createHmac("sha256", secret).update(LINE_USER_ID).digest("hex");
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  process.env.LINE_CHANNEL_SECRET = CHANNEL_SECRET;
  state = {
    existingUser: null,
    existingAuthEmail: "parent@example.com",
    createUserCalls: [],
    generateLinkEmails: [],
    getUserByIdCalls: [],
    upserts: [],
  };
  // LINE のプロフィール API（アクセストークンの検証）
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(
        JSON.stringify({ userId: LINE_USER_ID, displayName: "テスト太郎" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )
  );
  // ルートが出すエラーログをテスト出力に流さない
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.LINE_CHANNEL_SECRET;
});

describe("POST /api/auth/line - LINE_CHANNEL_SECRET が未設定", () => {
  it("新規ユーザーは作成せず 500 で止まる（セッションも発行しない）", async () => {
    delete process.env.LINE_CHANNEL_SECRET;

    const res = await POST(buildRequest());

    expect(res.status).toBe(500);
    const json = (await res.json()) as { error?: string; session?: unknown };
    expect(json.error).toContain("LINE_CHANNEL_SECRET");
    expect(json.session).toBeUndefined();
    expect(state.createUserCalls).toHaveLength(0);
    expect(state.generateLinkEmails).toHaveLength(0);
    expect(state.upserts).toHaveLength(0);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("空文字・空白だけの値も未設定として扱い、新規ユーザーを作成しない", async () => {
    for (const value of ["", "   "]) {
      process.env.LINE_CHANNEL_SECRET = value;

      const res = await POST(buildRequest());

      expect(res.status).toBe(500);
    }
    expect(state.createUserCalls).toHaveLength(0);
    expect(state.generateLinkEmails).toHaveLength(0);
  });

  it("既存の LINE ユーザーは従来どおりログインできる（鍵を使わない）", async () => {
    delete process.env.LINE_CHANNEL_SECRET;
    state.existingUser = { id: EXISTING_AUTH_USER_ID, line_id: LINE_USER_ID };

    const res = await POST(buildRequest());

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      session: { access_token: string };
      userId: string;
      redirectTo: string;
    };
    expect(json.session.access_token).toBe("access-token");
    expect(json.userId).toBe(EXISTING_AUTH_USER_ID);
    expect(json.redirectTo).toBe("/home");
    expect(state.createUserCalls).toHaveLength(0);
    expect(state.getUserByIdCalls).toEqual([EXISTING_AUTH_USER_ID]);
    // 実メールに変更済みでも、auth 側の現在のメールでセッションを作る
    expect(state.generateLinkEmails).toEqual(["parent@example.com"]);
  });
});

describe("POST /api/auth/line - LINE_CHANNEL_SECRET が設定済み", () => {
  it("新規ユーザーを従来どおり作成し、セッションを発行する", async () => {
    const res = await POST(buildRequest());

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      session: { access_token: string; refresh_token: string };
      userId: string;
      redirectTo: string;
    };
    expect(json.session.access_token).toBe("access-token");
    expect(json.userId).toBe(NEW_AUTH_USER_ID);
    expect(json.redirectTo).toBe("/onboarding");

    expect(state.createUserCalls).toHaveLength(1);
    const created = state.createUserCalls[0];
    expect(created.email).toBe(DUMMY_EMAIL);
    expect(created.email_confirm).toBe(true);
    expect(created.user_metadata.line_id).toBe(LINE_USER_ID);
    expect(state.generateLinkEmails).toEqual([DUMMY_EMAIL]);
    expect(state.upserts).toHaveLength(1);
    expect(res.headers.get("set-cookie")).toContain("sb-access-token=access-token");
  });

  it("初期パスワードは設定した鍵と LINE ユーザー ID の HMAC で、固定文字列の鍵のものではない", async () => {
    await POST(buildRequest());

    const { password } = state.createUserCalls[0];
    expect(password).toBe(hmac(CHANNEL_SECRET));
    expect(password).not.toBe(hmac("default-secret"));
  });

  it("既存の LINE ユーザーは従来どおりログインできる（新規作成しない）", async () => {
    state.existingUser = { id: EXISTING_AUTH_USER_ID, line_id: LINE_USER_ID };

    const res = await POST(buildRequest());

    expect(res.status).toBe(200);
    const json = (await res.json()) as { userId: string; redirectTo: string };
    expect(json.userId).toBe(EXISTING_AUTH_USER_ID);
    expect(json.redirectTo).toBe("/home");
    expect(state.createUserCalls).toHaveLength(0);
    expect(state.generateLinkEmails).toEqual(["parent@example.com"]);
  });
});
