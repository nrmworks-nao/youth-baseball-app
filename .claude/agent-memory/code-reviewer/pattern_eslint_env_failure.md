---
name: ESLint 環境障害
description: eslint-config-next の ESM インポートパスに .js 拡張子がなくモジュール解決失敗。環境全体の既知障害
type: project
---

## 症状

`npx eslint src/ --ext .ts,.tsx` 実行時に以下のエラーで常に失敗する。

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../node_modules/eslint-config-next/core-web-vitals'
Did you mean to import "eslint-config-next/core-web-vitals.js"?
```

**Why:** `eslint.config.mjs` が `eslint-config-next/core-web-vitals` を .js 拡張子なしでインポートしているが、ESM 環境では拡張子省略不可。`eslint-config-next` のパッケージ側の問題の可能性が高い。

**How to apply:** ESLint チェックが環境障害で失敗する場合、該当エラーは「既知の環境障害」として記録し、tsc --noEmit と手動 grep チェックで代替する。ESLint fix が必要な場合は `eslint.config.mjs` の import パスに `.js` 拡張子を追加するか、`next lint` コマンドを試す。

## 確認日

2026-05-02（コミット b8b1833 時点）

## 2026-05-02: acbada3 時点で解消

`eslint.config.mjs` の修正（`@typescript-eslint/no-explicit-any` をデフォルトに戻す変更と合わせて）によって、ESLint が正常に動作するようになった。FlatCompat + compat.extends の組み合わせが機能し、0 errors / 63 warnings で完走確認。障害は「解消済み」扱い。
