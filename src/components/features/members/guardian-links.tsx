"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  linkPlayerGuardian,
  unlinkPlayerGuardian,
  updateGuardianRelationship,
  type PlayerWithGuardians,
  type PlayerGuardian,
} from "@/lib/supabase/queries/players";
import { RELATIONSHIP_OPTIONS, RELATIONSHIP_VALUES } from "@/lib/utils/player-options";
import type { TeamMember } from "@/types";

/** 成功・失敗メッセージの通知ハンドラ。呼び出し側で再読込を待ちたい場合は Promise を返せる */
export type MessageHandler = (message: string) => void | Promise<void>;

/**
 * 選手の紐づけ状態（3値）
 *
 * - active: 在籍中の選手
 * - pending: 承認待ちの参加申請で新規作成された選手（players.is_active = false だが
 *   「退団済み」ではない）。/api/teams/join は承認制チーム（require_approval）で
 *   team_members と players の両方を is_active = false のまま作成するが、
 *   user_children は即時に作る。そのため players.is_active = false は
 *   「退団済み」と「承認待ちの新規選手」の2つの意味を持つ
 * - retired: 退団済みの選手（is_active = false かつ承認待ちの申請に紐づかない）
 */
export type PlayerLinkState = "active" | "pending" | "retired";

/**
 * 選手の紐づけ状態を導出する。
 *
 * 選手に紐づく保護者の誰か1人でも承認待ちメンバー（pendingUserIds）であれば、
 * その選手はまだ承認待ちの申請の一部とみなす（複数の保護者が同じ選手を共有していても
 * 同様。保護者間の子供情報共有により、承認待ちの申請者以外の在籍中の保護者が
 * 同じ選手に紐づいているケースもあるため、is_active だけでは判定できない）。
 */
export function getPlayerLinkState(
  player: PlayerWithGuardians,
  pendingUserIds: ReadonlySet<string>
): PlayerLinkState {
  if (player.is_active) return "active";
  if (player.user_children.some((uc) => pendingUserIds.has(uc.user_id))) return "pending";
  return "retired";
}

/**
 * 保護者（team_members）の紐づけ状態（3値）
 *
 * - active: 在籍中のメンバー
 * - pending: 承認待ちの参加申請中（team_members.is_active = false かつ left_at IS NULL）
 * - left: 退会済み（team_members.is_active = false かつ left_at 設定済み）
 */
export type GuardianLinkState = "active" | "pending" | "left";

/** 続柄セレクトの選択肢。語彙外の値（旧データ等）は disabled にして再送信できないようにする */
type RelationshipOption = { value: string; label: string; disabled?: boolean };

/**
 * 続柄の選択肢を組み立てる
 *
 * 表示中の値が RELATIONSHIP_OPTIONS に無い非空値（旧データ等）の場合、その値を
 * 選択肢に動的に追加し、セレクトが空欄表示にならないようにする。動的に追加した
 * 選択肢は disabled にする（表示はするが、選び直して再送信することはできない。
 * API 側も RELATIONSHIP_VALUES 外の値は 400 で拒否するため、選べても保存できず
 * 混乱を招くのを防ぐ）。
 */
function buildRelationshipOptions(currentValue: string): RelationshipOption[] {
  if (currentValue && !RELATIONSHIP_VALUES.includes(currentValue)) {
    return [
      ...RELATIONSHIP_OPTIONS,
      { value: currentValue, label: currentValue, disabled: true },
    ];
  }
  return RELATIONSHIP_OPTIONS;
}

/** 解除確認メッセージ組み立てで使う、承認待ちを除いた絞り込み状態 */
type UnlinkGuardianState = "active" | "left";
type UnlinkPlayerState = "active" | "retired";

/** 紐づけ解除の確認メッセージ（本文・影響の箇条書き・注記に分けて返す） */
type UnlinkConfirmMessage = { lead: string; effects: string[]; notes: string[] };

/**
 * 紐づけ解除の確認メッセージを組み立てる
 *
 * guardianState（保護者が在籍中か退会済みか）と playerState（選手が在籍中か退団済みか）
 * で本文を分岐する。「チームメンバーとしての閲覧は引き続き可能」という文言は、保護者が
 * 既に退会している行や選手が退団済みの行ではそもそも成立しない（偽の安心情報になる）
 * ため、それぞれ別の文面にする。承認待ち（pending）の行は解除操作自体を提供しないため、
 * ここでは扱わない（呼び出し側は unlinkable な行でのみこの関数を呼ぶ）。
 */
function buildUnlinkConfirmMessage(params: {
  targetName: string;
  guardianState: UnlinkGuardianState;
  playerState: UnlinkPlayerState;
  isLastGuardian: boolean;
}): UnlinkConfirmMessage {
  const { targetName, guardianState, playerState, isLastGuardian } = params;
  const effects: string[] = [];
  const notes: string[] = [];
  let lead: string;

  if (guardianState === "left") {
    lead = `「${targetName}」との紐づけを解除します。この保護者は既にチームを退会しているため、解除後はこの選手のデータにアクセスする経路がなくなります。選手データは削除されません。`;
  } else {
    lead = `「${targetName}」との紐づけを解除すると、この保護者はマイページでこの選手を自分の子として扱えなくなり、次のことができなくなります。`;
    effects.push("選手情報（氏名・背番号など）の編集");
    effects.push("顔写真の差し替え");
    effects.push("出欠登録");
    notes.push(
      playerState === "active"
        ? "チームメンバーとしての選手一覧・成績・写真の閲覧は引き続き可能です。選手データは削除されません。"
        : "チームメンバーとしての閲覧権限は変わりません。選手データは削除されません。"
    );
  }
  if (isLastGuardian) {
    notes.push("この選手に紐づく保護者がいなくなります。");
  }
  if (playerState === "retired") {
    notes.push("退団済みの選手のため、解除後に再度紐づけることはできません。");
  }
  return { lead, effects, notes };
}

type InlineStatus = { kind: "success" | "error"; text: string };

/**
 * セクション内インライン状態表示（成功は3秒で自動消去、エラーは次の操作まで残す）
 *
 * ページ最上部のバナーとは別に、フォーム操作の直後・視界内でフィードバックを
 * 返すためのもの。長い一覧の下の方で操作した場合でもバナーまでスクロールせずに
 * 結果がわかるようにする。
 */
function useInlineStatus() {
  const [inlineStatus, setInlineStatus] = useState<InlineStatus | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const notify = (kind: InlineStatus["kind"], text: string) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setInlineStatus({ kind, text });
    if (kind === "success") {
      timerRef.current = setTimeout(() => {
        setInlineStatus(null);
        timerRef.current = null;
      }, 3000);
    }
  };

  return { inlineStatus, notify };
}

/**
 * インライン状態表示の共通描画
 *
 * 通知（スクリーンリーダーへの読み上げ）はページ最上部のバナー（role="status"/"alert"）
 * が担うため、ここでは role を付けない（二重通知の防止。視覚専用の補助表示）。
 * 視覚専用として定義したものを支援技術に二重露出させないよう aria-hidden にする。
 * レイアウトシフト防止のため、status の有無に関わらず器は常時描画する。
 */
function InlineStatusMessage({ status }: { status: InlineStatus | null }) {
  return (
    <p
      aria-hidden="true"
      className={`mb-1 min-h-4 text-xs ${
        status?.kind === "error" ? "text-red-700" : "text-green-700"
      }`}
    >
      {status && (status.kind === "error" ? "⚠ " : "✓ ")}
      {status?.text}
    </p>
  );
}

/** target へフォーカスし、disabled 等で移らなかった場合は fallback へ退避する */
function focusWithFallback(
  target: HTMLElement | null | undefined,
  fallback: HTMLElement | null | undefined
) {
  target?.focus();
  if (document.activeElement !== target) fallback?.focus();
}

/**
 * 「確認」状態への遷移でフォーカスを確定ボタンへ、「戻る」で直前のトリガーボタンへ
 * 戻す共通フック（対象が単一の場合。1画面に確認対象が1つしかない追加フォーム用）
 *
 * トリガーボタンが disabled になっている、または既にアンマウントされている場合は
 * `.focus()` が no-op になりフォーカスが body に落ちるため、fallbackRef を渡すと
 * そちらへ退避する（focusWithFallback は document.activeElement で成否を判定する）。
 */
function useConfirmFocus(
  confirming: boolean,
  fallbackRef?: RefObject<HTMLElement | null>
) {
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasConfirmingRef = useRef(false);

  useEffect(() => {
    if (confirming) {
      confirmButtonRef.current?.focus();
    } else if (wasConfirmingRef.current) {
      focusWithFallback(triggerButtonRef.current, fallbackRef?.current);
    }
    wasConfirmingRef.current = confirming;
  }, [confirming, fallbackRef]);

  return { confirmButtonRef, triggerButtonRef };
}

/**
 * 一覧行ごとの「確認」状態遷移でフォーカスを確定ボタンへ、「戻る」で該当行の
 * トリガーボタンへ戻す共通フック（一覧の解除確認のように対象が複数ある場合）
 *
 * fallbackRef を渡すと、該当行のトリガーボタンが見つからない（解除成功で行自体が
 * 消えた）場合や、見つかっても disabled 等でフォーカスが移らなかった場合にそちらへ
 * 退避する（focusWithFallback は document.activeElement で成否を判定する）。
 */
function useRowConfirmFocus(
  confirmingKey: string | null,
  fallbackRef?: RefObject<HTMLElement | null>
) {
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (confirmingKey) {
      confirmButtonRef.current?.focus();
    } else if (prevKeyRef.current) {
      const trigger = triggerButtonsRef.current.get(prevKeyRef.current) ?? null;
      focusWithFallback(trigger, fallbackRef?.current);
    }
    prevKeyRef.current = confirmingKey;
  }, [confirmingKey, fallbackRef]);

  return { confirmButtonRef, triggerButtonsRef };
}

/** 続柄の表示・編集方法（セレクト or 素テキスト）を切り替える判別可能ユニオン */
type LinkRowRelationshipProps =
  | {
      relationshipMode: "select";
      selectId: string;
      options: RelationshipOption[];
      value: string;
      onChange: (value: string) => void;
      saving: boolean;
    }
  | {
      relationshipMode: "readonly";
      text: string | null;
    };

type LinkRowProps = {
  /** 行内で使う id の共通接頭辞（続柄セレクトの id と解除確認文の id を同じ接頭辞で揃える） */
  idBase: string;
  /** 行の左側に表示するラベル（名前や選手名+バッジ）。幅・flex はここで指定する */
  label: ReactNode;
  /** 解除確認文（可視テキスト）組み立て用の対象名（プレーンテキスト） */
  targetName: string;
  /**
   * aria-label 組み立て用の対象名。退団済みサブセクションのように同じ保護者/選手が
   * 複数行にまたがって同名の aria-label を持ちうる場合に、対象を一意に識別できる
   * 文言（例: `田中太郎（選手: 山田次郎）`）を targetName とは別に渡す。
   */
  ariaName: string;
  isLastGuardianForPlayer: boolean;
  /** 保護者・選手のいずれも承認待ちでなければ true（解除操作を提供する） */
  unlinkable: boolean;
  /** 行の保護者の状態（承認待ちの Badge 表示・解除確認文言の分岐に使う） */
  guardianState: GuardianLinkState;
  /** 行の選手の状態（承認待ちの Badge 表示・解除確認文言の分岐に使う） */
  playerState: PlayerLinkState;
  disabled: boolean;
  confirming: boolean;
  unlinkBusy: boolean;
  onUnlinkTrigger: () => void;
  onUnlinkConfirm: () => void;
  onUnlinkCancel: () => void;
  confirmButtonRef: RefObject<HTMLButtonElement | null>;
  registerTriggerRef: (el: HTMLButtonElement | null) => void;
} & LinkRowRelationshipProps;

/**
 * 紐づけ一覧の1行（続柄セレクト or 素テキスト＋解除の2段階確認、または承認待ちの案内）
 * を表示する共有サブコンポーネント
 */
function LinkRow(props: LinkRowProps) {
  const {
    idBase,
    label,
    targetName,
    ariaName,
    isLastGuardianForPlayer,
    unlinkable,
    guardianState,
    playerState,
    disabled,
    confirming,
    unlinkBusy,
    onUnlinkTrigger,
    onUnlinkConfirm,
    onUnlinkCancel,
    confirmButtonRef,
    registerTriggerRef,
  } = props;
  const descId = `${idBase}-unlink-desc`;

  let confirmMessage: UnlinkConfirmMessage | null = null;
  if (confirming && unlinkable && guardianState !== "pending" && playerState !== "pending") {
    confirmMessage = buildUnlinkConfirmMessage({
      targetName,
      guardianState,
      playerState,
      isLastGuardian: isLastGuardianForPlayer,
    });
  }

  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2">
      {/* 640px 以上でも label(flex-1) が潰れないよう、解除確認ブロックはこの行に
          含めず下段（2段目）に分離する */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {label}
        {props.relationshipMode === "readonly" ? (
          <div className="text-sm sm:w-28 sm:shrink-0">
            {props.text ? (
              <span className="text-gray-600 break-words">続柄: {props.text}</span>
            ) : (
              <span className="text-gray-500">続柄: 未設定</span>
            )}
          </div>
        ) : (
          <div className="sm:w-28 sm:shrink-0">
            <Select
              id={props.selectId}
              label="続柄"
              aria-label={`${ariaName} の続柄`}
              aria-busy={props.saving}
              value={props.value}
              disabled={disabled}
              onChange={(e) => props.onChange(e.target.value)}
            >
              <option value="">未設定</option>
              {props.options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))}
            </Select>
            {/* レイアウトシフト防止のため、保存中表示の有無に関わらず高さを確保する */}
            <div className="h-4 text-xs text-gray-500" aria-live="polite">
              {props.saving && "保存中..."}
            </div>
          </div>
        )}
        {unlinkable ? (
          !confirming && (
            <Button
              ref={registerTriggerRef}
              size="sm"
              variant="outline"
              className="min-h-[44px] sm:min-h-0"
              disabled={disabled}
              aria-label={`${ariaName} の紐づけを解除`}
              onClick={onUnlinkTrigger}
            >
              解除
            </Button>
          )
        ) : (
          <Badge variant="default" className="self-start sm:self-auto">
            承認待ち
          </Badge>
        )}
      </div>
      {!unlinkable && (
        <p className="mt-1 text-xs text-gray-500">
          承認待ちの申請です。紐づけの扱いは上部の「承認待ち」から承認または拒否してください。
        </p>
      )}
      {confirmMessage && (
        <div className="mt-2 flex flex-col gap-2">
          <div id={descId} className="rounded bg-red-50 p-2 text-sm text-red-700 break-words">
            <p>{confirmMessage.lead}</p>
            {confirmMessage.effects.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {confirmMessage.effects.map((effect) => (
                  <li key={effect}>{effect}</li>
                ))}
              </ul>
            )}
            {confirmMessage.notes.map((note) => (
              <p key={note} className="mt-1">
                {note}
              </p>
            ))}
          </div>
          <div className="flex gap-1">
            <Button
              ref={confirmButtonRef}
              size="sm"
              variant="destructive"
              className="min-h-[44px] sm:min-h-0"
              disabled={disabled}
              aria-busy={unlinkBusy}
              aria-describedby={descId}
              aria-label={
                unlinkBusy ? `${ariaName} の解除を処理中` : `${ariaName} の解除を確定`
              }
              onClick={onUnlinkConfirm}
            >
              {unlinkBusy ? "処理中" : "解除を確定"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-[44px] sm:min-h-0"
              disabled={disabled}
              aria-label={`${ariaName} の解除をやめて戻る`}
              onClick={onUnlinkCancel}
            >
              戻る
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

type AddLinkFormProps = {
  idBase: string;
  /** 対象選択セレクトの可視ラベル（"保護者" | "選手"） */
  selectLabel: string;
  addButtonLabel: string;
  emptyCandidatesMessage: string;
  candidates: { id: string; label: string; name: string }[];
  relationshipOptions: RelationshipOption[];
  disabled: boolean;
  busy: boolean;
  buildConfirmMessage: (candidateName: string, relationship: string) => string;
  /** 追加確定処理。成功したら true を返す（false ならフォームを閉じず確認状態のまま残す） */
  onConfirm: (candidateId: string, relationship: string) => Promise<boolean>;
  /**
   * フォームを閉じた際にトリガーボタン（+ …を紐づける）へフォーカスを戻せなかった
   * （最後の候補を紐づけて disabled になった等）場合の退避先
   */
  fallbackRef?: RefObject<HTMLElement | null>;
};

/**
 * 紐づけ追加フォーム（選択 → 確認 → 確定の3段階）
 *
 * 追加は子供データの編集・写真差し替え権限の付与であり、解除より重い操作のため、
 * 選択直後に即 POST せず、対象と権限範囲を明示した確認ステップを挟む。
 * candidates は呼び出し側で承認待ち・退団済みを除外した在籍中の対象のみを渡す。
 */
function AddLinkForm({
  idBase,
  selectLabel,
  addButtonLabel,
  emptyCandidatesMessage,
  candidates,
  relationshipOptions,
  disabled,
  busy,
  buildConfirmMessage,
  onConfirm,
  fallbackRef,
}: AddLinkFormProps) {
  const [showForm, setShowForm] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [relationship, setRelationship] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { confirmButtonRef, triggerButtonRef } = useConfirmFocus(confirming, fallbackRef);

  const targetSelectRef = useRef<HTMLSelectElement | null>(null);
  const addToggleButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  const selectedCandidate = candidates.find((c) => c.id === targetId);
  const descId = `${idBase}-confirm-desc`;

  const resetForm = () => {
    setShowForm(false);
    setTargetId("");
    setRelationship("");
    setConfirming(false);
  };

  // フォームを開いたら対象セレクトへ、閉じた（キャンセル・追加成功）ときは
  // 「+ …を紐づける」トリガーボタンへフォーカスを戻す。最後の候補を紐づけて
  // ボタンが disabled になった場合は fallbackRef（セクション見出し）へ退避する。
  useEffect(() => {
    if (showForm) {
      targetSelectRef.current?.focus();
    } else if (wasOpenRef.current) {
      focusWithFallback(addToggleButtonRef.current, fallbackRef?.current);
    }
    wasOpenRef.current = showForm;
  }, [showForm, fallbackRef]);

  // 選択中の対象が候補一覧から消えた場合（他の操作で紐づけ済みになった等）は
  // 選択と確認状態を解除し、存在しない対象のまま操作できないようにする
  useEffect(() => {
    if (targetId && !candidates.some((c) => c.id === targetId)) {
      setTargetId("");
      setConfirming(false);
    }
  }, [targetId, candidates]);

  const handleConfirm = async () => {
    if (!targetId) return;
    try {
      if (await onConfirm(targetId, relationship)) resetForm();
    } catch {
      // onConfirm 側で通知済み。確認状態に留まり再試行できるようにする
    }
  };

  if (!showForm) {
    return (
      <div className="mt-2 flex flex-col items-start gap-1">
        {candidates.length === 0 && (
          <p className="text-sm text-gray-500">{emptyCandidatesMessage}</p>
        )}
        <Button
          ref={addToggleButtonRef}
          size="sm"
          variant="outline"
          className="min-h-[44px] sm:min-h-0"
          disabled={disabled || candidates.length === 0}
          onClick={() => setShowForm(true)}
        >
          {addButtonLabel}
        </Button>
      </div>
    );
  }

  if (confirming && selectedCandidate) {
    return (
      <div className="mt-2 flex flex-col gap-2">
        <p id={descId} className="rounded bg-amber-50 p-2 text-sm text-amber-900 break-words">
          {buildConfirmMessage(selectedCandidate.name, relationship)}
        </p>
        <div className="flex gap-1">
          <Button
            ref={confirmButtonRef}
            size="sm"
            className="min-h-[44px] sm:min-h-0"
            disabled={disabled}
            aria-busy={busy}
            aria-describedby={descId}
            onClick={() => void handleConfirm()}
          >
            {busy ? "処理中" : "紐づけを確定"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-[44px] sm:min-h-0"
            disabled={disabled}
            onClick={() => setConfirming(false)}
          >
            戻る
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-gray-200 p-2">
      {/* 1行目: 対象セレクトを単独で幅いっぱいに配置（候補名が長くても潰れないように） */}
      <div className="min-w-0">
        <Select
          ref={targetSelectRef}
          id={`${idBase}-target`}
          label={selectLabel}
          value={targetId}
          disabled={disabled || candidates.length === 0}
          onChange={(e) => setTargetId(e.target.value)}
        >
          <option value="">未選択</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
      </div>
      {/* 2行目: 続柄セレクトと追加・キャンセルボタン */}
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1 sm:w-28 sm:flex-none">
          <Select
            id={`${idBase}-relationship`}
            label="続柄"
            value={relationship}
            disabled={disabled}
            onChange={(e) => setRelationship(e.target.value)}
          >
            <option value="">未設定</option>
            {relationshipOptions.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            ref={triggerButtonRef}
            size="sm"
            className="min-h-[44px] sm:min-h-0"
            disabled={disabled || !targetId}
            onClick={() => setConfirming(true)}
          >
            追加
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-[44px] sm:min-h-0"
            disabled={disabled}
            onClick={resetForm}
          >
            キャンセル
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * 選手→保護者の紐づけ管理（メンバー管理画面の選手編集フォーム内で使用）
 *
 * 一覧・続柄変更・解除・追加を即時に API 呼び出しで反映する。
 * フォーム自体は閉じず、成功時は呼び出し側の onChanged で
 * メッセージ表示と再読込を行ってもらう。
 *
 * readOnly を指定すると、続柄はセレクトではなく素テキスト表示になり、追加フォームは
 * 表示されず、操作は「解除」のみになる。退団済み選手に残る紐づけ（写真差し替え等の
 * アクセス権）を、選手編集フォームの外（一覧カードの専用サブセクション）から
 * 解除専用で表示する用途向け。
 *
 * pendingUserIds に含まれる保護者、または選手自体が承認待ち（getPlayerLinkState が
 * "pending" を返す）の行は、readOnly の指定に関わらず解除操作を提供しない
 * （承認・拒否は上部の「承認待ち」セクションで行う）。
 */
export function PlayerGuardianLinks({
  teamId,
  player,
  members,
  pendingUserIds,
  disabled,
  readOnly,
  heading,
  onChanged,
  onError,
  onBusyChange,
}: {
  teamId: string;
  player: PlayerWithGuardians;
  members: TeamMember[];
  /** 承認待ちメンバーの user_id 集合。行の承認待ち判定・追加候補の除外に使う */
  pendingUserIds: ReadonlySet<string>;
  disabled?: boolean;
  readOnly?: boolean;
  /**
   * セクション見出しのテキスト（既定値: "保護者"）。退団済みサブセクションのように
   * 同じ見出しを持つ複数インスタンスが並ぶ場合に、選手ごとに区別できるようにする。
   */
  heading?: string;
  onChanged: MessageHandler;
  onError: MessageHandler;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingRelationship, setPendingRelationship] = useState<Record<string, string>>({});
  const [confirmUnlinkKey, setConfirmUnlinkKey] = useState<string | null>(null);
  // 解除成功で行が消えた場合のフォーカス移動先（このセクションの見出し）
  const sectionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const { confirmButtonRef: unlinkConfirmButtonRef, triggerButtonsRef: unlinkTriggerButtonsRef } =
    useRowConfirmFocus(confirmUnlinkKey, sectionHeadingRef);
  const { inlineStatus, notify } = useInlineStatus();

  useEffect(() => {
    onBusyChange?.(busyKey !== null);
  }, [busyKey, onBusyChange]);

  const isReadOnly = !!readOnly;
  const busy = busyKey !== null;
  const isDisabled = !!disabled || busy;
  const playerState = getPlayerLinkState(player, pendingUserIds);

  const linkedUserIds = useMemo(
    () => new Set(player.user_children.map((g) => g.user_id)),
    [player.user_children]
  );
  // 承認待ちの保護者は追加候補から除外する（承認・拒否は上部の「承認待ち」で行う）
  const candidates = useMemo(
    () =>
      members
        .filter((m) => !linkedUserIds.has(m.user_id) && !pendingUserIds.has(m.user_id))
        .map((m) => ({
          id: m.user_id,
          label: m.users?.display_name || "不明",
          name: m.users?.display_name || "不明",
        })),
    [members, linkedUserIds, pendingUserIds]
  );

  const handleRelationshipChange = async (guardianUserId: string, relationship: string) => {
    const prev = pendingRelationship[guardianUserId];
    setPendingRelationship((p) => ({ ...p, [guardianUserId]: relationship }));
    setBusyKey(`rel-${guardianUserId}`);
    try {
      await updateGuardianRelationship({
        teamId,
        playerId: player.id,
        guardianUserId,
        relationship: relationship || null,
      });
      notify("success", "続柄を変更しました");
      await onChanged("続柄を変更しました");
      setPendingRelationship((p) => {
        const next = { ...p };
        delete next[guardianUserId];
        return next;
      });
    } catch (err) {
      setPendingRelationship((p) => {
        const next = { ...p };
        if (prev === undefined) delete next[guardianUserId];
        else next[guardianUserId] = prev;
        return next;
      });
      const message = err instanceof Error ? err.message : "続柄の変更に失敗しました";
      notify("error", message);
      await onError(message);
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlink = async (guardianUserId: string) => {
    setBusyKey(`unlink-${guardianUserId}`);
    try {
      await unlinkPlayerGuardian({ teamId, playerId: player.id, guardianUserId });
      setConfirmUnlinkKey(null);
      notify("success", "紐づけを解除しました");
      await onChanged("紐づけを解除しました");
    } catch (err) {
      const message = err instanceof Error ? err.message : "紐づけ解除に失敗しました";
      notify("error", message);
      await onError(message);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddConfirm = async (
    guardianUserId: string,
    relationship: string
  ): Promise<boolean> => {
    setBusyKey("add");
    try {
      await linkPlayerGuardian({
        teamId,
        playerId: player.id,
        guardianUserId,
        relationship: relationship || null,
      });
      notify("success", "保護者を紐づけました");
      await onChanged("保護者を紐づけました");
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "保護者の紐づけに失敗しました";
      notify("error", message);
      await onError(message);
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div>
      <h4
        ref={sectionHeadingRef}
        tabIndex={-1}
        className="mb-1 rounded text-xs font-medium text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
      >
        {heading ?? "保護者"}
      </h4>
      <InlineStatusMessage status={inlineStatus} />
      {player.user_children.length === 0 ? (
        <p className="text-sm text-gray-500">紐づけられている保護者はいません</p>
      ) : (
        <div className="space-y-2">
          {player.user_children.map((g: PlayerGuardian) => {
            const name = g.users?.display_name || "不明";
            const displayValue = pendingRelationship[g.user_id] ?? g.relationship ?? "";
            const idBase = `guardian-links-${player.id}-g-${g.user_id}`;
            const guardianState: GuardianLinkState = members.some((m) => m.user_id === g.user_id)
              ? "active"
              : pendingUserIds.has(g.user_id)
              ? "pending"
              : "left";
            const unlinkable = guardianState !== "pending" && playerState !== "pending";
            const useReadonlyText = isReadOnly || !unlinkable;
            const commonProps = {
              idBase,
              label: (
                <span className="min-w-0 flex-1 break-words text-sm text-gray-700">
                  {name}
                </span>
              ),
              targetName: name,
              // aria-label 用: 退団済みサブセクションでは同じ保護者名が複数の選手カードに
              // またがって現れるため、選手名を含めて一意にする
              ariaName: `${name}（選手: ${player.name}）`,
              isLastGuardianForPlayer: player.user_children.length === 1,
              unlinkable,
              guardianState,
              playerState,
              disabled: isDisabled,
              confirming: confirmUnlinkKey === g.user_id,
              unlinkBusy: busyKey === `unlink-${g.user_id}`,
              onUnlinkTrigger: () => setConfirmUnlinkKey(g.user_id),
              onUnlinkConfirm: () => void handleUnlink(g.user_id),
              onUnlinkCancel: () => setConfirmUnlinkKey(null),
              confirmButtonRef: unlinkConfirmButtonRef,
              registerTriggerRef: (el: HTMLButtonElement | null) => {
                if (el) unlinkTriggerButtonsRef.current.set(g.user_id, el);
                else unlinkTriggerButtonsRef.current.delete(g.user_id);
              },
            };
            return useReadonlyText ? (
              <LinkRow
                key={g.id}
                {...commonProps}
                relationshipMode="readonly"
                text={displayValue || null}
              />
            ) : (
              <LinkRow
                key={g.id}
                {...commonProps}
                relationshipMode="select"
                selectId={`${idBase}-rel`}
                options={buildRelationshipOptions(displayValue)}
                value={displayValue}
                onChange={(value) => void handleRelationshipChange(g.user_id, value)}
                saving={busyKey === `rel-${g.user_id}`}
              />
            );
          })}
        </div>
      )}

      {!isReadOnly && (
        <AddLinkForm
          idBase={`guardian-links-${player.id}-add`}
          selectLabel="保護者"
          addButtonLabel="+ 保護者を紐づける"
          emptyCandidatesMessage="追加できる保護者がいません"
          candidates={candidates}
          relationshipOptions={RELATIONSHIP_OPTIONS}
          disabled={isDisabled}
          busy={busyKey === "add"}
          fallbackRef={sectionHeadingRef}
          buildConfirmMessage={(candidateName, relationship) =>
            `${candidateName}さんを ${player.name} の保護者（${
              relationship || "続柄未設定"
            }）として登録します。マイページに自分の子として表示され、選手情報（氏名・背番号など）の編集・顔写真の差し替え・出欠登録ができるようになります。`
          }
          onConfirm={handleAddConfirm}
        />
      )}
    </div>
  );
}

/**
 * 保護者→選手の紐づけ管理（メンバー管理画面のメンバー編集フォーム内で使用）
 *
 * 一覧・続柄変更・解除・追加を即時に API 呼び出しで反映する。
 * フォーム自体は閉じず、成功時は呼び出し側の onChanged で
 * メッセージ表示と再読込を行ってもらう。
 *
 * players は在籍・退団を問わず全件を受け取る。既存の紐づけ一覧は退団済み選手も
 * 含めて表示し（退団後も残る紐づけ＝アクセス権を隠さないため）「退団済み」バッジと
 * 素テキストの続柄で表示する。追加候補は在籍中の選手のみに絞る。
 *
 * このフォームは在籍メンバー一覧（アクティブな members）からのみ描画されるため、
 * 保護者（member）自身の状態は通常 "active" になる。ただし選手側は、保護者間の
 * 子供情報共有により、承認待ちの申請で新規作成された選手が自動的に紐づく場合が
 * あるため、pendingUserIds を使って行ごとに判定する。
 */
export function MemberChildLinks({
  teamId,
  member,
  players,
  pendingUserIds,
  disabled,
  onChanged,
  onError,
  onBusyChange,
}: {
  teamId: string;
  member: TeamMember;
  players: PlayerWithGuardians[];
  /** 承認待ちメンバーの user_id 集合。行の承認待ち判定・追加候補の除外に使う */
  pendingUserIds: ReadonlySet<string>;
  disabled?: boolean;
  onChanged: MessageHandler;
  onError: MessageHandler;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingRelationship, setPendingRelationship] = useState<Record<string, string>>({});
  const [confirmUnlinkKey, setConfirmUnlinkKey] = useState<string | null>(null);
  // 解除成功で行が消えた場合のフォーカス移動先（このセクションの見出し）
  const sectionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const { confirmButtonRef: unlinkConfirmButtonRef, triggerButtonsRef: unlinkTriggerButtonsRef } =
    useRowConfirmFocus(confirmUnlinkKey, sectionHeadingRef);
  const { inlineStatus, notify } = useInlineStatus();

  useEffect(() => {
    onBusyChange?.(busyKey !== null);
  }, [busyKey, onBusyChange]);

  const busy = busyKey !== null;
  const isDisabled = !!disabled || busy;
  // このフォームは在籍メンバー一覧からのみ描画されるため通常は "active" になる。
  // ハードコードせず member.is_active / left_at から導出する
  const guardianState: GuardianLinkState = member.is_active
    ? "active"
    : member.left_at
      ? "left"
      : "pending";

  const linkedPlayers = useMemo(
    () =>
      players
        .map((p) => {
          const link = p.user_children.find((uc) => uc.user_id === member.user_id);
          return link ? { player: p, link } : null;
        })
        .filter(
          (v): v is { player: PlayerWithGuardians; link: PlayerGuardian } => v !== null
        ),
    [players, member.user_id]
  );

  const linkedPlayerIds = useMemo(
    () => new Set(linkedPlayers.map((v) => v.player.id)),
    [linkedPlayers]
  );
  // 追加候補は在籍中の選手のみ（承認待ち・退団済みは対象外。POST API 側でも二重に守る）
  const candidates = useMemo(
    () =>
      players
        .filter(
          (p) => getPlayerLinkState(p, pendingUserIds) === "active" && !linkedPlayerIds.has(p.id)
        )
        .map((p) => {
          const parts = [
            p.number != null ? `#${p.number}` : null,
            p.grade != null ? `${p.grade}年生` : null,
          ].filter((v): v is string => !!v);
          return {
            id: p.id,
            label: parts.length > 0 ? `${p.name}（${parts.join("・")}）` : p.name,
            name: p.name,
          };
        }),
    [players, pendingUserIds, linkedPlayerIds]
  );

  const memberName = member.users?.display_name || "不明";

  const handleRelationshipChange = async (playerId: string, relationship: string) => {
    const prev = pendingRelationship[playerId];
    setPendingRelationship((p) => ({ ...p, [playerId]: relationship }));
    setBusyKey(`rel-${playerId}`);
    try {
      await updateGuardianRelationship({
        teamId,
        playerId,
        guardianUserId: member.user_id,
        relationship: relationship || null,
      });
      notify("success", "続柄を変更しました");
      await onChanged("続柄を変更しました");
      setPendingRelationship((p) => {
        const next = { ...p };
        delete next[playerId];
        return next;
      });
    } catch (err) {
      setPendingRelationship((p) => {
        const next = { ...p };
        if (prev === undefined) delete next[playerId];
        else next[playerId] = prev;
        return next;
      });
      const message = err instanceof Error ? err.message : "続柄の変更に失敗しました";
      notify("error", message);
      await onError(message);
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlink = async (playerId: string) => {
    setBusyKey(`unlink-${playerId}`);
    try {
      await unlinkPlayerGuardian({ teamId, playerId, guardianUserId: member.user_id });
      setConfirmUnlinkKey(null);
      notify("success", "紐づけを解除しました");
      await onChanged("紐づけを解除しました");
    } catch (err) {
      const message = err instanceof Error ? err.message : "紐づけ解除に失敗しました";
      notify("error", message);
      await onError(message);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddConfirm = async (playerId: string, relationship: string): Promise<boolean> => {
    setBusyKey("add");
    try {
      await linkPlayerGuardian({
        teamId,
        playerId,
        guardianUserId: member.user_id,
        relationship: relationship || null,
      });
      notify("success", "選手を紐づけました");
      await onChanged("選手を紐づけました");
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "選手の紐づけに失敗しました";
      notify("error", message);
      await onError(message);
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div>
      <h4
        ref={sectionHeadingRef}
        tabIndex={-1}
        className="mb-1 rounded text-xs font-medium text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
      >
        紐づけ選手
      </h4>
      <InlineStatusMessage status={inlineStatus} />
      {linkedPlayers.length === 0 ? (
        <p className="text-sm text-gray-500">紐づけられている選手はいません</p>
      ) : (
        <div className="space-y-2">
          {linkedPlayers.map(({ player, link }) => {
            const displayValue = pendingRelationship[player.id] ?? link.relationship ?? "";
            const idBase = `guardian-links-${member.id}-p-${player.id}`;
            const playerState = getPlayerLinkState(player, pendingUserIds);
            const unlinkable = guardianState !== "pending" && playerState !== "pending";
            const useReadonlyText = playerState === "retired" || !unlinkable;
            const commonProps = {
              idBase,
              label: (
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="break-words text-sm text-gray-700">{player.name}</span>
                  {player.number != null && (
                    <Badge variant="primary">#{player.number}</Badge>
                  )}
                  {player.grade != null && (
                    <span className="text-xs text-gray-500">{player.grade}年生</span>
                  )}
                  {playerState === "retired" && <Badge variant="default">退団済み</Badge>}
                </div>
              ),
              targetName: player.name,
              // aria-label 用: 同じ選手が別の保護者の編集フォームにも現れうるため、
              // 保護者名を含めて一意にする
              ariaName: `${player.name}（保護者: ${memberName}）`,
              isLastGuardianForPlayer: player.user_children.length === 1,
              unlinkable,
              guardianState,
              playerState,
              disabled: isDisabled,
              confirming: confirmUnlinkKey === player.id,
              unlinkBusy: busyKey === `unlink-${player.id}`,
              onUnlinkTrigger: () => setConfirmUnlinkKey(player.id),
              onUnlinkConfirm: () => void handleUnlink(player.id),
              onUnlinkCancel: () => setConfirmUnlinkKey(null),
              confirmButtonRef: unlinkConfirmButtonRef,
              registerTriggerRef: (el: HTMLButtonElement | null) => {
                if (el) unlinkTriggerButtonsRef.current.set(player.id, el);
                else unlinkTriggerButtonsRef.current.delete(player.id);
              },
            };
            return useReadonlyText ? (
              <LinkRow
                key={player.id}
                {...commonProps}
                relationshipMode="readonly"
                text={displayValue || null}
              />
            ) : (
              <LinkRow
                key={player.id}
                {...commonProps}
                relationshipMode="select"
                selectId={`${idBase}-rel`}
                options={buildRelationshipOptions(displayValue)}
                value={displayValue}
                onChange={(value) => void handleRelationshipChange(player.id, value)}
                saving={busyKey === `rel-${player.id}`}
              />
            );
          })}
        </div>
      )}

      <AddLinkForm
        idBase={`guardian-links-${member.id}-add`}
        selectLabel="選手"
        addButtonLabel="+ 選手を紐づける"
        emptyCandidatesMessage="追加できる選手がいません"
        candidates={candidates}
        relationshipOptions={RELATIONSHIP_OPTIONS}
        disabled={isDisabled}
        busy={busyKey === "add"}
        fallbackRef={sectionHeadingRef}
        buildConfirmMessage={(candidateName, relationship) =>
          `${memberName}さんを ${candidateName} の保護者（${
            relationship || "続柄未設定"
          }）として登録します。マイページに自分の子として表示され、選手情報（氏名・背番号など）の編集・顔写真の差し替え・出欠登録ができるようになります。`
        }
        onConfirm={handleAddConfirm}
      />
    </div>
  );
}
