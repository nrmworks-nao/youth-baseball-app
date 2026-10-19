import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));

import { getHomeSummary, toHomeSummary } from "./home-summary";

const emptyResponse = {
  latest_posts: [],
  upcoming_events: [],
  in_progress_games: [],
  recent_games: [],
  pinned_products: [],
  team_challenges: [],
  my_child_goals: [],
};

describe("toHomeSummary", () => {
  it("アプリからの連絡は投稿者を出さず、それ以外は投稿者の表示名・写真を付ける", () => {
    const author = { display_name: "監督", avatar_url: null };
    const summary = toHomeSummary({
      ...emptyResponse,
      latest_posts: [
        {
          id: "p1",
          title: "練習",
          priority: "normal",
          category: "general",
          created_at: "2026-10-20T00:00:00+00:00",
          author_id: "u1",
          author,
        },
        {
          id: "p2",
          title: "お知らせ",
          priority: "important",
          category: "app",
          created_at: "2026-10-19T00:00:00+00:00",
          author_id: "u1",
          author,
        },
        {
          id: "p3",
          title: "退会者",
          priority: "normal",
          category: "general",
          created_at: "2026-10-18T00:00:00+00:00",
          author_id: "u2",
          author: null,
        },
      ],
    });
    expect(summary.latestPosts.map((p) => p.users)).toEqual([
      author,
      null,
      null,
    ]);
    expect(summary.latestPosts[0]).toEqual({
      id: "p1",
      title: "練習",
      priority: "normal",
      category: "general",
      created_at: "2026-10-20T00:00:00+00:00",
      users: author,
    });
  });

  it("進行中の試合は inning_scores を正規化し、プレー記録・選手交代を画面用の形にする", () => {
    const summary = toHomeSummary({
      ...emptyResponse,
      in_progress_games: [
        {
          id: "g1",
          opponent_name: "相手",
          game_date: "2026-10-20",
          game_type: "practice",
          status: "in_progress",
          score_team: 1,
          score_opponent: 0,
          is_home: false,
          team_id: "t1",
          total_innings: 6,
          live_inning: 1,
          live_half: "top",
          live_balls: 0,
          live_strikes: 0,
          // 旧形式（オブジェクト）
          inning_scores: { team: [1], opponent: [0] },
          lineups: [],
          plays: [
            {
              id: "pl1",
              game_id: "g1",
              team_id: "t1",
              inning: 1,
              half: "top",
              play_number: 1,
              batter_id: "b1",
              pitcher_id: "x1",
              batting_order: 1,
              result: "single",
              result_detail: null,
              bases_reached: 1,
              rbi: 0,
              scored: false,
              stolen_bases: 0,
              caught_stealing: null,
              balls: 0,
              strikes: 0,
              pitch_count: 1,
              pitch_sequence: null,
              fielding_sequence: null,
              error_by: null,
              outs_on_play: 0,
              outs_after: 0,
              runners_before: null,
              runners_after: null,
              score_team_after: null,
              score_opponent_after: null,
              created_at: "2026-10-20T00:00:00+00:00",
              batter: { id: "b1", name: "選手1", number: 1 },
              pitcher: null,
            },
          ],
          subs: [
            {
              id: "s1",
              game_id: "g1",
              team_id: "t1",
              inning: 1,
              half: "top",
              player_out_id: "b1",
              player_in_id: "b2",
              sub_type: "pinch_hit",
              new_batting_order: 1,
              new_position: null,
              created_at: "2026-10-20T00:01:00+00:00",
            },
          ],
        },
      ],
    });
    const [live] = summary.liveGames;
    expect(live.game.inning_scores).toEqual([
      { inning: 1, score_team: 1, score_opponent: 0 },
    ]);
    expect(live.game).not.toHaveProperty("plays");
    expect(live.plays[0]).toMatchObject({
      id: "pl1",
      play_result: "single",
      inning_half: "top",
    });
    expect(live.subs[0]).toMatchObject({
      id: "s1",
      inning_half: "top",
      substitution_type: "pinch_hit",
      batting_order: 1,
      position: undefined,
    });
  });

  it("おすすめ商品は表示できるピン留め（公開中の商品があるもの）だけにする", () => {
    const summary = toHomeSummary({
      ...emptyResponse,
      pinned_products: [
        {
          id: "pin1",
          product_id: "sp1",
          shop_products: {
            id: "sp1",
            name: "ボール",
            is_active: true,
            shop_product_images: [],
            shop_product_links: [],
          },
          users: { display_name: "監督" },
        },
        {
          id: "pin2",
          product_id: "sp2",
          shop_products: { id: "sp2", name: "非公開", is_active: false },
          users: null,
        },
      ],
    });
    expect(summary.pinnedProducts).toHaveLength(1);
    expect(summary.pinnedProducts[0]).toMatchObject({
      id: "pin1",
      product: { id: "sp1", name: "ボール", images: [], links: [] },
      pinner: { display_name: "監督" },
    });
  });
});

describe("getHomeSummary", () => {
  beforeEach(() => rpcMock.mockReset());

  it("get_home_summary を 1 回呼び、JST の今日 0:00 と各 3 件を渡す", async () => {
    vi.useFakeTimers();
    // JST 2026-10-20 09:30
    vi.setSystemTime(new Date("2026-10-20T00:30:00Z"));
    rpcMock.mockResolvedValue({ data: emptyResponse, error: null });
    await getHomeSummary("t1");
    vi.useRealTimers();
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("get_home_summary", {
      p_team_id: "t1",
      p_today_start: "2026-10-19T15:00:00.000Z",
      p_post_limit: 3,
      p_event_limit: 3,
      p_game_limit: 3,
      p_goal_limit: 3,
    });
  });

  it("エラーはそのまま投げる", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "denied" },
    });
    await expect(getHomeSummary("t1")).rejects.toMatchObject({ code: "42501" });
  });
});
