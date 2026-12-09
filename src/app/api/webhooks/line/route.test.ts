import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * LINE Webhook（/api/webhooks/line）のテスト
 *
 * service role クライアント（createServerClient）を、team_line_config・users の行を持つ
 * 簡易なインメモリ実装に差し替え、署名検証は本物を通す。
 * join イベントで、どのチームの行にもグループ ID を書き込まないことを確かめる（Issue #128）
 */

const CHANNEL_SECRET = "test-channel-secret";

type LineConfigRow = { team_id: string; line_group_id: string | null };
type UserRow = { id: string; line_id: string | null; line_user_id: string | null };
type Row = Record<string, unknown>;

type FakeState = {
  team_line_config: LineConfigRow[];
  users: UserRow[];
  /** 行われた更新（テーブル名・更新内容・更新された行数） */
  updates: { table: string; values: Row; affected: number }[];
};

let state: FakeState;

function tableRows(table: string): Row[] {
  if (table === "team_line_config") return state.team_line_config as unknown as Row[];
  if (table === "users") return state.users as unknown as Row[];
  throw new Error(`unexpected table: ${table}`);
}

/** 絞り込み条件を集めてから実行する、最小限のクエリビルダー */
function createUpdateBuilder(table: string, values: Row) {
  const filters: ((row: Row) => boolean)[] = [];
  const builder = {
    eq(column: string, value: unknown) {
      filters.push((row) => row[column] === value);
      return builder;
    },
    is(column: string, value: unknown) {
      filters.push((row) => row[column] === value);
      return builder;
    },
    then(resolve: (result: { error: null }) => void) {
      const targets = tableRows(table).filter((row) => filters.every((f) => f(row)));
      for (const row of targets) Object.assign(row, values);
      state.updates.push({ table, values, affected: targets.length });
      resolve({ error: null });
    },
  };
  return builder;
}

function createFakeClient() {
  return {
    from: (table: string) => ({
      update: (values: Row) => createUpdateBuilder(table, values),
      select: () => ({
        eq: (column: string, value: unknown) => ({
          single: async () => {
            const row = tableRows(table).find((r) => r[column] === value);
            return row
              ? { data: row, error: null }
              : { data: null, error: { message: "not found" } };
          },
        }),
      }),
    }),
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => createFakeClient(),
}));

const { POST } = await import("./route");

function sign(body: string, secret = CHANNEL_SECRET) {
  return crypto.createHmac("SHA256", secret).update(body).digest("base64");
}

function buildRequest(events: unknown[], signature?: string | null) {
  const body = JSON.stringify({ events });
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const value = signature === undefined ? sign(body) : signature;
  if (value !== null) headers["x-line-signature"] = value;
  return new NextRequest("http://localhost/api/webhooks/line", {
    method: "POST",
    headers,
    body,
  });
}

function groupEvent(type: "join" | "leave", groupId: string) {
  return { type, source: { type: "group", groupId } };
}

beforeEach(() => {
  process.env.LINE_CHANNEL_SECRET = CHANNEL_SECRET;
  state = {
    team_line_config: [
      { team_id: "team-a", line_group_id: null },
      { team_id: "team-b", line_group_id: null },
      { team_id: "team-c", line_group_id: "group-existing" },
    ],
    users: [{ id: "user-1", line_id: "line-user-1", line_user_id: null }],
    updates: [],
  };
});

afterEach(() => {
  delete process.env.LINE_CHANNEL_SECRET;
});

describe("POST /api/webhooks/line", () => {
  describe("join（Bot がグループに参加）", () => {
    it("line_group_id が未設定のチームが複数あっても、どのチームにもグループ ID を書き込まない", async () => {
      const res = await POST(buildRequest([groupEvent("join", "group-new")]));

      expect(res.status).toBe(200);
      expect(state.team_line_config).toEqual([
        { team_id: "team-a", line_group_id: null },
        { team_id: "team-b", line_group_id: null },
        { team_id: "team-c", line_group_id: "group-existing" },
      ]);
      expect(state.updates).toHaveLength(0);
    });

    it("接続済みのチームのグループ ID も書き換えない", async () => {
      await POST(buildRequest([groupEvent("join", "group-other")]));

      expect(state.team_line_config[2]).toEqual({
        team_id: "team-c",
        line_group_id: "group-existing",
      });
    });

    it("1回の Webhook に join が複数あっても何も書き込まない", async () => {
      await POST(
        buildRequest([groupEvent("join", "group-1"), groupEvent("join", "group-2")])
      );

      expect(state.updates).toHaveLength(0);
      expect(state.team_line_config.filter((r) => r.line_group_id === null)).toHaveLength(2);
    });
  });

  describe("leave（Bot がグループから退出）", () => {
    it("そのグループ ID を持つチームの行だけ line_group_id を外す", async () => {
      const res = await POST(buildRequest([groupEvent("leave", "group-existing")]));

      expect(res.status).toBe(200);
      expect(state.team_line_config).toEqual([
        { team_id: "team-a", line_group_id: null },
        { team_id: "team-b", line_group_id: null },
        { team_id: "team-c", line_group_id: null },
      ]);
      expect(state.updates).toEqual([
        { table: "team_line_config", values: { line_group_id: null }, affected: 1 },
      ]);
    });

    it("どのチームにも設定されていないグループ ID なら、どの行も変えない", async () => {
      await POST(buildRequest([groupEvent("leave", "group-unknown")]));

      expect(state.team_line_config[2].line_group_id).toBe("group-existing");
      expect(state.updates.every((u) => u.affected === 0)).toBe(true);
    });
  });

  describe("follow（友だち追加）", () => {
    it("line_id が一致する本人の line_user_id だけを記録し、team_line_config には触れない", async () => {
      await POST(
        buildRequest([{ type: "follow", source: { type: "user", userId: "line-user-1" } }])
      );

      expect(state.users[0].line_user_id).toBe("line-user-1");
      expect(state.updates.some((u) => u.table === "team_line_config")).toBe(false);
    });
  });

  describe("署名検証", () => {
    it("署名がないリクエストは 401 で、何も書き込まない", async () => {
      const res = await POST(buildRequest([groupEvent("leave", "group-existing")], null));

      expect(res.status).toBe(401);
      expect(state.updates).toHaveLength(0);
    });

    it("別のシークレットで作った署名は 401 で、何も書き込まない", async () => {
      const events = [groupEvent("leave", "group-existing")];
      const wrong = sign(JSON.stringify({ events }), "other-secret");
      const res = await POST(buildRequest(events, wrong));

      expect(res.status).toBe(401);
      expect(state.team_line_config[2].line_group_id).toBe("group-existing");
    });

    it("LINE_CHANNEL_SECRET が未設定なら 500 で、何も書き込まない", async () => {
      delete process.env.LINE_CHANNEL_SECRET;
      const res = await POST(buildRequest([groupEvent("leave", "group-existing")], "x"));

      expect(res.status).toBe(500);
      expect(state.updates).toHaveLength(0);
    });
  });
});
