-- 이미 등록된 보호자에게 새 반려동물을 붙인다. 2026-12-06 추가(기존 표·권한 규칙·rpc_create_pet은 바꾸지 않는다).
-- 같은 보호자에게 같은 이름이 이미 있으면 새로 만들지 않고 'duplicate pet'(23505)으로 거절한다(띄어쓰기·대소문자 무시).
create or replace function public.rpc_create_pet_for_owner(
  p_owner_id bigint, p_pet_name text, p_species text, p_breed text, p_sex text,
  p_neutered boolean, p_birth_date date, p_coat_color text, p_weight_kg numeric
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pet_name text := btrim(coalesce(p_pet_name, ''));
  v_key text := lower(regexp_replace(btrim(coalesce(p_pet_name, '')), '\s', '', 'g'));
  v_pet_id bigint;
begin
  if not public.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_owner_id is null or not exists (select 1 from public.owners where id = p_owner_id) then raise exception 'owner not found'; end if;
  if v_pet_name = '' then raise exception 'pet name required'; end if;
  if p_species is null or p_species not in ('dog', 'cat', 'unknown') then raise exception 'invalid species'; end if;
  if p_sex is not null and p_sex not in ('male', 'female', 'unknown') then raise exception 'invalid sex'; end if;
  if exists (select 1 from public.pets where owner_id = p_owner_id and lower(regexp_replace(btrim(name), '\s', '', 'g')) = v_key) then
    raise exception 'duplicate pet' using errcode = '23505';
  end if;

  insert into public.pets (owner_id, name, species, breed, sex, neutered, birth_date, coat_color, weight_kg)
  values (p_owner_id, v_pet_name, p_species, nullif(btrim(coalesce(p_breed, '')), ''),
          coalesce(p_sex, 'unknown'), p_neutered, p_birth_date,
          nullif(btrim(coalesce(p_coat_color, '')), ''), p_weight_kg)
  returning id into v_pet_id;

  return v_pet_id;
end;
$$;
revoke all on function public.rpc_create_pet_for_owner(bigint, text, text, text, text, boolean, date, text, numeric) from public, anon;
grant execute on function public.rpc_create_pet_for_owner(bigint, text, text, text, text, boolean, date, text, numeric) to authenticated;
