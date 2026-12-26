-- Frost Jar: all user data. Run this whole file in Supabase > SQL Editor.
-- It is safe to run again: it never drops a table or a row.
--
-- Every table has Row Level Security. A signed-in user can read and change only
-- their own rows. Visitors who are not signed in can read nothing.

create table if not exists public.profiles (
  user_id        uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name           text not null default '' check (char_length(name) <= 40),
  voice          boolean not null default true,
  reduced_motion boolean not null default false,
  demo           boolean not null default false,
  guide_done     boolean not null default false
);

create table if not exists public.items (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (id ~ '^[A-Za-z0-9-]{1,60}$'),
  name       text not null check (char_length(name) between 1 and 120),
  ad_name    text check (char_length(ad_name) <= 120),
  price      numeric(12, 2) not null check (price > 0),
  urgency    text check (char_length(urgency) <= 200),
  thumb      text check (char_length(thumb) <= 60000 and thumb like 'data:image/jpeg;base64,%'),
  status     text not null check (status in ('frozen', 'let_go', 'bought')),
  frozen_at  timestamptz not null,
  decided_at timestamptz,
  layers     integer not null check (layers between 1 and 9999),
  seen       integer not null check (seen between 1 and 9999),
  primary key (user_id, id)
);

-- One row each time an ad was met: which trigger, and what the user said.
create table if not exists public.meetings (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null check (id ~ '^[A-Za-z0-9-]{1,80}$'),
  item_id      text not null,
  at           timestamptz not null,
  trigger_name text check (trigger_name in ('siren', 'echo', 'fog', 'compass')),
  named_by     text check (named_by in ('sarvam', 'you')),
  answers      jsonb not null default '[]' check (jsonb_typeof(answers) = 'array' and pg_column_size(answers) <= 8000),
  primary key (user_id, id),
  foreign key (user_id, item_id) references public.items (user_id, id) on delete cascade
);
create index if not exists meetings_item on public.meetings (user_id, item_id);

create table if not exists public.goals (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (id ~ '^[A-Za-z0-9-]{1,60}$'),
  name       text not null check (char_length(name) between 1 and 40),
  amount     numeric(12, 2) not null check (amount > 0),
  used       numeric(12, 2) not null default 0 check (used >= 0),
  created_at timestamptz not null,
  reached_at timestamptz,
  primary key (user_id, id)
);

create table if not exists public.activity_days (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);

-- Row Level Security: the same four rules on every table.
do $$
declare t text;
begin
  foreach t in array array['profiles', 'items', 'meetings', 'goals', 'activity_days'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('drop policy if exists "read own" on public.%I', t);
    execute format('drop policy if exists "add own" on public.%I', t);
    execute format('drop policy if exists "change own" on public.%I', t);
    execute format('drop policy if exists "delete own" on public.%I', t);
    execute format('create policy "read own" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "add own" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "change own" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "delete own" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Stops one account from filling the free database.
create or replace function public.limit_rows() returns trigger
language plpgsql set search_path = '' as $$
declare n integer;
begin
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= tg_argv[0]::integer then
    raise exception 'too many rows' using errcode = 'P0001';
  end if;
  return new;
end $$;
create or replace trigger limit_items before insert on public.items for each row execute function public.limit_rows('2000');
create or replace trigger limit_meetings before insert on public.meetings for each row execute function public.limit_rows('10000');
create or replace trigger limit_goals before insert on public.goals for each row execute function public.limit_rows('500');
create or replace trigger limit_days before insert on public.activity_days for each row execute function public.limit_rows('10000');

-- Delete my account. It can only ever delete the person who calls it, and every
-- table above goes with it (on delete cascade). So the app needs no admin key.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
