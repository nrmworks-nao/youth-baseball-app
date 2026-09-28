"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { DeleteRecordDialog } from "@/components/features/measurements/delete-record-dialog";
import {
  FITNESS_FIELDS,
  isValidFitnessValue,
  type FitnessFieldKey,
} from "@/lib/utils/fitness-fields";
import { formatMeasuredAt } from "@/lib/utils/fitness-records";
import { parseMeasurementInput } from "@/lib/utils/measurement-input";
import type { FitnessRecordValues, PlayerFitnessRecord } from "@/types";

/** 体力測定フォームの保存値（空にした種目は null） */
export type FitnessRecordFormValues = FitnessRecordValues & { measured_at: string };

interface FitnessRecordFormProps {
  /** 修正する記録。未指定なら新規記録 */
  record?: PlayerFitnessRecord;
  isSaving: boolean;
  /** 保存・削除の失敗メッセージ */
  error: string | null;
  onSubmit: (values: FitnessRecordFormValues) => void;
  /** 修正時のみ。確認ダイアログで「削除する」を押したときに呼ぶ */
  onDelete?: () => void;
  onCancel: () => void;
}

/** 測定値の上限（DB は NUMERIC(5,2) / NUMERIC(5,1) / INTEGER。どの種目でも十分な範囲） */
const MAX_VALUE = 1000;

type InputValues = Record<FitnessFieldKey, string>;

function toInputValues(record: PlayerFitnessRecord | undefined): InputValues {
  const values = {} as InputValues;
  for (const field of FITNESS_FIELDS) {
    const value = record?.[field.key];
    values[field.key] = value != null ? String(value) : "";
  }
  return values;
}

/**
 * 体力測定の入力フォーム（新規記録・修正で共用）。
 * 種目・単位・step は FITNESS_FIELDS の定義に従う。修正時は入力済みの値で開き、
 * 保存と削除（確認ダイアログ付き）ができる。
 */
export function FitnessRecordForm({
  record,
  isSaving,
  error,
  onSubmit,
  onDelete,
  onCancel,
}: FitnessRecordFormProps) {
  const isEdit = record != null;
  const [measuredAt, setMeasuredAt] = useState(record?.measured_at.slice(0, 10) ?? "");
  const [inputs, setInputs] = useState<InputValues>(() => toInputValues(record));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleSubmit = () => {
    if (!measuredAt) {
      setValidationError("測定日を入力してください");
      return;
    }
    const values = {} as FitnessRecordValues;
    let filled = 0;
    for (const field of FITNESS_FIELDS) {
      const parsed = parseMeasurementInput(inputs[field.key]);
      if (
        !parsed.ok ||
        (parsed.value != null &&
          (!isValidFitnessValue(field, parsed.value) || parsed.value >= MAX_VALUE))
      ) {
        setValidationError(
          `${field.label}は0より大きい${field.integer ? "整数" : "数値"}で入力してください`
        );
        return;
      }
      values[field.key] = parsed.value;
      if (parsed.value != null) filled += 1;
    }
    if (filled === 0) {
      setValidationError("1種目以上の記録を入力してください");
      return;
    }
    setValidationError(null);
    onSubmit({ ...values, measured_at: measuredAt });
  };

  const message = validationError ?? error;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{isEdit ? "記録を修正" : "新規記録"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          id="fitness-measured-at"
          label="測定日"
          type="date"
          value={measuredAt}
          onChange={(e) => setMeasuredAt(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          {FITNESS_FIELDS.map((field) => (
            <Input
              key={field.key}
              id={`fitness-${field.key}`}
              label={`${field.label}（${field.unit}）`}
              type="number"
              inputMode={field.integer ? "numeric" : "decimal"}
              step={field.step}
              min={0}
              placeholder={`例: ${field.example}`}
              value={inputs[field.key]}
              onChange={(e) =>
                setInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
              }
            />
          ))}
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
