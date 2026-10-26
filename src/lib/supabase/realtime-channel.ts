import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase/client";
import type { RealtimeHandlers } from "@/lib/utils/realtime-refresh";

/**
 * Realtime のチャンネルを購読し、戻り値の関数で解除する（startRealtimeAwareRefresh に渡す購読の共通部分。ADR-0113）。
 *
 * - supabase.channel() は同じトピックのチャンネルが残っていると、それを返す（解除中のものでも）。
 *   タブの表示・非表示で購読し直すときに解除が終わる前のチャンネルを掴まないよう、同じトピックの解除が
 *   終わってから作る
 * - private チャンネルは参加時のトークンで認可されるため、購読の前に今のセッションのトークンを渡す
 */

/** トピック → 解除中の Promise */
const removals = new Map<string, Promise<unknown>>();

export function subscribeRealtimeChannel(
  topic: string,
  config: { private?: boolean },
  bind: (channel: RealtimeChannel, onChange: () => void) => RealtimeChannel,
  { onChange, onStatusChange }: RealtimeHandlers
): () => void {
  let channel: RealtimeChannel | null = null;
  let stopped = false;

  void (removals.get(topic) ?? Promise.resolve())
    .then(() => supabase.realtime.setAuth())
    .catch(() => {
      // トークンを渡せなくても購読は試す（認可されなければ SUBSCRIBED にならず、ポーリングで補う）
    })
    .then(() => {
      if (stopped) return;
      channel = bind(supabase.channel(topic, { config }), onChange).subscribe(
        (status) => onStatusChange(status === "SUBSCRIBED")
      );
    });

  return () => {
    stopped = true;
    if (!channel) return;
    const removal = supabase.removeChannel(channel).catch(() => undefined);
    channel = null;
    removals.set(topic, removal);
    void removal.finally(() => {
      if (removals.get(topic) === removal) removals.delete(topic);
    });
  };
}
