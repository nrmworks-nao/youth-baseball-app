---
name: ESLint flat config + eslint-config-next パターン
description: ESLint 9フラット設定でeslint-config-nextを使う方法（FlatCompat使用）
type: project
---

## eslint-config-next はCJS形式なのでFlatCompatが必要

ESLint 9のフラット設定（eslint.config.mjs）で `eslint-config-next` を使う場合、直接スプレッドできない。`@eslint/eslintrc` の `FlatCompat` を経由する必要がある。

```mjs
import { defineConfig, globalIgnores } from "eslint/config";
import { FlatCompat } from "@eslint/eslintrc";
import { fileURLToPath } from "url";
import path from "path";
import prettier from "eslint-config-prettier";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const compat = new FlatCompat({ baseDirectory: __dirname });

export default defineConfig([
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  prettier,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
  // next/typescript は no-explicit-any をエラーにするので既存コードがある場合はwarnに
  { rules: { "@typescript-eslint/no-explicit-any": "warn", "prefer-const": "warn" } },
]);
```

**Why:** `eslint-config-next/core-web-vitals` はCJS `module.exports` 形式。ESLint 9のフラット設定ではスプレッドできず `TypeError: nextVitals is not iterable` が発生する。

**@next/eslint-plugin-next の flatConfig は使えるが**、TypeScript関連ルールが不完全になるため FlatCompat の方が安全。

2026-05-02: バグ修正PR で修正済み
