export type AppErrorType =
  | "network"
  | "auth"
  | "permission"
  | "not_found"
  | "validation"
  | "server"
  | "unknown";

export interface AppError {
  type: AppErrorType;
  message: string;
  original?: unknown;
}

const ERROR_MESSAGES: Record<AppErrorType, string> = {
  network: "ネットワークに接続できません。接続を確認してください。",
  auth: "ログインセッションが切れました。再度ログインしてください。",
  permission: "この操作を行う権限がありません。",
  not_found: "データが見つかりませんでした。",
  validation: "入力内容に誤りがあります。",
  server: "サーバーエラーが発生しました。しばらくしてから再度お試しください。",
  unknown: "予期しないエラーが発生しました。しばらくしてから再度お試しください。",
};

/**
 * DB の列・テーブルがアプリの想定と一致しない（マイグレーション未適用）ときのメッセージ
 * PGRST204: INSERT/UPDATE で送った列がスキーマキャッシュに無い / PGRST205: テーブルが無い
 * 42703: 列が存在しない / 42P01: テーブルが存在しない
 */
const SCHEMA_MISMATCH_MESSAGE =
  "サーバーの設定が最新ではありません。管理者にお問い合わせください。";
const SCHEMA_MISMATCH_CODES = new Set(["PGRST204", "PGRST205", "42703", "42P01"]);

/** 入力値・制約違反として扱う Postgres エラーコード */
const VALIDATION_CODES = new Set([
  "23505", // unique_violation
  "23503", // foreign_key_violation
  "23514", // check_violation
  "23502", // not_null_violation
  "22P02", // invalid_text_representation
  "22001", // string_data_right_truncation
]);

/**
 * Supabase のエラーレスポンスを判定し、AppError に変換する
 */
export function handleSupabaseError(error: {
  message?: string;
  code?: string;
  status?: number;
  details?: string;
}): AppError {
  const msg = error.message ?? "";
  const code = error.code ?? "";
  const status = error.status ?? 0;

  // ネットワークエラー
  if (
    msg.includes("Failed to fetch") ||
    msg.includes("NetworkError") ||
    msg.includes("network") ||
    code === "NETWORK_ERROR"
  ) {
    return { type: "network", message: ERROR_MESSAGES.network, original: error };
  }

  // エラーコードが分かる場合はコードで判定する（メッセージ文字列の推定より確実。
  // 例: FK 名に "author" を含むメッセージを "auth" で認証エラーと誤判定しない）
  if (SCHEMA_MISMATCH_CODES.has(code)) {
    return { type: "server", message: SCHEMA_MISMATCH_MESSAGE, original: error };
  }
  if (code === "42501") {
    return { type: "permission", message: ERROR_MESSAGES.permission, original: error };
  }
  if (code === "PGRST301") {
    return { type: "auth", message: ERROR_MESSAGES.auth, original: error };
  }
  if (code === "PGRST116") {
    return { type: "not_found", message: ERROR_MESSAGES.not_found, original: error };
  }
  if (VALIDATION_CODES.has(code)) {
    return { type: "validation", message: ERROR_MESSAGES.validation, original: error };
  }

  // 認証エラー
  if (
    status === 401 ||
    msg.includes("JWT") ||
    msg.includes("token") ||
    msg.includes("auth")
  ) {
    return { type: "auth", message: ERROR_MESSAGES.auth, original: error };
  }

  // 権限エラー（RLS）
  if (
    status === 403 ||
    msg.includes("permission denied") ||
    msg.includes("policy")
  ) {
    return {
      type: "permission",
      message: ERROR_MESSAGES.permission,
      original: error,
    };
  }

  // Not Found
  if (status === 404) {
    return {
      type: "not_found",
      message: ERROR_MESSAGES.not_found,
      original: error,
    };
  }

  // バリデーションエラー
  if (status === 400) {
    return {
      type: "validation",
      message: ERROR_MESSAGES.validation,
      original: error,
    };
  }

  // サーバーエラー
  if (status >= 500) {
    return { type: "server", message: ERROR_MESSAGES.server, original: error };
  }

  return { type: "unknown", message: ERROR_MESSAGES.unknown, original: error };
}

/**
 * Supabase クエリ結果のラッパー。エラーがあれば AppError をスローする。
 */
export function unwrapResult<T>(result: {
  data: T | null;
  error: { message?: string; code?: string; status?: number } | null;
}): T {
  if (result.error) {
    const appError = handleSupabaseError(result.error);
    throw appError;
  }
  return result.data as T;
}

/**
 * エラーメッセージを取得するユーティリティ
 */
export function getErrorMessage(error: unknown): string {
  if (isAppError(error)) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  // supabase-js のクエリ結果の error（PostgrestError / StorageError）は Error を継承しない
  // 素のオブジェクト（{ message, code, details, hint }）なので、そのまま throw されると
  // 上の分岐に入らず常に「予期しないエラー」になっていた。コードで分類して原因を伝える
  if (isSupabaseErrorLike(error)) {
    return handleSupabaseError(error).message;
  }
  return ERROR_MESSAGES.unknown;
}

function isAppError(error: unknown): error is AppError {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    "message" in error
  );
}

/** supabase-js が返す素のエラーオブジェクト（message を持ち、code / details / hint / status のいずれかを伴う） */
function isSupabaseErrorLike(
  error: unknown
): error is { message?: string; code?: string; status?: number; details?: string } {
  if (typeof error !== "object" || error === null) return false;
  const e = error as Record<string, unknown>;
  return (
    typeof e.message === "string" &&
    ("code" in e || "details" in e || "hint" in e || "status" in e || "statusCode" in e)
  );
}
