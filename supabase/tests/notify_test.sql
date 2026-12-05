-- Checks which emails are due when, and who receives them. Times below are
-- UTC; Toronto is UTC-5 in December.
\set ON_ERROR_STOP on
create or replace function pg_temp.check(cond boolean, label text) returns void
language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end;
$$;
create or replace function pg_temp.due(t timestamptz) returns text language sql as $$
  select coalesce(string_agg(kind, ',' order by kind), '') from public.due_notifications(t);
$$;
create or replace function pg_temp.claim_all(t timestamptz) returns void language sql as $$
  select public.claim_notification(week_id, kind) from public.due_notifications(t);
$$;
create or replace function pg_temp.who(t timestamptz, k text) returns text language sql as $$
  select coalesce(string_agg(r.full_name, ',' order by r.full_name), '')
  from public.notification_recipients((public.ensure_week(t)).id, k) r;
$$;

truncate public.weeks cascade;
delete from auth.users;
update public.settings set reminders_enabled = true;

do $$
declare c text := (select code from public.invite_codes);
begin
  insert into auth.users (id, email, raw_user_meta_data) values
   ('00000000-0000-0000-0000-0000000000a1', 'org@example.com',  jsonb_build_object('invite_code', c, 'full_name', 'Olga Organizer', 'phone', '1', 'unit', '101')),
   ('00000000-0000-0000-0000-0000000000a2', 'ann@example.com',  jsonb_build_object('invite_code', c, 'full_name', 'Ann', 'phone', '1', 'unit', '202')),
   ('00000000-0000-0000-0000-0000000000a3', 'ben@example.com',  jsonb_build_object('invite_code', c, 'full_name', 'Ben', 'phone', '1', 'unit', '303')),
   ('00000000-0000-0000-0000-0000000000a4', 'cat@example.com',  jsonb_build_object('invite_code', c, 'full_name', 'Cat', 'phone', '1', 'unit', '404')),
   ('00000000-0000-0000-0000-0000000000a5', 'dan@example.com',  jsonb_build_object('invite_code', c, 'full_name', 'Dan', 'phone', '1', 'unit', '505'));
end $$;
update public.profiles set role = 'admin' where full_name = 'Olga Organizer';
update public.profiles set reminders = false where full_name = 'Cat';
update public.profiles set active = false where full_name = 'Dan';

-- Week delivered Saturday Dec 12, 2026
select pg_temp.check((public.ensure_week('2026-12-06 13:00Z')).delivery_date = '2026-12-12', 'Sunday belongs to the coming Saturday');
select pg_temp.check((public.ensure_week('2026-12-06 13:00Z')).cutoff_at = '2026-12-12 17:00Z', 'cutoff is Saturday noon Toronto time');
select pg_temp.check(pg_temp.due('2026-12-06 13:00Z') = '', 'nothing due Sunday 8 AM');
select pg_temp.check(pg_temp.due('2026-12-06 14:30Z') = 'open', '"ordering open" due Sunday 9:30 AM');
select pg_temp.check(pg_temp.who('2026-12-06 14:30Z', 'open') = 'Ann,Ben,Cat,Olga Organizer', 'open email goes to all active residents');
select pg_temp.claim_all('2026-12-06 14:30Z');
select pg_temp.check(pg_temp.due('2026-12-06 14:45Z') = '', 'open email is not sent twice');
select pg_temp.check(not public.claim_notification((public.ensure_week('2026-12-06 14:45Z')).id, 'open'), 'a second claim is refused');

-- Ann orders 2, Ben orders 0 (decided to skip)
insert into public.orders (week_id, resident_id, quantity)
select w.id, p.id, q from (values ('Ann', 2), ('Ben', 0)) v(n, q)
join public.profiles p on p.full_name = v.n, public.weeks w where w.delivery_date = '2026-12-12';

select pg_temp.check(pg_temp.due('2026-12-11 22:30Z') = '', 'no reminder Friday 5:30 PM');
select pg_temp.check(pg_temp.due('2026-12-11 23:30Z') = 'reminder', 'reminder due Friday 6:30 PM');
select pg_temp.check(pg_temp.who('2026-12-11 23:30Z', 'reminder') = 'Olga Organizer',
  'reminder skips people who ordered, chose zero, opted out or are paused');
update public.settings set reminders_enabled = false;
select pg_temp.check(pg_temp.due('2026-12-11 23:30Z') = '', 'no reminder when the admin turns reminders off');
update public.settings set reminders_enabled = true;
select pg_temp.claim_all('2026-12-11 23:30Z');

select pg_temp.check(pg_temp.due('2026-12-12 16:59Z') = '', 'nothing due just before the cutoff');
select pg_temp.check(pg_temp.due('2026-12-12 17:05Z') = 'closed', '"orders closed" due at the cutoff');
select pg_temp.check(pg_temp.who('2026-12-12 17:05Z', 'closed') = 'Olga Organizer', 'closed email goes to the admin only');
select pg_temp.claim_all('2026-12-12 17:05Z');

update public.weeks set status = 'delivered', delivered_at = '2026-12-12 19:00Z' where delivery_date = '2026-12-12';
select pg_temp.check(pg_temp.due('2026-12-12 19:01Z') = 'delivered', '"eggs are here" due once delivered');
select pg_temp.check(pg_temp.who('2026-12-12 19:01Z', 'delivered') = 'Ann', 'delivery email goes only to people who ordered');
select pg_temp.claim_all('2026-12-12 19:01Z');
select pg_temp.check(pg_temp.due('2026-12-12 19:30Z') = '', 'delivery email is not sent twice');

-- Next week opens on its own
select pg_temp.check((public.ensure_week('2026-12-13 14:30Z')).delivery_date = '2026-12-19', 'Sunday starts the next week');
select pg_temp.check(pg_temp.due('2026-12-13 14:30Z') = 'open', 'next week''s open email is due');

-- Skipped week: no emails
update public.weeks set status = 'skipped' where delivery_date = '2026-12-19';
select pg_temp.check(pg_temp.due('2026-12-18 23:30Z') = '', 'a skipped week sends nothing');

-- Daylight saving: noon stays noon
select pg_temp.check((public.ensure_week('2027-03-15 12:00Z')).cutoff_at = '2027-03-20 16:00Z', 'cutoff stays at noon after clocks change');

-- Residents cannot call the sender's functions
set role authenticated;
do $$ begin
  perform public.due_notifications();
  raise exception 'FAIL: residents must not call due_notifications';
exception when insufficient_privilege then raise notice 'ok: residents cannot call the sender''s functions';
end $$;
reset role;

\echo 'ALL NOTIFICATION CHECKS PASSED'
