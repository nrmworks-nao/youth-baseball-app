"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { cn } from "@/lib/utils/cn";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { createPost } from "@/lib/supabase/queries/posts";
import { formatPostShareText } from "@/lib/line/share";
import { LineShareDialog } from "@/components/features/share/line-share-dialog";
import { stripExif } from "@/lib/utils/image-resize";
import { supabase } from "@/lib/supabase/client";
import { getAuthUser, getMyProfile } from "@/lib/supabase/my-data";
import { sendNotification } from "@/lib/notifications/send";
import { sendPushNotification } from "@/lib/notifications/push";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import type { PostPriority, PostCategory } from "@/types";
import { getPostAuthorName, getSelectablePostCategories, isAppPost } from "@/lib/utils/post-category";
import { POST_IMAGE_VISIBILITY_NOTE } from "@/lib/constants/legal";

const PRIORITY_OPTIONS: { value: PostPriority; label: string; description: string }[] = [
  { value: "normal", label: "通常", description: "一般的な連絡" },
  { value: "important", label: "重要", description: "確認必須の連絡" },
  { value: "urgent", label: "緊急", description: "至急対応が必要" },
];

export default function CreatePostPage() {
  const router = useRouter();
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canPost } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState<PostPriority>("normal");
  const [category, setCategory] = useState<PostCategory>("other");
  // カテゴリの選択肢（「アプリ」はチーム管理者だけ）
  const categoryOptions = getSelectablePostCategories({
    isTeamAdmin: currentMembership?.is_admin ?? false,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  // 投稿完了後の LINE 共有本文（null = ダイアログ非表示。閉じたら一覧へ移動する）
  const [shareText, setShareText] = useState<string | null>(null);

  // 権限がない場合はリダイレクト
  useEffect(() => {
    if (!teamLoading && currentMembership && !canPost()) {
      router.push("/posts");
    }
  }, [teamLoading, currentMembership, canPost, router]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !currentTeam) return;

    setIsUploading(true);
    try {
      const user = await getAuthUser();
      if (!user) throw new Error("ログインが必要です");

      const newUrls: string[] = [];
      for (const file of Array.from(files)) {
        // EXIF メタデータ（位置情報等）を Canvas 再描画で除去してからアップロードする
        // （public バケットのため生ファイルの GPS 情報が公開される事故を防ぐ。
        // stripExif は JPEG に変換して返す。HEIC/HEIF のみ変換不可でそのまま）
        const processed = await stripExif(file);
        const converted = processed !== file;
        const ext = converted ? "jpg" : file.name.split(".").pop() || "jpg";
        const path = `posts/${currentTeam.id}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("post-images")
          .upload(path, processed, {
            contentType: converted ? "image/jpeg" : file.type,
          });
        if (uploadError) throw uploadError;

        const { data: urlData } = supabase.storage
          .from("post-images")
          .getPublicUrl(path);
        newUrls.push(urlData.publicUrl);
      }
      setImageUrls((prev) => [...prev, ...newUrls]);
    } catch (err) {
      setSubmitError(getErrorMessage(err));
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async () => {
    if (!title.trim() || !body.trim() || !currentTeam) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const user = await getAuthUser();
      if (!user) throw new Error("ログインが必要です");

      const post = await createPost({
        team_id: currentTeam.id,
        author_id: user.id,
        title: title.trim(),
        body: body.trim(),
        priority,
        category,
        image_urls: imageUrls.length > 0 ? imageUrls : undefined,
      });

      // LINE通知 + アプリ内通知（非同期・失敗許容）
      void sendNotification({
        team_id: currentTeam.id,
        notification_type: "post",
        title: `新しい投稿: ${title.trim()}`,
        message_body: body.trim().slice(0, 100),
        // 詳細画面を3秒表示したら該当通知を既読にするため、投稿IDを持たせる
        link: `/posts/${post.id}`,
        reference_type: "post",
        reference_id: post.id,
        // アプリからの連絡は個人名の代わりに「アプリ」
        meta: { author_name: getPostAuthorName(category, user.displayName, "") },
      });

      // Web Push 通知（非同期・失敗許容。投稿者本人には送られない）
      void sendPushNotification({
        teamId: currentTeam.id,
        title: "📝 新しい連絡",
        body: title.trim(),
        url: `/posts/${post.id}`,
        tag: `post-${post.id}`,
        notificationType: "post",
      });

      // 投稿者名は表示名（取得に失敗しても共有ダイアログは出す）。アプリからの連絡は「アプリ」
      let displayName = user.displayName ?? "";
      if (!isAppPost(category)) {
        try {
          displayName = (await getMyProfile(user.id)).display_name || displayName;
        } catch {
          // 認証情報の表示名で代用する
        }
      }
      const authorName = getPostAuthorName(category, displayName, "");

      setShareText(
        formatPostShareText({
          teamName: currentTeam.name,
          title: post.title,
          body: post.body,
          authorName,
          postId: post.id,
        })
      );
    } catch (err) {
      setSubmitError(getErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  if (teamLoading) {
    return <Loading />;
  }

  if (!currentTeam) {
    return <ErrorDisplay title="チーム未選択" message="チームを選択してください。" />;
  }

  if (currentMembership && !canPost()) {
    return <ErrorDisplay title="権限がありません" message="投稿権限がありません。" />;
  }

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href="/posts"
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          キャンセル
        </Link>
        <h2 className="text-base font-bold text-gray-900">新規投稿</h2>
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={!title.trim() || !body.trim() || isSubmitting}
        >
          {isSubmitting ? "送信中..." : "投稿"}
        </Button>
      </div>

      <div className="space-y-5 p-4">
        {/* 重要度 */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-700">
            重要度
          </label>
          <div className="flex gap-2">
            {PRIORITY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={cn(
                  "flex-1 rounded-lg border p-2 text-center transition-colors",
                  priority === opt.value
                    ? opt.value === "urgent"
                      ? "border-red-500 bg-red-50 text-red-700"
                      : opt.value === "important"
                        ? "border-orange-400 bg-orange-50 text-orange-700"
                        : "border-green-500 bg-green-50 text-green-700"
                    : "border-gray-200 text-gray-500"
                )}
                onClick={() => setPriority(opt.value)}
              >
                <p className="text-sm font-medium">{opt.label}</p>
                <p className="mt-0.5 text-[10px]">{opt.description}</p>
              </button>
            ))}
          </div>
        </div>

        {/* カテゴリ */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-700">
            カテゴリ
          </label>
          <div className="flex flex-wrap gap-2">
            {categoryOptions.map((opt) => (
              <button
                key={opt.value}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  category === opt.value
                    ? "bg-green-600 text-white"
                    : "bg-gray-100 text-gray-600"
                )}
                onClick={() => setCategory(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* タイトル */}
        <Input
          id="post-title"
          label="タイトル"
          placeholder="連絡のタイトルを入力"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        {/* 本文 */}
        <Textarea
          id="post-body"
          label="本文"
          placeholder="連絡内容を入力..."
          rows={8}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />

        {/* 画像プレビュー */}
        {imageUrls.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {imageUrls.map((url, i) => (
              <div key={i} className="relative">
                <Image src={url} alt="" width={80} height={80} unoptimized className="h-20 w-20 rounded-lg object-cover" />
                <button
                  className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] text-white"
                  onClick={() => setImageUrls((prev) => prev.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 画像添付 */}
        <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 py-4 text-sm text-gray-400 transition-colors hover:border-gray-400 hover:text-gray-500">
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleImageUpload}
            disabled={isUploading}
          />
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Z" />
          </svg>
          {isUploading ? "アップロード中..." : "画像を添付"}
        </label>
        <p className="text-xs text-gray-500">{POST_IMAGE_VISIBILITY_NOTE}</p>

        {submitError && (
          <p className="text-sm text-red-600">{submitError}</p>
        )}
      </div>

      {shareText && (
        <LineShareDialog
          title="連絡を投稿しました"
          text={shareText}
          onClose={() => router.push("/posts")}
        />
      )}
    </div>
  );
}
