import type { PublicPlayer } from "@/types";

/** players から公開 API が取得する列（名前の表示はチームの設定に従ってサーバー側で落とす） */
export interface PublicPlayerSource {
  id: string;
  name: string | null;
  number: number | null;
}

/**
 * 公開ページ向けの選手情報に変換する
 * 選手名を表示しない設定（showPlayerNames = false）なら name を null にして、名前をクライアントに送らない
 */
export function toPublicPlayer(player: PublicPlayerSource, showPlayerNames: boolean): PublicPlayer {
  return {
    id: player.id,
    name: showPlayerNames ? player.name : null,
    number: player.number,
  };
}

/**
 * 公開ページでの選手の表示名
 * 名前があれば名前、なければ「#背番号」、背番号もなければ「選手」
 */
export function formatPublicPlayerName(
  player: Pick<PublicPlayer, "name" | "number"> | null | undefined
): string {
  if (player?.name) return player.name;
  if (player?.number != null) return `#${player.number}`;
  return "選手";
}
