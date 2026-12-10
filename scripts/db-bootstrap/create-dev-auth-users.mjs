/**
 * 開発用 Supabase プロジェクトに、seed 用のログインアカウント（auth ユーザー）を作成する（Issue #135）。
 *
 * supabase/seed.sql は public.users に固定 ID の 5 ユーザーを入れるが、public.users.id は
 * auth.users.id への外部キーのため、先に auth 側のユーザーが必要になる。本スクリプトはその 5 件を
 * 固定 ID・メール＋パスワード方式で作成する。作成済みのアカウントは変更せずに飛ばす。
 *
 * 実行方法（リポジトリのルートで）:
 *   SUPABASE_URL=https://<開発プロジェクトの ref>.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=<開発プロジェクトの service role key> \
 *   DEV_SEED_PASSWORD=<開発用アカウントの共通パスワード> \
 *   node scripts/db-bootstrap/create-dev-auth-users.mjs
 *
 * 注意:
 *   - 本番プロジェクトには実行しない（本番にテストアカウントを作らない。docs/OPERATIONS.md 6章）。
 *     接続先が本番プロジェクトの場合は何もせずに終了する。
 *   - パスワードと service role key はファイルに書かない（環境変数で渡す）。
 */
import { createClient } from "@supabase/supabase-js";

// 本番プロジェクト（youth-baseball）の ref。ここへの実行は拒否する
const PRODUCTION_PROJECT_REF = "zmzllmpqurgzrqcqybqs";

// supabase/seed.sql の v_*_user_id と同じ ID
const DEV_USERS = [
  { id: "b0000000-0000-0000-0000-000000000001", email: "yb-dev-admin@example.com", label: "管理者" },
  { id: "b0000000-0000-0000-0000-000000000002", email: "yb-dev-coach@example.com", label: "コーチ" },
  { id: "b0000000-0000-0000-0000-000000000003", email: "yb-dev-parent1@example.com", label: "保護者1" },
  { id: "b0000000-0000-0000-0000-000000000004", email: "yb-dev-parent2@example.com", label: "保護者2" },
  { id: "b0000000-0000-0000-0000-000000000005", email: "yb-dev-parent3@example.com", label: "保護者3" },
];

const MIN_PASSWORD_LENGTH = 8;

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.DEV_SEED_PASSWORD;

if (!supabaseUrl || !serviceRoleKey || !password) {
  fail("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / DEV_SEED_PASSWORD を環境変数で指定してください");
}
if (supabaseUrl.includes(PRODUCTION_PROJECT_REF)) {
  fail("接続先が本番プロジェクトです。本番にテストアカウントは作りません（何も実行していません）");
}
if (password.length < MIN_PASSWORD_LENGTH) {
  fail(`DEV_SEED_PASSWORD は ${MIN_PASSWORD_LENGTH} 文字以上にしてください`);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let hasError = false;

for (const user of DEV_USERS) {
  const { data: existing } = await supabase.auth.admin.getUserById(user.id);
  if (existing?.user) {
    process.stdout.write(`作成済みのため飛ばしました: ${user.email}（${user.label}）\n`);
    continue;
  }

  const { error } = await supabase.auth.admin.createUser({
    id: user.id,
    email: user.email,
    password,
    email_confirm: true,
  });

  if (error) {
    hasError = true;
    process.stderr.write(`作成に失敗しました: ${user.email}（${user.label}）: ${error.message}\n`);
  } else {
    process.stdout.write(`作成しました: ${user.email}（${user.label}）\n`);
  }
}

if (hasError) {
  fail("一部のアカウントを作成できませんでした。上のメッセージを確認してください");
}
process.stdout.write("完了しました。続けて supabase/seed.sql を SQL Editor で実行してください\n");
