# デプロイチェックリスト

## Vercel 環境変数

| 変数名 | 必須 | 備考 |
|--------|:----:|------|
| NEXT_PUBLIC_SUPABASE_URL | ✅ | Supabase Dashboard → Settings → API |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | ✅ | 同上 |
| SUPABASE_SERVICE_ROLE_KEY | ✅ | 同上（サーバーサイドのみ） |
| NEXT_PUBLIC_LIFF_ID | ✅ | LINE Developers → LIFFアプリ |
| LINE_CHANNEL_SECRET | ✅ | LINE Developers → Messaging API。Webhook の署名検証と、LINE ログインの新規ユーザー作成（初期パスワードの生成）に使う。**未設定だと、LINE ログインでの新規登録と Webhook が 500 で止まる**（代わりの値では動かさない。Issue #130）。既存の LINE ユーザーのログインは未設定でも動く |
| LINE_CHANNEL_ACCESS_TOKEN | 不要 | 現在のコードは参照しない（LINE グループ通知の送信には、チームごとの `team_line_config.line_channel_access_token` を使う。`docs/OPERATIONS.md` 2章） |
| GEMINI_API_KEY | ✅ | Google AI Studio |
| NEXT_PUBLIC_APP_URL | ✅ | デプロイ先URL（例: https://xxx.vercel.app） |
| NEXT_PUBLIC_VAPID_PUBLIC_KEY | Web Push を使う場合 | Web Push（VAPID）の公開鍵。未設定だと通知の購読UIが動作しない |
| VAPID_PRIVATE_KEY | Web Push を使う場合 | 同・秘密鍵（サーバーサイドのみ） |
| VAPID_SUBJECT | Web Push を使う場合 | `mailto:` 形式の連絡先 |
| CRON_SECRET | Vercel Cron を使う場合 | 未設定時は CRON エンドポイントが拒否される（fail-closed、ADR-0018） |

## Supabase 設定

- [ ] **未適用のマイグレーションをデプロイ前に適用**（本番は `supabase db reset` ではなく SQL Editor / Management API での手動適用運用。適用順と適用状況は `docs/ARCHITECTURE.md` 5章を参照）
  - 列を追加するマイグレーションは、アプリ側の `select` が新列を明示列挙しているため、**未適用のままデプロイすると該当画面が 400（PGRST204）になる**（直近の例: `20260921000001` 未適用時にイベント詳細の出欠集計が全件エラー）
- [ ] Site URL をデプロイ先URLに変更
- [ ] Redirect URLs にデプロイ先URLを追加
- [ ] Storage バケット（avatars, albums, scorebooks, team-assets, post-images, event-attachments）の作成確認
- [ ] Storage バケットの RLS ポリシー確認（バケットごとのアクセス制御は `docs/ARCHITECTURE.md` 6章を参照）

## LINE Developers 設定

- [ ] LIFF Endpoint URL をデプロイ先URLに変更
- [ ] Messaging API Webhook URL を `https://xxx.vercel.app/api/webhooks/line` に設定
- [ ] Webhook の利用を ON に設定
- Bot をグループに招待しても、グループは自動では接続されない（Issue #128）。グループ通知を使うチームの `team_line_config.line_group_id` は、運営者が DB に直接設定する（`docs/OPERATIONS.md` 2.3）

## デプロイ後の確認

- [ ] ログイン（LINE / メールパスワード）
- [ ] チーム作成・招待リンク発行
- [ ] 招待リンクからの参加（別アカウント）
- [ ] イベント作成・出欠回答
- [ ] 連絡投稿・コメント
- [ ] 試合登録・スコアブックAI解析
- [ ] LINE通知の受信確認
