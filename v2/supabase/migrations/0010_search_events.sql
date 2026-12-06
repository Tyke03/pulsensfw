-- 0010_search_events.sql
-- Search-events log (search-weekly addition, Search Engineer lane).
-- One row per served query; written best-effort by the deployed /api/search
-- endpoint. Service-role only: RLS fully closed, zero policies (same posture
-- as the agent pipeline tables in 0002) — no reader data, but also no need
-- for anon access; clickstream analysis reads through the deploy lane.

create table if not exists public.search_events (
  id bigint generated always as identity primary key,
  query text not null,
  ts timestamptz not null default now(),
  results_shown integer,
  build_id text
);

create index if not exists idx_search_events_query on public.search_events (query);

alter table public.search_events enable row level security;

do $$ begin
  if not exists (
    select 1 from pg_tables
    where schemaname = 'public' and tablename = 'search_events'
  ) then
    raise notice 'search_events missing after create — aborting';
  end if;
end $$;
