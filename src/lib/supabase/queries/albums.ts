import { supabase } from "@/lib/supabase/client";
import type { Album, AlbumPhoto, PhotoReport, PhotoReportStatus } from "@/types";

/** アルバム一覧取得（写真枚数付き） */
export async function getAlbums(teamId: string) {
  const { data, error } = await supabase
    .from("albums")
    .select("*, events(title), album_photos(count)")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((album) => ({
    ...album,
    event_title: (album.events as { title: string } | null)?.title ?? null,
    photo_count:
      (album.album_photos as unknown as { count: number }[])?.[0]?.count ?? 0,
  })) as (Album & { event_title: string | null; photo_count: number })[];
}

/** アルバム詳細取得 */
export async function getAlbum(albumId: string) {
  const { data, error } = await supabase
    .from("albums")
    .select("*, events(title)")
    .eq("id", albumId)
    .single();
  if (error) throw error;
  return {
    ...data,
    event_title: (data.events as { title: string } | null)?.title ?? null,
  } as Album & { event_title: string | null };
}

/** アルバム作成 */
export async function createAlbum(data: {
  team_id: string;
  title: string;
  description?: string;
  event_id?: string;
  created_by: string;
}) {
  const { data: album, error } = await supabase
    .from("albums")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return album as Album;
}

/** アルバム更新 */
export async function updateAlbum(
  albumId: string,
  data: { title?: string; description?: string; cover_photo_url?: string }
) {
  const { data: album, error } = await supabase
    .from("albums")
    .update(data)
    .eq("id", albumId)
    .select()
    .single();
  if (error) throw error;
  return album as Album;
}

/** アルバム削除 */
export async function deleteAlbum(albumId: string) {
  const { error } = await supabase.from("albums").delete().eq("id", albumId);
  if (error) throw error;
}

/** アルバムの写真一覧取得（いいね情報付き） */
export async function getAlbumPhotos(albumId: string, userId: string) {
  const { data, error } = await supabase
    .from("album_photos")
    .select(
      "*, users!album_photos_uploaded_by_fkey(display_name), photo_likes(count)"
    )
    .eq("album_id", albumId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  // ユーザーのいいね状態を取得
  const photoIds = (data ?? []).map((p) => p.id);
  let likedPhotoIds: Set<string> = new Set();
  if (photoIds.length > 0 && userId) {
    const { data: likes } = await supabase
      .from("photo_likes")
      .select("photo_id")
      .eq("user_id", userId)
      .in("photo_id", photoIds);
    likedPhotoIds = new Set((likes ?? []).map((l) => l.photo_id));
  }

  return (data ?? []).map((photo) => ({
    ...photo,
    uploader_name:
      (photo.users as { display_name: string } | null)?.display_name ?? "不明",
    like_count:
      (photo.photo_likes as unknown as { count: number }[])?.[0]?.count ?? 0,
    is_liked: likedPhotoIds.has(photo.id),
  })) as (AlbumPhoto & {
    uploader_name: string;
    like_count: number;
    is_liked: boolean;
  })[];
}

/** アルバムの写真枚数取得 */
export async function getAlbumPhotoCount(albumId: string) {
  const { count, error } = await supabase
    .from("album_photos")
    .select("id", { count: "exact", head: true })
    .eq("album_id", albumId);
  if (error) throw error;
  return count ?? 0;
}

/** 写真アップロード（レコード作成） */
export async function createAlbumPhoto(data: {
  album_id: string;
  team_id: string;
  photo_url: string;
  thumbnail_url?: string;
  caption?: string;
  taken_at?: string;
  uploaded_by: string;
}) {
  const { data: photo, error } = await supabase
    .from("album_photos")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return photo as AlbumPhoto;
}

/** 写真削除（DBレコード + Storage） */
export async function deleteAlbumPhoto(photoId: string, storagePath: string) {
  // Storage上のファイル削除
  // 注: storage.remove() は RLS 拒否をエラーなしでスキップするため、
  //     戻り値の削除件数を検証して実ファイルの残存を検知する
  const { data: removed, error: storageError } = await supabase.storage
    .from("albums")
    .remove([storagePath]);
  if (storageError) throw storageError;
  if (!removed || removed.length === 0) {
    throw new Error("写真ファイルの削除に失敗しました（削除権限がない可能性があります）");
  }

  // DBレコード削除
  const { error } = await supabase
    .from("album_photos")
    .delete()
    .eq("id", photoId);
  if (error) throw error;
}

/** 複数写真一括削除 */
export async function deleteAlbumPhotos(
  photos: { id: string; storagePath: string }[]
) {
  // Storage上のファイル一括削除（削除件数を検証し、RLS による無音スキップを検知）
  const paths = photos.map((p) => p.storagePath);
  const { data: removed, error: storageError } = await supabase.storage
    .from("albums")
    .remove(paths);
  if (storageError) throw storageError;
  if (!removed || removed.length < paths.length) {
    throw new Error("一部の写真ファイルの削除に失敗しました（削除権限がない可能性があります）");
  }

  // DBレコード一括削除
  const ids = photos.map((p) => p.id);
  const { error } = await supabase
    .from("album_photos")
    .delete()
    .in("id", ids);
  if (error) throw error;
}

/** いいね追加 */
export async function likePhoto(
  photoId: string,
  teamId: string,
  userId: string
) {
  const { error } = await supabase
    .from("photo_likes")
    .insert({ photo_id: photoId, team_id: teamId, user_id: userId });
  if (error) throw error;
}

/** いいね削除 */
export async function unlikePhoto(photoId: string, userId: string) {
  const { error } = await supabase
    .from("photo_likes")
    .delete()
    .eq("photo_id", photoId)
    .eq("user_id", userId);
  if (error) throw error;
}

/** 写真のいいね数取得 */
export async function getPhotoLikeCount(photoId: string) {
  const { count, error } = await supabase
    .from("photo_likes")
    .select("id", { count: "exact", head: true })
    .eq("photo_id", photoId);
  if (error) throw error;
  return count ?? 0;
}

/** Storage URLからパスを抽出 */
export function extractStoragePath(photoUrl: string): string {
  // publicURL format: .../storage/v1/object/public/albums/...
  const match = photoUrl.match(/\/albums\/(.+)$/);
  return match ? match[1] : "";
}

// === 不適切写真の報告（F-ALB-003） ===

/** 写真を報告する（同じ写真への重複報告は許可） */
export async function reportPhoto(
  photoId: string,
  teamId: string,
  reason: string
) {
  // 写真が指定チームに属するか検証
  const { data: photo, error: photoError } = await supabase
    .from("album_photos")
    .select("id, team_id")
    .eq("id", photoId)
    .single();
  if (photoError || !photo) throw new Error("写真が見つかりません");
  if (photo.team_id !== teamId) {
    throw new Error("写真の所属チームが一致しません");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("ログインが必要です");

  const { data, error } = await supabase
    .from("photo_reports")
    .insert({
      photo_id: photoId,
      team_id: teamId,
      reported_by: user.id,
      reason,
    })
    .select()
    .single();
  if (error) throw error;
  return data as PhotoReport;
}

/** 報告一覧取得（管理者用、statusFilter 省略時は全件）（分割クエリパターン） */
export async function getPhotoReports(
  teamId: string,
  statusFilter?: PhotoReportStatus
): Promise<PhotoReport[]> {
  let query = supabase
    .from("photo_reports")
    .select("*")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (statusFilter) query = query.eq("status", statusFilter);
  const { data: reports, error } = await query;
  if (error) throw error;
  if (!reports || reports.length === 0) return [];

  // 写真・報告者名を個別に取得してマージ
  const photoIds = [...new Set(reports.map((r: PhotoReport) => r.photo_id))];
  const reporterIds = [...new Set(reports.map((r: PhotoReport) => r.reported_by))];
  const [{ data: photos }, { data: reporters }] = await Promise.all([
    supabase
      .from("album_photos")
      .select("id, photo_url, album_id")
      .in("id", photoIds),
    supabase.from("users").select("id, display_name").in("id", reporterIds),
  ]);
  const photoMap = new Map(
    ((photos ?? []) as { id: string; photo_url: string; album_id: string }[]).map(
      (p) => [p.id, p]
    )
  );
  const reporterMap = new Map(
    ((reporters ?? []) as { id: string; display_name: string }[]).map((u) => [
      u.id,
      u.display_name,
    ])
  );

  return (reports as PhotoReport[]).map((r) => ({
    ...r,
    photo: photoMap.get(r.photo_id) ?? null,
    reporter_name: reporterMap.get(r.reported_by) ?? "不明",
  }));
}

/** 未対応の報告件数取得（管理者用バッジ表示） */
export async function getPendingReportCount(teamId: string) {
  const { count, error } = await supabase
    .from("photo_reports")
    .select("id", { count: "exact", head: true })
    .eq("team_id", teamId)
    .eq("status", "pending");
  if (error) throw error;
  return count ?? 0;
}

/**
 * 報告への対応（削除 or 却下）
 * resolved_deleted: 写真を削除する。photo_reports は ON DELETE CASCADE で
 *                   写真とともに自動削除される
 * resolved_dismissed: 報告のみクローズする
 */
export async function resolvePhotoReport(
  reportId: string,
  action: "resolved_deleted" | "resolved_dismissed"
) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("ログインが必要です");

  const { data: report, error: reportError } = await supabase
    .from("photo_reports")
    .select("id, photo_id")
    .eq("id", reportId)
    .single();
  if (reportError || !report) throw new Error("報告が見つかりません");

  if (action === "resolved_deleted") {
    const { data: photo } = await supabase
      .from("album_photos")
      .select("id, photo_url")
      .eq("id", report.photo_id)
      .single();
    if (photo) {
      await deleteAlbumPhoto(photo.id, extractStoragePath(photo.photo_url));
    }
    return;
  }

  const { error } = await supabase
    .from("photo_reports")
    .update({
      status: action,
      resolved_by: user.id,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", reportId);
  if (error) throw error;
}

/** Storage list の1回あたりの最大取得件数 */
const STORAGE_LIST_PAGE_SIZE = 100;

/**
 * 指定プレフィックス配下のファイルサイズ・件数を集計（ページネーションで全件取得）
 * フォルダ（id が無いエントリ）は名前を返し、呼び出し側で再帰的に集計する
 */
async function sumStorageFolder(
  prefix: string
): Promise<{ bytes: number; files: number; folders: string[] }> {
  let bytes = 0;
  let files = 0;
  const folders: string[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await supabase.storage
      .from("albums")
      .list(prefix, { limit: STORAGE_LIST_PAGE_SIZE, offset });
    if (error) throw error;
    if (!data || data.length === 0) break;
    for (const item of data) {
      if (!item.id) {
        // フォルダエントリ
        folders.push(item.name);
      } else {
        bytes += (item.metadata as { size?: number } | null)?.size ?? 0;
        files += 1;
      }
    }
    if (data.length < STORAGE_LIST_PAGE_SIZE) break;
    offset += STORAGE_LIST_PAGE_SIZE;
  }
  return { bytes, files, folders };
}

/**
 * チームのアルバムストレージ使用量を取得（F-ALB-003）
 * albums バケットの {teamId}/ 配下（アルバムごとのサブフォルダ含む）を集計する
 */
export async function getStorageUsage(
  teamId: string
): Promise<{ totalBytes: number; fileCount: number }> {
  const root = await sumStorageFolder(teamId);
  let totalBytes = root.bytes;
  let fileCount = root.files;

  // アルバムごとのサブフォルダ（{teamId}/{albumId}/）を集計
  for (const folder of root.folders) {
    const sub = await sumStorageFolder(`${teamId}/${folder}`);
    totalBytes += sub.bytes;
    fileCount += sub.files;
  }

  return { totalBytes, fileCount };
}
