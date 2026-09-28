"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { DeleteRecordDialog } from "@/components/features/measurements/delete-record-dialog";
import { parseMeasurementInput } from "@/lib/utils/measurement-input";
import { formatMeasuredAt } from "@/lib/utils/fitness-records";
import type { PlayerMeasurement } from "@/types";

/** 身体測定フォームの保存値（空にした項目は null） */
export interface MeasurementFormValues {
  measured_at: string;
  height_cm: number | null;
  weight_kg: number | null;
}

interface MeasurementFormProps {
  /** 修正する記録。未指定なら新規記録 */
  record?: PlayerMeasurement;
  isSaving: boolean;
  /** 保存・削除の失敗メッセージ */
  error: string | null;
  onSubmit: (values: MeasurementFormValues) => void;
  /** 修正時のみ。確認ダイアログで「削除する」を押したときに呼ぶ */
  onDelete?: () => void;
  onCancel: () => void;
}

/** 測定値の上限（DB は NUMERIC(5,1)。身長・体重として十分な範囲） */
const MAX_VALUE = 1000;

function toInputValue(value: number | null | undefined): string {
  return value != null ? String(value) : "";
}

/**
 * 身体測定の入力フォーム（新規記録・修正で共用）。
 * 修正時は入力済みの値で開き、保存と削除（確認ダイアログ付き）ができる。
 */
export function MeasurementForm({
  record,
  isSaving,
  error,
  onSubmit,
  onDelete,
  onCancel,
}: MeasurementFormProps) {
  const isEdit = record != null;
  const [measuredAt, setMeasuredAt] = useState(record?.measured_at.slice(0, 10) ?? "");
  const [height, setHeight] = useState(toInputValue(record?.height_cm));
  const [weight, setWeight] = useState(toInputValue(record?.weight_kg));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleSubmit = () => {
    if (!measuredAt) {
      setValidationError("測定日を入力してください");
      return;
    }
    const parsedHeight = parseMeasurementInput(height);
    const parsedWeight = parseMeasurementInput(weight);
    const isInvalid = (parsed: typeof parsedHeight) =>
      !parsed.ok ||
      (parsed.value != null && (parsed.value <= 0 || parsed.value >= MAX_VALUE));
    if (isInvalid(parsedHeight)) {
      setValidationError("身長は0より大きい数値で入力してください");
      return;
    }
    if (isInvalid(parsedWeight)) {
      setValidationError("体重は0より大きい数値で入力してください");
      return;
    }
    const heightValue = parsedHeight.ok ? parsedHeight.value : null;
    const weightValue = parsedWeight.ok ? parsedWeight.value : null;
    if (heightValue == null && weightValue == null) {
      setValidationError("身長か体重のどちらかを入力してください");
      return;
    }
    setValidationError(null);
    onSubmit({ measured_at: measuredAt, height_cm: heightValue, weight_kg: weightValue });
  };

  const message = validationError ?? error;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{isEdit ? "記録を修正" : "新規記録"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          id="measurement-measured-at"
          label="測定日"
          type="date"
          value={measuredAt}
          onChange={(e) => setMeasuredAt(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            id="measurement-height"
            label="身長（cm）"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0}
            placeholder="例: 146.0"
            value={height}
            onChange={(e) => setHeight(e.target.value)}
          />
          <Input
            id="measurement-weight"
            label="体重（kg）"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0}
            placeholder="例: 36.2"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
          />
        </div>
        {message && (
          <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600" role="alert">
            {message}
          </div>
        )}
        <Button className="w-full" onClick={handleSubmit} disabled={isSaving}>
          {isSaving ? "保存中..." : isEdit ? "保存する" : "記録する"}
        </Button>
        {isEdit && (
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={onCancel} disabled={isSaving}>
              キャンセル
            </Button>
            <Button
              variant="outline"
              className="flex-1 border-red-300 text-red-600 hover:bg-red-50"
              onClick={() => setConfirmOpen(true)}
              disabled={isSaving}
            >
              削除
            </Button>
          </div>
        )}
      </CardContent>
      {isEdit && onDelete && (
        <DeleteRecordDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          dateLabel={formatMeasuredAt(record.measured_at)}
          onConfirm={onDelete}
        />
      )}
    </Card>
  );
}
