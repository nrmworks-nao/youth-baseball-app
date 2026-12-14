-- スキーマの照合用フィンガープリント（Issue #141）
--
-- public スキーマの列・制約・インデックス・ポリシー・RLS・トリガ・関数・権限・enum・ビューと、
-- Storage のバケット設定・ポリシー、Realtime の公開テーブルを、「種類 対象 件数 ハッシュ」の行で返す。
-- 読み取りのみ（何も変更しない）。
--
-- 使い方: 比べたい 2 つの環境（本番と開発、開発とローカルなど）の SQL Editor / psql でそれぞれ実行し、
--         結果の行を比べる。同じ行は定義が同じ、違う行・片方にしかない行が差分。
-- 注意: 式の表記は PostgreSQL のメジャーバージョンで変わることがある。バージョンが違う環境どうしで
--       ハッシュが違ったときは、対象の定義を直接見比べて確かめること。関数は本体の空白を除いて
--       比べるが、コメントの違いは差分として出る。
with objs as (
  select 'COL' cat, c.relname tbl, a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),'') def
  from pg_attribute a join pg_class c on c.oid=a.attrelid and c.relkind='r' join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
  left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attnum>0 and not a.attisdropped
  union all select 'CON', c.relname, k.conname||':'||pg_get_constraintdef(k.oid) from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
  union all select 'IDX', tablename, indexname||':'||indexdef from pg_indexes where schemaname='public'
  union all select 'POL', schemaname||'.'||tablename, policyname||':'||cmd||':'||permissive||':'||array_to_string(roles,',')||':'||coalesce(qual,'')||':'||coalesce(with_check,'') from pg_policies where schemaname in ('public','storage')
  union all select 'RLS', c.relname, c.relrowsecurity::text||c.relforcerowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where c.relkind='r'
  union all select 'TRG', c.relname, t.tgname||':'||pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where not t.tgisinternal
  union all select 'FUN', p.proname, pg_get_function_identity_arguments(p.oid)||':'||pg_get_function_result(p.oid)||':'||p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||md5(regexp_replace(p.prosrc,'\s+','','g')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
  union all select 'FACL', p.proname, pg_get_function_identity_arguments(p.oid)||':'||has_function_privilege('anon',p.oid,'EXECUTE')::text||has_function_privilege('authenticated',p.oid,'EXECUTE')::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public' where p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype)
  union all select 'TACL', c.relname, has_table_privilege('anon',c.oid,'SELECT')::text||has_table_privilege('anon',c.oid,'INSERT')::text||has_table_privilege('authenticated',c.oid,'SELECT')::text||has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE')::text from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where c.relkind in ('r','v')
  union all select 'ENUM', t.typname, string_agg(e.enumlabel,',' order by e.enumsortorder) from pg_enum e join pg_type t on t.oid=e.enumtypid join pg_namespace n on n.oid=t.typnamespace and n.nspname='public' group by t.typname
  union all select 'VIEW', c.relname, md5(regexp_replace(pg_get_viewdef(c.oid),'\s+','','g'))||':'||coalesce(array_to_string(c.reloptions,','),'') from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where c.relkind='v'
  union all select 'BKT', id, public::text||':'||coalesce(file_size_limit::text,'')||':'||coalesce(array_to_string(allowed_mime_types,','),'') from storage.buckets
  union all select 'PUB', pubname, schemaname||'.'||tablename from pg_publication_tables where pubname='supabase_realtime'
)
select cat||' '||tbl||' n='||count(*)||' '||left(md5(string_agg(def, E'\n' order by def)),8) as line from objs group by cat, tbl order by 1;
