"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { LoadingOverlay } from "@/components/ui/loading-spinner";
import { PlayerAvatar } from "@/components/features/PlayerAvatar";
import { PlayerPhotoUpload } from "@/components/features/PlayerPhotoUpload";
import { supabase } from "@/lib/supabase/client";
import { uploadPlayerPhoto } from "@/lib/supabase/storage";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { getMyAllChildren } from "@/lib/supabase/queries/users";
import {
  getMyProfile,
  invalidateMyChildren,
  invalidateMyProfile,
} from "@/lib/supabase/my-data";
import { initializeLiff, isLiffInitialized } from "@/lib/line/liff";
import { getRoleLabel } from "@/lib/utils/roles";
import { hasOwnPassword, isLineDummyEmail } from "@/lib/utils/auth";
import liff from "@line/liff";
import type { User, ChildWithTeam, NotificationSettings } from "@/types";
import {
  BATTING_OPTIONS,
  GRADES,
  POSITION_OPTIONS,
  RELATIONSHIP_OPTIONS,
  SEX_OPTIONS,
  THROWING_OPTIONS,
  isPlayerSex,
  normalizePosition,
} from "@/lib/utils/player-options";


interface ExistingPlayer {
  id: string;
  name: string;
  number: number | null;
  grade: number | null;
  position: string | null;
  user_children: {
    relationship: string | null;
    users: { display_name: string } | null;
  }[];
}

const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  schedule: true,
  post: true,
  accounting: true,
  ranking: true,
};

export default function MyPage() {
  // 所属チームはヘッダーなどと共有している取得結果（useCurrentTeam）を使う
  const { currentTeam, teams: myTeams } = useCurrentTeam();
  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<User | null>(null);
  const [children, setChildren] = useState<ChildWithTeam[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // プロフィール編集
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 通知設定
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [isSavingNotification, setIsSavingNotification] = useState(false);

  // 子供追加モーダル
  const [showAddChild, setShowAddChild] = useState(false);
  const [isAddingChild, setIsAddingChild] = useState(false);
  const [addChildMode, setAddChildMode] = useState<"select" | "new">("select");
  const [existingPlayers, setExistingPlayers] = useState<ExistingPlayer[]>([]);
  const [selectedExistingPlayer, setSelectedExistingPlayer] = useState<string | null>(null);
  const [addChildForm, setAddChildForm] = useState({
    name: "",
    number: "",
    grade: "",
    position: "",
    throwing_hand: "",
    batting_hand: "",
    sex: "",
    relationship: "父",
    teamId: "",
  });

  // LINE連携
  const [isLinking, setIsLinking] = useState(false);
  const [linkMessage, setLinkMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // ログイン設定（メールアドレス・パスワード後設定）
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  // 本人がパスワードを設定・把握しているか（判定は hasOwnPassword() に一本化）
  const [ownPassword, setOwnPassword] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [emailForm, setEmailForm] = useState({
    email: "",
    confirm: "",
    currentPassword: "",
  });
  const [emailFormError, setEmailFormError] = useState<string | null>(null);
  const [passwordForm, setPasswordForm] = useState({
    current: "",
    password: "",
    confirm: "",
  });
  const [passwordFormError, setPasswordFormError] = useState<string | null>(null);
  const [isSavingCredentials, setIsSavingCredentials] = useState(false);
  // API成功時のメッセージ専用（エラーは各フォーム内の error slot に表示する）
  const [credentialsSuccess, setCredentialsSuccess] = useState<string | null>(null);

  // チーム退会
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  // 子供編集モーダル
  const [editingChild, setEditingChild] = useState<ChildWithTeam | null>(null);
  const [isSavingChild, setIsSavingChild] = useState(false);
  const [editChildForm, setEditChildForm] = useState({
    name: "",
    number: "",
    grade: "",
    position: "",
    throwing_hand: "",
    batting_hand: "",
    sex: "",
  });

  // プロフィール・子供は画面をまたいで共有している取得結果（my-data.ts）を使う。
  // 変更したあとは invalidateMyProfile / invalidateMyChildren で捨ててから呼ぶ
  const fetchData = useCallback(async (uid: string) => {
    try {
      const [profileData, childrenData] = await Promise.all([
        getMyProfile(uid),
        getMyAllChildren(uid),
      ]);
      setProfile(profileData);
      setDisplayName(profileData.display_name || "");
      setPhone(profileData.phone || "");
      // 既存ユーザーの JSONB に ranking キーが無い場合はデフォルト（ON）で補完
      setNotificationSettings({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(profileData.notification_settings || {}),
      });
      setChildren(childrenData);
    } catch (err) {
      console.error("データ取得エラー:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // auth 側のメール・パスワード設定状態を state に反映
  // （表示は public.users ではなく auth 側を正とする。
  //   パスワード判定は API と共通の hasOwnPassword() を使用）
  const applyAuthUser = useCallback(
    (user: { email?: string | null; app_metadata?: Record<string, unknown> }) => {
      setAuthEmail(user.email ?? null);
      setOwnPassword(hasOwnPassword(user));
    },
    []
  );

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUserId(user.id);
        applyAuthUser(user);
        fetchData(user.id);
      } else {
        setIsLoading(false);
      }
    });
  }, [fetchData, applyAuthUser]);

  // プロフィール保存
  const handleSaveProfile = async () => {
    if (!userId || !displayName.trim()) return;
    setIsSavingProfile(true);
    setProfileMessage(null);
    try {
      const res = await fetch("/api/users/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          display_name: displayName,
          phone,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      invalidateMyProfile();
      setProfileMessage({ type: "success", text: "プロフィールを保存しました" });
    } catch (err) {
      setProfileMessage({
        type: "error",
        text: err instanceof Error ? err.message : "保存に失敗しました",
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  // 通知設定変更
  const handleToggleNotification = async (
    key: keyof NotificationSettings
  ) => {
    if (!userId) return;
    const newSettings = { ...notificationSettings, [key]: !notificationSettings[key] };
    setNotificationSettings(newSettings);
    setIsSavingNotification(true);
    try {
      const res = await fetch("/api/users/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, notification_settings: newSettings }),
      });
      if (!res.ok) {
        // 元に戻す
        setNotificationSettings(notificationSettings);
      } else {
        invalidateMyProfile();
      }
    } catch {
      setNotificationSettings(notificationSettings);
    } finally {
      setIsSavingNotification(false);
    }
  };

  // チームの既存選手を取得（自分に紐づいていない選手のみ）
  const fetchExistingPlayers = useCallback(async (teamId: string) => {
    try {
      // 子供の氏名を含むため、在籍メンバーであることをサーバー側で検証する
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch(
        `/api/teams/players?teamId=${encodeURIComponent(teamId)}`,
        {
          headers: session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {},
        }
      );
      const data = await res.json();
      if (!res.ok) return;
      // 自分に既に紐づいている選手を除外
      const myPlayerIds = children
        .filter((c) => c.team_id === teamId)
        .map((c) => c.player.id);
      const available = (data.players || []).filter(
        (p: ExistingPlayer) => !myPlayerIds.includes(p.id)
      );
      setExistingPlayers(available);
      // 既存選手がなければ新規登録モードに
      if (available.length === 0) {
        setAddChildMode("new");
      } else {
        setAddChildMode("select");
      }
    } catch {
      setExistingPlayers([]);
    }
  }, [children]);

  // 子供追加
  const handleAddChild = async () => {
    if (!userId || !addChildForm.teamId) return;

    // 既存選手選択モードの場合
    if (addChildMode === "select") {
      if (!selectedExistingPlayer) return;
    } else {
      if (!addChildForm.name.trim()) return;
      // 学年バリデーション
      const gradeNum = addChildForm.grade ? parseInt(addChildForm.grade) : undefined;
      if (gradeNum !== undefined && (gradeNum < 1 || gradeNum > 6)) {
        alert("学年は1〜6の範囲で入力してください");
        return;
      }
    }

    setIsAddingChild(true);
    try {
      const requestBody: Record<string, unknown> = {
        teamId: addChildForm.teamId,
        relationship: addChildForm.relationship,
      };

      if (addChildMode === "select") {
        requestBody.existingPlayerId = selectedExistingPlayer;
      } else {
        requestBody.player = {
          name: addChildForm.name,
          number: addChildForm.number ? parseInt(addChildForm.number) : undefined,
          grade: addChildForm.grade ? parseInt(addChildForm.grade) : undefined,
          position: addChildForm.position || undefined,
          throwing_hand: addChildForm.throwing_hand || undefined,
          batting_hand: addChildForm.batting_hand || undefined,
          sex: isPlayerSex(addChildForm.sex) ? addChildForm.sex : null,
        };
      }

      // 認証トークンを付与（API側でセッション検証・チーム所属検証を行う）
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const accessToken = session?.access_token;

      const res = await fetch("/api/users/children", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(requestBody),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      // リフレッシュ
      setShowAddChild(false);
      setSelectedExistingPlayer(null);
      setAddChildForm({
        name: "",
        number: "",
        grade: "",
        position: "",
        throwing_hand: "",
        batting_hand: "",
        sex: "",
        relationship: "父",
        teamId: "",
      });
      invalidateMyChildren();
      await fetchData(userId);
    } catch (err) {
      alert(err instanceof Error ? err.message : "追加に失敗しました");
    } finally {
      setIsAddingChild(false);
    }
  };

  // 子供編集開始
  const handleStartEditChild = (child: ChildWithTeam) => {
    setEditingChild(child);
    setEditChildForm({
      name: child.player.name,
      number: child.player.number?.toString() || "",
      grade: child.player.grade?.toString() || "",
      // 旧カタカナ表記で保存された値も選択肢に一致させる
      position: child.player.position
        ? normalizePosition(child.player.position) ?? ""
        : "",
      throwing_hand: child.player.throwing_hand || "",
      batting_hand: child.player.batting_hand || "",
      sex: child.player.sex ?? "",
    });
  };

  // 子供情報保存
  const handleSaveChild = async () => {
    if (!userId || !editingChild || !editChildForm.name.trim()) return;
    const gradeNum = editChildForm.grade ? parseInt(editChildForm.grade) : undefined;
    if (gradeNum !== undefined && (gradeNum < 1 || gradeNum > 6)) {
      alert("学年は1〜6の範囲で入力してください");
      return;
    }
    setIsSavingChild(true);
    try {
      // 認証トークンを付与（API側でセッション検証・自分の子であることの検証を行う）
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const accessToken = session?.access_token;

      const res = await fetch("/api/users/children", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          playerId: editingChild.player.id,
          data: {
            name: editChildForm.name,
            // 空欄は null で送る（undefined だと JSON からキーごと落ちて背番号を消せない）
            number: editChildForm.number ? parseInt(editChildForm.number) : null,
            grade: editChildForm.grade ? parseInt(editChildForm.grade) : undefined,
            position: editChildForm.position || undefined,
            throwing_hand: editChildForm.throwing_hand || undefined,
            batting_hand: editChildForm.batting_hand || undefined,
            // 未選択は null で送り、登録済みの性別を消せるようにする
            sex: isPlayerSex(editChildForm.sex) ? editChildForm.sex : null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setEditingChild(null);
      invalidateMyChildren();
      await fetchData(userId);
    } catch (err) {
      alert(err instanceof Error ? err.message : "更新に失敗しました");
    } finally {
      setIsSavingChild(false);
    }
  };

  // LINE連携
  const handleLinkLine = async () => {
    if (!userId) return;
    setIsLinking(true);
    setLinkMessage(null);
    try {
      if (!isLiffInitialized()) {
        await initializeLiff();
      }

      if (!liff.isLoggedIn()) {
        // LINEログイン後にマイページに戻る
        liff.login({ redirectUri: window.location.origin + "/mypage" });
        return;
      }

      const lineProfile = await liff.getProfile();

      // usersテーブルのline_idを更新
      const res = await fetch("/api/users/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          line_id: lineProfile.userId,
          line_display_name: lineProfile.displayName,
          line_picture_url: lineProfile.pictureUrl || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "LINE連携に失敗しました");
      }

      setLinkMessage({ type: "success", text: "LINE連携が完了しました" });
      invalidateMyProfile();
      await fetchData(userId);
    } catch (err) {
      setLinkMessage({
        type: "error",
        text: err instanceof Error ? err.message : "LINE連携に失敗しました",
      });
    } finally {
      setIsLinking(false);
    }
  };

  // ログイン設定（メール/パスワード）の更新API呼び出し
  // エラーは呼び出し元フォームの error slot（setFormError）に表示する
  const saveCredentials = async (
    payload: {
      email?: string;
      password?: string;
      currentPassword?: string;
    },
    setFormError: (message: string) => void
  ): Promise<boolean> => {
    setIsSavingCredentials(true);
    setCredentialsSuccess(null);
    try {
      // 認証トークンを付与（API側でセッション検証を行う）
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const accessToken = session?.access_token;
      if (!accessToken) {
        throw new Error("セッションの有効期限が切れました。再度ログインしてください");
      }

      const res = await fetch("/api/auth/update-credentials", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "更新に失敗しました");
      }

      // auth 側の最新状態（メール・パスワード設定状態）を再取得して表示に反映
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // 保存した内容と残り状態から成功メッセージを導出
      // （片方のみ設定済みの状態で「両方でログインできる」と誤案内しない）
      let successText = "次回からメールアドレスとパスワードでもログインできます";
      if (user) {
        applyAuthUser(user);
        const newEmail = user.email ?? null;
        const newHasRealEmail = !!newEmail && !isLineDummyEmail(newEmail);
        const newHasOwnPassword = hasOwnPassword(user);

        if (newHasRealEmail && newHasOwnPassword) {
          successText = "次回からメールアドレスとパスワードでもログインできます";
        } else if (payload.email !== undefined && !newHasOwnPassword) {
          successText =
            "メールアドレスを設定しました。続けてパスワードを設定すると、メールアドレスとパスワードでログインできるようになります";
        } else if (payload.password !== undefined && !newHasRealEmail) {
          successText =
            "パスワードを設定しました。メールアドレスも設定すると、メールアドレスとパスワードでログインできるようになります";
        }
      }

      setCredentialsSuccess(successText);
      return true;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "更新に失敗しました");
      return false;
    } finally {
      setIsSavingCredentials(false);
    }
  };

  // メールアドレスの設定・変更
  const handleSaveEmail = async () => {
    setEmailFormError(null);
    const email = emailForm.email.trim();
    if (!email) {
      setEmailFormError("メールアドレスを入力してください");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailFormError("正しいメールアドレスを入力してください");
      return;
    }
    if (isLineDummyEmail(email)) {
      setEmailFormError("このメールアドレスは使用できません");
      return;
    }
    if (email.toLowerCase() !== emailForm.confirm.trim().toLowerCase()) {
      setEmailFormError("メールアドレスが一致しません");
      return;
    }
    if (ownPassword && !emailForm.currentPassword) {
      setEmailFormError("現在のパスワードを入力してください");
      return;
    }
    const ok = await saveCredentials(
      {
        email,
        ...(ownPassword
          ? { currentPassword: emailForm.currentPassword }
          : {}),
      },
      setEmailFormError
    );
    if (ok) {
      setShowEmailForm(false);
      setEmailForm({ email: "", confirm: "", currentPassword: "" });
    }
  };

  // パスワードの設定・変更
  const handleSavePassword = async () => {
    setPasswordFormError(null);
    if (ownPassword && !passwordForm.current) {
      setPasswordFormError("現在のパスワードを入力してください");
      return;
    }
    if (passwordForm.password.length < 8) {
      setPasswordFormError("パスワードは8文字以上で入力してください");
      return;
    }
    if (passwordForm.password !== passwordForm.confirm) {
      setPasswordFormError("パスワードが一致しません");
      return;
    }
    const ok = await saveCredentials(
      {
        password: passwordForm.password,
        ...(ownPassword ? { currentPassword: passwordForm.current } : {}),
      },
      setPasswordFormError
    );
    if (ok) {
      setShowPasswordForm(false);
      setPasswordForm({ current: "", password: "", confirm: "" });
    }
  };

  // チーム退会処理
  const handleLeaveTeam = async () => {
    if (!userId || !currentTeam) return;
    setIsLeaving(true);
    setLeaveError(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const accessToken = session?.access_token;
      const res = await fetch("/api/teams/leave", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ userId, teamId: currentTeam.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLeaveError(data.error || "退会に失敗しました");
        return;
      }
      // localStorage のチームIDをクリア
      localStorage.removeItem("currentTeamId");
      window.location.href = "/onboarding";
    } catch {
      setLeaveError("退会処理に失敗しました");
    } finally {
      setIsLeaving(false);
    }
  };

  if (isLoading) {
    return <LoadingOverlay text="読み込み中..." />;
  }

  // ログイン設定の表示条件
  // ダミーメール（LINEログイン時に自動生成）はメール未設定として扱う
  const hasRealEmail = !!authEmail && !isLineDummyEmail(authEmail);
  // hasOwnPassword() = 本人がパスワードを設定済み（把握している）
  const passwordButtonLabel = ownPassword
    ? "パスワードを変更"
    : "パスワードを設定";

  const notifyItems = [
    {
      key: "schedule" as const,
      label: "スケジュール通知",
      value: notificationSettings.schedule,
    },
    {
      key: "post" as const,
      label: "連絡通知",
      value: notificationSettings.post,
    },
    {
      key: "accounting" as const,
      label: "会計通知",
      value: notificationSettings.accounting,
    },
    {
      key: "ranking" as const,
      label: "ランキング通知",
      value: notificationSettings.ranking,
    },
  ];

  return (
    <div className="flex flex-col">
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">マイページ</h2>
      </div>

      <div className="flex flex-col gap-4 p-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:p-6">
      <div className="contents lg:flex lg:flex-col lg:gap-4">
        {/* プロフィール */}
        <Card>
          <CardHeader>
            <CardTitle>プロフィール</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
                {profile?.avatar_url ? (
                  <Image
                    src={profile.avatar_url}
                    alt="プロフィール画像"
                    width={64}
                    height={64}
                    className="h-16 w-16 rounded-full object-cover"
                  />
                ) : (
                  <svg
                    className="h-8 w-8 text-green-600"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={1.5}
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z"
                    />
                  </svg>
                )}
              </div>
              <div className="flex-1 space-y-3">
                <Input
                  label="表示名"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
                <Input
                  label="電話番号"
                  type="tel"
                  placeholder="090-1234-5678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>
            {profileMessage && (
              <div
                className={`mt-3 rounded-lg p-2 text-xs ${
                  profileMessage.type === "success"
                    ? "bg-green-50 text-green-700"
                    : "bg-red-50 text-red-700"
                }`}
              >
                {profileMessage.text}
              </div>
            )}
            <Button
              className="mt-3 w-full"
              variant="outline"
              onClick={handleSaveProfile}
              disabled={isSavingProfile || !displayName.trim()}
            >
              {isSavingProfile ? "保存中..." : "保存"}
            </Button>
          </CardContent>
        </Card>

        {/* お子さまの情報 */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>お子さまの情報</CardTitle>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setShowAddChild(true);
                  setSelectedExistingPlayer(null);
                  if (myTeams.length === 1) {
                    const teamId = myTeams[0].team.id;
                    setAddChildForm((prev) => ({
                      ...prev,
                      teamId,
                    }));
                    fetchExistingPlayers(teamId);
                  }
                }}
              >
                + 追加
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {children.length === 0 ? (
              <p className="text-sm text-gray-500">
                お子さまの情報はまだ登録されていません
              </p>
            ) : (
              <div className="space-y-2">
                {children.map((child) => (
                  <div
                    key={child.user_child_id}
                    className="flex items-center justify-between rounded-lg bg-gray-50 p-3"
                  >
                    <div className="flex items-center gap-3">
                      <PlayerAvatar player={child.player} size="lg" showNumber />
                      <div>
                        <p className="text-sm font-medium text-gray-900">
                          {child.player.name}
                        </p>
                      <p className="text-xs text-gray-500">
                        {child.player.grade
                          ? `${child.player.grade}年生`
                          : ""}
                        {child.player.number != null
                          ? ` · 背番号 ${child.player.number}`
                          : ""}
                        {child.player.position
                          ? ` · ${child.player.position}`
                          : ""}
                        {child.player.throwing_hand || child.player.batting_hand
                          ? ` · ${child.player.throwing_hand || ""}${child.player.batting_hand || ""}`
                          : ""}
                      </p>
                      <p className="text-xs text-gray-400">{child.team_name}</p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleStartEditChild(child)}
                    >
                      編集
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {/* 子供追加フォーム */}
            {showAddChild && (
              <div className="mt-4 space-y-3 rounded-lg border border-gray-200 p-4">
                <h4 className="text-sm font-medium text-gray-900">
                  お子さまを追加
                </h4>
                {myTeams.length > 1 && (
                  <Select
                    id="add-child-team"
                    label="所属チーム"
                    options={myTeams.map((t) => ({
                      value: t.team.id,
                      label: t.team.name,
                    }))}
                    value={addChildForm.teamId}
                    onChange={(e) => {
                      setAddChildForm({ ...addChildForm, teamId: e.target.value });
                      setSelectedExistingPlayer(null);
                      if (e.target.value) {
                        fetchExistingPlayers(e.target.value);
                      }
                    }}
                    placeholder="チームを選択"
                  />
                )}

                {/* 既存選手選択 / 新規登録の切り替え */}
                {addChildForm.teamId && (
                  <>
                    {existingPlayers.length > 0 && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant={addChildMode === "select" ? "default" : "outline"}
                          className="flex-1"
                          onClick={() => setAddChildMode("select")}
                        >
                          既存選手を選択
                        </Button>
                        <Button
                          size="sm"
                          variant={addChildMode === "new" ? "default" : "outline"}
                          className="flex-1"
                          onClick={() => setAddChildMode("new")}
                        >
                          新しく登録
                        </Button>
                      </div>
                    )}

                    {addChildMode === "select" && existingPlayers.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-xs text-gray-500">
                          チームに登録済みの選手から選択してください
                        </p>
                        {existingPlayers.map((player) => {
                          const isSelected = selectedExistingPlayer === player.id;
                          const guardianInfo = player.user_children
                            ?.map(
                              (uc) =>
                                `${uc.users?.display_name || "不明"}（${uc.relationship || "不明"}）`
                            )
                            .join("、");
                          return (
                            <div
                              key={player.id}
                              className={`rounded-lg border p-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? "border-green-500 bg-green-50"
                                  : "border-gray-200"
                              }`}
                              onClick={() => setSelectedExistingPlayer(player.id)}
                            >
                              <div className="font-medium text-sm text-gray-900">
                                {player.name}
                                {player.number != null && (
                                  <span className="ml-1 text-gray-500">
                                    （背番号{player.number}
                                    {player.grade != null && `、${player.grade}年`}）
                                  </span>
                                )}
                              </div>
                              {guardianInfo && (
                                <div className="mt-0.5 text-xs text-gray-500">
                                  登録済み保護者: {guardianInfo}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <>
                        <Input
                          label="氏名"
                          placeholder="お子さまの名前"
                          value={addChildForm.name}
                          onChange={(e) =>
                            setAddChildForm({ ...addChildForm, name: e.target.value })
                          }
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <Input
                            label="背番号"
                            type="number"
                            placeholder="7"
                            value={addChildForm.number}
                            onChange={(e) =>
                              setAddChildForm({ ...addChildForm, number: e.target.value })
                            }
                          />
                          <Select
                            id="add-child-grade"
                            label="学年"
                            options={GRADES.map((g) => ({ value: g, label: `${g}年` }))}
                            value={addChildForm.grade}
                            onChange={(e) =>
                              setAddChildForm({ ...addChildForm, grade: e.target.value })
                            }
                            placeholder="選択"
                          />
                        </div>
                        <Select
                          id="add-child-position"
                          label="ポジション"
                          options={POSITION_OPTIONS}
                          value={addChildForm.position}
                          onChange={(e) =>
                            setAddChildForm({ ...addChildForm, position: e.target.value })
                          }
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <Select
                            id="add-child-throwing"
                            label="投"
                            options={THROWING_OPTIONS}
                            value={addChildForm.throwing_hand}
                            onChange={(e) =>
                              setAddChildForm({
                                ...addChildForm,
                                throwing_hand: e.target.value,
                              })
                            }
                          />
                          <Select
                            id="add-child-batting"
                            label="打"
                            options={BATTING_OPTIONS}
                            value={addChildForm.batting_hand}
                            onChange={(e) =>
                              setAddChildForm({
                                ...addChildForm,
                                batting_hand: e.target.value,
                              })
                            }
                          />
                        </div>
                        <div>
                          <Select
                            id="add-child-sex"
                            label="性別"
                            options={SEX_OPTIONS}
                            value={addChildForm.sex}
                            onChange={(e) =>
                              setAddChildForm({ ...addChildForm, sex: e.target.value })
                            }
                          />
                          <p className="mt-1 text-[11px] text-gray-500">
                            体力測定の得点（新体力テストの得点表）の換算に使います
                          </p>
                        </div>
                      </>
                    )}

                    <Select
                      id="add-child-relationship"
                      label="お子さまとの関係"
                      options={RELATIONSHIP_OPTIONS}
                      value={addChildForm.relationship}
                      onChange={(e) =>
                        setAddChildForm({
                          ...addChildForm,
                          relationship: e.target.value,
                        })
                      }
                    />
                  </>
                )}
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => setShowAddChild(false)}
                  >
                    キャンセル
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={handleAddChild}
                    disabled={
                      isAddingChild ||
                      !addChildForm.teamId ||
                      (addChildMode === "select" ? !selectedExistingPlayer : !addChildForm.name.trim())
                    }
                  >
                    {isAddingChild ? "追加中..." : "追加"}
                  </Button>
                </div>
              </div>
            )}

            {/* 子供編集フォーム */}
            {editingChild && (
              <div className="mt-4 space-y-3 rounded-lg border border-gray-200 p-4">
                <h4 className="text-sm font-medium text-gray-900">
                  {editingChild.player.name} を編集
                </h4>
                <div className="flex justify-center">
                  <PlayerPhotoUpload
                    player={editingChild.player}
                    size="lg"
                    onUpload={async (file) => {
                      const playerId = editingChild.player.id;
                      const photoUrl = await uploadPlayerPhoto(
                        file,
                        editingChild.team_id,
                        playerId
                      );
                      // 編集中の子供は編集開始時点のコピーのため、新しい写真を反映する
                      // （反映しないと編集を閉じるまで古い写真のまま・拡大表示もできない）
                      setEditingChild((prev) =>
                        prev && prev.player.id === playerId
                          ? {
                              ...prev,
                              player: { ...prev.player, card_photo_url: photoUrl },
                            }
                          : prev
                      );
                      if (userId) await fetchData(userId);
                    }}
                  />
                </div>
                <Input
                  label="氏名"
                  value={editChildForm.name}
                  onChange={(e) =>
                    setEditChildForm({ ...editChildForm, name: e.target.value })
                  }
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="背番号"
                    type="number"
                    value={editChildForm.number}
                    onChange={(e) =>
                      setEditChildForm({
                        ...editChildForm,
                        number: e.target.value,
                      })
                    }
                  />
                  <Select
                    id="edit-child-grade"
                    label="学年"
                    options={GRADES.map((g) => ({ value: g, label: `${g}年` }))}
                    value={editChildForm.grade}
                    onChange={(e) =>
                      setEditChildForm({
                        ...editChildForm,
                        grade: e.target.value,
                      })
                    }
                    placeholder="選択"
                  />
                </div>
                <Select
                  id="edit-child-position"
                  label="ポジション"
                  options={POSITION_OPTIONS}
                  value={editChildForm.position}
                  onChange={(e) =>
                    setEditChildForm({
                      ...editChildForm,
                      position: e.target.value,
                    })
                  }
                />
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    id="edit-child-throwing"
                    label="投"
                    options={THROWING_OPTIONS}
                    value={editChildForm.throwing_hand}
                    onChange={(e) =>
                      setEditChildForm({
                        ...editChildForm,
                        throwing_hand: e.target.value,
                      })
                    }
                  />
                  <Select
                    id="edit-child-batting"
                    label="打"
                    options={BATTING_OPTIONS}
                    value={editChildForm.batting_hand}
                    onChange={(e) =>
                      setEditChildForm({
                        ...editChildForm,
                        batting_hand: e.target.value,
                      })
                    }
                  />
                </div>
                <div>
                  <Select
                    id="edit-child-sex"
                    label="性別"
                    options={SEX_OPTIONS}
                    value={editChildForm.sex}
                    onChange={(e) =>
                      setEditChildForm({ ...editChildForm, sex: e.target.value })
                    }
                  />
                  <p className="mt-1 text-[11px] text-gray-500">
                    体力測定の得点（新体力テストの得点表）の換算に使います
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => setEditingChild(null)}
                  >
                    キャンセル
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={handleSaveChild}
                    disabled={isSavingChild || !editChildForm.name.trim()}
                  >
                    {isSavingChild ? "保存中..." : "保存"}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="contents lg:flex lg:flex-col lg:gap-4">
        {/* 所属チーム */}
        <Card>
          <CardHeader>
            <CardTitle>所属チーム</CardTitle>
          </CardHeader>
          <CardContent>
            {myTeams.length === 0 ? (
              <p className="text-sm text-gray-500">
                所属チームがありません
              </p>
            ) : (
              <div className="space-y-2">
                {myTeams.map((t) => (
                  <div
                    key={t.member_id}
                    className="flex items-center justify-between rounded-lg p-3 border border-green-200 bg-green-50"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-900">
                        {t.team.name}
                      </p>
                      <p className="text-xs text-gray-500">
                        {getRoleLabel(t.permission_group)}
                        {t.is_admin && " ⚙チーム管理者"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 通知設定 */}
        <Card>
          <CardHeader>
            <CardTitle>通知設定</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {notifyItems.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between"
                >
                  <span className="text-sm text-gray-700">{item.label}</span>
                  <button
                    role="switch"
                    aria-checked={item.value}
                    aria-label={item.label}
                    onClick={() => handleToggleNotification(item.key)}
                    disabled={isSavingNotification}
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      item.value ? "bg-green-600" : "bg-gray-300"
                    } ${isSavingNotification ? "opacity-50" : ""}`}
                  >
                    <span
                      className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                        item.value ? "translate-x-5" : ""
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* メニュー */}
        <Link href="/mypage/payments">
          <Card className="p-4 transition-colors hover:bg-gray-50">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-900">
                マイ支払い
              </span>
              <svg
                className="h-4 w-4 text-gray-400"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m8.25 4.5 7.5 7.5-7.5 7.5"
                />
              </svg>
            </div>
          </Card>
        </Link>

        {/* LINE連携 */}
        <Card>
          <CardHeader>
            <CardTitle>LINE連携</CardTitle>
          </CardHeader>
          <CardContent>
            {profile?.line_id ? (
              <div className="flex items-center gap-2 text-sm text-green-700">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                </svg>
                LINE連携済み
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-gray-500">
                  LINEと連携すると、LINEからもログインできるようになります
                </p>
                {linkMessage && (
                  <div
                    className={`rounded-lg p-2 text-xs ${
                      linkMessage.type === "success"
                        ? "bg-green-50 text-green-700"
                        : "bg-red-50 text-red-700"
                    }`}
                  >
                    {linkMessage.text}
                  </div>
                )}
                <Button
                  variant="line"
                  className="w-full"
                  onClick={handleLinkLine}
                  disabled={isLinking}
                >
                  {isLinking ? "連携中..." : "LINEと連携する"}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ログイン設定 */}
        <Card>
          <CardHeader>
            <CardTitle>ログイン設定</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* メールアドレス */}
              <div className="space-y-3">
                {hasRealEmail ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-gray-500">メールアドレス</p>
                      <p className="truncate text-sm text-gray-900">
                        {authEmail}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="lg"
                      onClick={() => {
                        setShowEmailForm(!showEmailForm);
                        setEmailFormError(null);
                        setCredentialsSuccess(null);
                      }}
                    >
                      変更
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-gray-500">
                      メールアドレスは未設定です。メールアドレスとパスワードを設定すると、LINEが使えない環境からもログインできるようになります
                    </p>
                    {!showEmailForm && (
                      <Button
                        variant="outline"
                        size="lg"
                        className="w-full"
                        onClick={() => {
                          setShowEmailForm(true);
                          setEmailFormError(null);
                          setCredentialsSuccess(null);
                        }}
                      >
                        メールアドレスを設定
                      </Button>
                    )}
                  </>
                )}

                {showEmailForm && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSaveEmail();
                    }}
                    className="space-y-3 rounded-lg border border-gray-200 p-4"
                  >
                    <Input
                      id="login-email"
                      label="メールアドレス"
                      type="email"
                      placeholder="example@email.com"
                      autoComplete="email"
                      value={emailForm.email}
                      onChange={(e) =>
                        setEmailForm({ ...emailForm, email: e.target.value })
                      }
                    />
                    <Input
                      id="login-email-confirm"
                      label="メールアドレス（確認）"
                      type="email"
                      placeholder="example@email.com"
                      autoComplete="email"
                      value={emailForm.confirm}
                      onChange={(e) =>
                        setEmailForm({ ...emailForm, confirm: e.target.value })
                      }
                    />
                    {ownPassword && (
                      <Input
                        id="login-email-current-password"
                        label="現在のパスワード"
                        type="password"
                        placeholder="確認のため入力"
                        autoComplete="current-password"
                        maxLength={72}
                        value={emailForm.currentPassword}
                        onChange={(e) =>
                          setEmailForm({
                            ...emailForm,
                            currentPassword: e.target.value,
                          })
                        }
                      />
                    )}
                    {emailFormError && (
                      <p role="alert" className="text-xs text-red-600">
                        {emailFormError}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        className="flex-1"
                        onClick={() => {
                          setShowEmailForm(false);
                          setEmailForm({ email: "", confirm: "", currentPassword: "" });
                          setEmailFormError(null);
                        }}
                        disabled={isSavingCredentials}
                      >
                        キャンセル
                      </Button>
                      <Button
                        type="submit"
                        size="lg"
                        className="flex-1"
                        disabled={isSavingCredentials}
                      >
                        {isSavingCredentials ? "保存中..." : "保存"}
                      </Button>
                    </div>
                  </form>
                )}
              </div>

              {/* パスワード */}
              <div className="space-y-3 border-t border-gray-100 pt-4">
                {!showPasswordForm && (
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    onClick={() => {
                      setShowPasswordForm(true);
                      setPasswordFormError(null);
                      setCredentialsSuccess(null);
                    }}
                  >
                    {passwordButtonLabel}
                  </Button>
                )}

                {showPasswordForm && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSavePassword();
                    }}
                    className="space-y-3 rounded-lg border border-gray-200 p-4"
                  >
                    {/* パスワードマネージャー連携用の非表示ユーザー名フィールド */}
                    <input
                      type="email"
                      name="username"
                      autoComplete="username"
                      value={hasRealEmail && authEmail ? authEmail : ""}
                      readOnly
                      tabIndex={-1}
                      aria-hidden="true"
                      className="hidden"
                    />
                    {ownPassword && (
                      <Input
                        id="login-password-current"
                        label="現在のパスワード"
                        type="password"
                        placeholder="確認のため入力"
                        autoComplete="current-password"
                        maxLength={72}
                        value={passwordForm.current}
                        onChange={(e) =>
                          setPasswordForm({
                            ...passwordForm,
                            current: e.target.value,
                          })
                        }
                      />
                    )}
                    <Input
                      id="login-password"
                      label="新しいパスワード"
                      type="password"
                      placeholder="8文字以上"
                      autoComplete="new-password"
                      maxLength={72}
                      value={passwordForm.password}
                      onChange={(e) =>
                        setPasswordForm({
                          ...passwordForm,
                          password: e.target.value,
                        })
                      }
                    />
                    <Input
                      id="login-password-confirm"
                      label="新しいパスワード（確認）"
                      type="password"
                      placeholder="もう一度入力"
                      autoComplete="new-password"
                      maxLength={72}
                      value={passwordForm.confirm}
                      onChange={(e) =>
                        setPasswordForm({
                          ...passwordForm,
                          confirm: e.target.value,
                        })
                      }
                    />
                    {passwordFormError && (
                      <p role="alert" className="text-xs text-red-600">
                        {passwordFormError}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        className="flex-1"
                        onClick={() => {
                          setShowPasswordForm(false);
                          setPasswordForm({ current: "", password: "", confirm: "" });
                          setPasswordFormError(null);
                        }}
                        disabled={isSavingCredentials}
                      >
                        キャンセル
                      </Button>
                      <Button
                        type="submit"
                        size="lg"
                        className="flex-1"
                        disabled={isSavingCredentials}
                      >
                        {isSavingCredentials ? "保存中..." : "保存"}
                      </Button>
                    </div>
                  </form>
                )}
              </div>

              {credentialsSuccess && (
                <div
                  role="status"
                  className="rounded-lg bg-green-50 p-2 text-xs text-green-700"
                >
                  {credentialsSuccess}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* チーム退会 */}
        {currentTeam && (
          <div className="pt-4">
            {!showLeaveConfirm ? (
              <Button
                variant="outline"
                className="w-full border-red-300 text-red-600 hover:bg-red-50"
                onClick={() => {
                  setShowLeaveConfirm(true);
                  setLeaveError(null);
                }}
              >
                チームを退会する
              </Button>
            ) : (
              <Card className="border-red-200 bg-red-50">
                <CardContent className="pt-4">
                  <p className="text-sm text-red-800 mb-4">
                    本当に「{currentTeam.name}」を退会しますか？この操作は取り消せません。
                  </p>
                  {leaveError && (
                    <div className="mb-3 rounded-lg bg-red-100 p-2 text-xs text-red-700">
                      {leaveError}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setShowLeaveConfirm(false);
                        setLeaveError(null);
                      }}
                      disabled={isLeaving}
                    >
                      キャンセル
                    </Button>
                    <Button
                      className="flex-1 bg-red-600 hover:bg-red-700 text-white"
                      onClick={handleLeaveTeam}
                      disabled={isLeaving}
                    >
                      {isLeaving ? "処理中..." : "退会する"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

      </div>
      </div>
    </div>
  );
}
