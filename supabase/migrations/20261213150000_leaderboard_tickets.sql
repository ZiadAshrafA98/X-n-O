-- Leaderboard v2: the server deals every ranked game against the computer.
--
-- Each game starts with a numbered ticket that carries a random seed. The
-- computer's random choices come from that seed, so the server can replay
-- every move it made. A streak only counts tickets in order: a ticket that
-- never comes back with a win or a draw is a loss. Only the edge function
-- (service role) reads or writes these tables; the public board stays
-- read-only through lb_entries.

create table if not exists public.lb_players (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{4,24}$'),
  secret_hash text not null,
  name text not null default '',
  av text not null default '',
  -- per level: {cur, best, w, fast, sg (current streak's games), bg (best streak's games), fg (fastest game)}
  st jsonb not null default '{}'::jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);

create table if not exists public.lb_tickets (
  player text not null references public.lb_players(id) on delete cascade,
  n integer not null,
  level text not null check (level in ('easy', 'medium', 'perfect')),
  seed text not null,
  status text not null default 'open' check (status in ('open', 'win', 'draw', 'loss')),
  created_at timestamptz not null default now(),
  primary key (player, n)
);
create index if not exists lb_tickets_player_level on public.lb_tickets (player, level, n desc);

-- how often each network address (hashed) asked, per hour, for rate limits
create table if not exists public.lb_hits (
  ip_hash text not null,
  bucket timestamptz not null,
  kind text not null,
  n integer not null default 1,
  primary key (ip_hash, bucket, kind)
);

alter table public.lb_players enable row level security;
alter table public.lb_tickets enable row level security;
alter table public.lb_hits enable row level security;
revoke all on public.lb_players, public.lb_tickets, public.lb_hits from anon, authenticated;

-- one atomic step for the rate limit: count this hit and return the hour's total
create or replace function public.lb_hit(p_ip text, p_kind text)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.lb_hits (ip_hash, bucket, kind) values (p_ip, date_trunc('hour', now()), p_kind)
  on conflict (ip_hash, bucket, kind) do update set n = public.lb_hits.n + 1
  returning n;
$$;
revoke all on function public.lb_hit(text, text) from public, anon, authenticated;

-- the board sorts by each level's best streak, so spam can't push real players out of the list
alter table public.lb_entries
  add column if not exists best_easy integer generated always as (coalesce((entry -> 'L' -> 'easy' ->> 'best')::integer, 0)) stored,
  add column if not exists best_medium integer generated always as (coalesce((entry -> 'L' -> 'medium' ->> 'best')::integer, 0)) stored,
  add column if not exists best_perfect integer generated always as (coalesce((entry -> 'L' -> 'perfect' ->> 'best')::integer, 0)) stored;
grant select (best_easy, best_medium, best_perfect) on public.lb_entries to anon, authenticated;
create index if not exists lb_entries_best_easy on public.lb_entries (best_easy desc);
create index if not exists lb_entries_best_medium on public.lb_entries (best_medium desc);
create index if not exists lb_entries_best_perfect on public.lb_entries (best_perfect desc);

grant select, insert, update, delete on public.lb_players, public.lb_tickets, public.lb_hits to service_role;
grant execute on function public.lb_hit(text, text) to service_role;
