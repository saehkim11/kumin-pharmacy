-- 판매에 손님(보호자)을 선택으로 연결. 2026-12-06 추가(기존 sales·sale_items·rpc_create_sale은 바꾸지 않는다).
create table public.sale_customers (
  sale_id bigint primary key references public.sales (id) on delete cascade,
  owner_id bigint not null references public.owners (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id)
);
create index on public.sale_customers (owner_id);

alter table public.sale_customers enable row level security;
revoke all on public.sale_customers from anon, authenticated;
grant select on public.sale_customers to authenticated;
create policy sale_customers_staff_read on public.sale_customers for select to authenticated
  using ((select public.is_staff()));

-- 보호자를 골랐으면 그 보호자, 아니면 이름(+전화)으로 같은 보호자를 찾고 없으면 새로 만든다.
-- 이미 연결된 판매는 기존 보호자 번호를 그대로 돌려준다(중복 호출 안전).
create or replace function public.rpc_attach_sale_customer(
  p_sale_id bigint, p_owner_id bigint default null, p_owner_name text default null, p_phone text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_owner_name, ''));
  v_phone text := public.normalized_phone(p_phone);
  v_owner_id bigint;
begin
  if not public.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_sale_id is null or not exists (select 1 from public.sales where id = p_sale_id) then raise exception 'sale not found'; end if;
  select owner_id into v_owner_id from public.sale_customers where sale_id = p_sale_id;
  if found then return v_owner_id; end if;

  if p_owner_id is not null then
    if not exists (select 1 from public.owners where id = p_owner_id) then raise exception 'owner not found'; end if;
    v_owner_id := p_owner_id;
  else
    if v_name = '' or char_length(v_name) > 40 then raise exception 'owner name required'; end if;
    select id into v_owner_id from public.owners
    where name = v_name and public.normalized_phone(phone) is not distinct from v_phone
    order by id limit 1;
    if v_owner_id is null then
      insert into public.owners (name, phone) values (v_name, v_phone) returning id into v_owner_id;
    end if;
  end if;

  insert into public.sale_customers (sale_id, owner_id, created_by) values (p_sale_id, v_owner_id, auth.uid())
  on conflict (sale_id) do nothing;
  select owner_id into v_owner_id from public.sale_customers where sale_id = p_sale_id;
  return v_owner_id;
end;
$$;
revoke all on function public.rpc_attach_sale_customer(bigint, bigint, text, text) from public, anon;
grant execute on function public.rpc_attach_sale_customer(bigint, bigint, text, text) to authenticated;
