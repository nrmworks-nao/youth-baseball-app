import { supabase } from "@/lib/supabase/client";
import type { Post, PostPriority, PostCategory, LatestPost } from "@/types";
import { isAppPost } from "@/lib/utils/post-category";

type PostRow = { id: string; author_id: string; category?: string | null; [key: string]: unknown };

/**
 * 表示名を引く投稿者 ID（アプリからの連絡は投稿者を画面に出さないため引かない。
 * author_id は記録として残る）
 */
function displayAuthorIds(posts: PostRow[]): string[] {
  return [...new Set(posts.filter((p) => !isAppPost(p.category)).map((p) => p.author_id).filter(Boolean))];
}
type UserRow = { id: string; display_name: string; avatar_url: string | null };

/** 投稿一覧取得（分割クエリ：リレーション構文回避） */
export async function getPosts(teamId: string) {
  // 1. posts を取得（リレーションなし）
  const { data: posts, error } = await supabase
    .from("posts")
    .select("*")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  if (!posts || posts.length === 0) return [];

  const typedPosts = posts as PostRow[];

  // 2. 投稿ごとのコメント数を取得
  const postIds = typedPosts.map((p) => p.id);
  const { data: commentCounts } = await supabase
    .from("post_comments")
    .select("post_id")
    .in("post_id", postIds);
  const commentCountMap: Record<string, number> = {};
  if (commentCounts) {
    for (const c of commentCounts) {
      commentCountMap[c.post_id] = (commentCountMap[c.post_id] || 0) + 1;
    }
  }

  // 3. 投稿ごとのリアクション数を取得
  const { data: reactionCounts } = await supabase
    .from("post_reactions")
    .select("post_id")
    .in("post_id", postIds);
  const reactionCountMap: Record<string, number> = {};
  if (reactionCounts) {
    for (const r of reactionCounts) {
      reactionCountMap[r.post_id] = (reactionCountMap[r.post_id] || 0) + 1;
    }
  }

  // 4. 著者情報を取得
  const authorIds = displayAuthorIds(typedPosts);
  let usersMap: Record<string, { display_name: string; avatar_url: string | null }> = {};
  if (authorIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, display_name, avatar_url")
      .in("id", authorIds);
    if (users) {
      usersMap = Object.fromEntries((users as UserRow[]).map((u) => [u.id, { display_name: u.display_name, avatar_url: u.avatar_url }]));
    }
  }

  // 5. マージ（UIが期待する形式に合わせる）
  return typedPosts.map((p) => ({
    ...p,
    users: (!isAppPost(p.category) && usersMap[p.author_id]) || null,
    post_comments: [{ count: commentCountMap[p.id] || 0 }],
    post_reactions: [{ count: reactionCountMap[p.id] || 0 }],
  }));
}

/** 直近の投稿取得（分割クエリ：ホーム画面用） */
export async function getLatestPosts(teamId: string, limit = 3): Promise<LatestPost[]> {
  // 1. posts を取得（新着順、件数制限）
  const { data: posts, error } = await supabase
    .from("posts")
    .select("*")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  if (!posts || posts.length === 0) return [];

  const typedPosts = posts as PostRow[];

  // 2. 著者情報を取得
  const authorIds = displayAuthorIds(typedPosts);
  let usersMap: Record<string, { display_name: string; avatar_url: string | null }> = {};
  if (authorIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, display_name, avatar_url")
      .in("id", authorIds);
    if (users) {
      usersMap = Object.fromEntries((users as UserRow[]).map((u) => [u.id, { display_name: u.display_name, avatar_url: u.avatar_url }]));
    }
  }

  // 3. マージ
  return typedPosts.map((p): LatestPost => ({
    id: p.id,
    title: p.title as string,
    priority: p.priority as PostPriority,
    category: p.category as string,
    created_at: p.created_at as string,
    users: (!isAppPost(p.category) && usersMap[p.author_id]) || null,
  }));
}

/** 投稿詳細取得（分割クエリ：リレーション構文回避） */
export async function getPost(postId: string) {
  // 1. post を取得
  const { data: post, error } = await supabase
    .from("posts")
    .select("*")
    .eq("id", postId)
    .single();
  if (error) throw error;

  // 2. 著者情報を取得（アプリからの連絡は投稿者を画面に出さないため引かない）
  let users: { display_name: string; avatar_url: string | null } | null = null;
  if (post.author_id && !isAppPost(post.category)) {
    const { data: userData } = await supabase
      .from("users")
      .select("id, display_name, avatar_url")
      .eq("id", post.author_id)
      .maybeSingle();
    if (userData) {
      users = { display_name: userData.display_name, avatar_url: userData.avatar_url };
    }
  }

  return { ...post, users };
}

/** 投稿作成 */
export async function createPost(data: {
  team_id: string;
  author_id: string;
  title: string;
  body: string;
  priority?: PostPriority;
  category?: PostCategory;
  image_urls?: string[];
  is_pinned?: boolean;
}) {
  const { data: post, error } = await supabase
    .from("posts")
    .insert({ priority: "normal", category: "other", ...data })
    .select()
    .single();
  if (error) throw error;
  return post as Post;
}

/** 投稿更新 */
export async function updatePost(
  postId: string,
  data: {
    title?: string;
    body?: string;
    priority?: PostPriority;
    category?: PostCategory;
    image_urls?: string[] | null;
  }
) {
  const { data: post, error } = await supabase
    .from("posts")
    .update(data)
    .eq("id", postId)
    .select()
    .single();
  if (error) throw error;
  return post as Post;
}

/**
 * 投稿画像の公開URLから post-images バケット内のパスを取り出す
 * （URL形式: .../storage/v1/object/public/post-images/{path}）。
 * post-images 以外のURLや形式外のURLは null を返して削除対象から外す。
 */
function postImagePathFromUrl(url: string): string | null {
  const marker = "/storage/v1/object/public/post-images/";
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const path = url.slice(idx + marker.length).split("?")[0];
  if (!path) return null;
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

/**
 * 投稿削除
 *
 * コメント・リアクション・既読は ON DELETE CASCADE で削除される。
 * 権限は RLS（posts_delete: 投稿者本人 or director / is_admin）に委ねる。
 * 添付画像は行削除の成功後にベストエフォートで削除する
 * （storage.remove は RLS 拒否をエラーなしでスキップする仕様のため、
 * 画像削除の失敗では投稿削除自体を失敗扱いにしない）。
 */
export async function deletePost(postId: string, imageUrls?: string[] | null) {
  const { data: deleted, error } = await supabase
    .from("posts")
    .delete()
    .eq("id", postId)
    .select("id");
  if (error) throw error;
  // RLS で0行削除（権限なし・削除済み）の場合は無音成功にしない
  if (!deleted || deleted.length === 0) {
    throw new Error("投稿を削除できませんでした（権限がないか、既に削除されています）");
  }

  const paths = (imageUrls ?? [])
    .map(postImagePathFromUrl)
    .filter((p): p is string => p !== null);
  if (paths.length > 0) {
    const { error: storageError } = await supabase.storage
      .from("post-images")
      .remove(paths);
    if (storageError) {
      console.error("投稿画像の削除に失敗しました:", storageError);
    }
  }
}

type CommentRow = { user_id: string; [key: string]: unknown };

/** コメント一覧取得（分割クエリ：リレーション構文回避） */
export async function getComments(postId: string) {
  // 1. コメントを取得
  const { data: comments, error } = await supabase
    .from("post_comments")
    .select("*")
    .eq("post_id", postId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  if (!comments || comments.length === 0) return [];

  const typedComments = comments as CommentRow[];

  // 2. ユーザー情報を取得
  const userIds = [...new Set(typedComments.map((c) => c.user_id).filter(Boolean))];
  let usersMap: Record<string, { display_name: string; avatar_url: string | null }> = {};
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, display_name, avatar_url")
      .in("id", userIds);
    if (users) {
      usersMap = Object.fromEntries((users as UserRow[]).map((u) => [u.id, { display_name: u.display_name, avatar_url: u.avatar_url }]));
    }
  }

  // 3. マージ
  return typedComments.map((c) => ({
    ...c,
    users: usersMap[c.user_id] || null,
  }));
}

/** コメント追加（分割クエリ：リレーション構文回避） */
export async function addComment(data: {
  post_id: string;
  team_id: string;
  user_id: string;
  body: string;
}) {
  // 1. コメントを挿入
  const { data: comment, error } = await supabase
    .from("post_comments")
    .insert(data)
    .select()
    .single();
  if (error) throw error;

  // 2. ユーザー情報を取得
  let users: { display_name: string; avatar_url: string | null } | null = null;
  const { data: userData } = await supabase
    .from("users")
    .select("id, display_name, avatar_url")
    .eq("id", data.user_id)
    .maybeSingle();
  if (userData) {
    users = { display_name: userData.display_name, avatar_url: userData.avatar_url };
  }

  return { ...comment, users };
}

/** いいね（リアクション）追加 */
export async function addReaction(data: {
  post_id: string;
  team_id: string;
  user_id: string;
  reaction_type: string;
}) {
  const { error } = await supabase.from("post_reactions").insert(data);
  if (error) throw error;
}

/** いいね削除 */
export async function removeReaction(postId: string, userId: string) {
  const { error } = await supabase
    .from("post_reactions")
    .delete()
    .eq("post_id", postId)
    .eq("user_id", userId);
  if (error) throw error;
}

/** 既読登録（2回目以降は既存の既読時刻を上書きせず、初回確認時のまま保持する） */
export async function markAsRead(postId: string, userId: string) {
  const { error } = await supabase
    .from("post_read_status")
    .upsert(
      { post_id: postId, user_id: userId, read_at: new Date().toISOString() },
      { onConflict: "post_id,user_id", ignoreDuplicates: true }
    );
  if (error) throw error;
}

/** 未読連絡件数取得 */
export async function getUnreadCount(teamId: string, userId: string) {
  // まずチームの投稿IDをすべて取得
  const { data: posts, error: postsError } = await supabase
    .from("posts")
    .select("id")
    .eq("team_id", teamId);
  if (postsError) throw postsError;
  if (!posts || posts.length === 0) return 0;

  // 既読済みの投稿IDを取得
  const postIds = posts.map((p) => p.id);
  const { data: readPosts, error: readError } = await supabase
    .from("post_read_status")
    .select("post_id")
    .eq("user_id", userId)
    .in("post_id", postIds);
  if (readError) throw readError;

  const readPostIds = new Set((readPosts || []).map((r) => r.post_id));
  return postIds.filter((id) => !readPostIds.has(id)).length;
}

type ReadStatusRow = { user_id: string; [key: string]: unknown };

/** 投稿の既読状況取得（管理者向け）（分割クエリ：リレーション構文回避）。既読日時の新しい順で返す */
export async function getReadStatuses(postId: string) {
  // 1. 既読データを取得（既読日時の新しい順。read_at が null の行があれば末尾に置く）
  //    同時刻の行は user_id で並べ、再取得のたびに順序が入れ替わらないようにする
  const { data: statuses, error } = await supabase
    .from("post_read_status")
    .select("*")
    .eq("post_id", postId)
    .order("read_at", { ascending: false, nullsFirst: false })
    .order("user_id", { ascending: true });
  if (error) throw error;
  if (!statuses || statuses.length === 0) return [];

  const typedStatuses = statuses as ReadStatusRow[];

  // 2. ユーザー情報を取得
  const userIds = [...new Set(typedStatuses.map((s) => s.user_id).filter(Boolean))];
  let usersMap: Record<string, { display_name: string; avatar_url: string | null }> = {};
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, display_name, avatar_url")
      .in("id", userIds);
    if (users) {
      usersMap = Object.fromEntries((users as UserRow[]).map((u) => [u.id, { display_name: u.display_name, avatar_url: u.avatar_url }]));
    }
  }

  // 3. マージ（map なので 1. の並び順＝既読日時の新しい順をそのまま保つ）
  return typedStatuses.map((s) => ({
    ...s,
    users: usersMap[s.user_id] || null,
  }));
}

/** リアクション数取得 */
export async function getReactionCount(postId: string) {
  const { count, error } = await supabase
    .from("post_reactions")
    .select("id", { count: "exact", head: true })
    .eq("post_id", postId);
  if (error) throw error;
  return count ?? 0;
}

/** ユーザーがいいね済みか確認 */
export async function hasUserReacted(postId: string, userId: string) {
  const { data, error } = await supabase
    .from("post_reactions")
    .select("id")
    .eq("post_id", postId)
    .eq("user_id", userId)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}
