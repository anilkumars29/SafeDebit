-- SafeDebit: Phase 7 schema (voice payments, split requests, savings goals, category corrections)
-- Paste into Supabase Dashboard > SQL Editor > New query, then click Run. Safe to run twice.

-- ---------------------------------------------------------------------------
-- user_actions: things the user did on the phone. The simulator replays them in
-- id order on their sim_date, so both screens always compute the same world.
--   scenario_key  e.g. "hero_demo@2026-12"
--   sim_date      the simulated day it happened
--   kind          payment         pay a person or a bill
--                 split           split a bill: money requests to the others
--                 goal_create     new savings goal
--                 goal_topup      approved "safe to save" top-up
--                 goal_skip       skipped top-up
--                 goal_withdraw   money taken back out of a goal
--                 category_fix    "this counterparty belongs in that category"
--   payload       the details (names, amounts in whole rupees). Never a PIN.
--   action_key    unique id made by the phone, so a double tap is stored once
-- ---------------------------------------------------------------------------
create table if not exists public.user_actions (
  id            bigint generated always as identity primary key,
  action_key    text not null unique,
  scenario_key  text not null,
  sim_date      date not null,
  kind          text not null check (kind in ('payment', 'split', 'goal_create', 'goal_topup', 'goal_skip', 'goal_withdraw', 'category_fix')),
  payload       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists user_actions_scenario_idx on public.user_actions (scenario_key, id);

alter table public.user_actions replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_actions') then
    alter publication supabase_realtime add table public.user_actions;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- DEMO ONLY: anyone holding the anon key can read and write. Never ship this.
-- ---------------------------------------------------------------------------
alter table public.user_actions enable row level security;

grant select, insert, delete on public.user_actions to anon, authenticated;

drop policy if exists "demo anon read user_actions"   on public.user_actions;
drop policy if exists "demo anon insert user_actions" on public.user_actions;
drop policy if exists "demo anon delete user_actions" on public.user_actions;
create policy "demo anon read user_actions"   on public.user_actions for select to anon, authenticated using (true);
create policy "demo anon insert user_actions" on public.user_actions for insert to anon, authenticated with check (true);
create policy "demo anon delete user_actions" on public.user_actions for delete to anon, authenticated using (true);
