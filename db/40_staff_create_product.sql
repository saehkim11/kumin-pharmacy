-- 직원이 목록에 없는 사료·용품·간식을 판매 중에 바로 상품으로 등록. 2026-12-06 추가(기존 표·권한 규칙은 바꾸지 않는다).
-- products는 관리자만 쓸 수 있으므로, 이 함수가 이름·종류·가격만 받아 새 상품 한 줄을 만든다(수정·삭제는 하지 못함).
-- 재고 관리는 꺼 둔 채(track_stock=false) 만든다: 입고 전에도 판매가 막히지 않고, 재고·원가는 나중에 관리자가 켠다.
-- 같은 이름(띄어쓰기·대소문자 무시)이 이미 있으면 'duplicate product'(23505)로 거절한다.
create or replace function public.rpc_create_product(p_name text, p_category text, p_price numeric)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_key text := lower(regexp_replace(btrim(coalesce(p_name, '')), '\s', '', 'g'));
  v_cat_id integer;
  v_seq integer;
  v_id integer;
begin
  if not public.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_name = '' or char_length(v_name) > 100 then raise exception 'product name required'; end if;
  if p_category is null or p_category not in ('사료', '용품', '간식') then raise exception 'invalid category'; end if;
  if p_price is null or p_price < 0 or p_price > 100000000 then raise exception 'invalid price'; end if;
  perform pg_advisory_xact_lock(hashtext('product_code'));
  if exists (select 1 from public.products where lower(regexp_replace(btrim(name), '\s', '', 'g')) = v_key) then
    raise exception 'duplicate product' using errcode = '23505';
  end if;
  -- id는 자동 번호가 아니라서 가장 큰 번호 + 1을 쓴다(위의 잠금으로 동시에 겹치지 않게 한다).
  insert into public.product_categories (id, name, group_name)
  select (select coalesce(max(id), 0) from public.product_categories) + 1, '용품', 'supply'
  where not exists (select 1 from public.product_categories where name = '용품');
  insert into public.product_categories (id, name, group_name)
  select (select coalesce(max(id), 0) from public.product_categories) + 1, '간식', 'feed'
  where not exists (select 1 from public.product_categories where name = '간식');
  select id into v_cat_id from public.product_categories where name = p_category;
  select coalesce(max(substr(code, 5)::int), 0) + 1 into v_seq from public.products where code ~ '^NEW-[0-9]+$';
  insert into public.products (id, code, name, category_id, target_animal, sale_price, track_stock, track_expiry, active)
  values ((select coalesce(max(id), 0) + 1 from public.products), 'NEW-' || lpad(v_seq::text, 4, '0'), v_name, v_cat_id, 'all', round(p_price), false, false, true)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.rpc_create_product(text, text, numeric) from public, anon;
grant execute on function public.rpc_create_product(text, text, numeric) to authenticated;
