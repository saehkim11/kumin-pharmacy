-- db/40 시험. 마지막에 일부러 오류를 내어 모두 되돌린다. 'VERIFY_OK'가 보이면 통과.
do $$
declare v_a int; v_b int; v_failed boolean; v_row record; v_sale bigint; v_n numeric;
begin
  perform set_config('request.jwt.claims', '{"sub":"f578b4a5-7649-4d0a-8279-afaf5afe48b6","role":"authenticated"}', true);
  perform set_config('role', 'authenticated', true);
  v_a := public.rpc_create_product('  시험 사료 A ', '사료', 25000);
  v_b := public.rpc_create_product('시험용품B', '용품', 3000);
  if v_a = v_b then raise exception 'FAIL same id'; end if;
  perform set_config('role', 'postgres', true);
  select p.code, p.name, p.sale_price, p.track_stock, c.name cat into v_row from public.products p join public.product_categories c on c.id = p.category_id where p.id = v_a;
  if v_row.name <> '시험 사료 A' or v_row.cat <> '사료' or v_row.sale_price <> 25000 or v_row.track_stock or v_row.code !~ '^NEW-[0-9]{4}$' then raise exception 'FAIL row %', v_row; end if;
  perform set_config('role', 'authenticated', true);
  v_failed := false;
  begin perform public.rpc_create_product('시험사료a', '사료', 1); exception when sqlstate '23505' then v_failed := true; end;
  if not v_failed then raise exception 'FAIL duplicate accepted'; end if;
  v_failed := false;
  begin perform public.rpc_create_product('', '사료', 1); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL empty name'; end if;
  v_failed := false;
  begin perform public.rpc_create_product('시험x', '의약품', 1); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL bad category'; end if;
  v_failed := false;
  begin perform public.rpc_create_product('시험y', '간식', -1); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL negative price'; end if;
  v_sale := public.rpc_create_sale(gen_random_uuid(), 'cash', jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 2)));
  perform set_config('role', 'postgres', true);
  select total_amount into v_n from public.sales where id = v_sale;
  if v_n <> 50000 then raise exception 'FAIL sale total %', v_n; end if;
  perform set_config('role', 'anon', true);
  v_failed := false;
  begin perform public.rpc_create_product('익명', '사료', 1); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL anon allowed'; end if;
  raise exception 'VERIFY_OK';
end $$;
