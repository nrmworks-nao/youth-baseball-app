"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { supabase } from "@/lib/supabase/client";
import { getAuthUser } from "@/lib/supabase/my-data";
import { refreshCurrentTeam } from "@/lib/supabase/current-team";
import {
  updateTeam,
  generateInviteCode,
  updateRequireApproval,
  updateTeamRankingConfig,
} from "@/lib/supabase/queries/teams";
import { METRIC_CONFIG, RANKING_METRIC_KEYS } from "@/lib/utils/ranking-metrics";
import { usePermission } from "@/hooks/usePermission";
import { ImageCropper } from "@/components/ui/image-cropper";
import { applyTeamColor } from "@/components/team-theme";
import {
  TEAM_COLOR_PRESETS,
  getContrastTextColor,
  isLowContrastOnWhite,
  isValidTeamColor,
  normalizeTeamColor,
} from "@/lib/utils/team-color";
import { cn } from "@/lib/utils/cn";
import { INVITE_EXPIRY_DAYS } from "@/lib/utils/invite-code";
import type { Team, TeamMember, RankingMetric } from "@/types";

function getAppUrl() {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  if (typeof window !== "undefined") return window.location.origin;
  return "";
}

async function uploadTeamImage(
  teamId: string,
  file: File,
  type: "logo" | "banner"
): Promise<string> {
  const ext = file.name.split(".").pop();
  const path = `${teamId}/${type}.${ext}`;

  // 既存ファイルがあれば削除（upsertで上書き）
  await supabase.storage.from("team-assets").remove([path]);

  const { error } = await supabase.storage
    .from("team-assets")
    .upload(path, file, { upsert: true });

  if (error) throw error;

  const {
    data: { publicUrl: storedPublicUrl },
  } = supabase.storage.from("team-assets").getPublicUrl(path);
  // 同じパスに上書きするため、差し替えのたびに URL が変わるよう登録時刻（?t=）を付ける
  // （画像最適化のキャッシュ〔next.config の minimumCacheTTL = 1 日〕に古いロゴ・バナーが残らないように）
  const publicUrl = `${storedPublicUrl}?t=${Date.now()}`;

  // teams テーブルを更新
  const column = type === "logo" ? "logo_url" : "banner_url";
  const { error: updateError } = await supabase
    .from("teams")
    .update({ [column]: publicUrl })
    .eq("id", teamId);
  if (updateError) throw updateError;
  // 共有している所属チーム（ヘッダーのロゴ・バナー）を取り直す
  refreshCurrentTeam();

  return publicUrl;
}

export default function SettingsPage() {
  const [team, setTeam] = useState<Team | null>(null);
  const [member, setMember] = useState<TeamMember | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [teamName, setTeamName] = useState("");
  const [region, setRegion] = useState("");
  const [league, setLeague] = useState("");
  const [requireApproval, setRequireApproval] = useState(false);
  // チームカラー（常に #rrggbb に正規化された値を保持する）
  const [teamColor, setTeamColor] = useState(normalizeTeamColor(null));
  const [isSavingColor, setIsSavingColor] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  // クロップ待ちの選択ファイル（null = クロッパー非表示）
  const [cropTarget, setCropTarget] = useState<{
    file: File;
    type: "logo" | "banner";
  } | null>(null);
  const [publicSettings, setPublicSettings] = useState({
    public_page_enabled: false,
    show_player_names: false,
    show_player_stats: false,
  });
  const [hiddenMetrics, setHiddenMetrics] = useState<RankingMetric[]>([]);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const { canManageSettings, canManageMembersPage, hasPermission } = usePermission(member?.permission_group ?? null, member?.is_admin ?? false);

  useEffect(() => {
    async function loadData() {
      try {
        const user = await getAuthUser();
        if (!user) {
          setError("ログインが必要です");
          setIsLoading(false);
          return;
        }

        // ユーザーの所属チームを取得
        const { data: members } = await supabase
          .from("team_members")
          .select("*, teams(*)")
          .eq("user_id", user.id)
          .eq("is_active", true)
          .limit(1)
          .single();

        if (!members || !members.teams) {
          setError("チームに所属していません");
          setIsLoading(false);
          return;
        }

        const teamData = members.teams as Team;
        const memberData = members as TeamMember;

        setTeam(teamData);
        setMember(memberData);
        setTeamName(teamData.name);
        setRegion(teamData.region || "");
        setLeague(teamData.league || "");
        setRequireApproval(teamData.require_approval);
        setTeamColor(normalizeTeamColor(teamData.team_color));
        setPublicSettings({
          public_page_enabled: teamData.public_page_enabled ?? false,
          show_player_names: teamData.show_player_names ?? false,
          show_player_stats: teamData.show_player_stats ?? false,
        });
        setHiddenMetrics(teamData.ranking_config?.hidden_metrics ?? []);
        setIsLoading(false);
      } catch {
        setError("データの取得に失敗しました");
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const handleSaveTeamInfo = async () => {
    if (!team) return;
    setIsSaving(true);
    setSaveMessage(null);
    try {
      await updateTeam(team.id, { name: teamName, region, league });
      setSaveMessage("保存しました");
      setTimeout(() => setSaveMessage(null), 2000);
    } catch {
      setSaveMessage("保存に失敗しました");
      setTimeout(() => setSaveMessage(null), 2000);
    }
    setIsSaving(false);
  };

  /** チームカラーを保存する（DB の CHECK 制約と同じ形式を保存前に検証） */
  const handleSaveTeamColor = async () => {
    if (!team) return;
    if (!isValidTeamColor(teamColor)) {
      setSaveMessage(
        "保存に失敗しました（カラーコードは #16a34a のような6桁で指定してください）"
      );
      setTimeout(() => setSaveMessage(null), 3000);
      return;
    }
    setIsSavingColor(true);
    setSaveMessage(null);
    try {
      await updateTeam(team.id, { team_color: teamColor });
      setTeam((prev) => (prev ? { ...prev, team_color: teamColor } : prev));
      // リロードなしで画面全体のアクセント色へ即時反映する
      applyTeamColor(teamColor);
      setSaveMessage("保存しました");
    } catch {
      setSaveMessage("保存に失敗しました");
    }
    setTimeout(() => setSaveMessage(null), 2000);
    setIsSavingColor(false);
  };

  const handleToggleApproval = async () => {
    if (!team) return;
    const newVal = !requireApproval;
    setRequireApproval(newVal);
    try {
      await updateRequireApproval(team.id, newVal);
    } catch {
      setRequireApproval(!newVal);
      setSaveMessage("保存に失敗しました");
      setTimeout(() => setSaveMessage(null), 2000);
    }
  };

  const handleTogglePublicPage = async () => {
    if (!team) return;
    const newValue = !publicSettings.public_page_enabled;
    setPublicSettings((prev) => ({ ...prev, public_page_enabled: newValue })); // 楽観的更新
    try {
      const { data, error } = await supabase
        .from("teams")
        .update({ public_page_enabled: newValue })
        .eq("id", team.id)
        .select("id");
      // supabase-js はエラーを throw しないため、エラー・更新0件（権限なし）を失敗として扱う
      if (error || !data || data.length === 0) throw new Error("update failed");
      refreshCurrentTeam();
    } catch {
      setPublicSettings((prev) => ({ ...prev, public_page_enabled: !newValue })); // ロールバック
      setSaveMessage("保存に失敗しました");
      setTimeout(() => setSaveMessage(null), 2000);
    }
  };

  const handleToggleSetting = async (
    key: "show_player_names" | "show_player_stats"
  ) => {
    if (!team) return;
    const newValue = !publicSettings[key];
    setPublicSettings((prev) => ({ ...prev, [key]: newValue })); // 楽観的更新
    try {
      const { data, error } = await supabase
        .from("teams")
        .update({ [key]: newValue })
        .eq("id", team.id)
        .select("id");
      // supabase-js はエラーを throw しないため、エラー・更新0件（権限なし）を失敗として扱う
      if (error || !data || data.length === 0) throw new Error("update failed");
      refreshCurrentTeam();
    } catch {
      setPublicSettings((prev) => ({ ...prev, [key]: !newValue })); // ロールバック
      setSaveMessage("保存に失敗しました");
      setTimeout(() => setSaveMessage(null), 2000);
    }
  };

  // ランキング指標の表示/非表示を切り替え（F-RANK-002、楽観的更新）
  const handleToggleRankingMetric = async (key: RankingMetric) => {
    if (!team) return;
    const newHidden = hiddenMetrics.includes(key)
      ? hiddenMetrics.filter((m) => m !== key)
      : [...hiddenMetrics, key];
    const prevHidden = hiddenMetrics;
    setHiddenMetrics(newHidden);
    try {
      await updateTeamRankingConfig(team.id, { hidden_metrics: newHidden });
    } catch {
      setHiddenMetrics(prevHidden); // ロールバック
      setSaveMessage("保存に失敗しました");
      setTimeout(() => setSaveMessage(null), 2000);
    }
  };

  const handleGenerateInviteCode = async () => {
    if (!team) return;
    setIsGenerating(true);
    try {
      const { code, expiresAt } = await generateInviteCode(team.id);
      setTeam({
        ...team,
        invite_code: code,
        invite_expires_at: expiresAt,
      });
    } catch {
      setSaveMessage("招待コードの生成に失敗しました");
      setTimeout(() => setSaveMessage(null), 2000);
    }
    setIsGenerating(false);
  };

  const handleCopyLink = async () => {
    if (!team?.invite_code) return;
    const url = `${getAppUrl()}/invite/${team.invite_code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // フォールバック
    }
  };

  /** クロップ確定後に実際のアップロードを行う */
  const doUploadTeamImage = async (file: File, type: "logo" | "banner") => {
    if (!team) return;
    const setUploading = type === "logo" ? setIsUploadingLogo : setIsUploadingBanner;
    setUploading(true);
    try {
      const publicUrl = await uploadTeamImage(team.id, file, type);
      setTeam((prev) =>
        prev
          ? type === "logo"
            ? { ...prev, logo_url: publicUrl }
            : { ...prev, banner_url: publicUrl }
          : prev
      );
    } catch {
      setSaveMessage(
        type === "logo"
          ? "ロゴのアップロードに失敗しました"
          : "バナーのアップロードに失敗しました"
      );
      setTimeout(() => setSaveMessage(null), 2000);
    }
    setUploading(false);
  };

  /** ファイル選択 → クロッピング画面を挟んでからアップロードする */
  const handleImageSelect = (
    e: React.ChangeEvent<HTMLInputElement>,
    type: "logo" | "banner"
  ) => {
    const file = e.target.files?.[0];
    const inputRef = type === "logo" ? logoInputRef : bannerInputRef;
    // 同じファイルを選び直せるよう先にリセット
    if (inputRef.current) inputRef.current.value = "";
    if (!file || !team) return;

    // accept="image/*" で選択肢を広げている分、対応形式はコード側で担保する。
    // HEIC/HEIF はブラウザの <img> で描画できずクロップ（= 再エンコードによる
    // EXIF 除去）を通せないため不許可とする。許可すると位置情報を含む生ファイルが
    // そのまま public な team-assets バケットに載ってしまう。
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setSaveMessage(
        "画像のアップロードに失敗しました: JPEG / PNG / WebP形式の画像を選択してください"
      );
      setTimeout(() => setSaveMessage(null), 3000);
      return;
    }

    // 許可形式はすべてクロッパー経由（= 再エンコード）でアップロードする
    setCropTarget({ file, type });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) =>
    handleImageSelect(e, "logo");

  const handleBannerUpload = (e: React.ChangeEvent<HTMLInputElement>) =>
    handleImageSelect(e, "banner");

  const isExpired =
    team?.invite_expires_at != null && new Date(team.invite_expires_at) < new Date();
  const inviteUrl = team?.invite_code
    ? `${getAppUrl()}/invite/${team.invite_code}`
    : null;
  const publicPageUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/public/teams/${team?.id ?? ""}`
      : "";

  const teamInitial = team?.name?.charAt(0) || "T";

  const canManage = canManageSettings();
  // 選択中カラーの上に載せる文字色（プレビュー・チェックマーク用）
  const teamColorForeground = getContrastTextColor(teamColor);
  // 白背景に置いたときの可読性が低い色（リンク文字などが読みづらくなる）
  const hasLowContrastOnWhite = isLowContrastOnWhite(teamColor);

  if (isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;
  if (!canManageSettings() && !canManageMembersPage()) return <ErrorDisplay message="権限がありません" />;

  return (
    <div className="flex flex-col min-w-0">
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">チーム設定</h2>
      </div>

      <div className="space-y-4 p-3 sm:p-4 max-w-2xl w-full mx-auto">
        {/* 保存メッセージ（成功・失敗を問わずトップに表示） */}
        {saveMessage && (
          <p
            className={`text-center text-sm ${
              saveMessage.includes("失敗") ? "text-red-600" : "text-green-600"
            }`}
          >
            {saveMessage}
          </p>
        )}

        {/* バナー画像 */}
        <Card className="overflow-hidden">
          <div className="relative h-[120px]">
            {team?.banner_url ? (
              <Image
                src={team.banner_url}
                alt="チームバナー"
                fill
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-r from-green-600 to-green-400" />
            )}
            {canManage && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                <button
                  onClick={() => bannerInputRef.current?.click()}
                  disabled={isUploadingBanner}
                  className="rounded-lg bg-white/90 px-4 py-2 text-sm font-medium text-gray-700 shadow hover:bg-white transition-colors disabled:opacity-50"
                >
                  {isUploadingBanner ? "アップロード中..." : "バナーを変更"}
                </button>
                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleBannerUpload}
                />
              </div>
            )}
          </div>
        </Card>

        {/* チーム情報編集 */}
        <Card>
          <CardHeader>
            <CardTitle>チーム情報</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {/* チームロゴ */}
              <div className="flex items-center gap-4">
                <div className="relative">
                  {team?.logo_url ? (
                    <Image
                      src={team.logo_url}
                      alt="チームロゴ"
                      width={80}
                      height={80}
                      className="w-20 h-20 rounded-full object-cover border-2 border-gray-200"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-full bg-green-500 flex items-center justify-center text-white font-bold text-2xl">
                      {teamInitial}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-gray-700">チームロゴ</p>
                  {canManage && (
                    <>
                      <button
                        onClick={() => logoInputRef.current?.click()}
                        disabled={isUploadingLogo}
                        className="text-sm text-primary hover:underline disabled:opacity-50"
                      >
                        {isUploadingLogo ? "アップロード中..." : "変更"}
                      </button>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleLogoUpload}
                      />
                    </>
                  )}
                </div>
              </div>

              <Input
                label="チーム名"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                disabled={!canManage}
              />
              <Input
                label="地域"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                disabled={!canManage}
              />
              <Input
                label="所属リーグ"
                value={league}
                onChange={(e) => setLeague(e.target.value)}
                disabled={!canManage}
              />
              {canManage && (
                <Button
                  className="w-full min-h-[44px]"
                  onClick={handleSaveTeamInfo}
                  disabled={isSaving}
                >
                  {isSaving ? "保存中..." : "保存"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* チームカラー
            UI ガードは director / is_admin。
            RLS（teams_update_admin / teams_update_admin_vp）上は vice_president も
            更新可能だが、チーム全体の見た目を変える設定のため UI はより厳しく絞る */}
        {hasPermission(["director"]) && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">チームカラー</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-gray-500">
                ボタンやヘッダーなど、アプリ全体のアクセント色に反映されます
              </p>

              {/* プリセットカラー */}
              <div className="flex flex-wrap gap-2">
                {TEAM_COLOR_PRESETS.map((preset) => {
                  const isSelected = teamColor === preset.value.toLowerCase();
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setTeamColor(normalizeTeamColor(preset.value))}
                      aria-pressed={isSelected}
                      aria-label={preset.label}
                      title={`${preset.label}（${preset.value}）`}
                      style={{ backgroundColor: preset.value }}
                      className={cn(
                        "flex h-11 w-11 items-center justify-center rounded-full border-2 transition-shadow",
                        isSelected
                          ? "border-gray-900 shadow-md"
                          : "border-gray-200 hover:shadow"
                      )}
                    >
                      {isSelected && (
                        <svg
                          aria-hidden="true"
                          className="h-5 w-5"
                          fill="none"
                          viewBox="0 0 24 24"
                          strokeWidth={3}
                          stroke="currentColor"
                          style={{ color: getContrastTextColor(preset.value) }}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="m4.5 12.75 6 6 9-13.5"
                          />
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* カスタムカラー */}
              <div className="flex flex-wrap items-center gap-3">
                <label
                  htmlFor="team-color-picker"
                  className="text-sm font-medium text-gray-700"
                >
                  カスタムカラー
                </label>
                <input
                  id="team-color-picker"
                  type="color"
                  value={teamColor}
                  onChange={(e) => setTeamColor(normalizeTeamColor(e.target.value))}
                  className="h-11 w-14 cursor-pointer rounded-lg border border-gray-300 bg-white p-1"
                />
                <span className="font-mono text-sm uppercase text-gray-700">
                  {teamColor}
                </span>
              </div>

              {/* プレビュー */}
              <div className="rounded-lg border border-gray-200 p-3">
                <p className="mb-2 text-xs font-medium text-gray-700">プレビュー</p>
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-sm font-medium"
                    style={{
                      backgroundColor: teamColor,
                      color: teamColorForeground,
                    }}
                  >
                    ボタン
                  </span>
                  <span
                    className="text-sm font-medium underline"
                    style={{ color: teamColor }}
                  >
                    リンク
                  </span>
                </div>
              </div>

              {hasLowContrastOnWhite && (
                <p
                  role="alert"
                  className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900"
                >
                  <span aria-hidden="true">⚠ </span>
                  この色は白い背景に置くと文字が読みにくくなります。もう少し濃い色をおすすめします
                </p>
              )}

              <Button
                className="w-full min-h-[44px]"
                onClick={handleSaveTeamColor}
                disabled={isSavingColor}
              >
                {isSavingColor ? "保存中..." : "チームカラーを保存"}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* 参加承認 */}
        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle>参加設定</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-700">
                    参加承認を必要にする
                  </p>
                  <p className="text-xs text-gray-400">
                    ONにすると、招待リンクからの参加に管理者の承認が必要になります
                  </p>
                </div>
                <button
                  onClick={handleToggleApproval}
                  className={`relative shrink-0 h-7 w-12 rounded-full transition-colors ${
                    requireApproval ? "bg-green-600" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white transition-transform ${
                      requireApproval ? "translate-x-5" : ""
                    }`}
                  />
                </button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 招待リンク */}
        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle>招待リンク</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {inviteUrl && !isExpired ? (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg bg-gray-50 p-3">
                      <code className="flex-1 min-w-0 break-all text-sm text-gray-700">
                        {inviteUrl}
                      </code>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0 min-h-[44px] sm:min-h-0 w-full sm:w-auto"
                        onClick={handleCopyLink}
                      >
                        {copied ? "コピー済み" : "コピー"}
                      </Button>
                    </div>
                    <p className="text-xs text-gray-500">
                      有効期限:{" "}
                      {team?.invite_expires_at
                        ? new Date(team.invite_expires_at).toLocaleDateString(
                            "ja-JP"
                          )
                        : "なし"}
                    </p>
                    {!team?.invite_expires_at && (
                      <p className="text-xs text-amber-600">
                        このリンクには有効期限がありません。「リンクを再生成」を押すと、
                        {INVITE_EXPIRY_DAYS}日間有効な新しいリンクに切り替わります
                        （古いリンクは使えなくなります）
                      </p>
                    )}
                    <div className="flex items-center justify-center rounded-lg border border-gray-200 p-4 sm:p-6">
                      <QRCodeSVG value={inviteUrl} size={160} className="max-w-full h-auto" />
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg bg-gray-50 p-4 text-center">
                    {isExpired ? (
                      <p className="text-sm text-red-500">
                        招待リンクの有効期限が切れています
                      </p>
                    ) : (
                      <p className="text-sm text-gray-500">
                        招待リンクが未生成です
                      </p>
                    )}
                  </div>
                )}
                <Button
                  variant="outline"
                  className="w-full min-h-[44px]"
                  onClick={handleGenerateInviteCode}
                  disabled={isGenerating}
                >
                  {isGenerating
                    ? "生成中..."
                    : isExpired || !inviteUrl
                      ? "新しいリンクを生成"
                      : "リンクを再生成"}
                </Button>
                <p className="text-xs text-gray-400">
                  生成したリンクは{INVITE_EXPIRY_DAYS}日間有効です。期限が切れたら新しいリンクを生成してください
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 公開ページ設定 */}
        {canManage && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">公開ページ設定</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* 公開ページ有効/無効 */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-900">公開ページ</p>
                  <p className="text-xs text-gray-500">チームの試合結果を外部公開します</p>
                </div>
                <button
                  role="switch"
                  aria-checked={publicSettings.public_page_enabled}
                  onClick={handleTogglePublicPage}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    publicSettings.public_page_enabled ? "bg-green-500" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      publicSettings.public_page_enabled ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {publicSettings.public_page_enabled && (
                <>
                  {/* 公開URL */}
                  <div>
                    <p className="mb-1 text-xs font-medium text-gray-700">公開URL</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-700 border border-gray-200 break-all">
                        {publicPageUrl}
                      </code>
                      <button
                        onClick={() => navigator.clipboard.writeText(publicPageUrl)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border border-gray-200 text-xs text-gray-600 hover:bg-gray-50"
                      >
                        コピー
                      </button>
                    </div>
                  </div>

                  {/* 選手名表示 */}
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-900">選手名を表示</p>
                      <p className="text-xs text-gray-500">公開ページに選手名を表示します</p>
                    </div>
                    <button
                      role="switch"
                      aria-checked={publicSettings.show_player_names}
                      onClick={() => handleToggleSetting("show_player_names")}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        publicSettings.show_player_names ? "bg-green-500" : "bg-gray-300"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          publicSettings.show_player_names ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>

                  {/* 個人成績表示 */}
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-900">個人成績を表示</p>
                      <p className="text-xs text-gray-500">打率・防御率などの個人成績を公開します</p>
                    </div>
                    <button
                      role="switch"
                      aria-checked={publicSettings.show_player_stats}
                      onClick={() => handleToggleSetting("show_player_stats")}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        publicSettings.show_player_stats ? "bg-green-500" : "bg-gray-300"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          publicSettings.show_player_stats ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* ランキング表示設定（F-RANK-002: director / is_admin のみ） */}
        {hasPermission(["director"]) && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">ランキング表示設定</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-gray-500">
                チェックを外した指標はランキングページに表示されません（子供のモチベーションに配慮した設定です）
              </p>
              <div className="space-y-2">
                {RANKING_METRIC_KEYS.map((key) => (
                  <label
                    key={key}
                    className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-gray-100 px-3 py-2 hover:bg-gray-50"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded"
                      checked={!hiddenMetrics.includes(key)}
                      onChange={() => handleToggleRankingMetric(key)}
                    />
                    <span className="text-sm font-medium text-gray-900">
                      {METRIC_CONFIG[key].label}
                    </span>
                    {hiddenMetrics.includes(key) && (
                      <span className="ml-auto rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-500">
                        非表示
                      </span>
                    )}
                  </label>
                ))}
              </div>
              {hiddenMetrics.length === RANKING_METRIC_KEYS.length && (
                <p
                  role="alert"
                  className="rounded-lg bg-yellow-50 p-2 text-xs text-yellow-800"
                >
                  すべての指標が非表示です。ランキングページには何も表示されなくなります
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {/* メニューリンク */}
        <div className="space-y-2">
          {canManage && (
            <Link href="/settings/members">
              <Card className="p-4 transition-colors hover:bg-gray-50">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-900">
                    メンバー管理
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
          )}
          <Link href="/settings/line">
            <Card className="p-4 transition-colors hover:bg-gray-50">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-900">
                  LINE連携設定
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
        </div>
      </div>

      {/* アップロード前のクロッピング（ロゴ: 1:1 / バナー: 3:1） */}
      {cropTarget && (
        <ImageCropper
          imageFile={cropTarget.file}
          aspectRatio={cropTarget.type === "logo" ? 1 : 3}
          onCrop={(file) => {
            const type = cropTarget.type;
            setCropTarget(null);
            void doUploadTeamImage(file, type);
          }}
          onCancel={() => setCropTarget(null)}
        />
      )}
    </div>
  );
}
