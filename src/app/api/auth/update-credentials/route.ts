import { createClient } from "@supabase/supabase-js";
import type { AdminUserAttributes } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { hasOwnPassword, isLineDummyEmail } from "@/lib/utils/auth";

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
 * - セキュリティ判定フラグは app_metadata に保存する:
 *   - email_set_at: 本人が実メールを設定した日時（email 更新時のみ刻印）
 *   - password_set_at: 本人がパスワードを設定した日時
 *   - credential_attempts: レート制限用の試行タイムスタンプ配列（epoch ms）
 *   app_metadata は admin API（updateUserById）でのみ書き込め、本人は
 *   auth.updateUser で変更できない。user_metadata に置くとセッションを奪った
 *   攻撃者がフラグを消して currentPassword 要求とレート制限の両方を
 *   バイパスできてしまうため、必ず app_metadata を使うこと。
 *   ※ 本機能は未リリース（本番デプロイなし）のため、初期実装で user_metadata に
 *      保存していた旧フラグの二重読み（後方互換）は行わない
 * - hasOwnPassword() が true のユーザー（=本人がパスワードを知っている）の変更には
 *   currentPassword による現在パスワード検証を必須とする
 */

/** メール形式の簡易チェック（RFC完全準拠ではなく実用上十分な範囲） */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PASSWORD_MIN_LENGTH = 8;
/** bcrypt の上限に合わせたパスワード最大長 */
const PASSWORD_MAX_LENGTH = 72;

/** レート制限: 直近15分で5回まで */
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export async function PUT(req: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Authorizationヘッダーのトークンでリクエスタを検証（なりすまし防止）
    //    未認証リクエストにバリデーション結果を返さないよう、本文検証より先に行う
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

    // 2. 入力バリデーション（固定文言・内部情報を含めない）
    const body: unknown = await req.json();
    const {
      email: rawEmail,
      password: rawPassword,
      currentPassword: rawCurrentPassword,
    } = (body ?? {}) as {
      email?: unknown;
      password?: unknown;
      currentPassword?: unknown;
    };

    const email = typeof rawEmail === "string" ? rawEmail.trim() : undefined;
    const password =
      typeof rawPassword === "string" ? rawPassword : undefined;
    const currentPassword =
      typeof rawCurrentPassword === "string" ? rawCurrentPassword : undefined;

    if (!email && !password) {
      return NextResponse.json(
        { error: "メールアドレスまたはパスワードを指定してください" },
        { status: 400 }
      );
    }

    if (email !== undefined) {
      if (email.length > 254 || !EMAIL_REGEX.test(email)) {
        return NextResponse.json(
          { error: "正しいメールアドレスを入力してください" },
          { status: 400 }
        );
      }
      if (isLineDummyEmail(email)) {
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

    // 3. レート制限（ユーザー単位・app_metadata 方式）
    //    サーバーレス環境ではインメモリカウンタが機能しないため、
    //    試行タイムスタンプを app_metadata に保持して判定する
    //    （user_metadata は本人が書き換え可能でカウンタをリセットできてしまう）。
    //    GoTrue の admin update は app_metadata をキー単位でマージするが、
    //    実装差異に依存しないよう既存 app_metadata を明示的に引き継いで送る
    const baseAppMetadata: Record<string, unknown> = {
      ...(authUser.app_metadata ?? {}),
    };
    const now = Date.now();
    const rawAttempts = baseAppMetadata.credential_attempts;
    const recentAttempts = Array.isArray(rawAttempts)
      ? rawAttempts.filter(
          (t): t is number =>
            typeof t === "number" && now - t < ATTEMPT_WINDOW_MS
        )
      : [];

    if (recentAttempts.length >= MAX_ATTEMPTS) {
      return NextResponse.json(
        { error: "しばらく時間をおいて再度お試しください" },
        { status: 429 }
      );
    }

    // 今回の試行を先に記録する（現在パスワード検証の失敗もカウントし、
    // ブルートフォースを抑止するため）。記録失敗時はログのみ残して続行
    baseAppMetadata.credential_attempts = [...recentAttempts, now];
    const { error: attemptError } =
      await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
        app_metadata: baseAppMetadata,
      });
    if (attemptError) {
      console.error("試行記録エラー:", attemptError.message);
    }

    // 4. 現在パスワード検証
    //    hasOwnPassword() = 本人がパスワードを設定済み（知っている）ため、
    //    セッション奪取だけでの変更を防ぐ目的で現在パスワードの提示を必須にする。
    //    false の場合は決定的な初期パスワードのみ（本人は知り得ない）のため不要
    const requiresCurrentPassword = hasOwnPassword(authUser);

    if (requiresCurrentPassword) {
      if (!currentPassword) {
        return NextResponse.json(
          { error: "現在のパスワードを入力してください" },
          { status: 400 }
        );
      }
      if (!authUser.email) {
        return NextResponse.json(
          { error: "ログイン設定の更新に失敗しました" },
          { status: 500 }
        );
      }
      const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error: signInError } = await anonClient.auth.signInWithPassword({
        email: authUser.email,
        password: currentPassword,
      });
      if (signInError) {
        return NextResponse.json(
          { error: "現在のパスワードが正しくありません" },
          { status: 403 }
        );
      }
    }

    // 5. 更新属性を組み立て（フラグは app_metadata のみ。user_metadata は触らない）
    // 成功時はレート制限用の試行配列をクリアする
    const nowIso = new Date().toISOString();
    const updatedAppMetadata: Record<string, unknown> = {
      ...baseAppMetadata,
      credential_attempts: [],
    };
    if (email !== undefined) {
      updatedAppMetadata.email_set_at = nowIso;
    }
    if (password !== undefined) {
      updatedAppMetadata.password_set_at = nowIso;
    } else if (
      requiresCurrentPassword &&
      typeof updatedAppMetadata.password_set_at !== "string"
    ) {
      // 刻印なしのレガシーユーザー（メール自己登録）が email のみ変更するケース:
      // ここで email_set_at が刻印されると hasOwnPassword() の推論
      // （実メール + email_set_at なし）が以後 false になってしまう。
      // 直前の currentPassword 検証で「本人がパスワードを把握している」ことが
      // 確認済みのため、その事実を password_set_at として明示的に刻印し、
      // 推論に依存しない状態へ移行させる
      updatedAppMetadata.password_set_at = nowIso;
    }

    const attributes: AdminUserAttributes = {
      app_metadata: updatedAppMetadata,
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

    // 補足: public.users.email への同期は行わない。
    // users テーブルは同一チームメンバーに行レベルで公開されており（RLS:
    // users_select_team_members）、ここで実メールを同期すると保護者の
    // 個人メールがチームメンバー全員に閲覧可能になるため、auth 側のみを
    // 正とする（本人への表示は supabase.auth.getUser() で取得できる）。
    // ※ メール自己登録ユーザーの users.email（登録時に刻印）は既存動作のまま

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("ログイン設定APIエラー:", err);
    return NextResponse.json(
      { error: "内部エラーが発生しました" },
      { status: 500 }
    );
  }
}
