-- 0012_search_events_clicks.sql
-- DEC-20261206-01 (signed; record:
-- Shared/pulsensfw/decisions/DEC-20261206-01-search-events-clicks.md).
--
-- Adds click/rank capture to the service-role-only search log from 0010 and
-- the retention job that keeps it bounded. Additive and nullable: existing
-- rows keep working, and removing the endpoint first keeps old code valid.
--
-- Shape: every logged search gets a server-generated search_id (uuid,
-- unique). A click endpoint does a one-shot UPDATE of the row it points at
-- (clicked_slug, rank); a row is either clicked (clicked_slug not null) or
-- not. Retention: clicked rows live 30 days, untouched rows 14 days, and a
-- nightly pg_cron job folds deleted rows into search_events_daily first so
-- aggregate phrase counts outlive the raw rows.

alter table public.search_events
  add column if not exists search_id uuid not null default gen_random_uuid(),
  add column if not exists surface text not null default 'suggest',
  add column if not exists clicked_slug text,
  add column if not exists rank integer;

comment on column public.search_events.search_id is 'Server-generated per-search key returned to the client; the click endpoint points here. Never client-generated.';
comment on column public.search_events.surface is 'Where the search was logged: suggest (header typeahead) or results (the /search page render).';
comment on column public.search_events.clicked_slug is 'Entity slug of the first clicked result, set once by the click endpoint; null means no click.';
comment on column public.search_events.rank is '1-based index of the clicked hit in the returned hits array (not the 7 rendered).';

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.search_events'::regclass
      and conname = 'search_events_search_id_key'
  ) then
    alter table public.search_events
      add constraint search_events_search_id_key unique (search_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.search_events'::regclass
      and conname = 'search_events_surface_check'
  ) then
    alter table public.search_events
      add constraint search_events_surface_check check (surface in ('suggest', 'results'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.search_events'::regclass
      and conname = 'search_events_rank_check'
  ) then
    alter table public.search_events
      add constraint search_events_rank_check check (rank between 1 and 100);
  end if;
end $$;

-- The unique constraint above already provides the search_id index used by
-- the click UPDATE; the ts index serves the retention sweep.
create index if not exists idx_search_events_ts on public.search_events (ts);

create table if not exists public.search_events_daily (
  day date not null,
  query text not null,
  queries integer not null default 0,
  zero_result_queries integer not null default 0,
  clicked_queries integer not null default 0,
  primary key (day, query)
);

alter table public.search_events_daily enable row level security;
revoke all on public.search_events_daily from anon, authenticated;

-- Retain aggregates beyond the raw retention window. `p_now` is injectable
-- for tests; production calls it with the default.
create or replace function public.purge_search_events(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  insert into public.search_events_daily (day, query, queries, zero_result_queries, clicked_queries)
  select
    (e.ts at time zone 'utc')::date,
    e.query,
    count(*)::integer,
    count(*) filter (where coalesce(e.results_shown, 0) = 0)::integer,
    count(*) filter (where e.clicked_slug is not null)::integer
  from public.search_events e
  where (e.clicked_slug is not null and e.ts < p_now - interval '30 days')
     or (e.clicked_slug is null and e.ts < p_now - interval '14 days')
  group by 1, 2
  on conflict (day, query) do update set
    queries = public.search_events_daily.queries + excluded.queries,
    zero_result_queries = public.search_events_daily.zero_result_queries + excluded.zero_result_queries,
    clicked_queries = public.search_events_daily.clicked_queries + excluded.clicked_queries;

  delete from public.search_events e
  where (e.clicked_slug is not null and e.ts < p_now - interval '30 days')
     or (e.clicked_slug is null and e.ts < p_now - interval '14 days');
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.purge_search_events(timestamptz) from public;
grant execute on function public.purge_search_events(timestamptz) to service_role;

-- Nightly schedule via pg_cron (in-stack; no new service). Guarded so the
-- migration still applies on a project with pg_cron unavailable, and
-- idempotent so re-runs do not duplicate the job. pg_cron runs jobs as the
-- scheduling role (postgres), which owns the definer function.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      execute 'create extension if not exists pg_cron';
    exception when others then
      null;
    end;
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
      begin
        if not exists (select 1 from cron.job where jobname = 'purge_search_events') then
          execute $cron$select cron.schedule('purge_search_events', '15 3 * * *', 'select public.purge_search_events()')$cron$;
        end if;
      exception when others then
        null;
      end;
    end if;
  end if;
end $$;
