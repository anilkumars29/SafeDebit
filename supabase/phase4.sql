-- SafeDebit: Phase 4 schema (AI brain)
-- Paste into Supabase Dashboard > SQL Editor > New query, then click Run. Safe to run twice.
-- Adds the shared "Forecaster: Rules / AI" switch that the panel controls and the phone follows.
-- (confirm_commitment answers reuse the Phase 3 sim_decisions table: no change needed there.)

alter table public.sim_state add column if not exists forecaster text not null default 'ai';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sim_state_forecaster_check') then
    alter table public.sim_state add constraint sim_state_forecaster_check check (forecaster in ('rules', 'ai'));
  end if;
end $$;
