-- 반려동물 등록 서버 쪽 중복 방지. 2026-12-06 적용(승인: "서버에서도 거절").
-- 1) 전화번호 비교 도우미 normalized_phone: 010을 뺀 옛 번호(95018235)와 010-9501-8235를 같은 번호로 본다.
-- 2) rpc_create_pet: 보호자를 이름 + 같은 번호(표기가 달라도)로 찾고, 그 보호자에게 같은 이름(띄어쓰기·대소문자 무시)의 반려동물이 있으면 'duplicate pet'(23505)로 거절한다.
-- 함수 모양(인자·반환)과 권한은 그대로다. 표·권한 규칙은 바꾸지 않는다.
create or replace function public.normalized_phone(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d = '' then null
    when d like '82%' and length(d) >= 11 then (case when substr(d, 3) like '0%' then substr(d, 3) else '0' || substr(d, 3) end)
    when length(d) = 8 then '010' || d
    when d ~ '^10[0-9]{7,8}$' then '0' || d
    else d
  end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) s;
$$;
revoke all on function public.normalized_phone(text) from public, anon;
grant execute on function public.normalized_phone(text) to authenticated;

create or replace function public.rpc_create_pet(p_owner_name text, p_owner_phone text, p_pet_name text, p_species text, p_breed text, p_sex text, p_neutered boolean, p_birth_date date, p_coat_color text, p_weight_kg numeric)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner_name text := btrim(coalesce(p_owner_name, ''));
  v_owner_phone text := public.normalized_phone(p_owner_phone);
  v_pet_name text := btrim(coalesce(p_pet_name, ''));
  v_pet_key text := lower(regexp_replace(btrim(coalesce(p_pet_name, '')), '\s', '', 'g'));
  v_owner_id bigint;
  v_pet_id bigint;
begin
  if not public.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_owner_name = '' then raise exception 'owner name required'; end if;
  if v_pet_name = '' then raise exception 'pet name required'; end if;
  if p_species is null or p_species not in ('dog', 'cat', 'unknown') then raise exception 'invalid species'; end if;
  if p_sex is not null and p_sex not in ('male', 'female', 'unknown') then raise exception 'invalid sex'; end if;

  select id into v_owner_id from public.owners
  where name = v_owner_name and public.normalized_phone(phone) is not distinct from v_owner_phone
  order by id
  limit 1;

  if v_owner_id is null then
    insert into public.owners (name, phone) values (v_owner_name, v_owner_phone)
    returning id into v_owner_id;
  elsif exists (select 1 from public.pets where owner_id = v_owner_id and lower(regexp_replace(btrim(name), '\s', '', 'g')) = v_pet_key) then
    raise exception 'duplicate pet' using errcode = '23505';
  end if;

  insert into public.pets (owner_id, name, species, breed, sex, neutered, birth_date, coat_color, weight_kg)
  values (v_owner_id, v_pet_name, p_species, nullif(btrim(coalesce(p_breed, '')), ''),
          coalesce(p_sex, 'unknown'), p_neutered, p_birth_date,
          nullif(btrim(coalesce(p_coat_color, '')), ''), p_weight_kg)
  returning id into v_pet_id;

  return v_pet_id;
end;
$function$;
