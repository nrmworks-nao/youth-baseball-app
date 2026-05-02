---
name: F-SCR-004 レビュー修正の知見
description: caught_stealing除外・ARIA switch・タップ領域・th scope・エラー表示・useCallback化パターン
type: project
---

## F-SCR-004 レビュー修正で得た知見（2026-05-02）

### caught_stealing の打数除外パターン
`accumulateBatting` のループ冒頭で `stolen_base` と `caught_stealing` の両方を `continue` で除外する。
また `countsAsAtBat` 関数にも `caught_stealing` を追加して二重に防ぐ。

### トグルスイッチの ARIA パターン
- `aria-pressed` ではなく `role="switch"` + `aria-checked` を使う
- これが WAI-ARIA のスイッチ(ON/OFF)の正しいセマンティクス

### 楽観的更新 + ロールバックパターン
```typescript
const newValue = !state;
setState(newValue); // 楽観的更新
try {
  await api.update(newValue);
} catch {
  setState(!newValue); // ロールバック
}
```

### th scope のルール
- 列ヘッダー（thead内）: `scope="col"`
- 行ヘッダー（tbody内で行の説明をする th）: `scope="row"`
- `td` だった行ラベルは `th scope="row"` に変更する

### タップ領域は min-h-[44px] 統一
フッター固定エリアのボタンや、モーダル内のトグルボタン群でも `min-h-[44px]` が必須。
`min-h-[36px]` は NG。

### エラーメッセージを UI に漏洩しないパターン
```typescript
// NG: err.message をそのまま concat
catch (err) {
  const message = err instanceof Error ? err.message : "不明なエラー";
  setError(`失敗しました: ${message}`);
}
// OK: 汎用メッセージのみ
catch {
  setError("保存に失敗しました。再試行してください。");
}
```

### sendNotification は void で呼ぶ
試合結果通知は失敗しても試合終了フローをブロックしてはいけないため、
`await` ではなく `void sendNotification(...)` を使う。

### useCallback で fetchData を包む + useEffect deps
```typescript
const fetchData = useCallback(async () => {
  // ...
}, [gameId, router]);

useEffect(() => {
  void fetchData();
  const interval = setInterval(() => void fetchData(), 30000);
  return () => clearInterval(interval);
}, [fetchData]); // eslint-disable-next-line コメント不要
```

### as unknown as Player を除去する型定義パターン
`Player` 型（全フィールドあり）の代わりに必要なフィールドだけを持つインターフェースを定義：
```typescript
interface BenchPlayer {
  id: string;
  name: string;
  number: number | null;
  position?: string | null;
}
```
そして `l.players as unknown as Player` を `.map()` で明示的にマッピングする。

### 楽観的更新のロールバック時にエラー通知も必要
catch でロールバックするだけではユーザーに失敗が伝わらない。
他のハンドラと同じ `setSaveMessage("保存に失敗しました") + setTimeout(null, 2000)` を追加する。
**Why:** settings/page.tsx の handleTogglePublicPage と handleToggleSetting でロールバックのみでエラー通知がなかった。
**How to apply:** 楽観的更新を使う全てのトグルハンドラで catch ブロックにユーザー通知を含める。

### show_player_names による名前制御
APIレスポンスに `showPlayerNames?: boolean` を追加し、
`displayName` 関数で表示制御：
```typescript
const displayName = (player: { name: string; number: number } | null): string => {
  if (!player) return "不明";
  return showPlayerNames !== false ? player.name : `#${player.number}`;
};
```
