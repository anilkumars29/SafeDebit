-- SafeDebit: Phase 1 schema
-- Paste into Supabase Dashboard > SQL Editor > New query, then click Run.
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- sim_state: one row holding the shared simulation state (panel writes, phone reads)
-- ---------------------------------------------------------------------------
create table if not exists public.sim_state (
  id              int primary key default 1,
  active_user_id  text,
  scenario_id     text,
  sim_date        date not null default current_date,
  updated_at      timestamptz not null default now(),
  constraint sim_state_single_row check (id = 1)
);

-- keep updated_at fresh on every update
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists sim_state_touch on public.sim_state;
create trigger sim_state_touch
  before update on public.sim_state
  for each row execute function public.touch_updated_at();

-- seed row
insert into public.sim_state (id, active_user_id, scenario_id, sim_date)
values (1, 'demo-user-1', 'baseline', current_date)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- sim_events: append-only event stream (pings now; scenario events later)
-- ---------------------------------------------------------------------------
create table if not exists public.sim_events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  type        text not null,
  payload     jsonb not null default '{}'::jsonb
);

create index if not exists sim_events_created_at_idx on public.sim_events (created_at desc);

-- ---------------------------------------------------------------------------
-- Realtime: broadcast row changes on both tables
-- ---------------------------------------------------------------------------
alter table public.sim_state  replica identity full;
alter table public.sim_events replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sim_state') then
    alter publication supabase_realtime add table public.sim_state;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sim_events') then
    alter publication supabase_realtime add table public.sim_events;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- DEMO ONLY: these policies let anyone holding the anon key read and write.
-- Never ship this to production; real data needs authenticated, per-user policies.
-- ---------------------------------------------------------------------------
alter table public.sim_state  enable row level security;
alter table public.sim_events enable row level security;

grant select, insert, update on public.sim_state  to anon, authenticated;
grant select, insert, delete on public.sim_events to anon, authenticated;

drop policy if exists "demo anon read sim_state"    on public.sim_state;
drop policy if exists "demo anon insert sim_state"  on public.sim_state;
drop policy if exists "demo anon update sim_state"  on public.sim_state;
create policy "demo anon read sim_state"   on public.sim_state for select to anon, authenticated using (true);
create policy "demo anon insert sim_state" on public.sim_state for insert to anon, authenticated with check (true);
create policy "demo anon update sim_state" on public.sim_state for update to anon, authenticated using (true) with check (true);

drop policy if exists "demo anon read sim_events"   on public.sim_events;
drop policy if exists "demo anon insert sim_events" on public.sim_events;
drop policy if exists "demo anon delete sim_events" on public.sim_events;
create policy "demo anon read sim_events"   on public.sim_events for select to anon, authenticated using (true);
create policy "demo anon insert sim_events" on public.sim_events for insert to anon, authenticated with check (true);
create policy "demo anon delete sim_events" on public.sim_events for delete to anon, authenticated using (true);
