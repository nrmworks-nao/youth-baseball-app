"use client";

import { useCallback } from "react";
import type { PermissionGroup } from "@/types";
import {
  ACCOUNTING_MANAGER_GROUPS,
  canEditLedgerEntryRole,
  canManagePlayersRole,
  canManageMembersRole,
  canManagePlayerTasksRole,
  canPostRole,
} from "@/lib/utils/roles";

// チーム間連携管理権限のロールセット（canManageInterTeam と同期）
export const INTER_TEAM_PERMISSION_GROUPS: PermissionGroup[] = ["director", "president", "vice_president"];

/**
 * 権限チェック用フック
 * permission_group で役割判定、is_admin でチーム管理者判定を行う
 * チーム内の権限判定専用。サイト管理者（全チーム横断。ショップ管理など）の判定は useSiteAdmin を使う。
 * サイト管理者にも与える権限（現状は canManagePlayerTasks のみ）は、useSiteAdmin の結果を
 * isSiteAdminFlag に渡して判定する（チーム管理者の isAdminFlag とは別。混同しないこと）。
 */
export function usePermission(
  currentPermission: PermissionGroup | null,
  isAdminFlag: boolean = false,
  isSiteAdminFlag: boolean = false
) {
  // 指定された権限グループのいずれかに該当するかチェック
  // チーム管理者（is_admin）は全権限を持つ
  const hasPermission = useCallback(
    (allowedGroups: PermissionGroup[]): boolean => {
      if (!currentPermission) return false;
      if (isAdminFlag) return true;
      return allowedGroups.includes(currentPermission);
    },
    [currentPermission, isAdminFlag]
  );

  // チーム管理者（is_admin）かどうか
  const isAdmin = useCallback((): boolean => {
    return isAdminFlag;
  }, [isAdminFlag]);

  // メンバー管理権限（条件は roles.ts に集約。RLS の 20260830000002 と一致させる）
  const canManageMembers = useCallback((): boolean => {
    return canManageMembersRole(currentPermission, isAdminFlag);
  }, [currentPermission, isAdminFlag]);

  // イベント作成・編集・削除権限: 一般保護者（parent）以外の全ロール + チーム管理者（is_admin）
  // （RLS の events_insert / update / delete・event_attachments・event-attachments バケット
  //   （20260912000003）と一致させる）
  const canCreateEvents = useCallback((): boolean => {
    return hasPermission([
      "director",
      "president",
      "vice_president",
      "captain",
      "coach",
      "treasurer",
      "publicity",
    ]);
  }, [hasPermission]);

  // 投稿権限（条件は roles.ts に集約。RLS の posts_insert と一致させる。全ロール許可）
  const canPostAnnouncements = useCallback((): boolean => {
    return canPostRole(currentPermission, isAdminFlag);
  }, [currentPermission, isAdminFlag]);

  // スコアブック管理権限
  const canManageScorebook = useCallback((): boolean => {
    return hasPermission(["director", "coach"]);
  }, [hasPermission]);

  // 試合登録権限（試合一覧の「+ 試合登録」・/games/create）: 在籍中のチームメンバー全員（役割を問わない）
  // currentMembership は在籍中（is_active = true）のメンバーシップのみなので、役割があれば在籍中とみなせる。
  // RLS の games_insert（director / coach / is_admin）と、在籍中メンバー用の games_insert_member・
  // game_lineups_insert_member（20261006000002。自分が登録した試合のみ）と一致させる。
  // 試合の編集・削除・ライブ入力は canManageScorebook / 各画面の canEditGame（director / coach）のまま。
  const canCreateGame = useCallback((): boolean => {
    return !!currentPermission || isAdminFlag;
  }, [currentPermission, isAdminFlag]);

  // 全成績閲覧権限
  const canViewAllStats = useCallback((): boolean => {
    return hasPermission(["director", "coach"]);
  }, [hasPermission]);

  // 測定入力権限
  const canInputMeasurements = useCallback((): boolean => {
    return hasPermission(["director", "coach"]);
  }, [hasPermission]);

  // アルバム管理権限
  const canManageAlbums = useCallback((): boolean => {
    return hasPermission(["director", "president", "captain", "coach", "publicity"]);
  }, [hasPermission]);

  // チーム間管理権限
  const canManageInterTeam = useCallback((): boolean => {
    return hasPermission(INTER_TEAM_PERMISSION_GROUPS);
  }, [hasPermission]);

  // 会費管理権限（会費設定・請求の作成・編集・キャンセル）
  // ロールは roles.ts の ACCOUNTING_MANAGER_GROUPS に集約（RLS の 20260923000006 と一致させる）
  const canManageFees = useCallback((): boolean => {
    return hasPermission(ACCOUNTING_MANAGER_GROUPS);
  }, [hasPermission]);

  // 入金記録権限（ロールは canManageFees と同じ ACCOUNTING_MANAGER_GROUPS）
  const canRecordPayments = useCallback((): boolean => {
    return hasPermission(ACCOUNTING_MANAGER_GROUPS);
  }, [hasPermission]);

  // 収支台帳閲覧権限
  // ロールは roles.ts の ACCOUNTING_MANAGER_GROUPS（仕様書 2.2「収支台帳の閲覧」、
  // RLS の ledger_entries_select_admin_treasurer〔20260923000006〕と一致させる）
  const canViewLedger = useCallback((): boolean => {
    return hasPermission(ACCOUNTING_MANAGER_GROUPS);
  }, [hasPermission]);

  // 収支台帳の登録済みの収支の修正・削除権限（会計と個別付与のチーム管理者だけ。監督・会長・副会長は不可）
  // 条件は roles.ts に集約。RLS の ledger_entries_update / ledger_entries_delete /
  // ledger_entry_items_delete（20261219000002）と一致させる
  const canEditLedgerEntries = useCallback((): boolean => {
    return canEditLedgerEntryRole(currentPermission, isAdminFlag);
  }, [currentPermission, isAdminFlag]);

  // 表彰作成権限
  const canCreateAwards = useCallback((): boolean => {
    return hasPermission(["director", "coach"]);
  }, [hasPermission]);

  // チームチャレンジ作成権限
  const canCreateTeamChallenge = useCallback((): boolean => {
    return hasPermission(["director"]);
  }, [hasPermission]);

  // チームチャレンジ修正・削除権限（DB RLS と整合）
  const canManageTeamChallenge = useCallback((): boolean => {
    return hasPermission([
      "director",
      "coach",
      "captain",
      "vice_president",
      "president",
    ]);
  }, [hasPermission]);

  // 設定管理権限（is_adminのみ）
  const canManageSettings = useCallback((): boolean => {
    return isAdminFlag;
  }, [isAdminFlag]);

  // メンバーページ管理権限（条件は roles.ts に集約。RLS の 20260830000002 と一致させる）
  const canManageMembersPage = useCallback((): boolean => {
    return canManageMembersRole(currentPermission, isAdminFlag);
  }, [currentPermission, isAdminFlag]);

  // 選手（子供）の登録・編集・退団権限（条件は roles.ts に集約）
  const canManagePlayers = useCallback((): boolean => {
    return canManagePlayersRole(currentPermission, isAdminFlag);
  }, [currentPermission, isAdminFlag]);

  // 選手の課題の登録・コメント・クリア権限（在籍中の監督・コーチ・サイト管理者。is_admin だけでは不可）
  // 編集・削除は加えて登録者本人であること。条件は roles.ts に集約（RLS の 20261004000002 と一致させる）
  const canManagePlayerTasks = useCallback((): boolean => {
    return canManagePlayerTasksRole(currentPermission, isSiteAdminFlag);
  }, [currentPermission, isSiteAdminFlag]);

  // 権限レベルの取得（数値が小さいほど強い権限）
  const getPermissionLevel = useCallback((): number => {
    if (!currentPermission) return 8;
    if (isAdminFlag) return 0;
    const hierarchy: PermissionGroup[] = [
      "director",
      "president",
      "vice_president",
      "captain",
      "coach",
      "treasurer",
      "publicity",
      "parent",
    ];
    const index = hierarchy.indexOf(currentPermission);
    return index === -1 ? 8 : index + 1;
  }, [currentPermission, isAdminFlag]);

  // --- 後方互換（既存コードで使用中） ---

  // 投稿権限（canPostAnnouncements のエイリアス）
  const canPost = canPostAnnouncements;

  // イベント作成権限（canCreateEvents のエイリアス）
  const canCreateEvent = canCreateEvents;

  // 会計管理権限
  const canManageAccounting = useCallback((): boolean => {
    return canViewLedger() || canManageFees();
  }, [canViewLedger, canManageFees]);

  // 入金記録権限（canRecordPayments のエイリアス）
  const canRecordPayment = canRecordPayments;

  // アルバム管理権限（canManageAlbums のエイリアス）
  const canManagePhotos = canManageAlbums;

  // 写真アップロード権限
  const canUploadPhotos = useCallback((): boolean => {
    return hasPermission([
      "director",
      "publicity",
      "parent",
    ]);
  }, [hasPermission]);

  // 他人の写真削除権限（DB アルバム写真 DELETE RLS と整合: director/publicity/is_admin）
  const canDeleteAnyPhoto = useCallback((): boolean => {
    return hasPermission(["director", "publicity"]);
  }, [hasPermission]);

  // おすすめピン留め権限
  const canPinProduct = useCallback((): boolean => {
    return hasPermission(["director", "coach"]);
  }, [hasPermission]);

  // チーム間メッセージ送受信権限
  const canSendInterTeamMessage = useCallback((): boolean => {
    return canManageInterTeam();
  }, [canManageInterTeam]);

  // 練習試合申込権限
  const canRequestMatch = useCallback((): boolean => {
    return canManageInterTeam();
  }, [canManageInterTeam]);

  return {
    currentPermission,
    isAdminFlag,
    hasPermission,
    isAdmin,
    // 新しい権限チェック
    canManageMembers,
    canCreateEvents,
    canPostAnnouncements,
    canManageScorebook,
    canCreateGame,
    canViewAllStats,
    canInputMeasurements,
    canManageAlbums,
    canManageInterTeam,
    canManageFees,
    canRecordPayments,
    canViewLedger,
    canEditLedgerEntries,
    canCreateAwards,
    canCreateTeamChallenge,
    canManageTeamChallenge,
    canManageSettings,
    canManageMembersPage,
    canManagePlayers,
    canManagePlayerTasks,
    // 後方互換
    canPost,
    canCreateEvent,
    getPermissionLevel,
    canManageAccounting,
    canRecordPayment,
    canManagePhotos,
    canUploadPhotos,
    canPinProduct,
    canSendInterTeamMessage,
    canRequestMatch,
    canDeleteAnyPhoto,
  };
}
