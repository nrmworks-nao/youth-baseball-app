---
name: handleGameEnd の GameMenuModal での await と型シグネチャ
description: live/page.tsx の GameMenuModal onGameEnd は () => void 型だが async () => Promise<void> を渡している。TypeScript は void を返す関数に Promise<void> を渡すことを許容するため tsc は通る。
type: project
---

## 内容

`GameMenuModal` の `onGameEnd` プロパティは `() => void` と宣言されている。
呼び出し側では `async () => { setShowMenuModal(false); await handleGameEnd(gameState); }` という async 関数を渡している。

TypeScript の仕様上、`() => void` 型には `async` 関数（`() => Promise<void>`）を代入可能であるため tsc エラーにはならない。
ただしモーダルが先に閉じた後に handleGameEnd の await が続くため、isSaving が立った状態でモーダルが閉じるという挙動になる。致命的ではない。

b1585ae で onGameEnd コールバックを `async () => { await handleGameEnd(gameState); }` に変更し、`await` を明示的に付けた（前回は void 呼び出しだった）。

**Why:** メモリ上で「await なし」パターンとして記録していたが、b1585ae の修正で await が追加されている。

**How to apply:** 今後同ファイルで onGameEnd 型シグネチャと async コールバックの乖離を見た場合は Warning として指摘する。

## 初検出
F-SCR-004（2026-05-02） void 呼び出し → b1585ae で await 追加済み
