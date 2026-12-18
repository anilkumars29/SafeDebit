-- SafeDebit: Phase 3 schema (money engine)
-- Paste into Supabase Dashboard > SQL Editor > New query, then click Run.
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- sim_state: two shared switches the panel controls and the phone follows
-- ---------------------------------------------------------------------------
alter table public.sim_state add column if not exists safedebit_on  boolean not null default true;
alter table public.sim_state add column if not exists decision_mode text    not null default 'ask';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sim_state_decision_mode_check') then
    alter table public.sim_state add constraint sim_state_decision_mode_check check (decision_mode in ('ask', 'auto'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- sim_decisions: the user's answers (bridge, new AutoPay, SIP pause, date move)
--   scenario_key  e.g. "salary_late@2026-12"
--   sim_date      the simulated day the offer was made
--   decision_type the offer key, e.g. "bridge:meena-emi@2026-12-05"
--   value         'accept' or 'decline'
-- ---------------------------------------------------------------------------
create table if not exists public.sim_decisions (
  id             bigint generated always as identity primary key,
  scenario_key   text not null,
  sim_date       date not null,
  decision_type  text not null,
  value          text not null check (value in ('accept', 'decline')),
  created_at     timestamptz not null default now()
);

create index if not exists sim_decisions_scenario_idx on public.sim_decisions (scenario_key, created_at);

alter table public.sim_decisions replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sim_decisions') then
    alter publication supabase_realtime add table public.sim_decisions;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- DEMO ONLY: anyone holding the anon key can read and write. Never ship this.
-- ---------------------------------------------------------------------------
alter table public.sim_decisions enable row level security;

grant select, insert, delete on public.sim_decisions to anon, authenticated;

drop policy if exists "demo anon read sim_decisions"   on public.sim_decisions;
drop policy if exists "demo anon insert sim_decisions" on public.sim_decisions;
drop policy if exists "demo anon delete sim_decisions" on public.sim_decisions;
create policy "demo anon read sim_decisions"   on public.sim_decisions for select to anon, authenticated using (true);
create policy "demo anon insert sim_decisions" on public.sim_decisions for insert to anon, authenticated with check (true);
create policy "demo anon delete sim_decisions" on public.sim_decisions for delete to anon, authenticated using (true);
