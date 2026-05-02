---
name: F-CAL-001 集合情報・繰り返し設定実装パターン
description: rruleライブラリを使った繰り返しイベント展開と集合情報フィールド追加の実装パターン
type: project
---

## 2026-05-01: F-CAL-001 で得た学び

### rrule パッケージの注意点
- `npm list rrule` でインストール確認してから install する
- `RRule.fromString` に渡す文字列は `DTSTART:...\nRRULE:...` の形式
- 展開した繰り返しイベントの id は `${baseId}_${dateStr}` の形式で一意にする
- `parent_event_id` を設定して元イベントへのリンクに使用する

### Event 型の拡張パターン
- DB カラムが既にある場合、型定義だけ追加すれば動作する（マイグレーション不要）
- `updateEvent` では `null` も許容（フィールドのクリア用）

### ESLint の状況
- プロジェクトの `eslint.config.mjs` に `eslint-config-next/core-web-vitals` の import エラーがある
- `npx eslint` は使えない。代わりに `npx tsc --noEmit` で型チェックのみ実施する

### カレンダーページのモーダル実装
- モーダル内でスクロール可能にするには `overflow-y-auto max-h-[90vh]` を使用
- 繰り返しイベントのカレンダーリンクは `parent_event_id ?? event.id` で元イベントに飛ばす

### ホームページのイベント表示
- supabase select 文に `meeting_time, meeting_place` を追加して取得
- State の型定義も合わせて更新が必要
