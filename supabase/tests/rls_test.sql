-- Privacy and ordering-rule checks. Run with scripts/test-db.sh.
\set ON_ERROR_STOP on

-- Supabase grants table access to these roles by default; RLS then filters.
grant all on all tables in schema public to anon, authenticated;
grant usage on all sequences in schema public to anon, authenticated;

create or replace function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
$$;

create or replace function pg_temp.expect_error(stmt text, label text) returns void
language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL (expected an error): %', label;
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok: % (%)', label, sqlerrm;
end;
$$;

create or replace function pg_temp.check(cond boolean, label text) returns void
language plpgsql as $$
begin
  if not cond then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end;
$$;

-- Sign-ups ----------------------------------------------------------------
select pg_temp.expect_error(
  $q$insert into auth.users (email, raw_user_meta_data)
     values ('x@example.com', '{"invite_code":"WRONG","full_name":"X","phone":"1","unit":"1"}')$q$,
  'sign-up with a wrong invitation code is rejected');

do $$
declare c text := (select code from public.invite_codes);
begin
  insert into auth.users (id, email, raw_user_meta_data) values
   ('00000000-0000-0000-0000-00000000000a', 'admin@example.com',
    jsonb_build_object('invite_code', lower(c), 'full_name', 'Admin', 'phone', '555-0100', 'unit', '101')),
   ('00000000-0000-0000-0000-00000000000b', 'alice@example.com',
    jsonb_build_object('invite_code', c, 'full_name', 'Alice', 'phone', '555-0101', 'unit', '202')),
   ('00000000-0000-0000-0000-00000000000c', 'bob@example.com',
    jsonb_build_object('invite_code', c, 'full_name', 'Bob', 'phone', '555-0102', 'unit', '303'));
end $$;
update public.profiles set role = 'admin' where email = 'admin@example.com';
select pg_temp.check((select count(*) from public.profiles) = 3, 'valid sign-ups create profiles');

-- Residents ---------------------------------------------------------------
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');

select pg_temp.check(extract(dow from (public.current_week()).delivery_date) = 6,
  'current week is delivered on a Saturday');
select pg_temp.check((select count(*) from public.weeks) = 1, 'current_week is created once');
select public.current_week();
select pg_temp.check((select count(*) from public.weeks) = 1, 'calling current_week again reuses the week');

-- Make sure the test week is still open, whatever time the tests run.
reset role;
update public.weeks set cutoff_at = now() + interval '1 day';
set role authenticated;

select public.place_order((public.current_week()).id, 2);
select public.place_order((public.current_week()).id, 3);
select pg_temp.check((select quantity from public.orders) = 3, 'resident can change their order');

select pg_temp.expect_error(
  $q$select public.place_order((public.current_week()).id, 99)$q$,
  'quantity above the maximum is rejected');
select pg_temp.expect_error(
  $q$insert into public.orders (week_id, resident_id, quantity)
     values ((public.current_week()).id, '00000000-0000-0000-0000-00000000000b', 1)$q$,
  'resident cannot write orders directly');
select pg_temp.check((select count(*) from public.invite_codes) = 0, 'resident cannot read the invitation code');
select pg_temp.expect_error($q$select public.mark_delivered(1)$q$, 'resident cannot mark delivered');
select pg_temp.expect_error($q$select public.regenerate_invite_code()$q$, 'resident cannot change the invitation code');

update public.profiles set role = 'admin', unit = '204' where id = auth.uid();
select pg_temp.check((select role from public.profiles where id = auth.uid()) = 'resident',
  'resident cannot make themselves admin');
select pg_temp.check((select unit from public.profiles where id = auth.uid()) = '204',
  'resident can edit their own details');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.place_order((public.current_week()).id, 1);
select pg_temp.check((select count(*) from public.orders) = 1, 'Bob sees only his own order');
select pg_temp.check((select count(*) from public.profiles) = 1, 'Bob sees only his own profile');
update public.orders set quantity = 50;
select pg_temp.check((select quantity from public.orders) = 1, 'Bob cannot edit orders directly');

-- Admin -------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from public.orders) = 2, 'admin sees every order');
select pg_temp.check((select sum(quantity) from public.orders) = 4, 'admin sees the weekly total');
select pg_temp.check((select count(*) from public.profiles) = 3, 'admin sees every resident');
select pg_temp.check((select count(*) from public.invite_codes) = 1, 'admin can read the invitation code');
update public.orders set picked_up = true where quantity = 1;
select pg_temp.check((select count(*) from public.orders where picked_up) = 1, 'admin can tick picked up');

-- Cutoff ------------------------------------------------------------------
update public.weeks set cutoff_at = now() - interval '1 minute';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($q$select public.place_order((public.current_week()).id, 1)$q$,
  'orders after the cutoff are rejected');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((public.mark_delivered((public.current_week()).id)).status = 'delivered',
  'admin can mark the week delivered');

-- Deactivated resident ------------------------------------------------------
update public.weeks set status = 'open', cutoff_at = now() + interval '1 day';
update public.profiles set active = false where email = 'bob@example.com';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($q$select public.place_order((public.current_week()).id, 1)$q$,
  'deactivated resident cannot order');

-- Email sync ----------------------------------------------------------------
reset role;
update auth.users set email = 'alice2@example.com' where email = 'alice@example.com';
select pg_temp.check((select email from public.profiles where full_name = 'Alice') = 'alice2@example.com',
  'profile email follows a login email change');

-- Anonymous visitors ---------------------------------------------------------
set role anon;
select pg_temp.as_user(null);
select pg_temp.check((select count(*) from public.orders) = 0, 'signed-out visitors see no orders');
select pg_temp.check((select count(*) from public.profiles) = 0, 'signed-out visitors see no residents');
select pg_temp.expect_error($q$select public.current_week()$q$, 'signed-out visitors cannot open a week');
reset role;

\echo 'ALL CHECKS PASSED'
