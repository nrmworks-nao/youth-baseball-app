// 既存写真のサムネイル作成スクリプト（ワンオフ・冪等）
//
// 背景:
//   一覧表示（メンバー画面など）を軽くするため、avatars バケットの写真のアップロード時に
//   一覧用のサムネイルを作るようにした（src/lib/supabase/storage.ts の uploadAvatarThumbnail）。
//   それより前にアップロードされた写真にはサムネイルがない（表示側は元の写真に切り替えて表示する）ので、
//   このスクリプトで既存の写真すべてのサムネイルを作る。
//
// 規則（src/lib/utils/avatar-thumbnail.ts と同じ。変えるときは両方を直す）:
//   - ファイル名: 元のファイル名 + "-thumb.webp"（例: {teamId}/{playerId}.jpg → {teamId}/{playerId}.jpg-thumb.webp）
//   - 長い辺を 320px に縮小（320px 以下は縮小しない）、WebP 品質 80
//   - Cache-Control: max-age=31536000
//
// 変更するもの・しないもの:
//   - 追加するのはサムネイルのファイルだけ。元の写真は変更・削除しない。DB の値も変えない。
//   - 既にサムネイルがある写真は飛ばす（--force で作り直す）。再実行しても安全。
//
// 実行方法（Node 20+。リポジトリのルートで実行する。sharp / @supabase/supabase-js は node_modules のものを使う）:
//   本番の全チーム（service_role キーが必要。Supabase ダッシュボード → Project Settings → API Keys の
//   service_role（secret）キー。.env.local の SUPABASE_SERVICE_ROLE_KEY は anon ロールのため使えない）:
//     SUPABASE_URL=https://xxxx.supabase.co \
//     SUPABASE_SERVICE_ROLE_KEY=eyJ...（または sb_secret_...） \
//       node scripts/generate-avatar-thumbnails.mjs [--dry-run] [--team <teamId>] [--force]
//
//   1チームだけ、そのチームの在籍メンバーとしてログインして実行する（Storage RLS の範囲内。動作確認用）:
//     SUPABASE_URL=... SUPABASE_ANON_KEY=... \
//     SUPABASE_USER_EMAIL=... SUPABASE_USER_PASSWORD=... \
//       node scripts/generate-avatar-thumbnails.mjs --team <teamId> [--dry-run] [--force]
//
// エラー処理:
//   写真ごとに失敗（ブラウザ以外で読めない HEIC など）してもその写真を飛ばして続け、最後に一覧を出す。
//   失敗した写真は、表示側が元の写真に切り替えて表示する。失敗が1件以上あれば終了コード 1。

import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const BUCKET = "avatars";
const THUMBNAIL_SUFFIX = "-thumb.webp";
const THUMBNAIL_MAX_LONG_SIDE = 320;
const THUMBNAIL_WEBP_QUALITY = 80;
const CACHE_CONTROL_SECONDS = "31536000";
const LIST_PAGE_SIZE = 1000;

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const FORCE = args.includes("--force");
const teamArgIndex = args.indexOf("--team");
const TEAM_ID = teamArgIndex === -1 ? null : args[teamArgIndex + 1];
if (teamArgIndex !== -1 && !TEAM_ID) {
  console.error("--team の後にチーム ID を指定してください");
  process.exit(1);
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const USER_EMAIL = process.env.SUPABASE_USER_EMAIL;
const USER_PASSWORD = process.env.SUPABASE_USER_PASSWORD;

/** JWT 形式のキーのロール（sb_secret_ / sb_publishable_ 形式のキーは null） */
function jwtRole(key) {
  const payload = key.split(".")[1];
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).role ?? null;
  } catch {
    return null;
  }
}

async function createSupabase() {
  if (!SUPABASE_URL) {
    console.error("環境変数 SUPABASE_URL を設定してください");
    process.exit(1);
  }
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  if (SERVICE_ROLE_KEY) {
    // anon キーを service_role キーと取り違えると、RLS で一部しか見えないまま「完了」してしまうので止める
    const isSecret =
      SERVICE_ROLE_KEY.startsWith("sb_secret_") || jwtRole(SERVICE_ROLE_KEY) === "service_role";
    if (!isSecret) {
      console.error(
        "SUPABASE_SERVICE_ROLE_KEY が service_role のキーではありません（role: " +
          `${jwtRole(SERVICE_ROLE_KEY) ?? "不明"}）。ダッシュボードの service_role（secret）キーを指定してください`
      );
      process.exit(1);
    }
    return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, options);
  }
  if (ANON_KEY && USER_EMAIL && USER_PASSWORD) {
    if (!TEAM_ID) {
      console.error("ログインして実行するときは --team <teamId> を指定してください");
      process.exit(1);
    }
    const client = createClient(SUPABASE_URL, ANON_KEY, options);
    const { error } = await client.auth.signInWithPassword({
      email: USER_EMAIL,
      password: USER_PASSWORD,
    });
    if (error) {
      console.error("ログインに失敗しました:", error.message);
      process.exit(1);
    }
    return client;
  }
  console.error(
    "SUPABASE_SERVICE_ROLE_KEY、または SUPABASE_ANON_KEY / SUPABASE_USER_EMAIL / SUPABASE_USER_PASSWORD を設定してください"
  );
  process.exit(1);
}

/** prefix 直下の一覧（ページ送りして全件） */
async function listAll(supabase, prefix) {
  const entries = [];
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .list(prefix, { limit: LIST_PAGE_SIZE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    entries.push(...data);
    if (data.length < LIST_PAGE_SIZE) return entries;
  }
}

/** サムネイルを作る（向きは EXIF の Orientation を反映、透明部分は白、メタデータは付けない） */
async function createThumbnail(buffer) {
  return sharp(buffer, { failOn: "error" })
    .rotate()
    .resize({
      width: THUMBNAIL_MAX_LONG_SIDE,
      height: THUMBNAIL_MAX_LONG_SIDE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .webp({ quality: THUMBNAIL_WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });
}

async function main() {
  const supabase = await createSupabase();

  // チームのフォルダ（{teamId}/）。--team 指定時はそのチームだけ
  const teamFolders = TEAM_ID
    ? [TEAM_ID]
    : (await listAll(supabase, "")).filter((e) => e.id === null).map((e) => e.name);

  let created = 0;
  let createdBytes = 0;
  let skipped = 0;
  const failures = [];

  for (const team of teamFolders) {
    const files = (await listAll(supabase, team)).filter((e) => e.id !== null);
    const names = new Set(files.map((f) => f.name));
    const originals = files.filter((f) => !f.name.endsWith(THUMBNAIL_SUFFIX));
    console.log(`チーム ${team}: 写真 ${originals.length} 件`);

    for (const file of originals) {
      const path = `${team}/${file.name}`;
      const thumbPath = `${path}${THUMBNAIL_SUFFIX}`;
      if (!FORCE && names.has(`${file.name}${THUMBNAIL_SUFFIX}`)) {
        skipped++;
        continue;
      }
      try {
        const { data: blob, error: downloadError } = await supabase.storage
          .from(BUCKET)
          .download(path);
        if (downloadError) throw downloadError;
        const { data: thumb, info } = await createThumbnail(Buffer.from(await blob.arrayBuffer()));
        if (DRY_RUN) {
          console.log(`  [dry-run] ${thumbPath}（${info.width}x${info.height}, ${thumb.length} bytes）`);
        } else {
          const { error: uploadError } = await supabase.storage.from(BUCKET).upload(thumbPath, thumb, {
            upsert: true,
            contentType: "image/webp",
            cacheControl: CACHE_CONTROL_SECONDS,
          });
          if (uploadError) throw uploadError;
          console.log(`  作成 ${thumbPath}（${info.width}x${info.height}, ${thumb.length} bytes）`);
        }
        created++;
        createdBytes += thumb.length;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failures.push({ path, message });
        console.error(`  失敗 ${path}: ${message}`);
      }
    }
  }

  console.log("");
  console.log(
    `${DRY_RUN ? "[dry-run] 作成予定" : "作成"}: ${created} 件（合計 ${createdBytes} bytes = ${(createdBytes / 1024).toFixed(1)} KB）`
  );
  console.log(`サムネイル作成済みのため飛ばした写真: ${skipped} 件`);
  console.log(`失敗: ${failures.length} 件`);
  for (const f of failures) console.log(`  ${f.path}: ${f.message}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
