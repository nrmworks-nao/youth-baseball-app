import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let _supabase: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!_supabase) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error(
        "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required"
      );
    }
    _supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        // 本アプリの Supabase セッションは /api/auth/*（LINE / メール）経由で
        // 確立するため、URL からのセッション検出は使用していない。
        // LIFF の認証コールバック URL（code / access_token 片を含む）を
        // supabase-js が初期化時に自セッションとして解釈しようとすると、
        // Navigator LockManager のロックを握ったまま処理が滞り、
        // 直後の setSession が待たされてログインが「準備中...」のまま
        // 進まなくなる事象（LINEアプリ内ブラウザ）があるため無効化する。
        detectSessionInUrl: false,
      },
    });
  }
  return _supabase;
}

// 後方互換: 既存のimportを壊さないようにProxy経由で遅延初期化
export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    return (getSupabase() as unknown as Record<string | symbol, unknown>)[prop];
  },
});
