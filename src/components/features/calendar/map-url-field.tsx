import { cn } from "@/lib/utils/cn";
import { MAP_URL_MAX_LENGTH } from "@/lib/utils/map-link";

/**
 * 予定の作成・編集フォームの「地図リンク（任意）」入力欄
 *
 * 検証は保存時に呼び出し側が normalizeMapUrl で行い、エラーを error で渡す。
 */
export function MapUrlField({
  id,
  label,
  value,
  onChange,
  error,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  className?: string;
}) {
  const errorId = `${id}-error`;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-gray-600">
        {label}
      </label>
      <input
        id={id}
        type="url"
        inputMode="url"
        autoComplete="off"
        maxLength={MAP_URL_MAX_LENGTH}
        className={cn(
          "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20",
          error && "border-red-400"
        )}
        placeholder="https://maps.app.goo.gl/…"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={errorId} className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
