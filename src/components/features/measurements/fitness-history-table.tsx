import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { RecordHistoryRow } from "@/components/features/measurements/record-history-row";
import { FITNESS_FIELDS } from "@/lib/utils/fitness-fields";
import { formatFitnessValue, formatMeasuredAt } from "@/lib/utils/fitness-records";
import type { PlayerFitnessRecord } from "@/types";

interface FitnessHistoryTableProps {
  /** 新しい順に並べた記録 */
  records: PlayerFitnessRecord[];
  /** 修正・削除できるか（新規記録できる人と同じ範囲） */
  canEdit: boolean;
  onEdit: (record: PlayerFitnessRecord) => void;
}

/**
 * 体力測定の履歴（測定日 + 8種目の列）。
 * はみ出す分は表の中だけ横スクロールにし、測定日の列は左に固定する。
 */
export function FitnessHistoryTable({ records, canEdit, onEdit }: FitnessHistoryTableProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">測定履歴</CardTitle>
        {canEdit && (
          <p className="text-[11px] text-gray-500">行をタップすると修正・削除できます</p>
        )}
      </CardHeader>
      <CardContent className="px-2 pb-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-xs">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="sticky left-0 bg-white px-2 py-1.5 text-left font-medium text-gray-500">
                  日付
                </th>
                {FITNESS_FIELDS.map((field) => (
                  <th
                    key={field.key}
                    className="px-2 py-1.5 text-right leading-tight font-medium whitespace-nowrap text-gray-500"
                  >
                    {field.shortLabel}
                    <span className="block text-[10px] font-normal">({field.unit})</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <RecordHistoryRow
                  key={record.id}
                  dateLabel={formatMeasuredAt(record.measured_at)}
                  canEdit={canEdit}
                  onEdit={() => onEdit(record)}
                >
                  {FITNESS_FIELDS.map((field) => {
                    const value = record[field.key];
                    return (
                      <td key={field.key} className="px-2 py-1.5 text-right whitespace-nowrap">
                        {value != null ? formatFitnessValue(field, value) : "-"}
                      </td>
                    );
                  })}
                </RecordHistoryRow>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
