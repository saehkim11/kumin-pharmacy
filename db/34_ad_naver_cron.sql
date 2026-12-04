-- 네이버 광고 성과 자동 저장(한국 시간 08:30·12:30·20:30). 2026-12-03 적용(마이그레이션 3개: prep, upsert, schedule).
-- 기존 표·권한 규칙은 바꾸지 않는다. 새로 만든 것: 확장(pg_cron, pg_net), vault 비밀 문구, DB 함수 2개, 예약 3개.
-- 비밀 문구는 DB 안에서 무작위로 만들며 어디에도 출력하지 않는다(예약 실행 때 vault에서 바로 읽는다).
-- 서버 함수: supabase/functions/ad-sync-naver-cron (verify_jwt=false, 비밀 문구로 확인). mapping.mjs는 ad-sync-naver 것과 같은 복사본이다.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ad_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ad_cron_secret', '네이버 광고 자동 저장 호출 확인용');
  end if;
end $$;

-- 서버 함수가 받은 문구가 맞는지 확인한다. 서비스 역할만 부를 수 있다.
create or replace function public.ad_cron_secret_ok(candidate text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'ad_cron_secret' and decrypted_secret = candidate and candidate <> '');
$$;
revoke all on function public.ad_cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.ad_cron_secret_ok(text) to service_role;

-- 네이버 성과 저장. platform은 'naver'로 고정이고, source_type이 'api'인 줄만 새로 고친다(직접 입력·CSV 줄은 그대로).
-- ad_performance 표 자체의 권한은 바꾸지 않고 이 함수만 서비스 역할에 열어 준다.
create or replace function public.ad_cron_upsert_naver(rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare saved integer;
begin
  with src as (
    select * from jsonb_to_recordset(rows) as x(perf_date date, campaign_name text, target_region text, impressions integer, clicks integer, spend numeric, conversions integer, synced_at timestamptz)
  ), up as (
    insert into public.ad_performance (perf_date, platform, campaign_name, ad_group_name, creative_or_keyword, target_region, time_slot, impressions, clicks, spend, inquiries, calls, directions, coupon_uses, conversions, source_type, synced_at)
    select perf_date, 'naver', campaign_name, '', '', coalesce(nullif(target_region, ''), '기타'), 'all', impressions, clicks, spend, 0, 0, 0, 0, conversions, 'api', synced_at from src
    on conflict (perf_date, platform, campaign_name, ad_group_name, creative_or_keyword, target_region, time_slot)
    do update set impressions = excluded.impressions, clicks = excluded.clicks, spend = excluded.spend, conversions = excluded.conversions, synced_at = excluded.synced_at
    where public.ad_performance.source_type = 'api'
    returning 1
  )
  select count(*) into saved from up;
  return saved;
end;
$$;
revoke all on function public.ad_cron_upsert_naver(jsonb) from public, anon, authenticated;
grant execute on function public.ad_cron_upsert_naver(jsonb) to service_role;

-- 예약(UTC 기준: 한국 08:30 = 23:30, 12:30 = 03:30, 20:30 = 11:30). 이름: ad-naver-sync-0830 / -1230 / -2030
-- 각 예약이 실행하는 문장:
--   select net.http_post(
--     url := 'https://<프로젝트 주소>/functions/v1/ad-sync-naver-cron',
--     headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='ad_cron_secret')),
--     body := '{}'::jsonb, timeout_milliseconds := 60000);
-- 등록: select cron.schedule('ad-naver-sync-0830', '30 23 * * *', $job$ ...위 문장... $job$);  (1230은 '30 3 * * *', 2030은 '30 11 * * *')
-- 끄기: select cron.unschedule('ad-naver-sync-0830'); (나머지도 같은 방식)
