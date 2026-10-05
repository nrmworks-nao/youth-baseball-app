---
name: local-verification-harness
description: WSL 環境で 320px 等のレイアウト実測（headless Chrome）、Supabase クエリ関数の挙動確認（スタブ DB）、純粋関数の node:test 検証と .tsx の SSR 描画を行う手順
metadata:
  type: reference
---

**レイアウト実測（狭幅確認の依頼が来たとき）**
- `~/.cache/ms-playwright/chromium_headless_shell-1228/.../chrome-headless-shell` があるが libnspr4/libnss3/libasound が未導入。
  scratchpad で `apt-get download libnspr4 libnss3 libasound2t64` → `dpkg-deb -x` し、`LD_LIBRARY_PATH` に展開先の
  `usr/lib/x86_64-linux-gnu` を渡すと root 権限なしで動く（`--no-sandbox --window-size=320,640 --dump-dom` / `--screenshot`）。
- CSS はプロジェクトの `postcss` + `@tailwindcss/postcss` を createRequire で読み込み、
  `@import "tailwindcss" source(none); @source "<scratch の html>";` をコンパイルする（`from` はプロジェクト内の仮想パス）。
- モバイルでは `.app-container` に左右 padding がない（lg 以上のみ 1.5rem）。和文フォントは Noto Sans CJK JP あり、絵文字フォントはなく豆腐表示になる。

**マイグレーション（RLS・PL/pgSQL 関数）の実地確認**
- psql（クライアント）しかないが、scratchpad で `apt-get download postgresql-16` → `dpkg-deb -x` すると
  `root/usr/lib/postgresql/16/bin/{initdb,pg_ctl,postgres}` が追加ライブラリなしで動く（2026-09-23 確認）。
- 起動後に `ALTER SYSTEM SET jit = off`（単独文で実行）→ `pg_reload_conf()` しておく。libLLVM が無く、RLS のサブクエリなど
  コストの高いクエリで llvmjit.so の読み込みに失敗して 58P01 になる（2026-10-04、player_tasks の権限マトリクスで遭遇）。
- scratchpad のパスが長く Unix ソケットが 107 バイト制限を超えるため `-o "-k '' -p 54329 -c listen_addresses=127.0.0.1"` で TCP 起動。
- anon / authenticated / service_role ロール、`auth.uid()`（`current_setting('request.jwt.claim.sub', true)`）、
  Supabase 相当の `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS TO anon, ...` を用意し、
  `BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '<uuid>', true); ...` で利用者ごとに検証できる。
  既存マイグレーションから必要なテーブル定義・ポリシーだけ抽出すれば本番相当の前状態を作れる。
- 権限マトリクスは plpgsql の `run_case(uid, sql)`（set_config → `SET LOCAL ROLE authenticated` → EXECUTE →
  ROW_COUNT を記録 → 独自例外で巻き戻し → RESET ROLE）を作り、利用者 × 操作を CROSS JOIN して1クエリで出すと速い
  （2026-09-28、測定の UPDATE/DELETE で使用。0行＝USING で見えない、ERR 42501＝WITH CHECK 違反）。
  RLS のサブクエリは実行者の権限で評価されるので、team_members / user_children / players の SELECT ポリシーも再現すること。

**クエリ関数の挙動確認**
- `node --experimental-strip-types --import register.mjs` で module hooks を登録し、`@/lib/supabase/client` をスタブ
  （from/select/eq/in/is/order を実装した thenable）、`rrule` もスタブ、その他の `@/` は `src/…​.ts` に解決すると、
  実物の `src/lib/supabase/queries/*.ts` を無改変で実行できる（2026-09-23 に父の人数の一致確認で使用）。

**純粋関数・クライアントコンポーネントの確認（テストランナー未導入のため）**
- 上と同じ resolve フックで `@/` を解決し、`node --import ./register.mjs --test check.mjs` とすれば、Node 標準の
  node:test + node:assert で実物の `src/lib/utils/*.ts` を scratchpad から検証できる（2026-09-23、ranking-stats で使用）。
  変更前のロジックをテスト側に写して、乱数データで新旧の結果が完全一致するか比べると「ロジック不変」を示しやすい。
  乱数は mulberry32 などを使う（`seed * 1103515245` 型の LCG は JS の数値精度で周期が崩れ、データが偏った）。
- .tsx は load フックでプロジェクトの `typescript` の `transpileModule`（jsx: ReactJSX、module: ESNext）を通し、
  `next/link` を `<a>` を返すスタブへ差し替えると、`react-dom/server` の `renderToStaticMarkup` で実物のコンポーネントの
  HTML を得られる。それを画面構造の模擬 HTML に埋め込み、上のレイアウト実測（headless Chrome）に使える。
  `--dump-dom` で読むときは、ページ内スクリプトで `body` の data 属性に JSON を書いておく。

**クライアントコンポーネントの操作テスト（クリック・Esc・フォーカス・body スタイル）**
- esbuild は `~/.npm/_npx/*/node_modules/esbuild` にある（プロジェクトには無い）。build API の onResolve で
  `next/image`・`next/link`・`@/lib/supabase/client`・重い子コンポーネントをスタブへ、`@/` を `src/` へ解決し、
  `nodePaths` にプロジェクトの node_modules を渡して IIFE にバンドルする（2026-09-26、写真ライトボックスで使用）。
- テスト HTML のインラインスクリプトで await wait() を挟みながら操作し、結果を body の data 属性に書いて
  `--virtual-time-budget=10000 --dump-dom` で読む。KeyboardEvent は activeElement に dispatch すれば window の listener に届く。
- Tailwind 無しだと `fixed inset-0` が効かず、モーダル内ボタンへの focus() でページがスクロールして誤判定する。
  最低限 `.fixed{position:fixed}.inset-0{inset:0}` 等を入れるか、上の Tailwind コンパイルを使う。

**SSR フックの補足（2026-09-28、予定フォームの 320px 確認で使用）**
- 裸の import（class-variance-authority 等）は `next(spec, { ...ctx, parentURL: <プロジェクトの package.json> })` で解決する
  （createRequire の resolve は CJS を返し、名前付き export が取れない）。`rrule` は CJS で同じ問題が出るのでスタブにする。
- `src/` 内の相対 import（`./datetime`）は拡張子なしなので、resolve フックで `.ts` / `.tsx` を補う。
- 純粋関数だけなら `require("<root>/node_modules/jiti")(__filename, { alias: { "@": "<root>/src" } })` の方が手早い。

**レイアウト実測は必ず実ビルドの CSS で（2026-09-28、直近の予定の余白の見逃しから）**
- `src/app/globals.css` に `button, a, [role=button], ... { min-height: 44px; min-width: 44px }` が @layer の外にある。
  Tailwind v4 のクラスは @layer utilities 内なので `min-h-0` では負け、`min-h-0!`（!important）でないと打ち消せない。
  既存の `min-h-0` / `sm:min-h-0` 指定（settings/members など）は実は効いていない可能性がある。
- block / flex の子の `<a>` は 44px の高さになる（inline の `<a>` には min-height が効かない）。
- `@import "tailwindcss" source(none)` の自前コンパイルでは globals.css が入らず、この差が出ない。
  `npm run build` 後の `.next/static/css/*.css`（react-image-crop 用の `--rc-drag` を含むファイルは除く）を
  `<style>` に入れた再現ページで測る（scratchpad の ui5/build.mjs・probe2.js 方式）。
- (main) レイアウトの `<main>` は `overflow-x-clip max-w-[100vw]` なので、ページ全体の横スクロールは起きず「はみ出しが切れる」形で
  隠れる。横はみ出しの確認は documentElement.scrollWidth だけでなく、要素の右端 > innerWidth も調べる（2026-09-29、体力測定の表）。

**非同期処理を待つ実測は CDP で（2026-09-29、マイ選手カードの html-to-image 画像化で使用）**
- `--dump-dom --virtual-time-budget` では html-to-image の toBlob が終わらず結果が取れない。
- headless shell を `--remote-debugging-port=9333` で起動し、Node の組み込み WebSocket で `/json` のページに接続、
  `Runtime.evaluate`（awaitPromise: true, returnByValue: true）でページ内の関数を await すると取れる（playwright/puppeteer は無い）。
- 出力 PNG は canvas に描いて getImageData で画素を調べ、data URL を Buffer に書き出して Read で目視確認できる。

**2026-10-04 追記（課題の編集・削除 RLS、体力測定レーダーチャートの確認で）**
- docker の `postgres:16` イメージがローカルにある。`docker run -d --name ybtest-pg -e POSTGRES_PASSWORD=pw -p 127.0.0.1:54341:5432 postgres:16`
  の方が apt-get download より手早い（jit 問題も出なかった）。ロールはクラスタ共通なので、2つ目の DB では CREATE ROLE を外す。
- recharts のレーダー等は `--virtual-time-budget` ではアニメーションが進まず、多角形が中心の 1 点のまま（未描画に見える）。
  上の CDP 方式で実時間 4 秒待ってから `Page.captureScreenshot` すると描画される。
- python3 に PIL は無い（スクショの切り抜き不可）。見たい要素以外を `display:none` にした HTML を別に作って撮る。
- 公式 PDF のテキスト抽出は python3 の `pypdf` が使える（pdftotext は無い）。


**2026-10-04 追記（公開ページの選手名表示の確認で）**
- setInterval でポーリングするクライアントコンポーネントは `--dump-dom --virtual-time-budget` が終わらず timeout になる。
  CDP で navigate → 実時間 2.5 秒待ち → `document.body.innerText` を Runtime.evaluate で取ると確実。
- async Server Component（page.tsx）は jiti（`jsx: { runtime: "automatic" }` + `globalThis.React = require("react")`）で
  読み込み、`await Page({ params: Promise.resolve({...}) })` の戻り値を react-dom/server の renderToStaticMarkup に渡せば描画できる。
  `@supabase/supabase-js` は jiti の alias でスタブ（createClient(url, key) の key で anon / service role を切り替え、
  anon 側で公開用 RLS を再現）に差し替えると、route.ts の GET も Request を渡して直接呼べる。

**2026-10-05 追記: 本番と同じ RLS で Next を丸ごと動かす E2E（公開 games・チーム検索の修正で使用）**
- `public.ecr.aws/supabase/postgres:17.6.1.084` イメージがローカルにある（anon/authenticated/service_role/authenticator・auth スキーマ入り）。
  `docker run -d --name ybtest-supa -e POSTGRES_PASSWORD=pw -p 127.0.0.1:54351:5432 ...`。スーパーユーザーは `supabase_admin`（postgres では auth に書けない）。
- 本番スキーマは `.db-url` の接続文字列で `docker exec ybtest-supa pg_dump "$U" --schema-only --no-owner --no-privileges -n public`（データは取らない）→ 復元で本番そのままのポリシーになる。
  auth.uid() はイメージ版が legacy GUC だけを見るので `request.jwt.claims ->> 'sub'` も見るよう置き換える。`alter role authenticator password 'pw'`。
- PostgREST は GitHub の static バイナリ（v12.2.3、`postgrest-v12.2.3-linux-static-x64.tar.xz`）が scratchpad で動く。JWT は HS256 を自前署名（anon / service_role / ユーザー sub）。
- 小さな Node ゲートウェイで `/rest/v1/*` を PostgREST へ転送、`/auth/v1/user` は JWT を検証して返す。`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54400` などを付けて `next build && next start`。
  終わったら本物の env で `npm run build` し直す（.next を上書きするため）。`pkill -f "next start"` は自分のシェルも殺すので ss で pid を取って kill。
- ログイン画面は localStorage `sb-127-auth-token`（セッション JSON）＋ middleware 用に `-auth-token` を含む Cookie を CDP で入れれば (main) レイアウトごと動く。
  API の失敗は CDP の `Fetch.enable` → `Fetch.fulfillRequest`（500）で再現できる。
- PostgREST の like/ilike は `*` を常に `%` に変換（`\*` でもエスケープ不可）。or() は結合先テーブルの列をまたげない（`teams.name` は PGRST100）。
