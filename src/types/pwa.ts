/**
 * PWA インストール関連の型
 *
 * beforeinstallprompt は Chrome / Edge / Samsung Internet などが PWA のインストール条件を
 * 満たしたときに発火する非標準イベント（lib.dom には含まれない）。
 * iOS Safari では発火しないため、iOS は手順ガイドで案内する。
 */
export interface BeforeInstallPromptEvent extends Event {
  /** インストール対象のプラットフォーム（例: ["web", "play"]） */
  readonly platforms: string[];
  /** ネイティブのインストールダイアログを表示する（一度しか呼べない） */
  prompt(): Promise<void>;
  /** ユーザーの選択結果 */
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
}
