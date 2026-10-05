---
name: vitest-install-blocked
description: npm 10.9.8 環境では npm install -D vitest が npm 内部エラー（edgesOut null）で失敗し、単体テスト基盤は未導入のまま（2026-09-23 時点）
metadata:
  type: project
---

2026-09-23、ランキング画面の改修（試合種別の絞り込み・選手ごとの内訳）で Vitest 導入を指示されたが、
`npm install -D vitest@^4.1.11` と `npm install -D vitest@^4.1.11 vite@^7` のどちらも
`npm error Cannot read properties of null (reading 'edgesOut')`（@npmcli/arborist の #loadPeerSet）で失敗した。
ログを見ると、@vitest/mocker の peer（vite ^6||^7||^8）が vite 8 に解決され、その optional peer
@vitejs/devtools → @vitejs/devtools-vitest → vitest@*（5.0.1）→ @vitest/browser-playwright 5.0.1 → vitest 4.1.11 と循環している。
ユーザー判断で Vitest 導入と単体テスト追加は見送り、package.json / lock は元に戻した。

**Why:** npm 本体（Node 22.23.1 / npm 10.9.8、nvm）の不具合で、プロジェクト側の設定では避けられなかった。
vitest 5.x は Node ^22.12 / @types/node ^22 以上が必要で、プロジェクトの Node 20 / @types/node ^20 と合わない。

**How to apply:** テスト基盤の導入をまた頼まれたら、同じコマンドをそのまま再試行しない。未試行の選択肢
（npm 11 へ更新、--legacy-peer-deps、vitest 3 系）をユーザーに示して判断を仰ぐ。
それまでの純粋関数の確認は [[local-verification-harness]] の node:test 方式を scratchpad で行う。
