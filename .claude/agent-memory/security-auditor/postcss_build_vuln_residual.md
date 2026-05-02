---
name: postcss XSS vulnerability residual in next/node_modules
description: next/node_modules/postcss@8.4.31 の XSS 脆弱性（GHSA-qx2v-qp2m-jg93）が npm audit fix --force なしでは修正不可
type: project
---

## 2026-05-02: next 内包 postcss の残存脆弱性

`node_modules/next/node_modules/postcss` が 8.4.31 で、脆弱バージョン（<8.5.10）のまま。

- GHSA: GHSA-qx2v-qp2m-jg93
- Severity: moderate (CVSS 6.1)
- 修正方法: `npm audit fix --force` が必要だが next@9.3.3 へのダウングレードを伴う破壊的変更

**リスク評価:** postcss はビルド時のみ使用（CSS Modules / Tailwind処理）。アプリケーション実行時にユーザー入力 CSS をpostcssで処理する箇所なし。本番エンドユーザーへの直接的な XSS リスクは低い。

**Why:** npm audit fix（92a51be）でトップレベルの postcss は 8.5.13 に更新済みだが、next パッケージがネストした postcss を独自に持つため上書き不可。

**How to apply:** next のメジャーバージョンアップ（16.3.0 超）が解決策。次の next アップグレード PR レビュー時にこの脆弱性が解消されているか確認する。
