/**
 * Supabase Admin API でテストユーザーを一括作成するスクリプト
 * 
 * 実行方法:
 *   node seed-users.mjs
 * 
 * 前提:
 *   - seed-step1-cleanup.sql を Supabase SQL Editor で実行済み
 *   - 環境変数 SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定
 *     または、下記の定数を直接書き換え
 */

// ============================================================
// ★ ここにあなたの Supabase の情報を入力してください ★
// ============================================================
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://YOUR_PROJECT.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'YOUR_SERVICE_ROLE_KEY';
// ============================================================

const PASSWORD = 'zxcvbnm@00';

const users = [
  // チーム1: 亀山サンダーズ（20名）
  { email: 'tanaka.k1@testmail.com', name: '田中 健一' },
  { email: 'suzuki.d2@testmail.com', name: '鈴木 大輔' },
  { email: 'sato.m3@testmail.com', name: '佐藤 正義' },
  { email: 'takahashi.m4@testmail.com', name: '高橋 誠' },
  { email: 'watanabe.s5@testmail.com', name: '渡辺 修二' },
  { email: 'ito.k6@testmail.com', name: '伊藤 浩一' },
  { email: 'yamamoto.t7@testmail.com', name: '山本 隆' },
  { email: 'nakamura.t8@testmail.com', name: '中村 達也' },
  { email: 'kobayashi.k9@testmail.com', name: '小林 和夫' },
  { email: 'kato.n10@testmail.com', name: '加藤 直樹' },
  { email: 'yoshida.s11@testmail.com', name: '吉田 真一' },
  { email: 'matsumoto.m12@testmail.com', name: '松本 勝' },
  { email: 'yamada.m13@testmail.com', name: '山田 光男' },
  { email: 'inoue.t14@testmail.com', name: '井上 敏夫' },
  { email: 'kimura.s15@testmail.com', name: '木村 信二' },
  { email: 'hayashi.y16@testmail.com', name: '林 豊' },
  { email: 'saito.j17@testmail.com', name: '斎藤 純一' },
  { email: 'shimizu.i18@testmail.com', name: '清水 勇' },
  { email: 'yamaguchi.y19@testmail.com', name: '山口 康弘' },
  { email: 'ikeda.r20@testmail.com', name: '池田 良太' },
  // チーム2: 宇都宮ベアーズ（20名）
  { email: 'maeda.s21@testmail.com', name: '前田 慎太郎' },
  { email: 'fujita.m22@testmail.com', name: '藤田 雅之' },
  { email: 'okada.h23@testmail.com', name: '岡田 秀樹' },
  { email: 'goto.h24@testmail.com', name: '後藤 博文' },
  { email: 'murakami.m25@testmail.com', name: '村上 真' },
  { email: 'kondo.k26@testmail.com', name: '近藤 幸一' },
  { email: 'ishii.m27@testmail.com', name: '石井 正人' },
  { email: 'sakamoto.t28@testmail.com', name: '坂本 智之' },
  { email: 'endo.r29@testmail.com', name: '遠藤 良' },
  { email: 'aoki.y30@testmail.com', name: '青木 雄一' },
  { email: 'fujii.m31@testmail.com', name: '藤井 学' },
  { email: 'nishimura.k32@testmail.com', name: '西村 和也' },
  { email: 'fukuda.s33@testmail.com', name: '福田 俊' },
  { email: 'ota.i34@testmail.com', name: '太田 一郎' },
  { email: 'miura.k35@testmail.com', name: '三浦 圭' },
  { email: 'okamoto.h36@testmail.com', name: '岡本 広' },
  { email: 'matsuda.j37@testmail.com', name: '松田 淳' },
  { email: 'nakajima.r38@testmail.com', name: '中島 亮' },
  { email: 'harada.f39@testmail.com', name: '原田 文夫' },
  { email: 'ogawa.t40@testmail.com', name: '小川 武' },
  // チーム3: 真岡スターズ（20名）
  { email: 'kubota.h41@testmail.com', name: '久保田 英明' },
  { email: 'kikuchi.t42@testmail.com', name: '菊地 正' },
  { email: 'nomura.k43@testmail.com', name: '野村 勝利' },
  { email: 'arai.s44@testmail.com', name: '新井 伸一' },
  { email: 'morita.k45@testmail.com', name: '森田 健太' },
  { email: 'kudo.a46@testmail.com', name: '工藤 哲' },
  { email: 'uchida.h47@testmail.com', name: '内田 洋' },
  { email: 'sakurai.k48@testmail.com', name: '桜井 一成' },
  { email: 'ueda.g49@testmail.com', name: '上田 剛' },
  { email: 'yokoyama.y50@testmail.com', name: '横山 裕也' },
  { email: 'miyazaki.m51@testmail.com', name: '宮崎 充' },
  { email: 'kaneko.t52@testmail.com', name: '金子 友也' },
  { email: 'ando.y53@testmail.com', name: '安藤 義人' },
  { email: 'ono.s54@testmail.com', name: '大野 聡' },
  { email: 'hirano.k55@testmail.com', name: '平野 慶' },
  { email: 'taniguchi.m56@testmail.com', name: '谷口 学' },
  { email: 'imai.a57@testmail.com', name: '今井 輝' },
  { email: 'kawano.m58@testmail.com', name: '河野 信' },
  { email: 'sugiyama.h59@testmail.com', name: '杉山 宏' },
  { email: 'abe.k60@testmail.com', name: '阿部 研一' },
];

async function createUser(user, index) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
      'apikey': SERVICE_ROLE_KEY,
    },
    body: JSON.stringify({
      email: user.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: user.name },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error(`❌ [${index + 1}] ${user.email}: ${err}`);
    return null;
  }

  const data = await res.json();
  console.log(`✅ [${index + 1}/60] ${user.email} → ${data.id}`);
  return data.id;
}

async function main() {
  console.log('=== テストユーザー一括作成 ===');
  console.log(`URL: ${SUPABASE_URL}`);
  console.log(`ユーザー数: ${users.length}`);
  console.log('');

  const results = [];
  for (let i = 0; i < users.length; i++) {
    const id = await createUser(users[i], i);
    results.push({ ...users[i], id });
    // レート制限対策: 100ms待機
    await new Promise(r => setTimeout(r, 100));
  }

  const success = results.filter(r => r.id).length;
  const failed = results.filter(r => !r.id).length;
  
  console.log('');
  console.log(`=== 完了: ${success}成功 / ${failed}失敗 ===`);
  
  if (failed > 0) {
    console.log('失敗したユーザー:');
    results.filter(r => !r.id).forEach(r => console.log(`  - ${r.email}`));
  }
}

main().catch(console.error);
