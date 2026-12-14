#!/usr/bin/env bash
# 新規環境のブートストラップ検証（Issue #135）。
# 空のローカル PostgreSQL に supabase/migrations を先頭から順に流し、最後に supabase/seed.sql を流す。
# Supabase が用意するロール・スキーマ（auth / storage / realtime）は supabase-stubs.sql の最小スタブで代用する。
# マイグレーションは 1 ファイル = 1 トランザクションで適用する（Supabase の適用方法と同じ単位）。
#
# 使い方:
#   scripts/db-bootstrap/run.sh              # DB 名は ybh_bootstrap_check
#   PSQL="psql -h localhost -U postgres" scripts/db-bootstrap/run.sh
#
# 前提: ローカルの PostgreSQL に、DB を作成できるユーザーで接続できること。
# 注意: 対象の DB を作り直す（DROP DATABASE）。Supabase のプロジェクトには向けないこと。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DB="${BOOTSTRAP_DB:-ybh_bootstrap_check}"
PSQL="${PSQL:-psql}"

$PSQL -d postgres -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS ${DB}" -c "CREATE DATABASE ${DB}"
# Supabase の既定の search_path に合わせる（extensions スキーマの関数をスキーマ名なしで呼べるようにする）
$PSQL -d postgres -v ON_ERROR_STOP=1 -q -c "ALTER DATABASE ${DB} SET search_path = \"\$user\", public, extensions"
$PSQL -d "$DB" -v ON_ERROR_STOP=1 -q -1 -f "$ROOT/scripts/db-bootstrap/supabase-stubs.sql"

count=0
for f in "$ROOT"/supabase/migrations/*.sql; do
  if ! out=$($PSQL -d "$DB" -v ON_ERROR_STOP=1 -q -1 -f "$f" 2>&1); then
    echo "NG: $(basename "$f")"
    echo "$out"
    exit 1
  fi
  count=$((count + 1))
done
echo "OK: マイグレーション ${count} 件を適用"

if [ "${SKIP_SEED:-0}" = "1" ]; then
  exit 0
fi

SEED="$ROOT/supabase/seed.sql"

# 1) auth ユーザーがいない状態では、seed は例外で止まり何も書き込まないこと（本番への誤実行の歯止め）
if $PSQL -d "$DB" -v ON_ERROR_STOP=1 -q -1 -f "$SEED" >/dev/null 2>&1; then
  echo "NG: auth ユーザーがいないのに seed.sql が成功した"
  exit 1
fi
if [ "$($PSQL -d "$DB" -At -c "SELECT count(*) FROM public.teams")" != "0" ]; then
  echo "NG: 失敗した seed.sql が行を残している"
  exit 1
fi
echo "OK: auth ユーザーがいない状態では seed.sql は止まる"

# 2) seed 用の auth ユーザーを作る（実環境では create-dev-auth-users.mjs が行う）
$PSQL -d "$DB" -v ON_ERROR_STOP=1 -q -c "
  INSERT INTO auth.users (id, email)
  SELECT ('b0000000-0000-0000-0000-00000000000' || n)::uuid, 'seed' || n || '@example.com'
  FROM generate_series(1, 5) AS n"

# 3) seed を 2 回流し、2 回目で行が増えないことを確認する
counts_sql="SELECT string_agg(t || '=' || c, ' ' ORDER BY t) FROM (
  SELECT 'users' t, count(*) c FROM public.users
  UNION ALL SELECT 'teams', count(*) FROM public.teams
  UNION ALL SELECT 'team_members', count(*) FROM public.team_members
  UNION ALL SELECT 'team_admins', count(*) FROM public.team_members WHERE is_admin
  UNION ALL SELECT 'players', count(*) FROM public.players
  UNION ALL SELECT 'user_children', count(*) FROM public.user_children
  UNION ALL SELECT 'events', count(*) FROM public.events
  UNION ALL SELECT 'posts', count(*) FROM public.posts
  UNION ALL SELECT 'games', count(*) FROM public.games
  UNION ALL SELECT 'player_game_stats', count(*) FROM public.player_game_stats
  UNION ALL SELECT 'team_badges', count(*) FROM public.badge_definitions WHERE team_id IS NOT NULL
  UNION ALL SELECT 'player_badges', count(*) FROM public.player_badges
  UNION ALL SELECT 'shop_categories', count(*) FROM public.shop_categories
  UNION ALL SELECT 'shop_products', count(*) FROM public.shop_products
  UNION ALL SELECT 'shop_product_links', count(*) FROM public.shop_product_links
  UNION ALL SELECT 'team_pinned_products', count(*) FROM public.team_pinned_products
  UNION ALL SELECT 'fee_settings', count(*) FROM public.fee_settings
  UNION ALL SELECT 'platform_admins', count(*) FROM public.platform_admins
) s"
expected="events=3 fee_settings=1 games=1 platform_admins=1 player_badges=6 player_game_stats=5 players=5 posts=2 shop_categories=1 shop_product_links=6 shop_products=3 team_admins=1 team_badges=12 team_members=5 team_pinned_products=2 teams=1 user_children=3 users=5"

for i in 1 2; do
  if ! out=$($PSQL -d "$DB" -v ON_ERROR_STOP=1 -q -1 -f "$SEED" 2>&1); then
    echo "NG: seed.sql（${i} 回目）"
    echo "$out"
    exit 1
  fi
  actual=$($PSQL -d "$DB" -At -c "$counts_sql")
  if [ "$actual" != "$expected" ]; then
    echo "NG: seed.sql（${i} 回目）の件数が想定と違う"
    echo "  想定: $expected"
    echo "  実際: $actual"
    exit 1
  fi
done
echo "OK: seed.sql を 2 回適用（件数は 2 回とも想定どおり）"
