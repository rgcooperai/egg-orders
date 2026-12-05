-- Egg Orders: schema, privacy rules and server-side functions.
-- Run once in the Supabase SQL editor (or with `supabase db push`).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row of building-wide settings, readable by every signed-in resident.
create table public.settings (
  id               int primary key default 1 check (id = 1),
  price_per_dozen  numeric(6,2) not null default 0,
  cutoff_dow       int  not null default 6 check (cutoff_dow between 0 and 6), -- 0 = Sunday, 6 = Saturday
  cutoff_time      time not null default '12:00',
  timezone         text not null default 'America/Toronto',
  max_per_order    int  not null default 6 check (max_per_order > 0),
  reminders_enabled boolean not null default true
);
insert into public.settings (id) values (1);

-- The invitation code residents need to sign up. Only the admin can read it.
create table public.invite_codes (
  id    int primary key default 1 check (id = 1),
  code  text not null
);
insert into public.invite_codes (id, code)
values (1, upper(substr(md5(random()::text), 1, 8)));

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null,
  phone      text not null,
  email      text not null,
  unit       text not null,
  role       text not null default 'resident' check (role in ('resident', 'admin')),
  active     boolean not null default true,
  reminders  boolean not null default true,
  created_at timestamptz not null default now()
);

-- One row per delivery Saturday.
create table public.weeks (
  id               bigint generated always as identity primary key,
  delivery_date    date not null unique,
  cutoff_at        timestamptz not null,
  status           text not null default 'open'
                   check (status in ('open', 'delivered', 'skipped')),
  price_per_dozen  numeric(6,2) not null default 0,
  delivered_at     timestamptz,
  created_at       timestamptz not null default now()
);

create table public.orders (
  id          bigint generated always as identity primary key,
  week_id     bigint not null references public.weeks (id) on delete cascade,
  resident_id uuid references public.profiles (id) on delete set null,
  quantity    int not null check (quantity >= 0),
  picked_up   boolean not null default false,
  updated_at  timestamptz not null default now(),
  unique (week_id, resident_id)
);
create index orders_week_idx on public.orders (week_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and active
  );
$$;

-- Ordering is allowed while the week is open and before its cutoff.
create or replace function public.week_accepts_orders(w public.weeks)
returns boolean
language sql stable
as $$
  select w.status = 'open' and now() < w.cutoff_at;
$$;

-- Returns this week's row, creating it if needed. The current week is the one
-- delivered on the next cutoff day (today, if today is the cutoff day), so a
-- new week opens automatically the day after delivery.
create or replace function public.current_week()
returns public.weeks
language plpgsql security definer set search_path = public
as $$
declare
  s        public.settings;
  today    date;
  target   date;
  w        public.weeks;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;

  select * into s from public.settings where id = 1;
  today  := (now() at time zone s.timezone)::date;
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

-- Residents place or change their own order through this function only.
create or replace function public.place_order(p_week_id bigint, p_quantity int)
returns public.orders
language plpgsql security definer set search_path = public
as $$
declare
  w   public.weeks;
  s   public.settings;
  o   public.orders;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Your account is not active';
  end if;

  select * into w from public.weeks where id = p_week_id;
  if not found then
    raise exception 'Week not found';
  end if;
  if not public.week_accepts_orders(w) then
    raise exception 'Ordering for this week is closed';
  end if;

  select * into s from public.settings where id = 1;
  if p_quantity < 0 or p_quantity > s.max_per_order then
    raise exception 'Quantity must be between 0 and %', s.max_per_order;
  end if;

  insert into public.orders (week_id, resident_id, quantity)
  values (p_week_id, auth.uid(), p_quantity)
  on conflict (week_id, resident_id)
  do update set quantity = excluded.quantity, updated_at = now()
  returning * into o;
  return o;
end;
$$;

-- Admin taps "Eggs are here".
create or replace function public.mark_delivered(p_week_id bigint)
returns public.weeks
language plpgsql security definer set search_path = public
as $$
declare
  w public.weeks;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can do this';
  end if;
  update public.weeks
     set status = 'delivered', delivered_at = now()
   where id = p_week_id
  returning * into w;
  return w;
end;
$$;

-- Admin creates a fresh invitation code (the old one stops working).
create or replace function public.regenerate_invite_code()
returns text
language plpgsql security definer set search_path = public
as $$
declare
  c text := upper(substr(md5(random()::text), 1, 8));
begin
  if not public.is_admin() then
    raise exception 'Only the admin can do this';
  end if;
  update public.invite_codes set code = c where id = 1;
  return c;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sign-up: a profile is created from the sign-up form, and only with a valid
-- invitation code. A wrong code rejects the sign-up entirely.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  if upper(trim(coalesce(meta->>'invite_code', ''))) <>
     (select code from public.invite_codes where id = 1) then
    raise exception 'Invalid invitation code';
  end if;

  insert into public.profiles (id, full_name, phone, email, unit)
  values (
    new.id,
    coalesce(nullif(trim(meta->>'full_name'), ''), 'Resident'),
    coalesce(trim(meta->>'phone'), ''),
    new.email,
    coalesce(trim(meta->>'unit'), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep the profile's email in step when a resident changes their login email.
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.handle_user_email_change();

-- Residents may edit their own details but never their role or active flag.
-- Runs with the caller's role, so it only applies to edits made through the
-- app (role "authenticated"), not to the email-sync trigger above.
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if current_user = 'authenticated' and not public.is_admin() then
    new.role   := old.role;
    new.active := old.active;
    new.email  := old.email;
  end if;
  return new;
end;
$$;

create trigger profiles_protect_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ---------------------------------------------------------------------------
-- Row-level security: residents see only their own rows; the admin sees all.
-- ---------------------------------------------------------------------------

alter table public.settings     enable row level security;
alter table public.invite_codes enable row level security;
alter table public.profiles     enable row level security;
alter table public.weeks        enable row level security;
alter table public.orders       enable row level security;

create policy "settings readable by signed-in users" on public.settings
  for select to authenticated using (true);
create policy "settings editable by admin" on public.settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "invite code readable by admin" on public.invite_codes
  for select to authenticated using (public.is_admin());

create policy "read own profile or admin reads all" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "update own profile or admin updates all" on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create policy "weeks readable by signed-in users" on public.weeks
  for select to authenticated using (true);
create policy "weeks editable by admin" on public.weeks
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "read own orders or admin reads all" on public.orders
  for select to authenticated using (resident_id = auth.uid() or public.is_admin());
-- Residents write orders only through place_order(); the admin can tick
-- "picked up" and correct quantities directly.
create policy "admin updates orders" on public.orders
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Functions are callable by signed-in users only.
revoke execute on function public.current_week()               from public, anon;
revoke execute on function public.place_order(bigint, int)     from public, anon;
revoke execute on function public.mark_delivered(bigint)       from public, anon;
revoke execute on function public.regenerate_invite_code()     from public, anon;
grant  execute on function public.current_week()               to authenticated;
grant  execute on function public.place_order(bigint, int)     to authenticated;
grant  execute on function public.mark_delivered(bigint)       to authenticated;
grant  execute on function public.regenerate_invite_code()     to authenticated;
