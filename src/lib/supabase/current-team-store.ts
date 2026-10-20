import type { Team, TeamWithRole } from "@/types";

/**
 * 所属チーム（useCurrentTeam の中身）を、画面内のすべての部品で共有するストア。
 *
 * 以前は useCurrentTeam を使う部品ごとに getSession + team_members を問い合わせていた（1画面で7回）。
 * さらにレイアウトの確認が終わってからページが mount し、ページの分をもう一度問い合わせる順番待ちがあった。
 *
 * - 問い合わせは同時に1つだけ（使う部品が何個あっても共有する）
 * - 取得済みの結果がある部品は、mount した時点で結果を使える（isLoading は false のまま）
 * - ログイン中は 1 回の取得結果を使い回す（画面の移動のたびには取り直さない。Supabase へのリクエスト削減）。
 *   ほかの人による変更（監督が自分の役割を変えたなど）を長く残さないよう、前回の取得から
 *   REVALIDATE_AFTER_MS 以上たってから部品が mount したときだけ裏で取り直す（表示は止めない）
 * - チームへの参加・退団・役割変更・チーム設定の変更のあとは refresh() で取り直す
 * - 取り直した結果が同じなら、teams / currentTeam / currentMembership の参照を変えない
 *   （currentTeam を依存に持つページの読み込みを二重に走らせない）
 * - ログアウト・別のユーザーでのログインで、前のユーザーの結果を消して取り直す
 * - セッション未確立・所属なし・通信エラー時の再試行は以前の useCurrentTeam と同じ
 */

export interface CurrentTeamSnapshot {
  teams: TeamWithRole[];
  currentTeam: Team | null;
  currentMembership: TeamWithRole | null;
  isLoading: boolean;
}

export interface CurrentTeamStoreDeps {
  /** 保存済みのセッションのユーザー ID（通信エラーなどは error に入れる） */
  getSessionUserId(): Promise<{ userId: string | null; error: string | null }>;
  /**
   * 在籍中の所属（失敗時は例外）。
   * fresh: false はアプリ起動時の最初の取得（ほかの部品と共有している取得結果があれば使ってよい）、
   * true は取り直し（取得済みのユーザーの再取得・所属が空だったときの再試行）で、必ず問い合わせる
   */
  fetchMemberships(userId: string, options: { fresh: boolean }): Promise<TeamWithRole[]>;
  getStoredTeamId(): string | null;
  setStoredTeamId(teamId: string): void;
  /** セッションが確立しないとき（未ログイン） */
  redirectToLogin(): void;
  /** ログイン・ログアウトなどでユーザーが変わったときに呼ぶ関数を登録する */
  onAuthUserChange(callback: (userId: string | null) => void): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  now(): number;
  logError(message: string, err?: unknown): void;
}

export interface CurrentTeamStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): CurrentTeamSnapshot;
  /** 部品の mount 時に呼ぶ。未取得なら取得し、古ければ裏で取り直す */
  ensureFresh(): void;
  /** 鮮度に関係なく裏で取り直す（チーム設定・権限の変更のあと） */
  refresh(): void;
}

export const INITIAL_CURRENT_TEAM_SNAPSHOT: CurrentTeamSnapshot = {
  teams: [],
  currentTeam: null,
  currentMembership: null,
  isLoading: true,
};

/** 前回の取得からこの時間以上たっていれば、部品の mount 時に裏で取り直す（それまでは取得結果を使い回す） */
export const REVALIDATE_AFTER_MS = 30 * 60 * 1000;
/** セッション未確立時の再試行回数（ページリロード直後にセッション復元が間に合わないタイミング対策） */
export const NO_SESSION_MAX_RETRIES = 3;
/** チーム作成直後に所属が反映されるまでの再試行回数 */
export const EMPTY_TEAMS_MAX_RETRIES = 3;
/** 再試行の基本間隔（ms） */
export const RETRY_DELAY_MS = 1000;
/** 取得エラー（通信断など）時の再試行間隔の上限（ms）。指数バックオフでここまで広げる */
export const ERROR_RETRY_MAX_DELAY_MS = 10000;

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function createCurrentTeamStore(deps: CurrentTeamStoreDeps): CurrentTeamStore {
  let snapshot: CurrentTeamSnapshot = INITIAL_CURRENT_TEAM_SNAPSHOT;
  /** snapshot を取得したユーザー（ユーザーが変わったら捨てる） */
  let loadedUserId: string | null = null;
  let loadedAt = 0;
  /** 取得中（再試行の待ちを含む） */
  let pending = false;
  /** 取得中に refresh() が呼ばれた（その取得は変更前の内容かもしれないので、終わったらもう一度取る） */
  let refreshAfterPending = false;
  let retryTimer: unknown = null;
  /** reset のたびに増やし、古い取得の結果を捨てる */
  let generation = 0;
  let authWatching = false;
  const listeners = new Set<() => void>();

  const setSnapshot = (next: CurrentTeamSnapshot) => {
    if (next === snapshot) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const scheduleRetry = (fn: () => void, delayMs: number) => {
    if (retryTimer !== null) deps.clearTimer(retryTimer);
    retryTimer = deps.setTimer(() => {
      retryTimer = null;
      fn();
    }, delayMs);
  };

  const errorDelay = (errorCount: number) =>
    Math.min(RETRY_DELAY_MS * 2 ** errorCount, ERROR_RETRY_MAX_DELAY_MS);

  /** 取得した所属から次の snapshot を作る（中身が同じものは前の参照を使う） */
  const buildSnapshot = (teamList: TeamWithRole[], sameUser: boolean): CurrentTeamSnapshot => {
    const storedId = deps.getStoredTeamId();
    const found = teamList.find((t) => t.team.id === storedId);
    let membership: TeamWithRole | null = found ?? teamList[0] ?? null;
    if (!found && membership) deps.setStoredTeamId(membership.team.id);

    let teams = teamList;
    let currentTeam: Team | null = membership?.team ?? null;
    if (sameUser) {
      if (sameJson(teams, snapshot.teams)) teams = snapshot.teams;
      if (sameJson(currentTeam, snapshot.currentTeam)) currentTeam = snapshot.currentTeam;
      if (sameJson(membership, snapshot.currentMembership)) membership = snapshot.currentMembership;
    }
    if (
      !snapshot.isLoading &&
      teams === snapshot.teams &&
      currentTeam === snapshot.currentTeam &&
      membership === snapshot.currentMembership
    ) {
      return snapshot;
    }
    return { teams, currentTeam, currentMembership: membership, isLoading: false };
  };

  const attempt = async (retryCount: number, errorCount: number): Promise<void> => {
    const gen = generation;
    try {
      // セッション復元を待つ: getSession() で現在のセッションを確認
      const { userId, error } = await deps.getSessionUserId();
      if (gen !== generation) return;

      if (error) {
        // トークン更新の通信失敗など一時的なエラー。未ログインとは区別し、前回の状態を保ったまま
        // 間隔を広げて再試行する（iOS PWA はバックグラウンド復帰直後の通信が失敗しやすく、
        // ここで未ログイン扱いにすると /onboarding → /login へ飛ばされてループしていた）
        deps.logError(`セッション取得エラー（再試行します）: ${error}`);
        scheduleRetry(() => void attempt(retryCount, errorCount + 1), errorDelay(errorCount));
        return;
      }

      if (!userId) {
        if (retryCount < NO_SESSION_MAX_RETRIES) {
          // セッション未確立の場合、リトライ（ページリロード直後のタイミング対策）
          scheduleRetry(() => void attempt(retryCount + 1, errorCount), RETRY_DELAY_MS);
          return; // isLoading はそのまま
        }
        // 再試行しても確立しない → 本当に未ログイン。Middleware は認証 Cookie の有無しか見ないため、
        // ここでログイン画面へ送る
        pending = false;
        loadedUserId = null;
        setSnapshot({ ...INITIAL_CURRENT_TEAM_SNAPSHOT, isLoading: false });
        deps.redirectToLogin();
        return;
      }

      const teamList = await deps.fetchMemberships(userId, {
        fresh: retryCount > 0 || loadedUserId === userId,
      });
      if (gen !== generation) return;

      // チーム作成直後のタイミング問題対策: 結果が空で再試行回数が残っている場合リトライ
      if (teamList.length === 0 && retryCount < EMPTY_TEAMS_MAX_RETRIES) {
        scheduleRetry(() => void attempt(retryCount + 1, errorCount), RETRY_DELAY_MS);
        return;
      }

      const sameUser = loadedUserId === userId;
      loadedUserId = userId;
      loadedAt = deps.now();
      pending = false;
      setSnapshot(buildSnapshot(teamList, sameUser));
      if (refreshAfterPending) {
        refreshAfterPending = false;
        load();
      }
    } catch (err) {
      if (gen !== generation) return;
      // 所属チームの取得に失敗（通信失敗など）。「所属なし」と誤認して /onboarding へ送らないよう、
      // 前回の状態を保ったまま間隔を広げて再試行する
      deps.logError("チーム一覧取得エラー（再試行します）:", err);
      scheduleRetry(() => void attempt(retryCount, errorCount + 1), errorDelay(errorCount));
    }
  };

  const load = () => {
    if (pending) return;
    pending = true;
    void attempt(0, 0);
  };

  /** 前のユーザーの結果を捨てる（取得中・再試行待ちの結果も捨てる） */
  const reset = () => {
    generation++;
    if (retryTimer !== null) deps.clearTimer(retryTimer);
    retryTimer = null;
    pending = false;
    refreshAfterPending = false;
    loadedUserId = null;
    loadedAt = 0;
    setSnapshot(INITIAL_CURRENT_TEAM_SNAPSHOT);
    if (listeners.size > 0) load();
  };

  const watchAuth = () => {
    if (authWatching) return;
    authWatching = true;
    deps.onAuthUserChange((userId) => {
      // 取得済みの結果と違うユーザーになった（ログアウト・別ユーザーでのログイン）
      if (loadedUserId !== null && userId !== loadedUserId) reset();
    });
  };

  return {
    subscribe(listener) {
      watchAuth();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
    ensureFresh() {
      if (pending) return;
      if (snapshot.isLoading || deps.now() - loadedAt >= REVALIDATE_AFTER_MS) load();
    },
    refresh() {
      if (pending) {
        refreshAfterPending = true;
        return;
      }
      load();
    },
  };
}
