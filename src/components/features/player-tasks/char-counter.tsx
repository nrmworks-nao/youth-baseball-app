import { PLAYER_TASK_MAX_LENGTH } from "@/lib/supabase/queries/player-tasks";

/** 課題・コメントの入力文字数カウンタ（"123 / 1000"） */
export function CharCounter({ length }: { length: number }) {
  const isOver = length > PLAYER_TASK_MAX_LENGTH;
  return (
    <span className={`text-[11px] ${isOver ? "text-red-600" : "text-gray-400"}`}>
      {length} / {PLAYER_TASK_MAX_LENGTH}
    </span>
  );
}
