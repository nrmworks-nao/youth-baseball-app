import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * チーム作成API（/api/teams/create）の認可テスト
 *
 * service_role クライアント（createAdminClient）だけを差し替え、
 * トークン検証（resolveRequester → auth.getUser）は本物のヘルパーを通す。
 */

const VALID_TOKEN = "valid-token";
const TOKEN_USER_ID = "user-self";
const OTHER_USER_ID = "user-other";

type MembershipRow = { is_active: boolean; left_at: string | null };

type FakeState = {
  memberships: MembershipRow[];
  membershipsError: { message: string } | null;
  teamInserts: Record<string, unknown>[];
  memberInserts: Record<string, unknown>[];
  getUserCalls: string[];
};

let state: FakeState;

function createFakeAdminClient() {
  return {
    auth: {
      getUser: async (token: string) => {
        state.getUserCalls.push(token);
        if (token === VALID_TOKEN) {
          return { data: { user: { id: TOKEN_USER_ID } }, error: null };
        }
        return { data: { user: null }, error: { message: "invalid JWT" } };
      },
    },
    from: (table: string) => {
      if (table === "team_members") {
        return {
          select: () => ({
            eq: async () => ({
              data: state.membershipsError ? null : state.memberships,
              error: state.membershipsError,
            }),
          }),
          insert: (payload: Record<string, unknown>) => {
            state.memberInserts.push(payload);
            return {
              select: () => ({
                single: async () => ({ data: { id: "member-1", ...payload }, error: null }),
              }),
            };
          },
        };
      }
      if (table === "teams") {
        return {
          insert: (payload: Record<string, unknown>) => {
            state.teamInserts.push(payload);
            return {
              select: () => ({
                single: async () => ({ data: { id: "team-1", ...payload }, error: null }),
              }),
            };
          },
          delete: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  };
}

vi.mock("@/lib/supabase/api-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase/api-auth")>();
  return {
    ...actual,
    createAdminClient: () => createFakeAdminClient(),
  };
});

const { POST } = await import("./route");

function buildRequest(body: Record<string, unknown>, token?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request("http://localhost/api/teams/create", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  state = {
    memberships: [],
    membershipsError: null,
    teamInserts: [],
    memberInserts: [],
    getUserCalls: [],
  };
});

describe("POST /api/teams/create", () => {
  it("トークンなしは 401 でチームを作成しない", async () => {
    const res = await POST(buildRequest({ name: "テストチーム", userId: TOKEN_USER_ID }));
    expect(res.status).toBe(401);
    expect(state.teamInserts).toHaveLength(0);
    expect(state.memberInserts).toHaveLength(0);
  });

  it("無効なトークンは 401 でチームを作成しない", async () => {
    const res = await POST(buildRequest({ name: "テストチーム" }, "invalid-token"));
    expect(res.status).toBe(401);
    expect(state.getUserCalls).toEqual(["invalid-token"]);
    expect(state.teamInserts).toHaveLength(0);
    expect(state.memberInserts).toHaveLength(0);
  });

  it("body の userId がトークンのユーザーと異なる場合は 403 でチームを作成しない", async () => {
    const res = await POST(
      buildRequest({ name: "テストチーム", userId: OTHER_USER_ID }, VALID_TOKEN)
    );
    expect(res.status).toBe(403);
    expect(state.teamInserts).toHaveLength(0);
    expect(state.memberInserts).toHaveLength(0);
  });

  it("本人のトークンならトークンのユーザーを作成者・管理者として作成する", async () => {
    const res = await POST(
      buildRequest(
        { name: "  テストチーム  ", region: "東京", permissionGroup: "coach" },
        VALID_TOKEN
      )
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { success: boolean; team: { id: string } };
    expect(json.success).toBe(true);
    expect(json.team.id).toBe("team-1");

    expect(state.teamInserts).toHaveLength(1);
    expect(state.teamInserts[0]).toMatchObject({
      name: "テストチーム",
      region: "東京",
      created_by: TOKEN_USER_ID,
    });
    expect(state.memberInserts).toHaveLength(1);
    expect(state.memberInserts[0]).toMatchObject({
      team_id: "team-1",
      user_id: TOKEN_USER_ID,
      permission_group: "coach",
      is_admin: true,
      is_active: true,
    });
  });

  it("body の userId がトークンのユーザーと一致する旧形式のリクエストは作成できる", async () => {
    const res = await POST(
      buildRequest({ name: "テストチーム", userId: TOKEN_USER_ID }, VALID_TOKEN)
    );
    expect(res.status).toBe(200);
    expect(state.teamInserts[0]).toMatchObject({ created_by: TOKEN_USER_ID });
  });

  it("在籍中のチームがある場合は 409 でチームを作成しない", async () => {
    state.memberships = [{ is_active: true, left_at: null }];
    const res = await POST(buildRequest({ name: "テストチーム" }, VALID_TOKEN));
    expect(res.status).toBe(409);
    expect(state.teamInserts).toHaveLength(0);
  });

  it("参加申請の承認待ちがある場合は 409 でチームを作成しない", async () => {
    state.memberships = [{ is_active: false, left_at: null }];
    const res = await POST(buildRequest({ name: "テストチーム" }, VALID_TOKEN));
    expect(res.status).toBe(409);
    expect(state.teamInserts).toHaveLength(0);
  });

  it("退団済みの行だけなら作成できる", async () => {
    state.memberships = [{ is_active: false, left_at: "2026-01-01T00:00:00Z" }];
    const res = await POST(buildRequest({ name: "テストチーム" }, VALID_TOKEN));
    expect(res.status).toBe(200);
    expect(state.teamInserts).toHaveLength(1);
  });

  it("所属状況の取得に失敗した場合は 500 でチームを作成しない", async () => {
    state.membershipsError = { message: "db error" };
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(buildRequest({ name: "テストチーム" }, VALID_TOKEN));
    errorSpy.mockRestore();
    expect(res.status).toBe(500);
    expect(state.teamInserts).toHaveLength(0);
  });

  it("チーム名が空なら 400", async () => {
    const res = await POST(buildRequest({ name: "   " }, VALID_TOKEN));
    expect(res.status).toBe(400);
    expect(state.teamInserts).toHaveLength(0);
  });

  it("招待コードは共通関数の形式（10文字・紛らわしい文字なし）で、30日後の有効期限つきで保存する", async () => {
    const before = Date.now();
    const res = await POST(buildRequest({ name: "テストチーム" }, VALID_TOKEN));
    const after = Date.now();
    expect(res.status).toBe(200);
    expect(state.teamInserts).toHaveLength(1);
    const inserted = state.teamInserts[0];
    expect(inserted.invite_code).toMatch(
      /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789]{10}$/
    );
    const expiresAt = new Date(String(inserted.invite_expires_at)).getTime();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    expect(expiresAt).toBeGreaterThanOrEqual(before + thirtyDaysMs);
    expect(expiresAt).toBeLessThanOrEqual(after + thirtyDaysMs);
  });

  it("新規チームは参加承認制 ON（require_approval = true）で作成する", async () => {
    const res = await POST(buildRequest({ name: "テストチーム" }, VALID_TOKEN));
    expect(res.status).toBe(200);
    expect(state.teamInserts).toHaveLength(1);
    expect(state.teamInserts[0].require_approval).toBe(true);
  });
});
