import { createClient } from "@supabase/supabase-js";
import type { AdminUserAttributes } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * ログインクレデンシャル（メールアドレス・パスワード）後設定API
 *
 * LINEログインで作成されたユーザー（ダミーメール + 決定的パスワード）が、
 * 実メールアドレスとパスワードを設定してメール/パスワードログインを
 * 併用できるようにする。
 *
 * - 認証: Authorization ヘッダーの Bearer トークン（セッション由来の userId のみ使用）
 * - email / password のどちらか一方のみの更新も可
 * - 確認メールは送信しない（admin API で即時変更・email_confirm: true）
 */

/** LINEログイン用ダミーメールのドメイン（詐称防止のため設定不可） */
const LINE_DUMMY_EMAIL_DOMAIN = "@line.youth-baseball.local";

/** メール形式の簡易チェック（RFC完全準拠ではなく実用上十分な範囲） */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PASSWORD_MIN_LENGTH = 8;
/** bcrypt の上限に合わせたパスワード最大長 */
const PASSWORD_MAX_LENGTH = 72;

export async function PUT(req: Request) {
  try {
    const body: unknown = await req.json();
    const { email: rawEmail, password: rawPassword } = (body ?? {}) as {
      email?: unknown;
      password?: unknown;
    };

    const email =
      typeof rawEmail === "string" ? rawEmail.trim() : undefined;
    const password =
      typeof rawPassword === "string" ? rawPassword : undefined;

    if (!email && !password) {
      return NextResponse.json(
        { error: "メールアドレスまたはパスワードを指定してください" },
        { status: 400 }
      );
    }

    // 入力バリデーション（固定文言・内部情報を含めない）
    if (email !== undefined) {
      if (email.length > 254 || !EMAIL_REGEX.test(email)) {
        return NextResponse.json(
          { error: "正しいメールアドレスを入力してください" },
          { status: 400 }
        );
      }
      if (email.toLowerCase().endsWith(LINE_DUMMY_EMAIL_DOMAIN)) {
        return NextResponse.json(
          { error: "このメールアドレスは使用できません" },
          { status: 400 }
        );
      }
    }

    if (password !== undefined) {
      if (password.length < PASSWORD_MIN_LENGTH) {
        return NextResponse.json(
          { error: `パスワードは${PASSWORD_MIN_LENGTH}文字以上で入力してください` },
          { status: 400 }
        );
      }
      if (password.length > PASSWORD_MAX_LENGTH) {
        return NextResponse.json(
          { error: `パスワードは${PASSWORD_MAX_LENGTH}文字以下で入力してください` },
          { status: 400 }
        );
      }
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Authorizationヘッダーのトークンでリクエスタを検証（なりすまし防止）
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    const {
      data: { user: authUser },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authUser) {
      return NextResponse.json(
        { error: "認証に失敗しました" },
        { status: 401 }
      );
    }

    // 更新属性を組み立て
    // GoTrue の admin update は user_metadata をキー単位でマージするが、
    // 実装差異に依存しないよう既存 metadata を明示的に引き継いで送る
    const attributes: AdminUserAttributes = {
      user_metadata: {
        ...(authUser.user_metadata ?? {}),
        credentials_set_at: new Date().toISOString(),
      },
    };
    if (email !== undefined) {
      attributes.email = email;
      // SMTP未設定のため確認メールは使わず、即時確認済みにする
      attributes.email_confirm = true;
    }
    if (password !== undefined) {
      attributes.password = password;
    }

    const { error: updateError } =
      await supabaseAdmin.auth.admin.updateUserById(authUser.id, attributes);

    if (updateError) {
      // メール重複（既存ユーザーとの衝突）は 409 + 固定文言
      const isDuplicateEmail =
        updateError.code === "email_exists" ||
        /already.*(registered|exists)/i.test(updateError.message);
      if (isDuplicateEmail) {
        return NextResponse.json(
          { error: "このメールアドレスは既に使用されています" },
          { status: 409 }
        );
      }
      console.error("ログイン設定更新エラー:", updateError.message);
      return NextResponse.json(
        { error: "ログイン設定の更新に失敗しました" },
        { status: 500 }
      );
    }

    // public.users.email も同期（失敗しても認証情報の更新自体は成功しているため続行）
    if (email !== undefined) {
      const { error: syncError } = await supabaseAdmin
        .from("users")
        .update({ email })
        .eq("id", authUser.id);
      if (syncError) {
        console.error("users.email 同期エラー:", syncError.message);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("ログイン設定APIエラー:", err);
    return NextResponse.json(
      { error: "内部エラーが発生しました" },
      { status: 500 }
    );
  }
}
