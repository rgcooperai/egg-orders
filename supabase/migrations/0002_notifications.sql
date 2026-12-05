-- Egg Orders: email notifications.
-- Decides which emails are due and to whom. The "notify" function sends them
-- and is called every 15 minutes (see supabase/setup/schedule.sql) and right
-- after the admin taps "Eggs are here".
--
-- Schedule, in the building's time zone:
--   open      Sunday 9:00 AM        all active residents
--   reminder  Friday 6:00 PM        residents who have not ordered (if enabled)
--   closed    at the cutoff         the admin, with the total and pickup list
--   delivered when the admin taps   residents who ordered

-- ---------------------------------------------------------------------------
-- Weeks: split the week-creation logic out so the scheduler can use it too.
-- ---------------------------------------------------------------------------

create or replace function public.ensure_week(p_now timestamptz default now())
returns public.weeks
language plpgsql security definer set search_path = public
as $$
declare
  s      public.settings;
  today  date;
  target date;
  w      public.weeks;
begin
  select * into s from public.settings where id = 1;
  today  := (p_now at time zone s.timezone)::date;
  target := today + ((s.cutoff_dow - extract(dow from today)::int + 7) % 7);

  select * into w from public.weeks where delivery_date = target;
  if not found then
    insert into public.weeks (delivery_date, cutoff_at, price_per_dozen)
    values (target, (target + s.cutoff_time) at time zone s.timezone, s.price_per_dozen)
    on conflict (delivery_date) do nothing;
    select * into w from public.weeks where delivery_date = target;
  end if;
  return w;
end;
$$;

create or replace function public.current_week()
returns public.weeks
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  return public.ensure_week();
end;
$$;

-- ---------------------------------------------------------------------------
-- Log of emails sent, one row per week and kind, so nothing goes out twice.
-- ---------------------------------------------------------------------------

create table public.notifications_log (
  week_id    bigint not null references public.weeks (id) on delete cascade,
  kind       text   not null check (kind in ('open', 'reminder', 'closed', 'delivered')),
  sent_at    timestamptz not null default now(),
  recipients int,
  primary key (week_id, kind)
);
alter table public.notifications_log enable row level security;
create policy "admin reads notification log" on public.notifications_log
  for select to authenticated using (public.is_admin());

-- Which emails are due right now for the current week.
-- p_now exists for testing; the sender always uses the real time.
create or replace function public.due_notifications(p_now timestamptz default now())
returns table (week_id bigint, kind text)
language plpgsql security definer set search_path = public
as $$
declare
  s        public.settings;
  w        public.weeks;
  open_at  timestamptz;
  remind_at timestamptz;
begin
  select * into s from public.settings where id = 1;
  w := public.ensure_week(p_now);
  open_at   := ((w.delivery_date - 6) + time '09:00') at time zone s.timezone;
  remind_at := ((w.delivery_date - 1) + time '18:00') at time zone s.timezone;

  return query
  select w.id, k.kind
  from (values
    ('open',      w.status = 'open' and p_now >= open_at and p_now < w.cutoff_at),
    ('reminder',  s.reminders_enabled and w.status = 'open' and p_now >= remind_at and p_now < w.cutoff_at),
    ('closed',    w.status <> 'skipped' and p_now >= w.cutoff_at and p_now < w.cutoff_at + interval '12 hours'),
    ('delivered', w.status = 'delivered' and w.delivered_at > p_now - interval '24 hours')
  ) as k (kind, due)
  where k.due
    and not exists (
      select 1 from public.notifications_log l where l.week_id = w.id and l.kind = k.kind
    );
end;
$$;

-- Who gets a given email, with what they ordered.
create or replace function public.notification_recipients(p_week_id bigint, p_kind text)
returns table (email text, full_name text, unit text, quantity int)
language sql stable security definer set search_path = public
as $$
  select p.email, p.full_name, p.unit, o.quantity
  from public.profiles p
  left join public.orders o on o.resident_id = p.id and o.week_id = p_week_id
  where p.active
    and p.email <> ''
    and case p_kind
      when 'open'      then true
      when 'reminder'  then p.reminders and o.id is null
      when 'closed'    then p.role = 'admin'
      when 'delivered' then coalesce(o.quantity, 0) > 0
      else false
    end
  order by p.unit;
$$;

-- Marks an email as sent. Returns false if another run already claimed it.
create or replace function public.claim_notification(p_week_id bigint, p_kind text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.notifications_log (week_id, kind) values (p_week_id, p_kind)
  on conflict do nothing;
  return found;
end;
$$;

-- Records how many were sent, or (with p_recipients null) releases the claim
-- after a failure so the next run retries.
create or replace function public.finish_notification(p_week_id bigint, p_kind text, p_recipients int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_recipients is null then
    delete from public.notifications_log where week_id = p_week_id and kind = p_kind;
  else
    update public.notifications_log set recipients = p_recipients
    where week_id = p_week_id and kind = p_kind;
  end if;
end;
$$;

-- Only the server-side sender may use these.
do $$
declare f text;
begin
  foreach f in array array[
    'public.ensure_week(timestamptz)',
    'public.due_notifications(timestamptz)',
    'public.notification_recipients(bigint, text)',
    'public.claim_notification(bigint, text)',
    'public.finish_notification(bigint, text, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Explicit table access for signed-in users (row-level security still decides
-- which rows), in case the project does not grant it automatically.
grant select, update on public.settings, public.profiles, public.weeks, public.orders to authenticated;
grant select on public.invite_codes, public.notifications_log to authenticated;
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;
