// 既存選手写真の移行スクリプト（ワンオフ・冪等）
//
// 背景:
//   選手顔写真は従来 public バケット team-assets/{teamId}/players/{filename} に
//   保存されていたが、子供の顔写真が未認証で取得できてしまうため、
//   private バケット avatars/{teamId}/{playerId}.{ext} へ移設する。
//   （20260810000005 / 20260810000006 マイグレーションとセットで実施）
//
// 実行方法（Node 20+）:
//   SUPABASE_URL=https://xxxx.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=eyJ... \
//     node scripts/migrate-player-photos.mjs
//
//   移行後にアプリで表示確認し、問題なければ元ファイルを削除
//   （サマリーの「スキップ: 0 件」を確認してから実行すること。
//     skipped > 0 の場合、--delete は削除フェーズに入らず中止する）:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/migrate-player-photos.mjs --delete
//
// 処理内容:
//   1. players から card_photo_url が team-assets/{teamId}/players/ を指す行を取得
//   2. 各写真を team-assets からダウンロードし avatars/{teamId}/{playerId}.{ext} に
//      アップロード（upsert）
//   3. players.card_photo_url を avatars の public URL 形式（?t= 付き）に UPDATE
//      ※ avatars は private のためこの URL は「バケット+パスの識別子」であり、
//        表示側（useSignedImageUrl）が署名URLへ解決する
//   4. --delete 指定時のみ: team-assets/{teamId}/players/ プレフィックス配下の
//      全オブジェクト（card_photo_url から参照されない孤児含む）を削除
//
// 冪等性:
//   移行済みの行は card_photo_url が avatars を指すため再実行時は対象外。
//   アップロードは upsert のため再実行しても安全。削除は --delete 指定時のみ。
//
// エラー処理:
//   個別の選手で失敗した場合はその選手をスキップして継続し、最後にサマリーを出力する。
//   --delete 指定時、移行フェーズに失敗（skipped > 0）があれば削除フェーズを
//   実行せずに終了コード 1 で中止する（未コピーの元ファイルの恒久喪失防止）。

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error(
    "環境変数 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY を設定してください"
  );
  process.exit(1);
}

const DELETE_MODE = process.argv.includes("--delete");

const SOURCE_BUCKET = "team-assets";
const DEST_BUCKET = "avatars";
const PAGE_SIZE = 1000;
const REMOVE_BATCH_SIZE = 100;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** 旧 URL から team-assets 内のオブジェクトパスを抽出する */
function parseTeamAssetsPath(url) {
  const match = url.match(
    /\/storage\/v1\/object\/public\/team-assets\/([^?]+)/
  );
  return match ? decodeURIComponent(match[1]) : null;
}

/** 拡張子を正規化して返す（不明時は jpg） */
function extFromPath(path) {
  const match = path.match(/\.([A-Za-z0-9]+)$/);
  if (!match) return "jpg";
  const ext = match[1].toLowerCase();
  return ext === "jpeg" ? "jpg" : ext;
}

/** 拡張子から Content-Type を返す */
function contentTypeFromExt(ext) {
  switch (ext) {
    case "jpg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heic":
      return "image/heic";
    case "heif":
      return "image/heif";
    default:
      return "application/octet-stream";
  }
}

/** card_photo_url が team-assets/{teamId}/players/ を指す選手を全件取得する */
async function fetchTargetPlayers() {
  const players = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("players")
      .select("id, team_id, card_photo_url")
      .like("card_photo_url", "%/team-assets/%/players/%")
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      throw new Error(`players の取得に失敗しました: ${error.message}`);
    }
    players.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return players;
}

/** 1選手分の写真を team-assets から avatars へ移設する */
async function migratePlayer(player) {
  const sourcePath = parseTeamAssetsPath(player.card_photo_url);
  if (!sourcePath) {
    throw new Error(`URL からパスを抽出できません: ${player.card_photo_url}`);
  }

  const { data: blob, error: downloadError } = await supabase.storage
    .from(SOURCE_BUCKET)
    .download(sourcePath);
  if (downloadError || !blob) {
    throw new Error(
      `ダウンロード失敗 (${sourcePath}): ${downloadError?.message ?? "empty"}`
    );
  }

  const ext = extFromPath(sourcePath);
  const destPath = `${player.team_id}/${player.id}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(DEST_BUCKET)
    .upload(destPath, blob, {
      upsert: true,
      contentType: contentTypeFromExt(ext),
    });
  if (uploadError) {
    throw new Error(`アップロード失敗 (${destPath}): ${uploadError.message}`);
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(DEST_BUCKET).getPublicUrl(destPath);
  const newUrl = `${publicUrl}?t=${Date.now()}`;

  const { error: updateError } = await supabase
    .from("players")
    .update({ card_photo_url: newUrl })
    .eq("id", player.id);
  if (updateError) {
    throw new Error(
      `card_photo_url の更新失敗 (player ${player.id}): ${updateError.message}`
    );
  }

  return destPath;
}

/** 指定プレフィックス配下の全オブジェクトパスを再帰的に列挙する */
async function listAllObjects(bucket, prefix) {
  const paths = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) {
      throw new Error(`一覧取得失敗 (${bucket}/${prefix}): ${error.message}`);
    }
    if (!data || data.length === 0) break;
    for (const item of data) {
      const itemPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) {
        // フォルダ（プレフィックス）は再帰的に展開する
        paths.push(...(await listAllObjects(bucket, itemPath)));
      } else {
        paths.push(itemPath);
      }
    }
    if (data.length < PAGE_SIZE) break;
  }
  return paths;
}

/**
 * team-assets/{teamId}/players/ 配下の全オブジェクトを削除する。
 * card_photo_url から参照されない孤児ファイルも含めて削除対象。
 */
async function deleteSourceObjects() {
  // team-assets のルート直下のフォルダ（= teamId プレフィックス）を列挙
  const teamPrefixes = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.storage
      .from(SOURCE_BUCKET)
      .list("", {
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
    if (error) {
      throw new Error(`team-assets ルートの一覧取得失敗: ${error.message}`);
    }
    if (!data || data.length === 0) break;
    for (const item of data) {
      if (item.id === null) teamPrefixes.push(item.name);
    }
    if (data.length < PAGE_SIZE) break;
  }

  let deleted = 0;
  let failed = 0;
  for (const teamPrefix of teamPrefixes) {
    let paths;
    try {
      paths = await listAllObjects(SOURCE_BUCKET, `${teamPrefix}/players`);
    } catch (err) {
      console.error(`  [SKIP] ${teamPrefix}/players の列挙に失敗:`, err);
      failed += 1;
      continue;
    }
    if (paths.length === 0) continue;
    console.log(`  ${teamPrefix}/players: ${paths.length} 件を削除します`);
    for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
      const batch = paths.slice(i, i + REMOVE_BATCH_SIZE);
      const { error } = await supabase.storage
        .from(SOURCE_BUCKET)
        .remove(batch);
      if (error) {
        console.error(`  [ERROR] 削除失敗 (${batch.length} 件):`, error.message);
        failed += batch.length;
      } else {
        deleted += batch.length;
      }
    }
  }
  return { deleted, failed };
}

async function main() {
  console.log(
    `=== 選手写真移行スクリプト ${DELETE_MODE ? "(--delete モード)" : ""} ===`
  );

  // 1. 移行（未移行の行のみが対象になるため冪等）
  const players = await fetchTargetPlayers();
  console.log(`移行対象: ${players.length} 件`);

  let migrated = 0;
  let skipped = 0;
  for (const [index, player] of players.entries()) {
    try {
      const destPath = await migratePlayer(player);
      migrated += 1;
      console.log(
        `[${index + 1}/${players.length}] OK player=${player.id} -> avatars/${destPath}`
      );
    } catch (err) {
      skipped += 1;
      console.error(
        `[${index + 1}/${players.length}] SKIP player=${player.id}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  // 2. --delete 指定時のみ元ファイルを削除
  //    移行フェーズに失敗（skipped > 0）がある場合は削除を中止する。
  //    未コピーの元ファイルを削除すると子供の写真が恒久的に失われるため。
  let deleteSummary = null;
  if (DELETE_MODE) {
    if (skipped > 0) {
      console.error(
        `移行に失敗した選手が ${skipped} 件あるため削除を中止します。` +
          "失敗を解消し、再実行で skipped 0 を確認してから --delete を実行してください。"
      );
      process.exit(1);
    }
    console.log("team-assets/{teamId}/players/ 配下の全オブジェクトを削除します...");
    deleteSummary = await deleteSourceObjects();
  }

  // 3. サマリー
  console.log("=== サマリー ===");
  console.log(`移行成功: ${migrated} 件 / スキップ: ${skipped} 件`);
  if (deleteSummary) {
    console.log(
      `削除成功: ${deleteSummary.deleted} 件 / 削除失敗: ${deleteSummary.failed} 件`
    );
  } else {
    console.log(
      "元ファイルは削除していません。表示確認後に --delete を付けて再実行してください。"
    );
  }
  if (skipped > 0 || (deleteSummary && deleteSummary.failed > 0)) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("移行スクリプトが異常終了しました:", err);
  process.exit(1);
});
