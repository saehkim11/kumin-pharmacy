-- db/38 시험(적용 뒤 또는 적용 전 함께 실행). 마지막에 일부러 오류를 내어 모두 되돌린다. 'VERIFY_OK'가 보이면 통과.
do $$
declare
  v_s1 bigint; v_s2 bigint; v_s3 bigint; v_a bigint; v_b bigint; v_n int; v_failed boolean;
begin
  insert into public.sales (receipt_no, payment_method, total_amount) values ('T-VERIFY-1', 'cash', 0) returning id into v_s1;
  insert into public.sales (receipt_no, payment_method, total_amount) values ('T-VERIFY-2', 'cash', 0) returning id into v_s2;
  insert into public.sales (receipt_no, payment_method, total_amount) values ('T-VERIFY-3', 'cash', 0) returning id into v_s3;
  perform set_config('request.jwt.claims', '{"sub":"f578b4a5-7649-4d0a-8279-afaf5afe48b6","role":"authenticated"}', true);
  perform set_config('role', 'authenticated', true);

  v_a := public.rpc_attach_sale_customer(v_s1, null, '  시험손님  ', '010-1111-2222');
  if v_a is null then raise exception 'FAIL new owner'; end if;
  if public.rpc_attach_sale_customer(v_s1, null, '다른이름', null) <> v_a then raise exception 'FAIL idempotent'; end if;
  v_b := public.rpc_attach_sale_customer(v_s2, null, '시험손님', '1111-2222');
  if v_b <> v_a then raise exception 'FAIL same owner reuse (old phone format)'; end if;
  select count(*) into v_n from public.owners where name = '시험손님';
  if v_n <> 1 then raise exception 'FAIL duplicate owner %', v_n; end if;
  if public.rpc_attach_sale_customer(v_s3, v_a) <> v_a then raise exception 'FAIL pick owner'; end if;
  select count(*) into v_n from public.sale_customers where owner_id = v_a;
  if v_n <> 3 then raise exception 'FAIL rows %', v_n; end if;

  v_failed := false;
  begin perform public.rpc_attach_sale_customer(999999999, null, '없는판매', null); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL missing sale accepted'; end if;
  perform set_config('role', 'postgres', true);
  insert into public.sales (receipt_no, payment_method, total_amount) values ('T-VERIFY-4', 'cash', 0) returning id into v_s1;
  perform set_config('role', 'authenticated', true);
  v_failed := false;
  begin perform public.rpc_attach_sale_customer(v_s1, null, '', null); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL empty name accepted'; end if;
  v_failed := false;
  begin perform public.rpc_attach_sale_customer(v_s1, 999999999); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL missing owner accepted'; end if;

  perform set_config('role', 'anon', true);
  v_failed := false;
  begin perform public.rpc_attach_sale_customer(v_s1, v_a); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL anon allowed'; end if;
  raise exception 'VERIFY_OK';
end $$;
