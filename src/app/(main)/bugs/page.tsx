"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { supabase } from "@/lib/supabase/client";
import {
  getBugReports,
  createBugReport,
  fixBugReport,
} from "@/lib/supabase/queries/bug-reports";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { formatJstDateLong, formatJstTime } from "@/lib/utils/datetime";
import type { BugReport, BugReportStatus } from "@/types";

/** 不具合内容の最大文字数（bug_reports_desc_length CHECK と同じ） */
const DESCRIPTION_MAX_LENGTH = 2000;

const STATUS_CONFIG: Record<BugReportStatus, { label: string; variant: "danger" | "primary" }> = {
  open: { label: "未対応", variant: "danger" },
  fixed: { label: "修正済み", variant: "primary" },
};

function formatReportedAt(value: string) {
  return `${formatJstDateLong(value)} ${formatJstTime(value)}`;
}

function StatusBadge({ status }: { status: BugReportStatus }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.open;
  return <Badge variant={config.variant}>{config.label}</Badge>;
}

export default function BugsPage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const isAdmin = currentMembership?.is_admin ?? false;

  const [userId, setUserId] = useState<string | null>(null);
  const [reports, setReports] = useState<BugReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 報告フォーム
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 管理者のステータス変更（連打防止のため処理中の ID を保持）
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("ログインが必要です");
      setUserId(user.id);
      setReports(await getBugReports(currentTeam.id));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (!teamLoading && currentTeam) {
      fetchData();
    }
  }, [teamLoading, currentTeam, fetchData]);

  // 完了トーストは数秒で自動的に閉じる
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const trimmedDescription = description.trim();
  const canSubmit =
    trimmedDescription.length > 0 &&
    trimmedDescription.length <= DESCRIPTION_MAX_LENGTH &&
    !isSubmitting;

  const handleSubmit = async () => {
    if (!currentTeam || !userId || !canSubmit) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createBugReport({
        team_id: currentTeam.id,
        reported_by: userId,
        description: trimmedDescription,
      });
      setReports((prev) => [created, ...prev]);
      setDescription("");
      setToastMessage("バグを報告しました");
    } catch (err) {
      setSubmitError(getErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFix = async (reportId: string) => {
    if (!userId || fixingId) return;
    setFixingId(reportId);
    setFixError(null);
    try {
      await fixBugReport(reportId, userId);
      const fixedAt = new Date().toISOString();
      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId ? { ...r, status: "fixed", fixed_by: userId, fixed_at: fixedAt } : r
        )
      );
    } catch (err) {
      setFixError(getErrorMessage(err));
    } finally {
      setFixingId(null);
    }
  };

  if (teamLoading || isLoading) {
    return <Loading text="バグ報告を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  if (!currentTeam) {
    return <ErrorDisplay title="チーム未選択" message="チームを選択してください。" />;
  }

  const myReports = reports.filter((r) => r.reported_by === userId);

  return (
    <div className="flex flex-col">
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">バグ報告</h2>
        <p className="text-xs text-muted-foreground">
          アプリの不具合をサイト管理者に報告できます
        </p>
      </div>

      <div className="space-y-4 p-4">
        {/* 報告フォーム */}
        <Card>
          <CardContent className="space-y-3 pt-4">
            <Textarea
              id="bug-description"
              label="不具合の内容"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="どの画面で、何をしたときに、どうなったかを書いてください"
              rows={5}
              maxLength={DESCRIPTION_MAX_LENGTH}
              disabled={isSubmitting}
              aria-required
            />
            <p className="text-right text-xs text-gray-400">
              {description.length}/{DESCRIPTION_MAX_LENGTH}
            </p>
            {submitError && (
              <p role="alert" className="text-sm text-red-600">
                {submitError}
              </p>
            )}
            <Button className="w-full" onClick={handleSubmit} disabled={!canSubmit}>
              {isSubmitting ? "送信中..." : "報告する"}
            </Button>
          </CardContent>
        </Card>

        {/* 自分の報告一覧 */}
        <section>
          <h3 className="mb-2 text-sm font-semibold text-gray-700">自分の報告</h3>
          {myReports.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">まだ報告はありません</p>
          ) : (
            <div className="space-y-2">
              {myReports.map((report) => (
                <Card key={report.id} className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-gray-500">{formatReportedAt(report.created_at)}</p>
                    <StatusBadge status={report.status} />
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-800">
                    {report.description}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* チーム管理者（is_admin）向け: チーム全体の報告一覧 */}
        {isAdmin && (
          <section>
            <h3 className="mb-2 text-sm font-semibold text-gray-700">
              チーム全体の報告（管理者）
            </h3>
            {fixError && (
              <p role="alert" className="mb-2 text-sm text-red-600">
                {fixError}
              </p>
            )}
            {reports.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-400">まだ報告はありません</p>
            ) : (
              <div className="space-y-2">
                {reports.map((report) => (
                  <Card key={report.id} className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">
                          {report.users?.display_name ?? "不明"}
                        </p>
                        <p className="text-xs text-gray-500">
                          {formatReportedAt(report.created_at)}
                        </p>
                      </div>
                      <StatusBadge status={report.status} />
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-800">
                      {report.description}
                    </p>
                    {report.status === "open" && (
                      <div className="mt-2 flex justify-end">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleFix(report.id)}
                          disabled={fixingId !== null}
                        >
                          {fixingId === report.id ? "更新中..." : "修正済みにする"}
                        </Button>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* 送信完了トースト */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2 text-sm text-white shadow-lg lg:bottom-6"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
