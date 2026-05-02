# デプロイチェックリスト

## Vercel 環境変数

| 変数名 | 必須 | 備考 |
|--------|:----:|------|
| NEXT_PUBLIC_SUPABASE_URL | ✅ | Supabase Dashboard → Settings → API |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | ✅ | 同上 |
| SUPABASE_SERVICE_ROLE_KEY | ✅ | 同上（サーバーサイドのみ） |
| NEXT_PUBLIC_LIFF_ID | ✅ | LINE Developers → LIFFアプリ |
| LINE_CHANNEL_ACCESS_TOKEN | ✅ | LINE Developers → Messaging API |
| LINE_CHANNEL_SECRET | ✅ | 同上 |
| GEMINI_API_KEY | ✅ | Google AI Studio |
| NEXT_PUBLIC_APP_URL | ✅ | デプロイ先URL（例: https://xxx.vercel.app） |

## Supabase 設定

- [ ] Site URL をデプロイ先URLに変更
- [ ] Redirect URLs にデプロイ先URLを追加
- [ ] Storage バケット（avatars, albums, scorebooks）の作成確認
- [ ] Storage バケットの RLS ポリシー確認

## LINE Developers 設定

- [ ] LIFF Endpoint URL をデプロイ先URLに変更
- [ ] Messaging API Webhook URL を `https://xxx.vercel.app/api/webhooks/line` に設定
- [ ] Webhook の利用を ON に設定

## デプロイ後の確認

- [ ] ログイン（LINE / メールパスワード）
- [ ] チーム作成・招待リンク発行
- [ ] 招待リンクからの参加（別アカウント）
- [ ] イベント作成・出欠回答
- [ ] 連絡投稿・コメント
- [ ] 試合登録・スコアブックAI解析
- [ ] LINE通知の受信確認
