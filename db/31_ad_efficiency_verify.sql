-- 광고 효율 테이블 점검(읽기 전용). 결과가 모두 true이면 정상.
select
  (select count(*) = 4 from pg_tables where schemaname = 'public' and tablename in ('ad_performance', 'sale_ad_attribution', 'ad_experiments', 'ad_import_batches')) as tables_exist,
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public' and tablename in ('ad_performance', 'sale_ad_attribution', 'ad_experiments', 'ad_import_batches')) as rls_on,
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('ad_performance', 'sale_ad_attribution', 'ad_experiments', 'ad_import_batches')
              and column_name ~* '(name$|phone|tel|mobile|email|owner|customer)' and column_name not in ('campaign_name', 'ad_group_name', 'name', 'file_name')) as no_personal_columns,
  (select count(*) = 0 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon' and table_name in ('ad_performance', 'sale_ad_attribution', 'ad_experiments', 'ad_import_batches')) as anon_has_no_access;
