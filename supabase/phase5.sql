-- SafeDebit: Phase 5 schema (real notifications)
-- Paste into Supabase Dashboard > SQL Editor > New query, then click Run. Safe to run twice.

-- Panel switch: actually send push / email alerts (off while rehearsing)
alter table public.sim_state add column if not exists real_alerts boolean not null default false;

-- Web push subscriptions from the installed iPhone app
create table if not exists public.push_subscriptions (
  id          bigint generated always as identity primary key,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  language    text not null default 'en',
  created_at  timestamptz not null default now()
);

-- One row per alert actually sent, so replaying a day never sends twice
create table if not exists public.alert_log (
  id          bigint generated always as identity primary key,
  alert_key   text not null unique,   -- scenario@month|date|event|channel
  channel     text not null,          -- push | email
  status      text not null,          -- sent | failed | skipped
  detail      text,
  created_at  timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
alter table public.alert_log          enable row level security;

-- DEMO ONLY: open policies for the anon key. Never ship this.
grant select, insert, update, delete on public.push_subscriptions to anon, authenticated;
grant select, insert, delete         on public.alert_log          to anon, authenticated;

drop policy if exists "demo anon all push_subscriptions" on public.push_subscriptions;
create policy "demo anon all push_subscriptions" on public.push_subscriptions for all to anon, authenticated using (true) with check (true);

drop policy if exists "demo anon read alert_log"   on public.alert_log;
drop policy if exists "demo anon insert alert_log" on public.alert_log;
drop policy if exists "demo anon delete alert_log" on public.alert_log;
create policy "demo anon read alert_log"   on public.alert_log for select to anon, authenticated using (true);
create policy "demo anon insert alert_log" on public.alert_log for insert to anon, authenticated with check (true);
create policy "demo anon delete alert_log" on public.alert_log for delete to anon, authenticated using (true);
