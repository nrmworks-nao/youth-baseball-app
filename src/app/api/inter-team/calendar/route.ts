import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchVerifiedUserId } from "@/lib/supabase/api-auth";
import { buildJstTimestamp } from "@/lib/utils/datetime";

/**
 * 練習試合承認時のカレンダー自動登録API（F-INTER-004）
 * 承認済み（accepted）のマッチリクエストについて、確定日程で
 * 両チーム（申し込み元・申し込み先）のカレンダーにイベントを作成する。
 * 相手チームのイベント作成はRLSを越えるため service_role で実行する。
 */

/** "HH:MM" / "HH:MM:SS" を "HH:MM" に正規化 */
function normalizeTime(time: string): string {
  return time.slice(0, 5);
}

/** "HH:MM" に指定時間を加算（日跨ぎは23:59に丸め） */
function addHours(time: string, hours: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h + hours;
  if (total >= 24) return "23:59";
  return `${String(total).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { match_request_id } = body as { match_request_id?: string };

    if (!match_request_id) {
      return NextResponse.json(
        { error: "match_request_id is required" },
        { status: 400 }
      );
    }

    const supabase = createServerClient();

    // 認証ユーザーの検証
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    const callerUserId = await fetchVerifiedUserId(supabase, token);
    if (!callerUserId) {
      return NextResponse.json({ error: "認証に失敗しました" }, { status: 401 });
    }

    // マッチリクエスト取得
    const { data: matchRequest, error: requestError } = await supabase
      .from("match_requests")
      .select("*")
      .eq("id", match_request_id)
      .single();
    if (requestError || !matchRequest) {
      return NextResponse.json(
        { error: "マッチリクエストが見つかりません" },
        { status: 404 }
      );
    }

    if (matchRequest.status !== "accepted") {
      return NextResponse.json(
        { error: "承認済みのリクエストのみカレンダー登録できます" },
        { status: 400 }
      );
    }

    // 呼び出し元が承認側（申し込み先チーム）のアクティブメンバーであり、
    // かつ練習試合承認の RLS（match_requests_update）と同一の権限グループ
    // （director / vice_president / coach または is_admin）であることを確認
    const { data: membershipData } = await supabase
      .from("team_members")
      .select("id, permission_group, is_admin")
      .eq("team_id", matchRequest.to_team_id)
      .eq("user_id", callerUserId)
      .eq("is_active", true)
      .single();
    const membership = membershipData as {
      id: string;
      permission_group: string;
      is_admin: boolean;
    } | null;
    const allowedGroups = ["director", "vice_president", "coach"];
    if (
      !membership ||
      (!allowedGroups.includes(membership.permission_group) &&
        !membership.is_admin)
    ) {
      return NextResponse.json(
        { error: "このリクエストを操作する権限がありません" },
        { status: 403 }
      );
    }

    // 確定日程を取得（is_selected = true、なければ最初の候補日）
    const { data: dates, error: datesError } = await supabase
      .from("match_request_dates")
      .select("*")
      .eq("match_request_id", match_request_id)
      .order("proposed_date", { ascending: true });
    if (datesError || !dates || dates.length === 0) {
      return NextResponse.json(
        { error: "候補日程が見つかりません" },
        { status: 404 }
      );
    }
    const selectedDate =
      dates.find((d: { is_selected: boolean }) => d.is_selected) ?? dates[0];

    // 両チーム名を取得（分割クエリパターン）
    const { data: teams, error: teamsError } = await supabase
      .from("teams")
      .select("id, name")
      .in("id", [matchRequest.from_team_id, matchRequest.to_team_id]);
    if (teamsError || !teams || teams.length < 2) {
      return NextResponse.json(
        { error: "チーム情報の取得に失敗しました" },
        { status: 500 }
      );
    }
    const teamsMap = new Map<string, string>();
    for (const t of teams as { id: string; name: string }[]) {
      teamsMap.set(t.id, t.name);
    }
    const fromTeamName = teamsMap.get(matchRequest.from_team_id) ?? "相手チーム";
    const toTeamName = teamsMap.get(matchRequest.to_team_id) ?? "相手チーム";

    // 日時を構築（JST として解釈させる。オフセットなしだと DB 側で UTC 扱いになる）
    const startTime = selectedDate.start_time
      ? normalizeTime(selectedDate.start_time)
      : "09:00";
    const endTime = selectedDate.end_time
      ? normalizeTime(selectedDate.end_time)
      : addHours(startTime, 3);
    const startAt = buildJstTimestamp(selectedDate.proposed_date, startTime);
    const endAt = buildJstTimestamp(selectedDate.proposed_date, endTime);

    const description = "チーム間マッチングで確定した練習試合です";

    // 両チームのカレンダーにイベントを作成
    const events = [
      {
        team_id: matchRequest.from_team_id,
        title: `練習試合 vs ${toTeamName}`,
        event_type: "practice_game",
        description,
        location: matchRequest.preferred_venue ?? null,
        start_at: startAt,
        end_at: endAt,
        created_by: matchRequest.requested_by,
      },
      {
        team_id: matchRequest.to_team_id,
        title: `練習試合 vs ${fromTeamName}`,
        event_type: "practice_game",
        description,
        location: matchRequest.preferred_venue ?? null,
        start_at: startAt,
        end_at: endAt,
        created_by: callerUserId,
      },
    ];

    // 冪等性ガード: 承認の二度押し・リトライで重複イベントを作らない
    // （同一チーム・同一日・同一タイトル・practice_game の既存イベントがあればスキップ）
    const { data: existingData, error: existingError } = await supabase
      .from("events")
      .select("id, team_id, title")
      .in("team_id", [matchRequest.from_team_id, matchRequest.to_team_id])
      .eq("event_type", "practice_game")
      .gte("start_at", buildJstTimestamp(selectedDate.proposed_date, "00:00"))
      .lte("start_at", buildJstTimestamp(selectedDate.proposed_date, "23:59"));
    if (existingError) {
      console.error("既存イベントの確認エラー:", existingError);
      return NextResponse.json(
        { error: "イベントの作成に失敗しました" },
        { status: 500 }
      );
    }
    const existingEvents = (existingData ?? []) as {
      id: string;
      team_id: string;
      title: string;
    }[];
    const eventsToInsert = events.filter(
      (ev) =>
        !existingEvents.some(
          (ex) => ex.team_id === ev.team_id && ex.title === ev.title
        )
    );

    if (eventsToInsert.length === 0) {
      // 既に登録済み（重複呼び出し）: 何もせず成功を返す
      return NextResponse.json({ success: true, skipped: true });
    }

    const { error: insertError } = await supabase
      .from("events")
      .insert(eventsToInsert);
    if (insertError) {
      console.error("カレンダー自動登録エラー:", insertError);
      return NextResponse.json(
        { error: "イベントの作成に失敗しました" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("カレンダー自動登録APIエラー:", err);
    return NextResponse.json(
      { error: "カレンダー自動登録に失敗しました" },
      { status: 500 }
    );
  }
}
