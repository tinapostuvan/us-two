-- Us Two: database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then click "Run".
-- It is safe to run again: it only creates what is missing.

-- ───────── Tables ─────────

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  color text not null default '#E0567A',
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  together_since date
);
insert into public.settings (id) values (1) on conflict do nothing;

create table if not exists public.countdowns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  date date not null,
  emoji text not null default '✨',
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- Countdowns are also our calendar events.
alter table public.countdowns add column if not exists end_date date;          -- for trips
alter table public.countdowns add column if not exists time text;              -- 'HH:MM', optional
alter table public.countdowns add column if not exists note text;
alter table public.countdowns add column if not exists owner uuid references public.profiles on delete set null; -- null = both of us
alter table public.countdowns add column if not exists countdown boolean not null default true; -- show in Counting down
alter table public.countdowns add column if not exists yearly boolean not null default false;   -- birthdays
alter table public.countdowns add column if not exists remind_days int default 1;     -- reminder N days before at 9:00 (0 = on the day), null = no reminder

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('place', 'country')),
  name text not null,
  country_code text,          -- country id from the map, for kind = 'country'
  lat double precision,
  lng double precision,
  google_place_id text,       -- for the "Open in Google Maps" link
  wishers uuid[] not null default '{}',
  status text not null default 'wish' check (status in ('wish', 'visited')),
  visited_on date,
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.places add column if not exists google_place_id text;

create table if not exists public.moments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  date date not null,
  note text,
  place_id uuid references public.places on delete set null,
  photos text[] not null default '{}',   -- paths in the "photos" storage bucket
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.moments add column if not exists end_date date;   -- last day of a multi-day trip (optional)
alter table public.moments add column if not exists event_id uuid references public.countdowns on delete set null; -- the plan this memory came from

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  emoji text not null default '🎟️',
  from_user uuid references public.profiles on delete cascade default auth.uid(),
  to_user uuid references public.profiles on delete cascade,
  status text not null default 'available' check (status in ('available', 'redeemed')),
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null default 'movie' check (kind in ('movie', 'series')),
  status text not null default 'to_watch' check (status in ('to_watch', 'watching', 'watched')),
  season int,
  episode int,
  rating int check (rating between 1 and 5),
  note text,
  added_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- Movie and series info from TMDB (empty when added by hand).
alter table public.watchlist add column if not exists tmdb_id int;
alter table public.watchlist add column if not exists imdb_id text;
alter table public.watchlist add column if not exists poster text;        -- TMDB poster path, e.g. /abc.jpg
alter table public.watchlist add column if not exists year int;
alter table public.watchlist add column if not exists overview text;
alter table public.watchlist add column if not exists genres text;
alter table public.watchlist add column if not exists runtime int;        -- minutes (movies)
alter table public.watchlist add column if not exists seasons int[];      -- episodes per season (series)
alter table public.watchlist add column if not exists tmdb_rating numeric;

create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  author uuid references public.profiles on delete cascade default auth.uid(),
  question text not null,
  options text[] not null,
  correct_index int not null,
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_answers (
  question_id uuid references public.quiz_questions on delete cascade,
  answerer uuid references public.profiles on delete cascade default auth.uid(),
  chosen_index int not null,
  created_at timestamptz not null default now(),
  primary key (question_id, answerer)
);

-- ───────── Security: only signed-in users (the two of you) can read and write ─────────

do $$
declare t text;
begin
  foreach t in array array['profiles','settings','countdowns','places','moments',
                           'coupons','watchlist','quiz_questions','quiz_answers']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "signed in users" on public.%I', t);
    execute format('create policy "signed in users" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- ───────── Live sync: tell the app when the other person changes something ─────────

do $$
declare t text;
begin
  foreach t in array array['profiles','settings','countdowns','places','moments',
                           'coupons','watchlist','quiz_questions','quiz_answers']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ───────── Photo storage (private bucket) ─────────

insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "photos: signed in read" on storage.objects;
drop policy if exists "photos: signed in upload" on storage.objects;
drop policy if exists "photos: signed in delete" on storage.objects;

create policy "photos: signed in read" on storage.objects
  for select to authenticated using (bucket_id = 'photos');
create policy "photos: signed in upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos');
create policy "photos: signed in delete" on storage.objects
  for delete to authenticated using (bucket_id = 'photos');

-- ───────── Reminders: notifications the day before an event ─────────
-- Each phone that turned reminders on (its push address). Each person only sees their own.
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own push subscriptions" on public.push_subscriptions;
create policy "own push subscriptions" on public.push_subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Which days' reminders were already sent, so they never go out twice. Only the reminder function uses it.
create table if not exists public.reminder_log (
  day date primary key,
  sent_at timestamptz not null default now()
);
alter table public.reminder_log enable row level security;  -- no policy: the app can't read or change it
